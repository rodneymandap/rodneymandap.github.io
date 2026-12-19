CREATE TABLE "budget_savings_goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid DEFAULT auth.uid() NOT NULL,
	"name" text NOT NULL,
	"target_amount" bigint NOT NULL,
	"deadline" date NOT NULL,
	"category_id" uuid,
	"account_id" uuid,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budget_savings_goals_user_id_id_key" UNIQUE("user_id","id"),
	CONSTRAINT "budget_savings_goals_name_check" CHECK (length(trim("budget_savings_goals"."name")) between 1 and 100),
	CONSTRAINT "budget_savings_goals_target_check" CHECK ("budget_savings_goals"."target_amount" between 1 and 9007199254740991),
	CONSTRAINT "budget_savings_goals_source_check" CHECK (("budget_savings_goals"."category_id" is not null and "budget_savings_goals"."account_id" is null) or ("budget_savings_goals"."category_id" is null and "budget_savings_goals"."account_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "budget_savings_goals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "budget_savings_goals" ADD CONSTRAINT "budget_savings_goals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_savings_goals" ADD CONSTRAINT "budget_savings_goal_category_fk" FOREIGN KEY ("user_id","category_id") REFERENCES "public"."budget_categories"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_savings_goals" ADD CONSTRAINT "budget_savings_goal_account_fk" FOREIGN KEY ("user_id","account_id") REFERENCES "public"."budget_accounts"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "budget_owner_only" ON "budget_savings_goals" AS PERMISSIVE FOR ALL TO "authenticated" USING ("budget_savings_goals"."user_id" = auth.uid() and public.is_budget_owner()) WITH CHECK ("budget_savings_goals"."user_id" = auth.uid() and public.is_budget_owner());