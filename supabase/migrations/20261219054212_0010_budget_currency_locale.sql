CREATE TABLE "budget_preferences" (
	"user_id" uuid PRIMARY KEY DEFAULT auth.uid() NOT NULL,
	"default_currency" text DEFAULT 'PHP' NOT NULL,
	"locale" text DEFAULT 'en-PH' NOT NULL,
	"first_day_of_week" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "budget_preferences_currency_check" CHECK ("budget_preferences"."default_currency" in ('PHP', 'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'SGD', 'CNY', 'INR', 'CHF', 'NZD', 'HKD', 'KRW', 'THB', 'IDR', 'MYR', 'VND', 'TWD', 'AED', 'SAR', 'BHD', 'KWD', 'BRL', 'MXN', 'ZAR', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'TRY', 'ILS')),
	CONSTRAINT "budget_preferences_locale_check" CHECK ("budget_preferences"."locale" in ('en-PH', 'en-US', 'en-GB', 'de-DE', 'fr-FR', 'ja-JP')),
	CONSTRAINT "budget_preferences_first_day_check" CHECK ("budget_preferences"."first_day_of_week" in (0, 1))
);
--> statement-breakpoint
ALTER TABLE "budget_preferences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "budget_accounts" ADD COLUMN "currency_code" text DEFAULT 'PHP' NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_accounts" ADD COLUMN "exchange_rate" numeric(20, 10) DEFAULT '1' NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_preferences" ADD CONSTRAINT "budget_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_accounts" ADD CONSTRAINT "budget_accounts_currency_check" CHECK ("budget_accounts"."currency_code" in ('PHP', 'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'SGD', 'CNY', 'INR', 'CHF', 'NZD', 'HKD', 'KRW', 'THB', 'IDR', 'MYR', 'VND', 'TWD', 'AED', 'SAR', 'BHD', 'KWD', 'BRL', 'MXN', 'ZAR', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'TRY', 'ILS'));--> statement-breakpoint
ALTER TABLE "budget_accounts" ADD CONSTRAINT "budget_accounts_exchange_rate_check" CHECK ("budget_accounts"."exchange_rate" > 0 and "budget_accounts"."exchange_rate" <= 10000000000);--> statement-breakpoint
CREATE POLICY "budget_owner_only" ON "budget_preferences" AS PERMISSIVE FOR ALL TO "authenticated" USING ("budget_preferences"."user_id" = auth.uid() and public.is_budget_owner()) WITH CHECK ("budget_preferences"."user_id" = auth.uid() and public.is_budget_owner());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON public.budget_preferences TO authenticated;--> statement-breakpoint
CREATE FUNCTION public.create_budget_account(
  account_name text, opening_balance bigint, opening_category uuid, opening_date date, account_type text,
  account_currency text, account_exchange_rate numeric
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE owner_id uuid := auth.uid(); new_account_id uuid; liability boolean;
BEGIN
  IF owner_id IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized to create a budget account'; END IF;
  IF account_name IS NULL OR length(trim(account_name)) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Enter an account name of up to 100 characters'; END IF;
  IF account_type IS NULL OR account_type NOT IN ('cash', 'checking', 'savings', 'e_wallet', 'credit_card', 'loan', 'other') THEN RAISE EXCEPTION 'Choose a valid account type'; END IF;
  IF account_currency IS NULL OR account_currency !~ '^[A-Z]{3}$' THEN RAISE EXCEPTION 'Choose a valid account currency'; END IF;
  IF account_exchange_rate IS NULL OR account_exchange_rate <= 0 OR account_exchange_rate > 10000000000 THEN RAISE EXCEPTION 'Enter a positive exchange rate no greater than 10000000000'; END IF;
  IF opening_balance IS NULL OR opening_balance NOT BETWEEN -9007199254740991 AND 9007199254740991 OR opening_date IS NULL THEN RAISE EXCEPTION 'Enter a valid opening balance and date'; END IF;
  liability := account_type IN ('credit_card', 'loan');
  IF NOT liability AND opening_balance < 0 AND NOT EXISTS (SELECT 1 FROM public.budget_categories WHERE user_id = owner_id AND id = opening_category) THEN
    RAISE EXCEPTION 'Choose a category for the negative opening balance';
  END IF;
  INSERT INTO public.budget_accounts (user_id, name, type, currency_code, exchange_rate)
  VALUES (owner_id, trim(account_name), account_type, account_currency, account_exchange_rate) RETURNING id INTO new_account_id;
  IF opening_balance <> 0 THEN
    INSERT INTO public.budget_transactions (user_id, account_id, category_id, date, kind, description, amount, adjustment_direction)
    VALUES (owner_id, new_account_id, CASE WHEN NOT liability AND opening_balance < 0 THEN opening_category ELSE NULL END,
      opening_date, CASE WHEN liability THEN 'adjustment' WHEN opening_balance < 0 THEN 'expense' ELSE 'income' END,
      'Opening balance', abs(opening_balance), CASE WHEN liability THEN CASE WHEN opening_balance < 0 THEN 'decrease' ELSE 'increase' END ELSE NULL END);
  END IF;
  RETURN new_account_id;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.create_budget_account(text, bigint, uuid, date, text, text, numeric) FROM public;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.create_budget_account(text, bigint, uuid, date, text, text, numeric) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.prevent_budget_default_currency_reinterpretation() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF NEW.default_currency <> COALESCE(OLD.default_currency, 'PHP') AND (
    EXISTS (SELECT 1 FROM public.budget_accounts WHERE user_id = NEW.user_id)
    OR EXISTS (SELECT 1 FROM public.budget_transactions WHERE user_id = NEW.user_id)
    OR EXISTS (SELECT 1 FROM public.budget_assignments WHERE user_id = NEW.user_id)
    OR EXISTS (SELECT 1 FROM public.budget_categories WHERE user_id = NEW.user_id AND target_amount IS NOT NULL)
    OR EXISTS (SELECT 1 FROM public.budget_savings_goals WHERE user_id = NEW.user_id)
    OR EXISTS (SELECT 1 FROM public.budget_loan_schedules WHERE user_id = NEW.user_id)
  ) THEN
    RAISE EXCEPTION 'Default currency cannot be changed after currency-denominated budget data exists';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER budget_preferences_currency_immutable
BEFORE INSERT OR UPDATE OF default_currency ON public.budget_preferences
FOR EACH ROW EXECUTE FUNCTION public.prevent_budget_default_currency_reinterpretation();--> statement-breakpoint
CREATE FUNCTION public.prevent_budget_account_currency_change_with_transactions() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF NEW.currency_code <> OLD.currency_code AND EXISTS (
    SELECT 1 FROM public.budget_transactions
    WHERE user_id = OLD.user_id AND (account_id = OLD.id OR destination_account_id = OLD.id)
  ) THEN
    RAISE EXCEPTION 'Account currency cannot be changed after transactions exist';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER budget_accounts_currency_immutable
BEFORE UPDATE OF currency_code ON public.budget_accounts
FOR EACH ROW EXECUTE FUNCTION public.prevent_budget_account_currency_change_with_transactions();
--> statement-breakpoint