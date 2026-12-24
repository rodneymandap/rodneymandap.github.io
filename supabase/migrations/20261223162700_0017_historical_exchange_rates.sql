ALTER TABLE "budget_accounts" ADD COLUMN "exchange_rate_updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD COLUMN "base_amount" bigint;--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD COLUMN "exchange_rate_snapshot" numeric(20, 10);--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD COLUMN "exchange_rate_date" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD COLUMN "conversion_source" text DEFAULT 'recorded';--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD COLUMN "destination_amount" bigint;--> statement-breakpoint
CREATE FUNCTION public.budget_currency_digits(currency_code text) RETURNS integer
LANGUAGE sql IMMUTABLE STRICT SET search_path = ''
AS $$
  SELECT CASE
    WHEN currency_code IN ('JPY', 'KRW', 'VND', 'IDR', 'HUF') THEN 0
    WHEN currency_code IN ('BHD', 'KWD') THEN 3
    ELSE 2
  END;
$$;--> statement-breakpoint
ALTER TABLE public.budget_transactions
DISABLE TRIGGER budget_protect_balance_entries;--> statement-breakpoint
UPDATE public.budget_transactions AS tx
SET base_amount = CASE
    WHEN account.currency_code = COALESCE(preferences.default_currency, 'PHP') THEN tx.amount
    ELSE round(tx.amount::numeric / power(10::numeric, public.budget_currency_digits(account.currency_code))
      * account.exchange_rate * power(10::numeric, public.budget_currency_digits(COALESCE(preferences.default_currency, 'PHP'))))::bigint
  END,
  exchange_rate_snapshot = CASE
    WHEN account.currency_code = COALESCE(preferences.default_currency, 'PHP') THEN 1
    ELSE account.exchange_rate
  END,
  conversion_source = 'legacy_estimate',
  exchange_rate_date = account.exchange_rate_updated_at
FROM public.budget_accounts AS account
LEFT JOIN public.budget_preferences AS preferences ON preferences.user_id = account.user_id
WHERE tx.user_id = account.user_id AND tx.account_id = account.id;--> statement-breakpoint
UPDATE public.budget_transactions AS tx
SET destination_amount = CASE
  WHEN source.currency_code = destination.currency_code THEN tx.amount
  ELSE round(tx.amount::numeric
    / power(10::numeric, public.budget_currency_digits(source.currency_code))
    * source.exchange_rate / destination.exchange_rate
    * power(10::numeric, public.budget_currency_digits(destination.currency_code)))::bigint
  END
FROM public.budget_accounts AS source, public.budget_accounts AS destination
WHERE tx.kind = 'transfer'
  AND tx.user_id = source.user_id AND tx.account_id = source.id
  AND tx.user_id = destination.user_id AND tx.destination_account_id = destination.id;--> statement-breakpoint
ALTER TABLE public.budget_transactions
ENABLE TRIGGER budget_protect_balance_entries;--> statement-breakpoint
ALTER TABLE "budget_transactions" ALTER COLUMN "base_amount" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_transactions" ALTER COLUMN "exchange_rate_snapshot" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_transactions" ALTER COLUMN "conversion_source" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_transactions" ALTER COLUMN "exchange_rate_date" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_base_amount_check" CHECK ("base_amount" between 0 and 9007199254740991);--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_exchange_rate_check" CHECK ("exchange_rate_snapshot" > 0 and "exchange_rate_snapshot" <= 10000000000);--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_conversion_source_check" CHECK ("conversion_source" in ('recorded', 'legacy_estimate'));--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_destination_amount_check" CHECK (("kind" = 'transfer' and "destination_amount" is not null and (("conversion_source" = 'legacy_estimate' and "destination_amount" between 0 and 9007199254740991) or ("conversion_source" = 'recorded' and "destination_amount" between 1 and 9007199254740991))) or ("kind" <> 'transfer' and "destination_amount" is null));--> statement-breakpoint
CREATE FUNCTION public.snapshot_budget_transaction_conversion() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  source_currency text;
  source_rate numeric;
  source_rate_date timestamp with time zone;
  target_currency text;
  target_rate numeric;
  default_currency text;
  base_value numeric;
  destination_value numeric;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.amount IS NOT DISTINCT FROM OLD.amount
    AND NEW.account_id IS NOT DISTINCT FROM OLD.account_id
    AND NEW.destination_account_id IS NOT DISTINCT FROM OLD.destination_account_id
    AND NEW.kind IS NOT DISTINCT FROM OLD.kind THEN
    RETURN NEW;
  END IF;

  SELECT currency_code, exchange_rate, exchange_rate_updated_at INTO source_currency, source_rate, source_rate_date
  FROM public.budget_accounts WHERE user_id = NEW.user_id AND id = NEW.account_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Source account not found'; END IF;
  SELECT COALESCE((SELECT preferences.default_currency FROM public.budget_preferences AS preferences
    WHERE preferences.user_id = NEW.user_id), 'PHP') INTO default_currency;

  IF source_currency = default_currency THEN
    base_value := NEW.amount;
    NEW.exchange_rate_snapshot := 1;
  ELSE
    base_value := round(NEW.amount::numeric / power(10::numeric, public.budget_currency_digits(source_currency))
      * source_rate * power(10::numeric, public.budget_currency_digits(default_currency)));
    NEW.exchange_rate_snapshot := source_rate;
  END IF;
  IF base_value < 0 OR base_value > 9007199254740991 THEN RAISE EXCEPTION 'Converted amount is outside the supported range'; END IF;
  NEW.base_amount := base_value::bigint;
  NEW.exchange_rate_date := source_rate_date;
  NEW.conversion_source := 'recorded';
  NEW.destination_amount := NULL;

  IF NEW.kind = 'transfer' THEN
    SELECT currency_code, exchange_rate INTO target_currency, target_rate
    FROM public.budget_accounts WHERE user_id = NEW.user_id AND id = NEW.destination_account_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Destination account not found'; END IF;
    IF source_currency = target_currency THEN
      destination_value := NEW.amount;
    ELSE
      destination_value := round(NEW.amount::numeric / power(10::numeric, public.budget_currency_digits(source_currency))
        * source_rate / target_rate * power(10::numeric, public.budget_currency_digits(target_currency)));
    END IF;
    IF destination_value < 1 OR destination_value > 9007199254740991 THEN
      RAISE EXCEPTION 'Transfer converts to an unsupported destination amount; adjust the source amount or exchange rate';
    END IF;
    NEW.destination_amount := destination_value::bigint;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE FUNCTION public.update_budget_account_exchange_rate_date() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF NEW.exchange_rate IS DISTINCT FROM OLD.exchange_rate OR NEW.currency_code IS DISTINCT FROM OLD.currency_code THEN
    NEW.exchange_rate_updated_at := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER budget_account_exchange_rate_date
BEFORE UPDATE OF exchange_rate, currency_code ON public.budget_accounts
FOR EACH ROW EXECUTE FUNCTION public.update_budget_account_exchange_rate_date();--> statement-breakpoint
CREATE TRIGGER budget_transaction_conversion_snapshot
BEFORE INSERT OR UPDATE OF amount, account_id, destination_account_id, kind ON public.budget_transactions
FOR EACH ROW EXECUTE FUNCTION public.snapshot_budget_transaction_conversion();--> statement-breakpoint
REVOKE ALL ON FUNCTION public.budget_currency_digits(text) FROM public;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.budget_currency_digits(text) TO authenticated, service_role;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.snapshot_budget_transaction_conversion() FROM public;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.update_budget_account_exchange_rate_date() FROM public;
