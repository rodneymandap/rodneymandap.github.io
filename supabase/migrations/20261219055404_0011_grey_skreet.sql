CREATE TABLE "budget_recurring_occurrences" (
	"user_id" uuid DEFAULT auth.uid() NOT NULL,
	"series_id" uuid NOT NULL,
	"scheduled_date" date NOT NULL,
	"status" text NOT NULL,
	"amount" bigint,
	"description" text,
	CONSTRAINT "budget_recurring_occurrences_user_id_series_id_scheduled_date_pk" PRIMARY KEY("user_id","series_id","scheduled_date"),
	CONSTRAINT "budget_occurrence_values_check" CHECK ("budget_recurring_occurrences"."status" in ('pending', 'skipped', 'confirmed') and ("budget_recurring_occurrences"."amount" is null or "budget_recurring_occurrences"."amount" between 1 and 9007199254740991) and ("budget_recurring_occurrences"."description" is null or length(trim("budget_recurring_occurrences"."description")) <= 200))
);
--> statement-breakpoint
ALTER TABLE "budget_recurring_occurrences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "budget_recurring_series" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid DEFAULT auth.uid() NOT NULL,
	"account_id" uuid NOT NULL,
	"category_id" uuid,
	"kind" text NOT NULL,
	"description" text NOT NULL,
	"payee" text NOT NULL,
	"amount" bigint NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"frequency" text NOT NULL,
	"active" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "budget_recurring_series_user_id_id_key" UNIQUE("user_id","id"),
	CONSTRAINT "budget_recurring_details_check" CHECK (("budget_recurring_series"."kind" = 'expense' and "budget_recurring_series"."category_id" is not null) or ("budget_recurring_series"."kind" = 'income' and "budget_recurring_series"."category_id" is null)),
	CONSTRAINT "budget_recurring_values_check" CHECK ("budget_recurring_series"."amount" between 1 and 9007199254740991 and length(trim("budget_recurring_series"."description")) <= 200 and length(trim("budget_recurring_series"."payee")) between 1 and 200 and "budget_recurring_series"."frequency" in ('weekly', 'monthly', 'yearly') and ("budget_recurring_series"."end_date" is null or "budget_recurring_series"."end_date" >= "budget_recurring_series"."start_date") and "budget_recurring_series"."active" in (0, 1))
);
--> statement-breakpoint
ALTER TABLE "budget_recurring_series" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "budget_recurring_occurrences" ADD CONSTRAINT "budget_recurring_occurrences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_recurring_occurrences" ADD CONSTRAINT "budget_occurrence_series_fk" FOREIGN KEY ("user_id","series_id") REFERENCES "public"."budget_recurring_series"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_recurring_series" ADD CONSTRAINT "budget_recurring_series_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_recurring_series" ADD CONSTRAINT "budget_recurring_account_fk" FOREIGN KEY ("user_id","account_id") REFERENCES "public"."budget_accounts"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_recurring_series" ADD CONSTRAINT "budget_recurring_category_fk" FOREIGN KEY ("user_id","category_id") REFERENCES "public"."budget_categories"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "budget_owner_only" ON "budget_recurring_occurrences" AS PERMISSIVE FOR ALL TO "authenticated" USING ("budget_recurring_occurrences"."user_id" = auth.uid() and public.is_budget_owner()) WITH CHECK ("budget_recurring_occurrences"."user_id" = auth.uid() and public.is_budget_owner());--> statement-breakpoint
CREATE POLICY "budget_owner_only" ON "budget_recurring_series" AS PERMISSIVE FOR ALL TO "authenticated" USING ("budget_recurring_series"."user_id" = auth.uid() and public.is_budget_owner()) WITH CHECK ("budget_recurring_series"."user_id" = auth.uid() and public.is_budget_owner());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON public.budget_recurring_series, public.budget_recurring_occurrences TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.create_recurring_transaction(
  account_id uuid, category_id uuid, kind text, description text, payee text, amount bigint,
  start_date date, end_date date, frequency text
) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  INSERT INTO public.budget_recurring_series (account_id, category_id, kind, description, payee, amount, start_date, end_date, frequency)
  VALUES (account_id, category_id, kind, description, payee, amount, start_date, end_date, frequency);
  INSERT INTO public.budget_transactions (account_id, category_id, kind, description, payee, amount, date)
  VALUES (account_id, category_id, kind, description, payee, amount, start_date);
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.create_recurring_transaction(uuid, uuid, text, text, text, bigint, date, date, text) FROM public;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.create_recurring_transaction(uuid, uuid, text, text, text, bigint, date, date, text) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.resolve_recurring_occurrence(rule_id uuid, occurrence_date date, action text, edited_amount bigint DEFAULT NULL, edited_description text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  rule public.budget_recurring_series%ROWTYPE;
  occurrence public.budget_recurring_occurrences%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT * INTO rule FROM public.budget_recurring_series WHERE user_id = auth.uid() AND id = rule_id FOR UPDATE;
  IF NOT FOUND OR rule.active <> 1 OR occurrence_date <= rule.start_date OR (rule.end_date IS NOT NULL AND occurrence_date > rule.end_date) THEN
    RAISE EXCEPTION 'This occurrence is no longer available';
  END IF;
  SELECT * INTO occurrence FROM public.budget_recurring_occurrences
    WHERE user_id = auth.uid() AND series_id = rule_id AND scheduled_date = occurrence_date;
  IF FOUND AND occurrence.status <> 'pending' THEN RAISE EXCEPTION 'This occurrence has already been resolved'; END IF;
  IF action = 'edit' THEN
    INSERT INTO public.budget_recurring_occurrences (series_id, scheduled_date, status, amount, description)
      VALUES (rule_id, occurrence_date, 'pending', edited_amount, edited_description)
      ON CONFLICT (user_id, series_id, scheduled_date) DO UPDATE SET amount = EXCLUDED.amount, description = EXCLUDED.description;
  ELSIF action IN ('confirm', 'skip') THEN
    INSERT INTO public.budget_recurring_occurrences (series_id, scheduled_date, status)
      VALUES (rule_id, occurrence_date, CASE WHEN action = 'confirm' THEN 'confirmed' ELSE 'skipped' END)
      ON CONFLICT (user_id, series_id, scheduled_date) DO UPDATE SET status = EXCLUDED.status;
    IF action = 'confirm' THEN
      INSERT INTO public.budget_transactions (account_id, category_id, kind, description, payee, amount, date)
      VALUES (rule.account_id, rule.category_id, rule.kind, COALESCE(occurrence.description, rule.description), rule.payee, COALESCE(occurrence.amount, rule.amount), occurrence_date);
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid occurrence action';
  END IF;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.resolve_recurring_occurrence(uuid, date, text, bigint, text) FROM public;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.resolve_recurring_occurrence(uuid, date, text, bigint, text) TO authenticated;