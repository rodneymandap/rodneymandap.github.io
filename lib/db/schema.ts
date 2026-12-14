import { sql } from "drizzle-orm";
import {
  AnyPgColumn, bigint, check, date, foreignKey, pgPolicy, pgTable, primaryKey, text, unique, uuid,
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

export const budgetOwners = pgTable("budget_owners", {
  userId: uuid("user_id").primaryKey().references(() => authUsers.id, { onDelete: "cascade" }),
}).enableRLS();

export const budgetAccounts = pgTable("budget_accounts", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: userId(),
  name: text("name").notNull(),
}, t => [
  unique("budget_accounts_user_id_id_key").on(t.userId, t.id),
  check("budget_accounts_name_check", sql`length(trim(${t.name})) between 1 and 100`),
  ownerPolicy(t.userId),
]).enableRLS();

export const budgetCategoryGroups = pgTable("budget_category_groups", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: userId(),
  name: text("name").notNull(),
}, t => [
  unique("budget_category_groups_user_id_id_key").on(t.userId, t.id),
  unique("budget_category_groups_user_id_name_key").on(t.userId, t.name),
  check("budget_category_groups_name_check", sql`length(trim(${t.name})) between 1 and 100`),
  ownerPolicy(t.userId),
]).enableRLS();

export const budgetCategories = pgTable("budget_categories", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: userId(),
  name: text("name").notNull(),
  groupId: uuid("group_id").notNull(),
  description: text("description").notNull().default(""),
  notes: text("notes").notNull().default(""),
  targetAmount: bigint("target_amount", { mode: "number" }),
  targetPeriod: text("target_period"),
}, t => [
  unique("budget_categories_user_id_name_key").on(t.userId, t.name),
  unique("budget_categories_user_id_id_key").on(t.userId, t.id),
  foreignKey({ name: "budget_category_group_fk", columns: [t.userId, t.groupId], foreignColumns: [budgetCategoryGroups.userId, budgetCategoryGroups.id] }),
  check("budget_categories_name_check", sql`length(trim(${t.name})) between 1 and 100`),
  check("budget_categories_target_check", sql`(${t.targetAmount} is null and ${t.targetPeriod} is null) or (${t.targetAmount} is not null and ${t.targetPeriod} is not null and ${t.targetAmount} between 0 and 9007199254740991 and ${t.targetPeriod} in ('weekly', 'monthly', 'one-time'))`),
  ownerPolicy(t.userId),
]).enableRLS();

export const budgetTransactions = pgTable("budget_transactions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: userId(),
  accountId: uuid("account_id").notNull(),
  destinationAccountId: uuid("destination_account_id"),
  categoryId: uuid("category_id"),
  date: date("date").notNull(),
  description: text("description").notNull(),
  amount: bigint("amount", { mode: "number" }).notNull(),
  kind: text("kind").notNull(),
}, t => [
  foreignKey({ name: "budget_tx_account_fk", columns: [t.userId, t.accountId], foreignColumns: [budgetAccounts.userId, budgetAccounts.id] }),
  foreignKey({ name: "budget_tx_destination_fk", columns: [t.userId, t.destinationAccountId], foreignColumns: [budgetAccounts.userId, budgetAccounts.id] }),
  foreignKey({ name: "budget_tx_category_fk", columns: [t.userId, t.categoryId], foreignColumns: [budgetCategories.userId, budgetCategories.id] }),
  check("budget_transactions_description_check", sql`length(trim(${t.description})) between 1 and 200`),
  check("budget_transactions_amount_check", sql`${t.amount} > 0`),
  check("budget_transactions_kind_check", sql`${t.kind} in ('income', 'expense', 'transfer')`),
  check("budget_transactions_kind_details_check", sql`(${t.kind} = 'expense' and ${t.categoryId} is not null and ${t.destinationAccountId} is null)
    or (${t.kind} = 'income' and ${t.categoryId} is null and ${t.destinationAccountId} is null)
    or (${t.kind} = 'transfer' and ${t.categoryId} is null and ${t.destinationAccountId} is not null and ${t.accountId} <> ${t.destinationAccountId})`),
  ownerPolicy(t.userId),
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
  check("budget_assignments_amount_check", sql`${t.amount} >= 0`),
  ownerPolicy(t.userId),
]).enableRLS();
