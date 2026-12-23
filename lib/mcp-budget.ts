import { McpServer } from "@modelcontextprotocol/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  accountBalance, categorySpendingStatus, readyToAssign,
  type Account, type Assignment, type Category, type Transaction,
} from "./budget";

const pageSize = 500;
const maxRows = 100000;
const accountColumns = "id,name,type,currency_code,exchange_rate,exchange_rate_updated_at";
const transactionColumns = "id,account_id,destination_account_id,category_id,date,description,payee,amount,kind,adjustment_direction,budget_effect,base_amount,exchange_rate_snapshot,exchange_rate_date,conversion_source,destination_amount,destination_base_amount,destination_exchange_rate_snapshot,destination_exchange_rate_date";

async function readAll<T>(client: SupabaseClient, table: string, columns: string, ordering: string[]): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; offset <= maxRows; offset += pageSize) {
    let query = client.from(table).select(columns);
    for (const column of ordering) query = query.order(column);
    const { data, error } = await query.range(offset, offset === maxRows ? offset : offset + pageSize - 1);
    if (error || !data) throw new Error(`Could not load ${table}.`);
    if (offset === maxRows && data.length) throw new Error(`Too many ${table} rows to calculate a complete result.`);
    rows.push(...data as T[]);
    if (data.length < pageSize) return rows;
  }
  return rows;
}

function jsonResult(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }] };
}

export function createBudgetMcpServer(client: SupabaseClient): McpServer {
  const server = new McpServer({ name: "private-budget", version: "1.0.0" });
  const annotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

  server.registerTool("list_accounts", {
    description: "List accounts and current balances in integer minor units of each account's currency.",
    inputSchema: z.object({}),
    annotations,
  }, async () => {
    const [accounts, transactions] = await Promise.all([
      readAll<Account>(client, "budget_accounts", accountColumns, ["id"]),
      readAll<Transaction>(client, "budget_transactions", transactionColumns, ["id"]),
    ]);
    const normalized = accounts.map(account => ({ ...account, exchange_rate: Number(account.exchange_rate) }));
    return jsonResult(normalized.map(account => ({
      ...account,
      balance: accountBalance(account.id, transactions, normalized),
    })));
  });

  server.registerTool("get_budget", {
    description: "Get monthly category assignments, activity, available funds and ready-to-assign in integer minor units of the default currency.",
    inputSchema: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).describe("Month in YYYY-MM format") }),
    annotations,
  }, async ({ month }) => {
    const [accounts, categories, groups, assignments, transactions, preferences] = await Promise.all([
      readAll<Account>(client, "budget_accounts", accountColumns, ["id"]),
      readAll<Category>(client, "budget_categories", "id,name,group_id,description,notes,target_amount,target_period,warning_threshold", ["id"]),
      readAll<{ id: string; name: string }>(client, "budget_category_groups", "id,name", ["id"]),
      readAll<Assignment>(client, "budget_assignments", "category_id,month,amount", ["category_id", "month"]),
      readAll<Transaction>(client, "budget_transactions", transactionColumns, ["id"]),
      readAll<{ default_currency: string }>(client, "budget_preferences", "default_currency", ["user_id"]),
    ]);
    const currency = preferences[0]?.default_currency ?? "PHP";
    const normalized = accounts.map(account => ({ ...account, exchange_rate: Number(account.exchange_rate) }));
    return jsonResult({
      month,
      currency,
      ready_to_assign: readyToAssign(month, assignments, transactions, normalized, currency),
      groups,
      categories: categories.map(category => ({
        ...category,
        assigned: assignments.filter(a => a.category_id === category.id && a.month.slice(0, 7) === month).reduce((sum, a) => sum + a.amount, 0),
        ...categorySpendingStatus(category, month, assignments, transactions, normalized, currency),
      })),
    });
  });

  server.registerTool("list_transactions", {
    description: "List transactions with optional filters. Amounts are integer minor units in the source account's currency.",
    inputSchema: z.object({
      from: z.iso.date().optional(),
      to: z.iso.date().optional(),
      account_id: z.uuid().optional(),
      category_id: z.uuid().optional(),
      payee: z.string().min(1).max(200).optional(),
      limit: z.number().int().min(1).max(100).default(50),
      offset: z.number().int().min(0).max(100000).default(0),
    }),
    annotations,
  }, async ({ from, to, account_id, category_id, payee, limit, offset }) => {
    if (from && to && from > to) throw new Error("The start date must not be after the end date.");
    let query = client.from("budget_transactions").select(transactionColumns)
      .order("date", { ascending: false }).order("id", { ascending: false });
    if (from) query = query.gte("date", from);
    if (to) query = query.lte("date", to);
    if (account_id) query = query.or(`account_id.eq.${account_id},destination_account_id.eq.${account_id}`);
    if (category_id) query = query.eq("category_id", category_id);
    if (payee) query = query.eq("payee", payee);
    const { data, error } = await query.range(offset, offset + limit - 1);
    if (error || !data) throw new Error("Could not load transactions.");
    return jsonResult({ transactions: data, next_offset: data.length === limit ? offset + limit : null });
  });

  server.registerTool("list_recurring", {
    description: "List recurring rules and recorded occurrences. Amounts are integer minor units in each account's currency.",
    inputSchema: z.object({}),
    annotations,
  }, async () => {
    const [series, occurrences] = await Promise.all([
      readAll(client, "budget_recurring_series", "id,account_id,category_id,kind,description,payee,amount,start_date,end_date,frequency,active", ["id"]),
      readAll(client, "budget_recurring_occurrences", "series_id,scheduled_date,status,amount,description", ["scheduled_date", "series_id"]),
    ]);
    return jsonResult({ series, occurrences });
  });

  return server;
}
