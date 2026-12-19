ALTER TABLE "budget_assignments" DROP CONSTRAINT "budget_assignments_amount_check";--> statement-breakpoint
ALTER TABLE "budget_categories" ADD COLUMN "warning_threshold" integer DEFAULT 75 NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_assignments" ADD CONSTRAINT "budget_assignments_amount_check" CHECK ("budget_assignments"."amount" between -9007199254740991 and 9007199254740991);--> statement-breakpoint
ALTER TABLE "budget_categories" ADD CONSTRAINT "budget_categories_warning_threshold_check" CHECK ("budget_categories"."warning_threshold" between 1 and 100);