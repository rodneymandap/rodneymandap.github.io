import { sql } from "drizzle-orm";
import {
  AnyPgColumn, bigint, boolean, check, date, foreignKey, integer, jsonb, numeric, pgPolicy, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { authenticatedRole, authUsers } from "drizzle-orm/supabase";

const userId = () => uuid("user_id").notNull().default(sql`auth.uid()`)
  .references(() => authUsers.id);

const ownerPolicy = (column: AnyPgColumn) => pgPolicy("budget_owner_only", {
  for: "all",
  to: authenticatedRole,
  using: sql`${column} = auth.uid() and public.is_budget_owner()`,
  withCheck: sql`${column} = auth.uid() and public.is_budget_owner()`,
});

const oauthReadOnlyPolicies = () => [
  pgPolicy("oauth_read_only_insert", { as: "restrictive", for: "insert", to: authenticatedRole, withCheck: sql`(auth.jwt() ->> 'client_id') is null` }),
  pgPolicy("oauth_read_only_update", { as: "restrictive", for: "update", to: authenticatedRole, using: sql`(auth.jwt() ->> 'client_id') is null`, withCheck: sql`(auth.jwt() ->> 'client_id') is null` }),
  pgPolicy("oauth_read_only_delete", { as: "restrictive", for: "delete", to: authenticatedRole, using: sql`(auth.jwt() ->> 'client_id') is null` }),
];

export const budgetOwners = pgTable("budget_owners", {
  userId: uuid("user_id").primaryKey().references(() => authUsers.id, { onDelete: "cascade" }),
}).enableRLS();

export const inviteAdmins = pgTable("invite_admins", {
  userId: uuid("user_id").primaryKey().references(() => authUsers.id, { onDelete: "cascade" }),
}).enableRLS();

export const userInvitations = pgTable("user_invitations", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull(),
  role: text("role").notNull().default("member"),
  tokenHash: text("token_hash").notNull(),
  createdBy: uuid("created_by").notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, t => [
  check("user_invitations_role_check", sql`${t.role} in ('member', 'admin')`),
  uniqueIndex("user_invitations_token_hash_key").on(t.tokenHash),
  uniqueIndex("user_invitations_active_email_key").on(sql`lower(${t.email})`)
    .where(sql`accepted_at is null and revoked_at is null`),
]).enableRLS();

export const budgetAccounts = pgTable("budget_accounts", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: userId(),
  name: text("name").notNull(),
  type: text("type").notNull().default("other"),
  currencyCode: text("currency_code").notNull().default("PHP"),
  exchangeRate: numeric("exchange_rate", { precision: 20, scale: 10 }).notNull().default("1"),
  exchangeRateUpdatedAt: timestamp("exchange_rate_updated_at", { withTimezone: true }).notNull().defaultNow(),
  statementBalance: bigint("statement_balance", { mode: "number" }),
  statementMinimumDue: bigint("statement_minimum_due", { mode: "number" }),
  statementDate: date("statement_date"),
  statementDueDate: date("statement_due_date"),
  creditLimit: bigint("credit_limit", { mode: "number" }),
  icon: text("icon").notNull().default("wallet"),
  color: text("color").notNull().default("emerald"),
}, t => [
  unique("budget_accounts_user_id_id_key").on(t.userId, t.id),
  check("budget_accounts_name_check", sql`length(trim(${t.name})) between 1 and 100`),
  check("budget_accounts_type_check", sql`${t.type} in ('cash', 'checking', 'savings', 'e_wallet', 'credit_card', 'loan', 'other')`),
  check("budget_accounts_currency_check", sql`${t.currencyCode} in ('PHP', 'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'SGD', 'CNY', 'INR', 'CHF', 'NZD', 'HKD', 'KRW', 'THB', 'IDR', 'MYR', 'VND', 'TWD', 'AED', 'SAR', 'BHD', 'KWD', 'BRL', 'MXN', 'ZAR', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'TRY', 'ILS')`),
  check("budget_accounts_exchange_rate_check", sql`${t.exchangeRate} > 0 and ${t.exchangeRate} <= 10000000000`),
  check("budget_accounts_statement_check", sql`(${t.statementBalance} is null or ${t.statementBalance} between -9007199254740991 and 9007199254740991) and (${t.statementMinimumDue} is null or ${t.statementMinimumDue} between 0 and 9007199254740991) and (${t.creditLimit} is null or ${t.creditLimit} between 0 and 9007199254740991) and (${t.statementDate} is null or ${t.statementDueDate} is null or ${t.statementDueDate} >= ${t.statementDate})`),
  check("budget_accounts_icon_check", sql`${t.icon} in ('tag', 'home', 'cart', 'car', 'heart', 'leaf', 'star', 'wallet', 'bank')`),
  check("budget_accounts_color_check", sql`${t.color} in ('blue', 'emerald', 'amber', 'violet', 'rose', 'cyan', 'orange')`),
  ownerPolicy(t.userId),
  ...oauthReadOnlyPolicies(),
]).enableRLS();

export const budgetPreferences = pgTable("budget_preferences", {
  userId: uuid("user_id").notNull().default(sql`auth.uid()`).primaryKey().references(() => authUsers.id, { onDelete: "cascade" }),
  defaultCurrency: text("default_currency").notNull().default("PHP"),
  locale: text("locale").notNull().default("en-PH"),
  firstDayOfWeek: integer("first_day_of_week").notNull().default(1),
}, t => [
  check("budget_preferences_currency_check", sql`${t.defaultCurrency} in ('PHP', 'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'SGD', 'CNY', 'INR', 'CHF', 'NZD', 'HKD', 'KRW', 'THB', 'IDR', 'MYR', 'VND', 'TWD', 'AED', 'SAR', 'BHD', 'KWD', 'BRL', 'MXN', 'ZAR', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'TRY', 'ILS')`),
  check("budget_preferences_locale_check", sql`${t.locale} in ('en-PH', 'en-US', 'en-GB', 'de-DE', 'fr-FR', 'ja-JP')`),
  check("budget_preferences_first_day_check", sql`${t.firstDayOfWeek} in (0, 1)`),
  ownerPolicy(t.userId),
  ...oauthReadOnlyPolicies(),
]).enableRLS();

export const budgetCategoryGroups = pgTable("budget_category_groups", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: userId(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  systemKey: text("system_key"),
}, t => [
  unique("budget_category_groups_user_id_id_key").on(t.userId, t.id),
  unique("budget_category_groups_user_id_name_key").on(t.userId, t.name),
  uniqueIndex("budget_category_groups_user_id_system_key_key").on(t.userId, t.systemKey).where(sql`${t.systemKey} is not null`),
  check("budget_category_groups_name_check", sql`length(trim(${t.name})) between 1 and 100`),
  ownerPolicy(t.userId),
  ...oauthReadOnlyPolicies(),
]).enableRLS();

export const budgetCategories = pgTable("budget_categories", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: userId(),
  name: text("name").notNull(),
  icon: text("icon").notNull().default("tag"),
  color: text("color").notNull().default("blue"),
  groupId: uuid("group_id").notNull(),
  description: text("description").notNull().default(""),
  notes: text("notes").notNull().default(""),
  targetAmount: bigint("target_amount", { mode: "number" }),
  targetPeriod: text("target_period"),
  warningThreshold: integer("warning_threshold").notNull().default(75),
  sortOrder: integer("sort_order").notNull().default(0),
  creditCardAccountId: uuid("credit_card_account_id"),
}, t => [
  unique("budget_categories_user_id_name_key").on(t.userId, t.name),
  unique("budget_categories_user_id_id_key").on(t.userId, t.id),
  uniqueIndex("budget_categories_user_id_credit_card_account_id_key").on(t.userId, t.creditCardAccountId).where(sql`${t.creditCardAccountId} is not null`),
  foreignKey({ name: "budget_category_group_fk", columns: [t.userId, t.groupId], foreignColumns: [budgetCategoryGroups.userId, budgetCategoryGroups.id] }),
  foreignKey({ name: "budget_category_credit_card_account_fk", columns: [t.userId, t.creditCardAccountId], foreignColumns: [budgetAccounts.userId, budgetAccounts.id] }).onDelete("restrict"),
  check("budget_categories_name_check", sql`length(trim(${t.name})) between 1 and 100`),
  check("budget_categories_icon_check", sql`${t.icon} in ('tag', 'home', 'cart', 'car', 'heart', 'leaf', 'star', 'wallet', 'bank')`),
  check("budget_categories_color_check", sql`${t.color} in ('blue', 'emerald', 'amber', 'violet', 'rose', 'cyan', 'orange')`),
  check("budget_categories_target_check", sql`(${t.targetAmount} is null and ${t.targetPeriod} is null) or (${t.targetAmount} is not null and ${t.targetPeriod} is not null and ${t.targetAmount} between 0 and 9007199254740991 and ${t.targetPeriod} in ('weekly', 'monthly', 'one-time'))`),
  check("budget_categories_warning_threshold_check", sql`${t.warningThreshold} between 1 and 100`),
  ownerPolicy(t.userId),
  ...oauthReadOnlyPolicies(),
]).enableRLS();

export const budgetTransactions = pgTable("budget_transactions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: userId(),
  accountId: uuid("account_id").notNull(),
  destinationAccountId: uuid("destination_account_id"),
  categoryId: uuid("category_id"),
  date: date("date").notNull(),
  description: text("description").notNull(),
  payee: text("payee"),
  amount: bigint("amount", { mode: "number" }).notNull(),
  kind: text("kind").notNull(),
  adjustmentDirection: text("adjustment_direction"),
  budgetEffect: text("budget_effect").notNull().default("none"),
  baseAmount: bigint("base_amount", { mode: "number" }).notNull(),
  exchangeRateSnapshot: numeric("exchange_rate_snapshot", { precision: 20, scale: 10 }).notNull(),
  exchangeRateDate: timestamp("exchange_rate_date", { withTimezone: true }).notNull(),
  conversionSource: text("conversion_source").notNull().default("recorded"),
  destinationAmount: bigint("destination_amount", { mode: "number" }),
  destinationBaseAmount: bigint("destination_base_amount", { mode: "number" }),
  destinationExchangeRateSnapshot: numeric("destination_exchange_rate_snapshot", { precision: 20, scale: 10 }),
  destinationExchangeRateDate: timestamp("destination_exchange_rate_date", { withTimezone: true }),
  recurringSeriesId: uuid("recurring_series_id"),
  recurringScheduledDate: date("recurring_scheduled_date"),
  protectedReason: text("protected_reason"),
  creditCardReserveEligible: boolean("credit_card_reserve_eligible").notNull().default(false),
}, t => [
  foreignKey({ name: "budget_tx_account_fk", columns: [t.userId, t.accountId], foreignColumns: [budgetAccounts.userId, budgetAccounts.id] }),
  foreignKey({ name: "budget_tx_destination_fk", columns: [t.userId, t.destinationAccountId], foreignColumns: [budgetAccounts.userId, budgetAccounts.id] }),
  foreignKey({ name: "budget_tx_category_fk", columns: [t.userId, t.categoryId], foreignColumns: [budgetCategories.userId, budgetCategories.id] }),
  check("budget_transactions_description_check", sql`length(trim(${t.description})) <= 200`),
  check("budget_transactions_payee_check", sql`${t.payee} is null or length(trim(${t.payee})) between 1 and 200`),
  check("budget_transactions_amount_check", sql`${t.amount} > 0`),
  check("budget_transactions_base_amount_check", sql`${t.baseAmount} between 0 and 9007199254740991`),
  check("budget_transactions_exchange_rate_check", sql`${t.exchangeRateSnapshot} > 0 and ${t.exchangeRateSnapshot} <= 10000000000`),
  check("budget_transactions_conversion_source_check", sql`${t.conversionSource} in ('recorded', 'legacy_estimate')`),
  check("budget_transactions_destination_amount_check", sql`(${t.kind} = 'transfer' and ${t.destinationAmount} is not null and ((${t.conversionSource} = 'legacy_estimate' and ${t.destinationAmount} between 0 and 9007199254740991) or (${t.conversionSource} = 'recorded' and ${t.destinationAmount} between 1 and 9007199254740991))) or (${t.kind} <> 'transfer' and ${t.destinationAmount} is null)`),
  check("budget_transactions_destination_snapshot_check", sql`(${t.kind} = 'transfer' and ${t.destinationBaseAmount} is not null and ${t.destinationBaseAmount} between 0 and 9007199254740991 and ${t.destinationExchangeRateSnapshot} is not null and ${t.destinationExchangeRateSnapshot} > 0 and ${t.destinationExchangeRateSnapshot} <= 10000000000 and ${t.destinationExchangeRateDate} is not null) or (${t.kind} <> 'transfer' and ${t.destinationBaseAmount} is null and ${t.destinationExchangeRateSnapshot} is null and ${t.destinationExchangeRateDate} is null)`),
  check("budget_transactions_kind_check", sql`${t.kind} in ('income', 'expense', 'transfer', 'adjustment')`),
  check("budget_transactions_kind_details_check", sql`(${t.kind} = 'expense' and ${t.categoryId} is not null and ${t.destinationAccountId} is null)
    or (${t.kind} = 'income' and ${t.categoryId} is null and ${t.destinationAccountId} is null)
    or (${t.kind} = 'transfer' and ${t.destinationAccountId} is not null and ${t.accountId} <> ${t.destinationAccountId} and ((${t.budgetEffect} = 'loan_repayment' and ${t.categoryId} is not null) or (${t.budgetEffect} in ('none', 'loan_disbursement', 'credit_card_payment') and ${t.categoryId} is null)))
    or (${t.kind} = 'adjustment' and ${t.categoryId} is null and ${t.destinationAccountId} is null)`),
  check("budget_transactions_adjustment_check", sql`(${t.kind} = 'adjustment' and ${t.adjustmentDirection} is not null and ${t.adjustmentDirection} in ('increase', 'decrease')) or (${t.kind} <> 'adjustment' and ${t.adjustmentDirection} is null)`),
  check("budget_transactions_budget_effect_check", sql`(${t.kind} = 'transfer' and ${t.budgetEffect} in ('none', 'loan_disbursement', 'loan_repayment', 'credit_card_payment')) or (${t.kind} <> 'transfer' and ${t.budgetEffect} = 'none')`),
  check("budget_transactions_recurring_link_check", sql`(${t.recurringSeriesId} is null and ${t.recurringScheduledDate} is null) or (${t.recurringSeriesId} is not null and ${t.recurringScheduledDate} is not null)`),
  check("budget_transactions_protected_reason_check", sql`${t.protectedReason} is null or ${t.protectedReason} in ('opening_balance', 'reconciliation')`),
  ownerPolicy(t.userId),
  ...oauthReadOnlyPolicies(),
]).enableRLS();

export const budgetRecurringSeries = pgTable("budget_recurring_series", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: userId(),
  accountId: uuid("account_id").notNull(),
  categoryId: uuid("category_id"),
  kind: text("kind").notNull(),
  description: text("description").notNull(),
  payee: text("payee").notNull(),
  amount: bigint("amount", { mode: "number" }).notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date"),
  frequency: text("frequency").notNull(),
  active: integer("active").notNull().default(1),
}, t => [
  unique("budget_recurring_series_user_id_id_key").on(t.userId, t.id),
  foreignKey({ name: "budget_recurring_account_fk", columns: [t.userId, t.accountId], foreignColumns: [budgetAccounts.userId, budgetAccounts.id] }),
  foreignKey({ name: "budget_recurring_category_fk", columns: [t.userId, t.categoryId], foreignColumns: [budgetCategories.userId, budgetCategories.id] }),
  check("budget_recurring_details_check", sql`(${t.kind} = 'expense' and ${t.categoryId} is not null) or (${t.kind} = 'income' and ${t.categoryId} is null)`),
  check("budget_recurring_values_check", sql`${t.amount} between 1 and 9007199254740991 and length(trim(${t.description})) <= 200 and length(trim(${t.payee})) between 1 and 200 and ${t.frequency} in ('weekly', 'monthly', 'yearly') and (${t.endDate} is null or ${t.endDate} >= ${t.startDate}) and ${t.active} in (0, 1)`),
  ownerPolicy(t.userId),
  ...oauthReadOnlyPolicies(),
]).enableRLS();

export const budgetRecurringOccurrences = pgTable("budget_recurring_occurrences", {
  userId: userId(),
  seriesId: uuid("series_id").notNull(),
  scheduledDate: date("scheduled_date").notNull(),
  status: text("status").notNull(),
  amount: bigint("amount", { mode: "number" }),
  description: text("description"),
}, t => [
  primaryKey({ columns: [t.userId, t.seriesId, t.scheduledDate] }),
  foreignKey({ name: "budget_occurrence_series_fk", columns: [t.userId, t.seriesId], foreignColumns: [budgetRecurringSeries.userId, budgetRecurringSeries.id] }).onDelete("cascade"),
  check("budget_occurrence_values_check", sql`${t.status} in ('pending', 'skipped', 'confirmed') and (${t.amount} is null or ${t.amount} between 1 and 9007199254740991) and (${t.description} is null or length(trim(${t.description})) <= 200)`),
  ownerPolicy(t.userId),
  ...oauthReadOnlyPolicies(),
]).enableRLS();

export const budgetLoanSchedules = pgTable("budget_loan_schedules", {
  userId: userId(),
  accountId: uuid("account_id").notNull(),
  principal: bigint("principal", { mode: "number" }).notNull(),
  annualRateBps: integer("annual_rate_bps").notNull(),
  termMonths: integer("term_months").notNull(),
  firstDueDate: date("first_due_date").notNull(),
  installments: jsonb("installments").notNull(),
}, t => [
  primaryKey({ columns: [t.userId, t.accountId] }),
  foreignKey({ name: "budget_loan_schedule_account_fk", columns: [t.userId, t.accountId], foreignColumns: [budgetAccounts.userId, budgetAccounts.id] }).onDelete("cascade"),
  check("budget_loan_schedule_terms_check", sql`${t.principal} between 1 and 9007199254740991 and ${t.annualRateBps} between 0 and 100000 and ${t.termMonths} between 1 and 600 and jsonb_typeof(${t.installments}) = 'array' and jsonb_array_length(${t.installments}) = ${t.termMonths}`),
  ownerPolicy(t.userId),
  ...oauthReadOnlyPolicies(),
]).enableRLS();

export const budgetAssignments = pgTable("budget_assignments", {
  userId: userId(),
  categoryId: uuid("category_id").notNull(),
  month: date("month").notNull(),
  amount: bigint("amount", { mode: "number" }).notNull(),
}, t => [
  primaryKey({ columns: [t.userId, t.categoryId, t.month] }),
  foreignKey({ name: "budget_assignment_category_fk", columns: [t.userId, t.categoryId], foreignColumns: [budgetCategories.userId, budgetCategories.id] }),
  check("budget_assignments_month_check", sql`extract(day from ${t.month}) = 1`),
  check("budget_assignments_amount_check", sql`${t.amount} between -9007199254740991 and 9007199254740991`),
  ownerPolicy(t.userId),
  ...oauthReadOnlyPolicies(),
]).enableRLS();

export const budgetSavingsGoals = pgTable("budget_savings_goals", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: userId(),
  name: text("name").notNull(),
  targetAmount: bigint("target_amount", { mode: "number" }).notNull(),
  deadline: date("deadline").notNull(),
  categoryId: uuid("category_id"),
  accountId: uuid("account_id"),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  unique("budget_savings_goals_user_id_id_key").on(t.userId, t.id),
  foreignKey({ name: "budget_savings_goal_category_fk", columns: [t.userId, t.categoryId], foreignColumns: [budgetCategories.userId, budgetCategories.id] }).onDelete("cascade"),
  foreignKey({ name: "budget_savings_goal_account_fk", columns: [t.userId, t.accountId], foreignColumns: [budgetAccounts.userId, budgetAccounts.id] }).onDelete("cascade"),
  check("budget_savings_goals_name_check", sql`length(trim(${t.name})) between 1 and 100`),
  check("budget_savings_goals_target_check", sql`${t.targetAmount} between 1 and 9007199254740991`),
  check("budget_savings_goals_source_check", sql`(${t.categoryId} is not null and ${t.accountId} is null) or (${t.categoryId} is null and ${t.accountId} is not null)`),
  ownerPolicy(t.userId),
  ...oauthReadOnlyPolicies(),
]).enableRLS();

export const budgetMcpWriteGrants = pgTable("budget_mcp_write_grants", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: userId(),
  clientId: text("client_id").notNull(),
  operation: text("operation").notNull(),
  resourceType: text("resource_type").notNull(),
  resourceId: uuid("resource_id"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  check("budget_mcp_write_grants_operation_check", sql`${t.operation} in ('create_transaction')`),
  check("budget_mcp_write_grants_resource_check", sql`${t.resourceType} in ('budget','account') and (${t.resourceType} = 'budget' or ${t.resourceId} is not null)`),
  ownerPolicy(t.userId),
]).enableRLS();

export const budgetMcpConfirmationTokens = pgTable("budget_mcp_confirmation_tokens", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: userId(),
  clientId: text("client_id").notNull(),
  operation: text("operation").notNull(),
  resourceId: uuid("resource_id").notNull(),
  payload: jsonb("payload").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  check("budget_mcp_confirmation_operation_check", sql`${t.operation} in ('create_transaction')`),
  ownerPolicy(t.userId),
]).enableRLS();

export const budgetMcpIdempotency = pgTable("budget_mcp_idempotency", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: userId(),
  clientId: text("client_id").notNull(),
  operation: text("operation").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  requestPayload: jsonb("request_payload").notNull(),
  status: text("status").notNull(),
  result: jsonb("result").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, t => [
  check("budget_mcp_idempotency_status_check", sql`${t.status} in ('processing','completed','failed')`),
  unique("budget_mcp_idempotency_scope_key").on(t.userId, t.clientId, t.operation, t.idempotencyKey),
  ownerPolicy(t.userId),
]).enableRLS();

export const budgetImportBatches = pgTable("budget_import_batches", {
  userId: uuid("user_id").notNull().default(sql`auth.uid()`).references(() => authUsers.id, { onDelete: "cascade" }),
  idempotencyKey: text("idempotency_key").notNull(),
  source: text("source").notNull(),
  payloadHash: text("payload_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.userId, t.idempotencyKey] }),
  check("budget_import_batches_key_check", sql`length(${t.idempotencyKey}) between 1 and 128`),
  check("budget_import_batches_source_check", sql`${t.source} in ('native', 'csv', 'ynab')`),
  check("budget_import_batches_hash_check", sql`${t.payloadHash} ~ '^[0-9a-f]{32}$'`),
]).enableRLS();

export const budgetMcpAuditLog = pgTable("budget_mcp_audit_log", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: userId(),
  clientId: text("client_id").notNull(),
  operation: text("operation").notNull(),
  resourceType: text("resource_type").notNull(),
  resourceId: text("resource_id"),
  result: text("result").notNull(),
  before: jsonb("before"),
  after: jsonb("after"),
  errorCode: text("error_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  check("budget_mcp_audit_result_check", sql`${t.result} in ('success','denied','failed','conflict')`),
  ownerPolicy(t.userId),
]).enableRLS();
