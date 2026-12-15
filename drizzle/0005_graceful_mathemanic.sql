CREATE TABLE "budget_loan_schedules" (
	"user_id" uuid DEFAULT auth.uid() NOT NULL,
	"account_id" uuid NOT NULL,
	"principal" bigint NOT NULL,
	"annual_rate_bps" integer NOT NULL,
	"term_months" integer NOT NULL,
	"first_due_date" date NOT NULL,
	"installments" jsonb NOT NULL,
	CONSTRAINT "budget_loan_schedules_user_id_account_id_pk" PRIMARY KEY("user_id","account_id"),
	CONSTRAINT "budget_loan_schedule_terms_check" CHECK ("budget_loan_schedules"."principal" between 1 and 9007199254740991 and "budget_loan_schedules"."annual_rate_bps" between 0 and 100000 and "budget_loan_schedules"."term_months" between 1 and 600 and jsonb_typeof("budget_loan_schedules"."installments") = 'array' and jsonb_array_length("budget_loan_schedules"."installments") = "budget_loan_schedules"."term_months")
);
--> statement-breakpoint
ALTER TABLE "budget_loan_schedules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "budget_transactions" DROP CONSTRAINT "budget_transactions_kind_check";--> statement-breakpoint
ALTER TABLE "budget_transactions" DROP CONSTRAINT "budget_transactions_kind_details_check";--> statement-breakpoint
ALTER TABLE "budget_accounts" ADD COLUMN "type" text DEFAULT 'other' NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD COLUMN "adjustment_direction" text;--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD COLUMN "budget_effect" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_loan_schedules" ADD CONSTRAINT "budget_loan_schedules_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_loan_schedules" ADD CONSTRAINT "budget_loan_schedule_account_fk" FOREIGN KEY ("user_id","account_id") REFERENCES "public"."budget_accounts"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_accounts" ADD CONSTRAINT "budget_accounts_type_check" CHECK ("budget_accounts"."type" in ('cash', 'checking', 'savings', 'e_wallet', 'credit_card', 'loan', 'other'));--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_adjustment_check" CHECK (("budget_transactions"."kind" = 'adjustment' and "budget_transactions"."adjustment_direction" is not null and "budget_transactions"."adjustment_direction" in ('increase', 'decrease')) or ("budget_transactions"."kind" <> 'adjustment' and "budget_transactions"."adjustment_direction" is null));--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_budget_effect_check" CHECK (("budget_transactions"."kind" = 'transfer' and "budget_transactions"."budget_effect" in ('none', 'loan_disbursement', 'loan_repayment')) or ("budget_transactions"."kind" <> 'transfer' and "budget_transactions"."budget_effect" = 'none'));--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_kind_check" CHECK ("budget_transactions"."kind" in ('income', 'expense', 'transfer', 'adjustment'));--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_kind_details_check" CHECK (("budget_transactions"."kind" = 'expense' and "budget_transactions"."category_id" is not null and "budget_transactions"."destination_account_id" is null)
    or ("budget_transactions"."kind" = 'income' and "budget_transactions"."category_id" is null and "budget_transactions"."destination_account_id" is null)
    or ("budget_transactions"."kind" = 'transfer' and "budget_transactions"."destination_account_id" is not null and "budget_transactions"."account_id" <> "budget_transactions"."destination_account_id" and (("budget_transactions"."budget_effect" = 'loan_repayment' and "budget_transactions"."category_id" is not null) or ("budget_transactions"."budget_effect" in ('none', 'loan_disbursement') and "budget_transactions"."category_id" is null)))
    or ("budget_transactions"."kind" = 'adjustment' and "budget_transactions"."category_id" is null and "budget_transactions"."destination_account_id" is null));--> statement-breakpoint
CREATE POLICY "budget_owner_only" ON "budget_loan_schedules" AS PERMISSIVE FOR ALL TO "authenticated" USING ("budget_loan_schedules"."user_id" = auth.uid() and public.is_budget_owner()) WITH CHECK ("budget_loan_schedules"."user_id" = auth.uid() and public.is_budget_owner());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON public.budget_loan_schedules TO authenticated;--> statement-breakpoint
CREATE FUNCTION public.validate_budget_transfer_effect() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE source_type text; destination_type text;
BEGIN
  IF NEW.budget_effect = 'none' THEN RETURN NEW; END IF;
  SELECT type INTO source_type FROM public.budget_accounts WHERE user_id = NEW.user_id AND id = NEW.account_id;
  SELECT type INTO destination_type FROM public.budget_accounts WHERE user_id = NEW.user_id AND id = NEW.destination_account_id;
  IF NEW.budget_effect = 'loan_disbursement' AND source_type = 'loan'
     AND destination_type IN ('cash', 'checking', 'savings', 'e_wallet', 'other') THEN RETURN NEW; END IF;
  IF NEW.budget_effect = 'loan_repayment' AND destination_type = 'loan'
     AND source_type IN ('cash', 'checking', 'savings', 'e_wallet', 'other') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Choose a loan and a spending account for this transfer';
END;
$$;--> statement-breakpoint
CREATE TRIGGER budget_validate_transfer_effect BEFORE INSERT OR UPDATE OF account_id, destination_account_id, budget_effect
ON public.budget_transactions FOR EACH ROW EXECUTE FUNCTION public.validate_budget_transfer_effect();--> statement-breakpoint
CREATE FUNCTION public.create_budget_account(
  account_name text, opening_balance bigint, opening_category uuid, opening_date date, account_type text
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE owner_id uuid := auth.uid(); new_account_id uuid; liability boolean;
BEGIN
  IF owner_id IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized to create a budget account'; END IF;
  IF account_name IS NULL OR length(trim(account_name)) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Enter an account name of up to 100 characters'; END IF;
  IF account_type IS NULL OR account_type NOT IN ('cash', 'checking', 'savings', 'e_wallet', 'credit_card', 'loan', 'other') THEN RAISE EXCEPTION 'Choose a valid account type'; END IF;
  IF opening_balance IS NULL OR opening_balance NOT BETWEEN -9007199254740991 AND 9007199254740991 OR opening_date IS NULL THEN RAISE EXCEPTION 'Enter a valid opening balance and date'; END IF;
  liability := account_type IN ('credit_card', 'loan');
  IF NOT liability AND opening_balance < 0 AND NOT EXISTS (SELECT 1 FROM public.budget_categories WHERE user_id = owner_id AND id = opening_category) THEN
    RAISE EXCEPTION 'Choose a category for the negative opening balance';
  END IF;
  INSERT INTO public.budget_accounts (user_id, name, type) VALUES (owner_id, trim(account_name), account_type) RETURNING id INTO new_account_id;
  IF opening_balance <> 0 THEN
    INSERT INTO public.budget_transactions (user_id, account_id, category_id, date, kind, description, amount, adjustment_direction)
    VALUES (owner_id, new_account_id, CASE WHEN NOT liability AND opening_balance < 0 THEN opening_category ELSE NULL END,
      opening_date, CASE WHEN liability THEN 'adjustment' WHEN opening_balance < 0 THEN 'expense' ELSE 'income' END,
      'Opening balance', abs(opening_balance), CASE WHEN liability THEN CASE WHEN opening_balance < 0 THEN 'decrease' ELSE 'increase' END ELSE NULL END);
  END IF;
  RETURN new_account_id;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.create_budget_account(text, bigint, uuid, date, text) FROM public;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.create_budget_account(text, bigint, uuid, date, text) TO authenticated;