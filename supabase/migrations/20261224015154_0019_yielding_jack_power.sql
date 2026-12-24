CREATE TABLE "budget_mcp_audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid DEFAULT auth.uid() NOT NULL,
	"client_id" text NOT NULL,
	"operation" text NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" text,
	"result" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budget_mcp_audit_result_check" CHECK ("budget_mcp_audit_log"."result" in ('success','denied','failed','conflict'))
);
--> statement-breakpoint
ALTER TABLE "budget_mcp_audit_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "budget_mcp_confirmation_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid DEFAULT auth.uid() NOT NULL,
	"client_id" text NOT NULL,
	"operation" text NOT NULL,
	"resource_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budget_mcp_confirmation_operation_check" CHECK ("budget_mcp_confirmation_tokens"."operation" in ('create_transaction'))
);
--> statement-breakpoint
ALTER TABLE "budget_mcp_confirmation_tokens" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "budget_mcp_idempotency" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid DEFAULT auth.uid() NOT NULL,
	"client_id" text NOT NULL,
	"operation" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"request_payload" jsonb NOT NULL,
	"status" text NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "budget_mcp_idempotency_scope_key" UNIQUE("user_id","client_id","operation","idempotency_key"),
	CONSTRAINT "budget_mcp_idempotency_status_check" CHECK ("budget_mcp_idempotency"."status" in ('processing','completed','failed'))
);
--> statement-breakpoint
ALTER TABLE "budget_mcp_idempotency" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "budget_mcp_write_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid DEFAULT auth.uid() NOT NULL,
	"client_id" text NOT NULL,
	"operation" text NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" uuid,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budget_mcp_write_grants_operation_check" CHECK ("budget_mcp_write_grants"."operation" in ('create_transaction')),
	CONSTRAINT "budget_mcp_write_grants_resource_check" CHECK ("budget_mcp_write_grants"."resource_type" in ('budget','account') and ("budget_mcp_write_grants"."resource_type" = 'budget' or "budget_mcp_write_grants"."resource_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "budget_mcp_write_grants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "budget_mcp_audit_log" ADD CONSTRAINT "budget_mcp_audit_log_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_mcp_confirmation_tokens" ADD CONSTRAINT "budget_mcp_confirmation_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_mcp_idempotency" ADD CONSTRAINT "budget_mcp_idempotency_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_mcp_write_grants" ADD CONSTRAINT "budget_mcp_write_grants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "budget_owner_only" ON "budget_mcp_audit_log" AS PERMISSIVE FOR ALL TO "authenticated" USING ("budget_mcp_audit_log"."user_id" = auth.uid() and public.is_budget_owner()) WITH CHECK ("budget_mcp_audit_log"."user_id" = auth.uid() and public.is_budget_owner());--> statement-breakpoint
CREATE POLICY "budget_owner_only" ON "budget_mcp_confirmation_tokens" AS PERMISSIVE FOR ALL TO "authenticated" USING ("budget_mcp_confirmation_tokens"."user_id" = auth.uid() and public.is_budget_owner()) WITH CHECK ("budget_mcp_confirmation_tokens"."user_id" = auth.uid() and public.is_budget_owner());--> statement-breakpoint
CREATE POLICY "budget_owner_only" ON "budget_mcp_idempotency" AS PERMISSIVE FOR ALL TO "authenticated" USING ("budget_mcp_idempotency"."user_id" = auth.uid() and public.is_budget_owner()) WITH CHECK ("budget_mcp_idempotency"."user_id" = auth.uid() and public.is_budget_owner());--> statement-breakpoint
CREATE POLICY "budget_owner_only" ON "budget_mcp_write_grants" AS PERMISSIVE FOR ALL TO "authenticated" USING ("budget_mcp_write_grants"."user_id" = auth.uid() and public.is_budget_owner()) WITH CHECK ("budget_mcp_write_grants"."user_id" = auth.uid() and public.is_budget_owner());