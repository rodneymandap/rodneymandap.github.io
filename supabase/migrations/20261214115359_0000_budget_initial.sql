CREATE TABLE "budget_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid DEFAULT auth.uid() NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "budget_accounts_user_id_id_key" UNIQUE("user_id","id"),
	CONSTRAINT "budget_accounts_name_check" CHECK (length(trim("budget_accounts"."name")) between 1 and 100)
);
--> statement-breakpoint
ALTER TABLE "budget_accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "budget_assignments" (
	"user_id" uuid DEFAULT auth.uid() NOT NULL,
	"category_id" uuid NOT NULL,
	"month" date NOT NULL,
	"amount" bigint NOT NULL,
	CONSTRAINT "budget_assignments_user_id_category_id_month_pk" PRIMARY KEY("user_id","category_id","month"),
	CONSTRAINT "budget_assignments_month_check" CHECK (extract(day from "budget_assignments"."month") = 1),
	CONSTRAINT "budget_assignments_amount_check" CHECK ("budget_assignments"."amount" >= 0)
);
--> statement-breakpoint
ALTER TABLE "budget_assignments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "budget_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid DEFAULT auth.uid() NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "budget_categories_user_id_name_key" UNIQUE("user_id","name"),
	CONSTRAINT "budget_categories_user_id_id_key" UNIQUE("user_id","id"),
	CONSTRAINT "budget_categories_name_check" CHECK (length(trim("budget_categories"."name")) between 1 and 100)
);
--> statement-breakpoint
ALTER TABLE "budget_categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "budget_owners" (
	"user_id" uuid PRIMARY KEY NOT NULL
);
--> statement-breakpoint
ALTER TABLE "budget_owners" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "budget_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid DEFAULT auth.uid() NOT NULL,
	"account_id" uuid NOT NULL,
	"destination_account_id" uuid,
	"category_id" uuid,
	"date" date NOT NULL,
	"description" text NOT NULL,
	"amount" bigint NOT NULL,
	"kind" text NOT NULL,
	CONSTRAINT "budget_transactions_description_check" CHECK (length(trim("budget_transactions"."description")) between 1 and 200),
	CONSTRAINT "budget_transactions_amount_check" CHECK ("budget_transactions"."amount" > 0),
	CONSTRAINT "budget_transactions_kind_check" CHECK ("budget_transactions"."kind" in ('income', 'expense', 'transfer')),
	CONSTRAINT "budget_transactions_kind_details_check" CHECK (("budget_transactions"."kind" = 'expense' and "budget_transactions"."category_id" is not null and "budget_transactions"."destination_account_id" is null)
    or ("budget_transactions"."kind" = 'income' and "budget_transactions"."category_id" is null and "budget_transactions"."destination_account_id" is null)
    or ("budget_transactions"."kind" = 'transfer' and "budget_transactions"."category_id" is null and "budget_transactions"."destination_account_id" is not null and "budget_transactions"."account_id" <> "budget_transactions"."destination_account_id"))
);
--> statement-breakpoint
ALTER TABLE "budget_transactions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "budget_accounts" ADD CONSTRAINT "budget_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_assignments" ADD CONSTRAINT "budget_assignments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_assignments" ADD CONSTRAINT "budget_assignment_category_fk" FOREIGN KEY ("user_id","category_id") REFERENCES "public"."budget_categories"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD CONSTRAINT "budget_categories_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_owners" ADD CONSTRAINT "budget_owners_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_tx_account_fk" FOREIGN KEY ("user_id","account_id") REFERENCES "public"."budget_accounts"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_tx_destination_fk" FOREIGN KEY ("user_id","destination_account_id") REFERENCES "public"."budget_accounts"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_tx_category_fk" FOREIGN KEY ("user_id","category_id") REFERENCES "public"."budget_categories"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE FUNCTION public.is_budget_owner() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.budget_owners WHERE user_id = auth.uid()) $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.is_budget_owner() FROM public;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.is_budget_owner() TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON public.budget_accounts, public.budget_assignments, public.budget_categories, public.budget_transactions TO authenticated;--> statement-breakpoint
CREATE POLICY "budget_owner_only" ON "budget_accounts" AS PERMISSIVE FOR ALL TO "authenticated" USING ("budget_accounts"."user_id" = auth.uid() and public.is_budget_owner()) WITH CHECK ("budget_accounts"."user_id" = auth.uid() and public.is_budget_owner());--> statement-breakpoint
CREATE POLICY "budget_owner_only" ON "budget_assignments" AS PERMISSIVE FOR ALL TO "authenticated" USING ("budget_assignments"."user_id" = auth.uid() and public.is_budget_owner()) WITH CHECK ("budget_assignments"."user_id" = auth.uid() and public.is_budget_owner());--> statement-breakpoint
CREATE POLICY "budget_owner_only" ON "budget_categories" AS PERMISSIVE FOR ALL TO "authenticated" USING ("budget_categories"."user_id" = auth.uid() and public.is_budget_owner()) WITH CHECK ("budget_categories"."user_id" = auth.uid() and public.is_budget_owner());--> statement-breakpoint
CREATE POLICY "budget_owner_only" ON "budget_transactions" AS PERMISSIVE FOR ALL TO "authenticated" USING ("budget_transactions"."user_id" = auth.uid() and public.is_budget_owner()) WITH CHECK ("budget_transactions"."user_id" = auth.uid() and public.is_budget_owner());