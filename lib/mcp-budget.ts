import { McpServer } from "@modelcontextprotocol/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  accountBalance, categorySpendingStatus, dashboardSummary, readyToAssign,
  type Account, type Assignment, type Category, type Transaction,
} from "./budget";
import { convertCurrencyAmount } from "./budget-format";
import { upcomingBillsTotal, upcomingOccurrences, type RecurringOccurrence, type RecurringSeries } from "./recurring";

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

type FinancialData = {
  accounts: Account[];
  categories: Category[];
  assignments: Assignment[];
  transactions: Transaction[];
  preferences: { default_currency: string }[];
  recurringSeries: RecurringSeries[];
  recurringOccurrences: RecurringOccurrence[];
};

type ReportingInput = {
  month?: string;
  from?: string;
  to?: string;
  timezone?: string;
  as_of?: string;
};

type ReportingWindow = {
  from: string;
  to: string;
  timezone: string;
  asOf: string;
  asOfDate: string;
};

const reportingSchema = z.object({
  month: z.string().regex(/^(1\d{3}|[2-9]\d{3})-(0[1-9]|1[0-2])$/).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  timezone: z.string().min(1).max(100).optional(),
  as_of: z.iso.datetime({ offset: true }).optional(),
}).refine(({ month, from, to }) => month
  ? !from && !to
  : (!from && !to) || Boolean(from && to), {
  message: "Provide either month or both from and to.",
});

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function dateInTimezone(timestamp: string, timezone: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(timestamp)) {
    throw new Error("The as_of value must be an ISO timestamp with a timezone.");
  }
  const instant = new Date(timestamp);
  if (Number.isNaN(instant.valueOf())) throw new Error("The as_of value must be a valid timestamp.");
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant);
  } catch {
    throw new Error("The timezone must be a valid IANA timezone.");
  }
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function resolveReportingWindow(input: ReportingInput): ReportingWindow {
  const timezone = input.timezone ?? "UTC";
  const asOf = input.as_of ? new Date(input.as_of) : new Date();
  const asOfTimestamp = input.as_of ?? asOf.toISOString();
  if (Number.isNaN(asOf.valueOf())) throw new Error("The as_of value must be a valid timestamp.");
  const asOfDate = dateInTimezone(asOfTimestamp, timezone);

  let from: string;
  let to: string;
  if (input.month) {
    if (input.from || input.to) throw new Error("Provide either month or both from and to, not both.");
    const [year, month] = input.month.split("-").map(Number);
    if (year < 1000) throw new Error("The reporting month must use a year from 1000 through 9999.");
    from = `${input.month}-01`;
    to = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  } else if (input.from || input.to) {
    if (!input.from || !input.to) throw new Error("Provide both from and to for a date range.");
    from = input.from;
    to = input.to;
  } else {
    from = `${asOfDate.slice(0, 7)}-01`;
    const [year, month] = asOfDate.slice(0, 7).split("-").map(Number);
    to = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  }

  if (!isValidDate(from) || !isValidDate(to)) throw new Error("The reporting period must contain valid dates.");
  if (from > to) throw new Error("The start date must not be after the end date.");
  if (new Date(`${to}T00:00:00Z`).valueOf() - new Date(`${from}T00:00:00Z`).valueOf() > 365 * 86400000) {
    throw new Error("The reporting period cannot exceed 366 days.");
  }
  return { from, to, timezone, asOf: asOf.toISOString(), asOfDate };
}

function monthList(from: string, to: string): string[] {
  const [startYear, startMonth] = from.slice(0, 7).split("-").map(Number);
  const [endYear, endMonth] = to.slice(0, 7).split("-").map(Number);
  const months: string[] = [];
  for (let year = startYear, month = startMonth; year < endYear || (year === endYear && month <= endMonth);) {
    months.push(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month === 13) {
      year += 1;
      month = 1;
    }
  }
  return months;
}

async function loadFinancialData(client: SupabaseClient): Promise<FinancialData> {
  const [accounts, categories, assignments, transactions, preferences, recurringSeries, recurringOccurrences] = await Promise.all([
    readAll<Account>(client, "budget_accounts", accountColumns, ["id"]),
    readAll<Category>(client, "budget_categories", "id,name,group_id,description,notes,target_amount,target_period,warning_threshold", ["id"]),
    readAll<Assignment>(client, "budget_assignments", "category_id,month,amount", ["category_id", "month"]),
    readAll<Transaction>(client, "budget_transactions", transactionColumns, ["id"]),
    readAll<{ default_currency: string }>(client, "budget_preferences", "default_currency", ["user_id"]),
    readAll<RecurringSeries>(client, "budget_recurring_series", "id,account_id,category_id,kind,description,payee,amount,start_date,end_date,frequency,active", ["id"]),
    readAll<RecurringOccurrence>(client, "budget_recurring_occurrences", "series_id,scheduled_date,status,amount,description", ["scheduled_date", "series_id"]),
  ]);
  return {
    accounts: accounts.map(account => ({ ...account, exchange_rate: Number(account.exchange_rate) })),
    categories,
    assignments,
    transactions,
    preferences,
    recurringSeries,
    recurringOccurrences,
  };
}

function buildFinancialOverview(data: FinancialData, input: ReportingInput) {
  const period = resolveReportingWindow(input);
  const reportingPeriod = { from: period.from, to: period.to, timezone: period.timezone, as_of: period.asOf };
  const currency = data.preferences[0]?.default_currency ?? "PHP";
  const warnings: string[] = [];
  if (!data.preferences.length) warnings.push("Default currency preference is missing; amounts use PHP.");
  if (!data.accounts.length) warnings.push("No accounts are available; balances and cash-shortage alerts are incomplete.");
  if (!data.categories.length) warnings.push("No budget categories are available; category health alerts are incomplete.");
  if (!data.transactions.length) warnings.push("No transaction history is available; zero activity cannot be confirmed.");

  const transactionsAsOf = data.transactions.filter(transaction => transaction.date <= period.asOfDate);
  const current = dashboardSummary(data.accounts, transactionsAsOf, period.asOfDate.slice(0, 7), currency);
  const summaryEnd = period.asOfDate < period.from ? period.from
    : period.asOfDate < period.to ? period.asOfDate : period.to;
  const cashflowByMonth = monthList(period.from, summaryEnd).map(month => {
    const transactions = transactionsAsOf.filter(transaction =>
      transaction.date >= period.from && transaction.date <= summaryEnd && transaction.date.slice(0, 7) === month,
    );
    const result = dashboardSummary(data.accounts, transactions, month, currency);
    return { month, income: result.income, expenses: result.expenses, cashflow: result.cashflow };
  });
  const income = cashflowByMonth.reduce((sum, month) => sum + month.income, 0);
  const expenses = cashflowByMonth.reduce((sum, month) => sum + month.expenses, 0);
  const budgetMonth = period.to.slice(0, 7);
  const categories = data.categories.map(category => ({
    id: category.id,
    name: category.name,
    assigned: data.assignments.filter(assignment =>
      assignment.category_id === category.id && assignment.month.slice(0, 7) === budgetMonth,
    ).reduce((sum, assignment) => sum + assignment.amount, 0),
    ...categorySpendingStatus(category, budgetMonth, data.assignments, transactionsAsOf, data.accounts, currency),
  }));
  const assigned = categories.reduce((sum, category) => sum + category.assigned, 0);
  const available = categories.reduce((sum, category) => sum + category.available, 0);
  const ready = readyToAssign(budgetMonth, data.assignments, transactionsAsOf, data.accounts, currency);
  const accountBalances = data.accounts.map(account => {
    const balance = accountBalance(account.id, transactionsAsOf, data.accounts);
    return {
      id: account.id,
      name: account.name,
      type: account.type,
      currency: account.currency_code ?? "PHP",
      balance,
      balance_in_default_currency: convertCurrencyAmount(
        balance, account.currency_code ?? "PHP", currency, account.exchange_rate ?? 1,
      ),
    };
  });

  const forecastFrom = period.asOfDate > period.from ? period.asOfDate : period.from;
  const forecastDays = forecastFrom <= period.to
    ? Math.floor((new Date(`${period.to}T00:00:00Z`).valueOf() - new Date(`${forecastFrom}T00:00:00Z`).valueOf()) / 86400000) + 1
    : 0;
  const knownAccounts = new Set(data.accounts.map(account => account.id));
  const occurrences = forecastDays
    ? upcomingOccurrences(data.recurringSeries, data.recurringOccurrences, forecastFrom, forecastDays)
    : [];
  const unmatched = occurrences.filter(item => !knownAccounts.has(item.series.account_id));
  if (unmatched.length) warnings.push("Some recurring items reference unavailable accounts and were excluded from totals.");
  const forecast = occurrences.filter(item => knownAccounts.has(item.series.account_id));
  const bills = forecast.filter(item => item.series.kind === "expense");
  const alerts: Record<string, unknown>[] = [];
  for (const category of categories) {
    if (category.state !== "ok") alerts.push({
      type: "category_budget",
      severity: category.state === "overspent" ? "critical" : "warning",
      category_id: category.id,
      category: category.name,
      state: category.state,
      assigned: category.assigned,
      spent: category.spent,
      available: category.available,
      currency,
    });
  }
  if (ready < 0) alerts.push({
    type: "ready_to_assign",
    severity: "critical",
    amount: ready,
    currency,
    message: "Assigned funds exceed recorded income.",
  });

  const daysTo = (date: string) => Math.floor(
    (new Date(`${date}T00:00:00Z`).valueOf() - new Date(`${period.asOfDate}T00:00:00Z`).valueOf()) / 86400000,
  );
  for (const item of bills) {
    const account = data.accounts.find(value => value.id === item.series.account_id)!;
    const dueInDays = daysTo(item.date);
    alerts.push({
      type: "due_bill",
      severity: dueInDays < 0 ? "critical" : dueInDays <= 7 ? "warning" : "info",
      description: item.description,
      due_date: item.date,
      days_until_due: dueInDays,
      amount: convertCurrencyAmount(item.amount, account.currency_code ?? "PHP", currency, account.exchange_rate ?? 1),
      currency,
      account_id: account.id,
    });
  }

  const cashTypes = new Set(["cash", "checking", "savings", "e_wallet"]);
  for (const account of data.accounts.filter(item => cashTypes.has(item.type))) {
    let projected = accountBalance(account.id, transactionsAsOf, data.accounts);
    const currentBalance = projected;
    const accountForecast = forecast.filter(item => item.series.account_id === account.id)
      .sort((a, b) => a.date.localeCompare(b.date));
    let shortageDate: string | null = projected < 0 ? period.asOfDate : null;
    for (const item of accountForecast) {
      projected += item.series.kind === "income" ? item.amount : -item.amount;
      if (projected < 0) {
        shortageDate = item.date;
        break;
      }
    }
    if (shortageDate) alerts.push({
      type: "potential_cash_shortage",
      severity: "critical",
      account_id: account.id,
      account: account.name,
      currency: account.currency_code ?? "PHP",
      current_balance: currentBalance,
      projected_balance: projected,
      shortfall: Math.max(0, -projected),
      date: shortageDate,
    });
  }

  if (transactionsAsOf.every(transaction => transaction.date < period.from || transaction.date > period.to)) {
    warnings.push("No transactions were recorded in the reporting period.");
  }

  const financialSummary = {
    period: reportingPeriod,
    currency,
    income,
    expenses,
    cashflow: income - expenses,
    savings_rate: income > 0 ? Math.round((income - expenses) / income * 1000) / 10 : null,
    cashflow_by_month: cashflowByMonth,
    balance: current.balance,
    assets: current.assets,
    liabilities: current.liabilities,
    account_balances: accountBalances,
    budget_month: budgetMonth,
    assigned,
    available,
    ready_to_assign: ready,
    categories,
    upcoming_bills: bills.map(item => {
      const account = data.accounts.find(value => value.id === item.series.account_id)!;
      return {
        description: item.description,
        due_date: item.date,
        amount: convertCurrencyAmount(item.amount, account.currency_code ?? "PHP", currency, account.exchange_rate ?? 1),
        currency,
        account_id: account.id,
      };
    }),
    upcoming_bills_total: upcomingBillsTotal(bills, data.accounts, currency),
    data_quality: {
      accounts: data.accounts.length ? "available" : "missing",
      categories: data.categories.length ? "available" : "missing",
      transaction_history: data.transactions.length ? "available" : "missing",
      transactions_in_period: transactionsAsOf.some(transaction => transaction.date >= period.from && transaction.date <= period.to)
        ? "available" : "no_activity",
      default_currency: data.preferences.length ? "available" : "missing",
    },
    warnings,
    alerts,
  };
  return financialSummary;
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

  server.registerTool("get_financial_summary", {
    description: "Get a consolidated, read-only financial review in the configured default currency, including cashflow, balances, budget health, and upcoming recurring bills. Amounts are integer minor units.",
    inputSchema: reportingSchema,
    annotations,
  }, async input => jsonResult(buildFinancialOverview(await loadFinancialData(client), input)));

  server.registerTool("get_budget_alerts", {
    description: "Get actionable budget, due-bill, and projected cash-shortage alerts for a month or date range. Amounts are integer minor units.",
    inputSchema: reportingSchema,
    annotations,
  }, async input => {
    const { period, currency, data_quality, warnings, alerts } = buildFinancialOverview(await loadFinancialData(client), input);
    return jsonResult({ period, currency, data_quality, warnings, alerts });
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
