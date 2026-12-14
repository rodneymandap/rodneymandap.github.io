CREATE TABLE "budget_category_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid DEFAULT auth.uid() NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "budget_category_groups_user_id_id_key" UNIQUE("user_id","id"),
	CONSTRAINT "budget_category_groups_user_id_name_key" UNIQUE("user_id","name"),
	CONSTRAINT "budget_category_groups_name_check" CHECK (length(trim("budget_category_groups"."name")) between 1 and 100)
);
--> statement-breakpoint
ALTER TABLE "budget_category_groups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD COLUMN "group_id" uuid;--> statement-breakpoint
INSERT INTO "budget_category_groups" ("user_id", "name")
SELECT DISTINCT "user_id", 'General' FROM "budget_categories";--> statement-breakpoint
UPDATE "budget_categories" AS c SET "group_id" = g."id"
FROM "budget_category_groups" AS g WHERE g."user_id" = c."user_id" AND g."name" = 'General';--> statement-breakpoint
ALTER TABLE "budget_categories" ALTER COLUMN "group_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD COLUMN "description" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD COLUMN "notes" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD COLUMN "target_amount" bigint;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD COLUMN "target_period" text;--> statement-breakpoint
ALTER TABLE "budget_category_groups" ADD CONSTRAINT "budget_category_groups_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD CONSTRAINT "budget_category_group_fk" FOREIGN KEY ("user_id","group_id") REFERENCES "public"."budget_category_groups"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD CONSTRAINT "budget_categories_target_check" CHECK (("budget_categories"."target_amount" is null and "budget_categories"."target_period" is null) or ("budget_categories"."target_amount" is not null and "budget_categories"."target_period" is not null and "budget_categories"."target_amount" between 0 and 9007199254740991 and "budget_categories"."target_period" in ('weekly', 'monthly', 'one-time')));--> statement-breakpoint
CREATE POLICY "budget_owner_only" ON "budget_category_groups" AS PERMISSIVE FOR ALL TO "authenticated" USING ("budget_category_groups"."user_id" = auth.uid() and public.is_budget_owner()) WITH CHECK ("budget_category_groups"."user_id" = auth.uid() and public.is_budget_owner());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON public.budget_category_groups TO authenticated;--> statement-breakpoint
CREATE FUNCTION public.budget_category_default_group() RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF NEW.group_id IS NULL THEN
    INSERT INTO public.budget_category_groups (user_id, name) VALUES (NEW.user_id, 'General')
      ON CONFLICT (user_id, name) DO NOTHING;
    SELECT id INTO NEW.group_id FROM public.budget_category_groups
      WHERE user_id = NEW.user_id AND name = 'General';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER budget_category_default_group BEFORE INSERT ON public.budget_categories
FOR EACH ROW EXECUTE FUNCTION public.budget_category_default_group();