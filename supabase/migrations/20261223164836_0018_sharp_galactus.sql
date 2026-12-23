ALTER TABLE "budget_transactions" DROP CONSTRAINT "budget_transactions_destination_amount_check";--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD COLUMN "destination_base_amount" bigint;--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD COLUMN "destination_exchange_rate_snapshot" numeric(20, 10);--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD COLUMN "destination_exchange_rate_date" timestamp with time zone;--> statement-breakpoint
UPDATE public.budget_transactions AS tx
SET destination_exchange_rate_snapshot = CASE
    WHEN destination.currency_code = COALESCE(preferences.default_currency, 'PHP') THEN 1
    ELSE destination.exchange_rate
  END,
  destination_exchange_rate_date = destination.exchange_rate_updated_at,
  destination_base_amount = CASE
    WHEN destination.currency_code = COALESCE(preferences.default_currency, 'PHP') THEN tx.destination_amount
    ELSE round(tx.destination_amount::numeric
      / power(10::numeric, public.budget_currency_digits(destination.currency_code))
      * destination.exchange_rate
      * power(10::numeric, public.budget_currency_digits(COALESCE(preferences.default_currency, 'PHP'))))
  END
FROM public.budget_accounts AS destination
LEFT JOIN public.budget_preferences AS preferences ON preferences.user_id = destination.user_id
WHERE tx.kind = 'transfer'
  AND tx.user_id = destination.user_id
  AND tx.destination_account_id = destination.id;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.snapshot_budget_transaction_conversion() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  source_currency text;
  source_rate numeric;
  source_rate_date timestamp with time zone;
  target_currency text;
  target_rate numeric;
  target_rate_date timestamp with time zone;
  default_currency text;
  base_value numeric;
  destination_value numeric;
  destination_base_value numeric;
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
  NEW.destination_base_amount := NULL;
  NEW.destination_exchange_rate_snapshot := NULL;
  NEW.destination_exchange_rate_date := NULL;

  IF NEW.kind = 'transfer' THEN
    SELECT currency_code, exchange_rate, exchange_rate_updated_at INTO target_currency, target_rate, target_rate_date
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
    IF target_currency = default_currency THEN
      destination_base_value := destination_value;
      NEW.destination_exchange_rate_snapshot := 1;
    ELSE
      destination_base_value := round(destination_value / power(10::numeric, public.budget_currency_digits(target_currency))
        * target_rate * power(10::numeric, public.budget_currency_digits(default_currency)));
      NEW.destination_exchange_rate_snapshot := target_rate;
    END IF;
    IF destination_base_value < 0 OR destination_base_value > 9007199254740991 THEN
      RAISE EXCEPTION 'Converted destination amount is outside the supported range';
    END IF;
    NEW.destination_amount := destination_value::bigint;
    NEW.destination_base_amount := destination_base_value::bigint;
    NEW.destination_exchange_rate_date := target_rate_date;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_destination_snapshot_check" CHECK (("budget_transactions"."kind" = 'transfer' and "budget_transactions"."destination_base_amount" is not null and "budget_transactions"."destination_base_amount" between 0 and 9007199254740991 and "budget_transactions"."destination_exchange_rate_snapshot" is not null and "budget_transactions"."destination_exchange_rate_snapshot" > 0 and "budget_transactions"."destination_exchange_rate_snapshot" <= 10000000000 and "budget_transactions"."destination_exchange_rate_date" is not null) or ("budget_transactions"."kind" <> 'transfer' and "budget_transactions"."destination_base_amount" is null and "budget_transactions"."destination_exchange_rate_snapshot" is null and "budget_transactions"."destination_exchange_rate_date" is null));--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_destination_amount_check" CHECK (("budget_transactions"."kind" = 'transfer' and "budget_transactions"."destination_amount" is not null and (("budget_transactions"."conversion_source" = 'legacy_estimate' and "budget_transactions"."destination_amount" between 0 and 9007199254740991) or ("budget_transactions"."conversion_source" = 'recorded' and "budget_transactions"."destination_amount" between 1 and 9007199254740991))) or ("budget_transactions"."kind" <> 'transfer' and "budget_transactions"."destination_amount" is null));