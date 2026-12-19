ALTER TABLE "budget_accounts" ADD COLUMN "icon" text DEFAULT 'wallet' NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_accounts" ADD COLUMN "color" text DEFAULT 'emerald' NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD COLUMN "icon" text DEFAULT 'tag' NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD COLUMN "color" text DEFAULT 'blue' NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_accounts" ADD CONSTRAINT "budget_accounts_icon_check" CHECK ("budget_accounts"."icon" in ('tag', 'home', 'cart', 'car', 'heart', 'leaf', 'star', 'wallet', 'bank'));--> statement-breakpoint
ALTER TABLE "budget_accounts" ADD CONSTRAINT "budget_accounts_color_check" CHECK ("budget_accounts"."color" in ('blue', 'emerald', 'amber', 'violet', 'rose', 'cyan', 'orange'));--> statement-breakpoint
ALTER TABLE "budget_categories" ADD CONSTRAINT "budget_categories_icon_check" CHECK ("budget_categories"."icon" in ('tag', 'home', 'cart', 'car', 'heart', 'leaf', 'star', 'wallet', 'bank'));--> statement-breakpoint
ALTER TABLE "budget_categories" ADD CONSTRAINT "budget_categories_color_check" CHECK ("budget_categories"."color" in ('blue', 'emerald', 'amber', 'violet', 'rose', 'cyan', 'orange'));