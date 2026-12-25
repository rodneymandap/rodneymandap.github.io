import { McpServer } from "@modelcontextprotocol/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  accountBalance, categorySpendingStatus, creditCardPaymentMetrics, dashboardSummary, readyToAssign,
  type Account, type Assignment, type Category, type Transaction,
} from "./budget";
import { convertCurrencyAmount } from "./budget-format";
import { upcomingBillsTotal, upcomingOccurrences, type RecurringOccurrence, type RecurringSeries } from "./recurring";
import type { LoanSchedule } from "./loan-schedule";
import { LIQUID_ACCOUNT_TYPES, projectCashflow, type CashflowItem } from "./cashflow";

const pageSize = 500;
const maxRows = 100000;
const accountColumns = "id,name,type,currency_code,exchange_rate,exchange_rate_updated_at";
const transactionColumns = "id,account_id,destination_account_id,category_id,date,description,payee,amount,kind,adjustment_direction,budget_effect,base_amount,exchange_rate_snapshot,exchange_rate_date,conversion_source,destination_amount,destination_base_amount,destination_exchange_rate_snapshot,destination_exchange_rate_date,credit_card_reserve_eligible";
const upcomingTransactionColumns = `${transactionColumns},recurring_series_id,recurring_scheduled_date`;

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

function writeResult(value: unknown) {
  const result = value as { error?: { code?: string; message?: string } } | null;
  if (result?.error?.code === "authentication"
    && ["This OAuth client is not authorized for the resource.", "The write grant is missing or revoked."]
      .includes(result.error.message ?? "")) {
    return jsonResult({
      ...result,
      error: {
        code: "authorization",
        message: "Ask the budget owner to enable transaction creation for this app in Budget connections, then reconnect.",
      },
    });
  }
  return jsonResult(value);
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

type LiabilityAccount = Account & {
  statement_balance: number | null;
  statement_minimum_due: number | null;
  statement_date: string | null;
  statement_due_date: string | null;
  credit_limit: number | null;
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

const createTransactionSchema = z.object({
  account_id: z.uuid(),
  destination_account_id: z.uuid().optional(),
  category_id: z.uuid().optional(),
  date: z.iso.date(),
  description: z.string().max(200).default(""),
  payee: z.string().min(1).max(200).optional(),
  amount: z.number().int().min(1).max(9007199254740991),
  kind: z.enum(["income", "expense", "transfer", "adjustment"]),
  adjustment_direction: z.enum(["increase", "decrease"]).optional(),
  budget_effect: z.enum(["none", "loan_disbursement", "loan_repayment", "credit_card_payment"]).default("none"),
}).superRefine((value, ctx) => {
  if (value.kind === "expense" && !value.category_id) {
    ctx.addIssue({ code: "custom", message: "An expense requires category_id." });
  }
  if (value.kind === "transfer" && (!value.destination_account_id || value.destination_account_id === value.account_id)) {
    ctx.addIssue({ code: "custom", message: "A transfer requires a different destination_account_id." });
  }
  if (value.budget_effect !== "none" && value.kind !== "transfer") {
    ctx.addIssue({ code: "custom", message: "Budget effects are only valid for transfers." });
  }
  if (value.budget_effect === "credit_card_payment" && !value.destination_account_id) {
    ctx.addIssue({ code: "custom", message: "A card payment requires a destination credit card." });
  }
  if ((value.kind === "income" || value.kind === "adjustment") && (value.category_id || value.destination_account_id)) {
    ctx.addIssue({ code: "custom", message: "The transaction fields do not match the operation." });
  }
});

const updateTransactionSchema = z.object({
  transaction_id: z.uuid(),
  account_id: z.uuid(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  category_id: z.uuid().optional(),
  date: z.iso.date(),
  description: z.string().max(200).default(""),
  payee: z.string().min(1).max(200).optional(),
  amount: z.number().int().min(1).max(9007199254740991),
  kind: z.enum(["income", "expense", "transfer", "adjustment"]),
}).superRefine((value, ctx) => {
  if (value.kind === "expense" && !value.category_id) {
    ctx.addIssue({ code: "custom", message: "An expense requires category_id." });
  }
  if ((value.kind === "income" || value.kind === "adjustment") && value.category_id) {
    ctx.addIssue({ code: "custom", message: "The transaction fields do not match the operation." });
  }
});

const upcomingBillsSchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  timezone: z.string().min(1).max(100).optional(),
  as_of: z.iso.datetime({ offset: true }).optional(),
  include_income: z.boolean().default(false),
}).refine(({ from, to }) => (!from && !to) || Boolean(from && to), {
  message: "Provide both from and to for a date range.",
});

type UpcomingBillsInput = z.infer<typeof upcomingBillsSchema>;

const cashflowSchema = z.object({
  days: z.number().int().min(1).max(366).default(30),
  timezone: z.string().min(1).max(100).optional(),
  as_of: z.iso.datetime({ offset: true }).optional(),
});

const simulationChangeSchema = z.object({
  date: z.iso.date(),
  kind: z.enum(["income", "expense", "repayment"]),
  account_id: z.uuid(),
  amount: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  description: z.string().min(1).max(200),
});

const simulateCashflowSchema = cashflowSchema.extend({
  changes: z.array(simulationChangeSchema).min(1).max(100),
});

type CashflowInput = z.infer<typeof cashflowSchema>;
type SimulationChange = z.infer<typeof simulationChangeSchema>;

type UpcomingWindow = {
  from: string;
  to: string;
  timezone: string;
  asOf: string;
  asOfDate: string;
};

type UpcomingBillItem = {
  type: "recurring" | "liability_schedule";
  kind: "expense" | "income";
  due_date: string;
  amount: number;
  currency: string;
  payee: string;
  account_id: string;
  account: string | null;
  category_id: string | null;
  category: string | null;
  status: "recorded" | "skipped" | "pending" | "estimated";
  description: string;
  series_id?: string;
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

function resolveUpcomingWindow(input: UpcomingBillsInput): UpcomingWindow {
  const timezone = input.timezone ?? "UTC";
  const asOf = input.as_of ? new Date(input.as_of) : new Date();
  if (Number.isNaN(asOf.valueOf()))
    throw new Error("The as_of value must be a valid timestamp.");
  const asOfTimestamp = input.as_of ?? asOf.toISOString();
  const asOfDate = dateInTimezone(asOfTimestamp, timezone);
  const from = input.from ?? asOfDate;
  const to =
    input.to ??
    new Date(new Date(`${from}T00:00:00Z`).valueOf() + 29 * 86400000)
      .toISOString()
      .slice(0, 10);
  if (!isValidDate(from) || !isValidDate(to))
    throw new Error("The date range must contain valid dates.");
  if (from > to)
    throw new Error("The start date must not be after the end date.");
  if (
    new Date(`${to}T00:00:00Z`).valueOf() -
      new Date(`${from}T00:00:00Z`).valueOf() >
    365 * 86400000
  ) {
    throw new Error("The date range cannot exceed 366 days.");
  }
  return { from, to, timezone, asOf: asOf.toISOString(), asOfDate };
}

function totalsFor(items: UpcomingBillItem[]) {
  const due = items.filter(
    (item) => item.status === "pending" || item.status === "estimated"
  );
  const groupBy = (
    keyOf: (item: UpcomingBillItem) => string,
    fields: (item: UpcomingBillItem) => Record<string, unknown>
  ) => {
    const groups = new Map<
      string,
      { amount: number; item: UpcomingBillItem }
    >();
    for (const item of due) {
      const key = keyOf(item);
      const group = groups.get(key);
      if (group) group.amount += item.amount;
      else groups.set(key, { amount: item.amount, item });
    }
    return [...groups.values()].map(({ amount, item }) => ({
      ...fields(item),
      amount,
    }));
  };
  return {
    due_count: due.length,
    by_currency: groupBy(
      (item) => item.currency,
      (item) => ({ currency: item.currency })
    ),
    by_period_currency: groupBy(
      (item) => `${item.due_date.slice(0, 7)}:${item.currency}`,
      (item) => ({
        period: item.due_date.slice(0, 7),
        currency: item.currency,
      })
    ),
    by_account: groupBy(
      (item) => `${item.account_id}:${item.currency}`,
      (item) => ({
        account_id: item.account_id,
        account: item.account,
        currency: item.currency,
      })
    ),
    by_category: groupBy(
      (item) => `${item.category_id ?? ""}:${item.currency}`,
      (item) => ({
        category_id: item.category_id,
        category: item.category,
        currency: item.currency,
      })
    ),
  };
}

function buildUpcomingBills(
  accounts: Account[],
  categories: Category[],
  preferences: { default_currency: string }[],
  series: RecurringSeries[],
  occurrences: RecurringOccurrence[],
  transactions: Transaction[],
  loanSchedules: LoanSchedule[],
  input: UpcomingBillsInput
) {
  const period = resolveUpcomingWindow(input);
  const defaultCurrency = preferences[0]?.default_currency ?? "PHP";
  const includeIncome = input.include_income ?? false;
  const from = period.from < period.asOfDate ? period.from : period.asOfDate;
  const days =
    Math.floor(
      (new Date(`${period.to}T00:00:00Z`).valueOf() -
        new Date(`${from}T00:00:00Z`).valueOf()) /
        86400000
    ) + 1;
  const accountsById = new Map(
    accounts.map((account) => [account.id, account])
  );
  const categoriesById = new Map(
    categories.map((category) => [category.id, category])
  );
  const seriesById = new Map(series.map((rule) => [rule.id, rule]));
  const occurrencesByKey = new Map(
    occurrences.map((item) => [
      `${item.series_id}:${item.scheduled_date}`,
      item,
    ])
  );
  const transactionsByOccurrence = new Map<string, Transaction>();
  for (const transaction of transactions) {
    if (
      transaction.recurring_series_id &&
      transaction.recurring_scheduled_date
    ) {
      transactionsByOccurrence.set(
        `${transaction.recurring_series_id}:${transaction.recurring_scheduled_date}`,
        transaction
      );
    }
  }
  const items = new Map<string, UpcomingBillItem>();
  const isInWindow = (date: string) => date >= period.from && date <= period.to;
  const shouldInclude = (date: string) =>
    isInWindow(date) ||
    (period.to >= period.asOfDate && date < period.asOfDate);
  const makeRecurringItem = (
    rule: RecurringSeries,
    date: string,
    status: UpcomingBillItem["status"],
    amount: number,
    description: string,
    transaction?: Transaction
  ): UpcomingBillItem => {
    const account = accountsById.get(rule.account_id);
    const category = rule.category_id
      ? categoriesById.get(rule.category_id)
      : undefined;
    return {
      type: "recurring",
      kind: rule.kind,
      due_date: date,
      amount: transaction?.amount ?? amount,
      currency: account?.currency_code ?? defaultCurrency,
      payee: transaction?.payee ?? rule.payee,
      account_id: rule.account_id,
      account: account?.name ?? null,
      category_id: rule.category_id,
      category: category?.name ?? null,
      status: transaction ? "recorded" : status,
      description: transaction?.description ?? description,
      series_id: rule.id,
    };
  };

  for (const item of upcomingOccurrences(series, occurrences, from, days)) {
    if (!shouldInclude(item.date)) continue;
    const key = `${item.series.id}:${item.scheduledDate}`;
    const occurrence = occurrencesByKey.get(key);
    const transaction = transactionsByOccurrence.get(key);
    items.set(
      key,
      makeRecurringItem(
        item.series,
        item.date,
        occurrence?.status === "pending" ? "pending" : "estimated",
        item.amount,
        item.description,
        transaction
      )
    );
  }

  for (const occurrence of occurrences) {
    if (
      !isInWindow(occurrence.scheduled_date) ||
      (occurrence.status !== "confirmed" && occurrence.status !== "skipped")
    )
      continue;
    const rule = seriesById.get(occurrence.series_id);
    if (!rule) continue;
    const key = `${rule.id}:${occurrence.scheduled_date}`;
    const transaction = transactionsByOccurrence.get(key);
    items.set(
      key,
      makeRecurringItem(
        rule,
        occurrence.scheduled_date,
        occurrence.status === "confirmed" ? "recorded" : "skipped",
        occurrence.amount ?? rule.amount,
        occurrence.description ?? rule.description,
        transaction
      )
    );
  }

  for (const transaction of transactions) {
    const seriesId = transaction.recurring_series_id;
    const date = transaction.recurring_scheduled_date;
    const rule = seriesId ? seriesById.get(seriesId) : undefined;
    if (!rule || !date || !isInWindow(date)) continue;
    const key = `${seriesId}:${date}`;
    if (!items.has(key))
      items.set(
        key,
        makeRecurringItem(
          rule,
          date,
          "recorded",
          transaction.amount,
          transaction.description,
          transaction
        )
      );
  }

  for (const schedule of loanSchedules) {
    const account = accountsById.get(schedule.account_id);
    for (const installment of schedule.installments) {
      const date = installment.due_date;
      if (!shouldInclude(date)) continue;
      const repayment = transactions.find(
        (transaction) =>
          transaction.kind === "transfer" &&
          transaction.budget_effect === "loan_repayment" &&
          transaction.destination_account_id === schedule.account_id &&
          transaction.date === date
      );
      const key = `loan:${schedule.account_id}:${date}`;
      items.set(key, {
        type: "liability_schedule",
        kind: "expense",
        due_date: date,
        amount:
          repayment?.destination_amount ??
          repayment?.amount ??
          installment.payment,
        currency: account?.currency_code ?? defaultCurrency,
        payee: account?.name ?? "Loan repayment",
        account_id: schedule.account_id,
        account: account?.name ?? null,
        category_id: null,
        category: null,
        status: repayment ? "recorded" : "estimated",
        description: "Estimated loan repayment",
      });
    }
  }

  const allItems = [...items.values()].sort(
    (a, b) =>
      a.due_date.localeCompare(b.due_date) ||
      a.account_id.localeCompare(b.account_id) ||
      a.description.localeCompare(b.description)
  );
  const bills = allItems.filter((item) => item.kind === "expense");
  const income = includeIncome
    ? allItems.filter((item) => item.kind === "income")
    : [];
  return {
    period: {
      from: period.from,
      to: period.to,
      timezone: period.timezone,
      as_of: period.asOf,
      as_of_date: period.asOfDate,
    },
    default_currency: defaultCurrency,
    overdue_policy:
      "Includes the earliest unresolved overdue occurrence per recurring series; loan schedules include each overdue installment.",
    bills: { items: bills, totals: totalsFor(bills) },
    income: {
      included: includeIncome,
      items: income,
      totals: totalsFor(income),
    },
  };
}

function addDays(date: string, days: number): string {
  return new Date(new Date(`${date}T00:00:00Z`).valueOf() + days * 86400000).toISOString().slice(0, 10);
}

function resolveCashflowWindow(input: CashflowInput): UpcomingWindow {
  const timezone = input.timezone ?? "UTC";
  const asOf = input.as_of ? new Date(input.as_of) : new Date();
  if (Number.isNaN(asOf.valueOf())) throw new Error("The as_of value must be a valid timestamp.");
  const asOfTimestamp = input.as_of ?? asOf.toISOString();
  const from = dateInTimezone(asOfTimestamp, timezone);
  return {
    from,
    to: addDays(from, input.days - 1),
    timezone,
    asOf: asOf.toISOString(),
    asOfDate: from,
  };
}

function buildCashflowItems(
  accounts: Account[],
  series: RecurringSeries[],
  occurrences: RecurringOccurrence[],
  transactions: Transaction[],
  loanSchedules: LoanSchedule[],
  period: UpcomingWindow,
  scenarioChanges: SimulationChange[] = [],
): CashflowItem[] {
  const from = period.from;
  const to = period.to;
  const days = Math.floor((new Date(`${to}T00:00:00Z`).valueOf() - new Date(`${from}T00:00:00Z`).valueOf()) / 86400000) + 1;
  const accountsById = new Map(accounts.map(account => [account.id, account]));
  const liquid = (id: string) => {
    const account = accountsById.get(id);
    return account && LIQUID_ACCOUNT_TYPES.has(account.type) ? account : undefined;
  };
  const items: CashflowItem[] = [];
  const recurringTransactions = new Map<string, Transaction>();
  for (const transaction of transactions) {
    if (transaction.recurring_series_id && transaction.recurring_scheduled_date) {
      recurringTransactions.set(`${transaction.recurring_series_id}:${transaction.recurring_scheduled_date}`, transaction);
    }
    if (transaction.date <= from || transaction.date > to) continue;
    const source = liquid(transaction.account_id);
    const destination = transaction.destination_account_id ? liquid(transaction.destination_account_id) : undefined;
    const impacts: CashflowItem["impacts"] = [];
    if (transaction.kind === "income" && source) impacts.push({ account_id: source.id, amount: transaction.amount });
    if (transaction.kind === "expense" && source) impacts.push({ account_id: source.id, amount: -transaction.amount });
    if (transaction.kind === "adjustment" && source) {
      impacts.push({ account_id: source.id, amount: transaction.adjustment_direction === "increase" ? transaction.amount : -transaction.amount });
    }
    if (transaction.kind === "transfer") {
      if (source) impacts.push({ account_id: source.id, amount: -transaction.amount });
      if (destination && transaction.destination_account_id) {
        const sourceAccount = accountsById.get(transaction.account_id);
        const destinationAmount = transaction.destination_amount ?? (sourceAccount
          ? convertCurrencyAmount(
            transaction.amount,
            sourceAccount.currency_code ?? "PHP",
            destination.currency_code ?? "PHP",
            (sourceAccount.exchange_rate ?? 1) / (destination.exchange_rate ?? 1),
          )
          : transaction.amount);
        impacts.push({ account_id: destination.id, amount: destinationAmount });
      }
    }
    if (!impacts.length) continue;
    items.push({
      date: transaction.date,
      scheduled_date: transaction.date,
      kind: transaction.kind,
      status: "confirmed",
      amount: transaction.amount,
      currency: accountsById.get(transaction.account_id)?.currency_code ?? "PHP",
      account_id: transaction.account_id,
      description: transaction.description || transaction.payee || transaction.kind,
      source: "transaction",
      impacts,
    });
  }

  const seriesById = new Map(series.map(rule => [rule.id, rule]));
  const occurrenceByKey = new Map(occurrences.map(item => [`${item.series_id}:${item.scheduled_date}`, item]));
  const recurringItems = upcomingOccurrences(series, occurrences, from, days);
  for (const item of recurringItems) {
    const key = `${item.series.id}:${item.scheduledDate}`;
    const recorded = recurringTransactions.get(key);
    if (recorded && recorded.date <= to) continue;
    const account = liquid(item.series.account_id);
    if (!account) continue;
    const overdue = item.scheduledDate < from;
    items.push({
      date: overdue ? from : item.scheduledDate,
      scheduled_date: item.scheduledDate,
      kind: item.series.kind,
      status: occurrenceByKey.get(key)?.status === "pending" ? "pending" : "estimated",
      amount: item.amount,
      currency: account.currency_code ?? "PHP",
      account_id: account.id,
      description: item.description,
      source: "recurring",
      impacts: [{ account_id: account.id, amount: item.series.kind === "income" ? item.amount : -item.amount }],
      overdue,
    });
  }
  for (const occurrence of occurrences) {
    if (occurrence.status !== "confirmed" || occurrence.scheduled_date < from || occurrence.scheduled_date > to) continue;
    const rule = seriesById.get(occurrence.series_id);
    if (!rule || recurringTransactions.has(`${rule.id}:${occurrence.scheduled_date}`)) continue;
    const account = liquid(rule.account_id);
    if (!account) continue;
    items.push({
      date: occurrence.scheduled_date,
      scheduled_date: occurrence.scheduled_date,
      kind: rule.kind,
      status: "confirmed",
      amount: occurrence.amount ?? rule.amount,
      currency: account.currency_code ?? "PHP",
      account_id: account.id,
      description: occurrence.description ?? rule.description,
      source: "recurring",
      impacts: [{ account_id: account.id, amount: rule.kind === "income" ? occurrence.amount ?? rule.amount : -(occurrence.amount ?? rule.amount) }],
    });
  }

  for (const schedule of loanSchedules) {
    const loanAccount = accountsById.get(schedule.account_id);
    if (!loanAccount) continue;
    const repaymentTransactions = transactions.filter(transaction =>
      transaction.kind === "transfer" && transaction.budget_effect === "loan_repayment" &&
      transaction.destination_account_id === schedule.account_id,
    );
    const payer = repaymentTransactions
      .filter(transaction => transaction.date <= from && liquid(transaction.account_id))
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    for (const installment of schedule.installments) {
      if (installment.due_date > to) continue;
      const recorded = repaymentTransactions.find(transaction =>
        transaction.date === installment.due_date && transaction.date <= to,
      );
      if (recorded) continue;
      const payerAccount = payer ? liquid(payer.account_id) : undefined;
      const amount = payerAccount
        ? convertCurrencyAmount(
          installment.payment,
          loanAccount.currency_code ?? "PHP",
          payerAccount.currency_code ?? "PHP",
          (loanAccount.exchange_rate ?? 1) / (payerAccount.exchange_rate ?? 1),
        )
        : installment.payment;
      const date = installment.due_date < from ? from : installment.due_date;
      items.push({
        date,
        scheduled_date: installment.due_date,
        kind: "repayment",
        status: "estimated",
        amount,
        currency: payerAccount?.currency_code ?? loanAccount.currency_code ?? "PHP",
        account_id: payerAccount?.id ?? schedule.account_id,
        description: `Loan repayment: ${loanAccount.name}`,
        source: "loan_schedule",
        impacts: payerAccount ? [{ account_id: payerAccount.id, amount: -amount }] : [],
        overdue: installment.due_date < from,
        unallocated: !payerAccount,
      });
    }
  }

  for (const change of scenarioChanges) {
    if (change.date < from || change.date > to) throw new Error("Scenario dates must fall within the forecast period.");
    const account = liquid(change.account_id);
    if (!account) throw new Error("Scenario changes require an accessible cash account.");
    items.push({
      date: change.date,
      scheduled_date: change.date,
      kind: change.kind,
      status: "estimated",
      amount: change.amount,
      currency: account.currency_code ?? "PHP",
      account_id: account.id,
      description: change.description,
      source: "scenario",
      impacts: [{ account_id: account.id, amount: change.kind === "income" ? change.amount : -change.amount }],
    });
  }
  return items;
}

function buildCashflowForecast(
  data: FinancialData,
  loanSchedules: LoanSchedule[],
  input: CashflowInput,
  scenarioChanges: SimulationChange[] = [],
) {
  const period = resolveCashflowWindow(input);
  const currency = data.preferences[0]?.default_currency ?? "PHP";
  const items = buildCashflowItems(
    data.accounts,
    data.recurringSeries,
    data.recurringOccurrences,
    data.transactions,
    loanSchedules,
    period,
    scenarioChanges,
  );
  const forecast = projectCashflow(
    data.accounts,
    data.transactions,
    period.from,
    period.to,
    currency,
    items,
  );
  return {
    ...forecast,
    period: { ...forecast.period, timezone: period.timezone, as_of: period.asOf },
    items: items.map(({ impacts: _impacts, ...item }) => item),
    unallocated_obligations: items.filter(item => item.unallocated).map(({ impacts: _impacts, ...item }) => item),
    data_quality: {
      accounts: data.accounts.length ? "available" : "missing",
      transaction_history: data.transactions.length ? "available" : "missing",
      recurring_rules: data.recurringSeries.length ? "available" : "missing",
      loan_schedules: loanSchedules.length ? "available" : "missing",
      default_currency: data.preferences.length ? "available" : "missing",
    },
  };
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
    readAll<Category>(client, "budget_categories", "id,name,group_id,description,notes,target_amount,target_period,warning_threshold,credit_card_account_id", ["id"]),
    readAll<Assignment>(client, "budget_assignments", "category_id,month,amount", ["category_id", "month"]),
    readAll<Transaction>(client, "budget_transactions", upcomingTransactionColumns, ["id"]),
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

async function loadCashflowData(client: SupabaseClient): Promise<{ data: FinancialData; loanSchedules: LoanSchedule[] }> {
  const [data, loanSchedules] = await Promise.all([
    loadFinancialData(client),
    readAll<LoanSchedule>(client, "budget_loan_schedules", "account_id,principal,annual_rate_bps,term_months,first_due_date,installments", ["account_id"]),
  ]);
  return { data, loanSchedules };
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
    credit_card_account_id: category.credit_card_account_id ?? null,
    name: category.credit_card_account_id
      ? `${data.accounts.find(account => account.id === category.credit_card_account_id)?.name ?? "Credit card"} Payment`
      : category.name,
    assigned: data.assignments.filter(assignment =>
      assignment.category_id === category.id && assignment.month.slice(0, 7) === budgetMonth,
    ).reduce((sum, assignment) => sum + assignment.amount, 0),
    ...categorySpendingStatus(category, budgetMonth, data.assignments, transactionsAsOf, data.accounts, currency, data.categories),
    ...(category.credit_card_account_id
      ? creditCardPaymentMetrics(budgetMonth, data.accounts, data.categories, data.assignments, transactionsAsOf, currency)
        .find(metrics => metrics.category_id === category.id)
      : {}),
  }));
  const cardPayments = creditCardPaymentMetrics(budgetMonth, data.accounts, data.categories, data.assignments, transactionsAsOf, currency);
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
    if (category.state !== "ok" && !category.credit_card_account_id) alerts.push({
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
  for (const payment of cardPayments) {
    if (payment.unfunded > 0 || payment.overpayment > 0) alerts.push({
      type: "credit_card_reserve_shortfall",
      severity: "warning",
      account_id: payment.account_id,
      account: data.accounts.find(account => account.id === payment.account_id)?.name ?? "Credit card",
      category_id: payment.category_id,
      reserved: payment.reserved,
      current_amount_owed: payment.owed,
      unfunded_remainder: payment.unfunded,
      payment_exceeds_reserve_by: payment.overpayment,
      currency,
      message: payment.overpayment > 0
        ? "Recorded card payments exceed the reserved amount; no other category was used."
        : "Some of this card balance is not covered by the payment reserve.",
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
    credit_card_payments: cardPayments,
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

  server.registerTool("get_liabilities", {
    description: "List credit card and loan balances, recorded payments, statement metadata and estimated loan installments. Amounts are native-currency integer minor units; schedules are not payment or payoff records.",
    inputSchema: z.object({
      timezone: z.string().min(1).max(100).optional(),
      as_of: z.iso.datetime({ offset: true }).optional(),
    }),
    annotations,
  }, async input => {
    const asOf = input.as_of ?? new Date().toISOString();
    const timezone = input.timezone ?? "UTC";
    const asOfDate = dateInTimezone(asOf, timezone);
    const [accounts, categories, assignments, transactions, schedules, preferences] = await Promise.all([
      readAll<LiabilityAccount>(client, "budget_accounts", `${accountColumns},statement_balance,statement_minimum_due,statement_date,statement_due_date,credit_limit`, ["id"]),
      readAll<Category>(client, "budget_categories", "id,name,group_id,description,notes,target_amount,target_period,warning_threshold,credit_card_account_id", ["id"]),
      readAll<Assignment>(client, "budget_assignments", "category_id,month,amount", ["category_id", "month"]),
      readAll<Transaction>(client, "budget_transactions", transactionColumns, ["id"]),
      readAll<LoanSchedule>(client, "budget_loan_schedules", "account_id,principal,annual_rate_bps,term_months,first_due_date,installments", ["account_id"]),
      readAll<{ default_currency: string }>(client, "budget_preferences", "default_currency", ["user_id"]),
    ]);
    const normalized = accounts.map(account => ({ ...account, exchange_rate: Number(account.exchange_rate) }));
    const history = transactions.filter(transaction => transaction.date <= asOfDate);
    const reserveCurrency = preferences[0]?.default_currency ?? "PHP";
    const cardReserves = new Map(creditCardPaymentMetrics(asOfDate.slice(0, 7), normalized, categories, assignments, history, reserveCurrency)
      .map(metrics => [metrics.account_id, metrics]));
    return jsonResult({
      as_of: new Date(asOf).toISOString(),
      as_of_date: asOfDate,
      timezone,
      liabilities: normalized.filter(account => account.type === "credit_card" || account.type === "loan").map(account => {
        const balance = accountBalance(account.id, history, normalized);
        const schedule = schedules.find(item => item.account_id === account.id);
        const remaining = schedule?.installments.filter(item => item.due_date >= asOfDate) ?? [];
        const last = schedule?.installments[schedule.installments.length - 1];
        const statementVisible = account.type === "credit_card" && (!account.statement_date || account.statement_date <= asOfDate);
        const missing = ["statement_balance", "statement_minimum_due", "statement_date", "statement_due_date", "credit_limit"]
          .filter(field => !statementVisible || account[field as keyof LiabilityAccount] == null);
        const stale = statementVisible && account.statement_date != null && (
          account.statement_date < new Date(new Date(`${asOfDate}T00:00:00Z`).valueOf() - 45 * 86400000).toISOString().slice(0, 10)
          || (account.statement_due_date != null && account.statement_due_date < asOfDate)
        );
        return {
          account_id: account.id,
          name: account.name,
          type: account.type,
          currency: account.currency_code ?? "PHP",
          current_balance: balance,
          outstanding_balance: Math.max(0, -balance),
          payment_reserve: account.type === "credit_card" ? {
            ...cardReserves.get(account.id),
            currency: reserveCurrency,
          } : null,
          statement: account.type === "credit_card" ? {
            balance: statementVisible ? account.statement_balance ?? null : null,
            minimum_due: statementVisible ? account.statement_minimum_due ?? null : null,
            statement_date: statementVisible ? account.statement_date ?? null : null,
            due_date: statementVisible ? account.statement_due_date ?? null : null,
            credit_limit: statementVisible ? account.credit_limit ?? null : null,
            missing_fields: missing,
            stale: Boolean(stale),
          } : null,
          recorded_payments: history.filter(tx => tx.kind === "transfer" && tx.destination_account_id === account.id).map(tx => ({
            transaction_id: tx.id, date: tx.date,
            amount: tx.destination_amount ?? null,
            source_amount: tx.amount, source_account_id: tx.account_id,
          })),
          schedule: schedule ? {
            status: "estimated_not_reconciled",
            installments: remaining,
            remaining_scheduled_terms: remaining.length,
            maturity_date: last?.due_date ?? null,
            final_scheduled_payment: last?.payment ?? null,
            monthly_obligation_freed_after_maturity: remaining.length && last ? last.payment : null,
          } : null,
        };
      }),
      notes: [
        "Current balances are signed ledger balances; positive balances are credits, not cash or available credit.",
        "Credit-card payment reserves are budget-category amounts, while statement balances and installment schedules are separate liability measures.",
        "Only transfers explicitly recorded as credit-card payments reduce the payment reserve; other incoming transfers are not classified as card payments.",
        "Schedules are estimates, not evidence of payment or payoff. A final scheduled payment does not establish that the debt is fully paid.",
        "Use get_upcoming_bills for recurring cash-flow items; debt payoff planning is tracked in issue #125.",
      ],
    });
  });

  server.registerTool("get_budget", {
    description: "Get monthly category assignments, activity, available funds and ready-to-assign in integer minor units of the default currency.",
    inputSchema: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).describe("Month in YYYY-MM format") }),
    annotations,
  }, async ({ month }) => {
    const [accounts, categories, groups, assignments, transactions, preferences] = await Promise.all([
      readAll<Account>(client, "budget_accounts", accountColumns, ["id"]),
      readAll<Category>(client, "budget_categories", "id,name,group_id,description,notes,target_amount,target_period,warning_threshold,credit_card_account_id", ["id"]),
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
      credit_card_payments: creditCardPaymentMetrics(month, normalized, categories, assignments, transactions, currency),
      categories: categories.map(category => ({
        ...category,
        name: category.credit_card_account_id
          ? `${normalized.find(account => account.id === category.credit_card_account_id)?.name ?? "Credit card"} Payment`
          : category.name,
        assigned: assignments.filter(a => a.category_id === category.id && a.month.slice(0, 7) === month).reduce((sum, a) => sum + a.amount, 0),
        ...categorySpendingStatus(category, month, assignments, transactions, normalized, currency, categories),
        ...(category.credit_card_account_id
          ? creditCardPaymentMetrics(month, normalized, categories, assignments, transactions, currency)
            .find(metrics => metrics.category_id === category.id)
          : {}),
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

  server.registerTool("get_upcoming_bills", {
    description: "List recurring bills and loan-schedule installments for a date range with recorded, skipped, pending, or estimated status. Also includes the earliest unresolved overdue recurring occurrence per series. Amounts and grouped totals use each account's currency in integer minor units. Set include_income to true to return upcoming income separately.",
    inputSchema: upcomingBillsSchema,
    annotations,
  }, async input => {
    const [accounts, categories, preferences, series, occurrences, transactions, loanSchedules] = await Promise.all([
      readAll<Account>(client, "budget_accounts", accountColumns, ["id"]),
      readAll<Category>(client, "budget_categories", "id,name,group_id,description,notes,target_amount,target_period,warning_threshold,credit_card_account_id", ["id"]),
      readAll<{ default_currency: string }>(client, "budget_preferences", "default_currency", ["user_id"]),
      readAll<RecurringSeries>(client, "budget_recurring_series", "id,account_id,category_id,kind,description,payee,amount,start_date,end_date,frequency,active", ["id"]),
      readAll<RecurringOccurrence>(client, "budget_recurring_occurrences", "series_id,scheduled_date,status,amount,description", ["scheduled_date", "series_id"]),
      readAll<Transaction>(client, "budget_transactions", upcomingTransactionColumns, ["id"]),
      readAll<LoanSchedule>(client, "budget_loan_schedules", "account_id,principal,annual_rate_bps,term_months,first_due_date,installments", ["account_id"]),
    ]);
    return jsonResult(buildUpcomingBills(
      accounts.map(account => ({ ...account, exchange_rate: Number(account.exchange_rate) })),
      categories,
      preferences,
      series,
      occurrences,
      transactions,
      loanSchedules,
      input,
    ));
  });

  server.registerTool("get_cashflow_forecast", {
    description: "Project liquid account balances, dated income and obligations, shortfalls, and high-impact items over 30, 60, 90, or a custom number of days. Amounts are integer minor units; foreign-currency balances use current rates.",
    inputSchema: cashflowSchema,
    annotations,
  }, async input => {
    const { data, loanSchedules } = await loadCashflowData(client);
    return jsonResult(buildCashflowForecast(data, loanSchedules, input));
  });

  server.registerTool("simulate_cashflow", {
    description: "Compare a read-only baseline cashflow forecast with hypothetical income, expense, or repayment changes. No budget records are written.",
    inputSchema: simulateCashflowSchema,
    annotations,
  }, async input => {
    const { data, loanSchedules } = await loadCashflowData(client);
    const { changes, ...forecastInput } = input;
    const baseline = buildCashflowForecast(data, loanSchedules, forecastInput);
    const scenario = buildCashflowForecast(data, loanSchedules, forecastInput, changes);
    const baselineDaily = baseline.daily as { date: string; balance: number }[];
    const scenarioDaily = scenario.daily as { date: string; balance: number }[];
    return jsonResult({
      baseline,
      scenario,
      impact: {
        ending_balance_change: scenario.ending_balance - baseline.ending_balance,
        lowest_balance_change: scenario.lowest_projected_balance.balance - baseline.lowest_projected_balance.balance,
        first_shortfall: {
          baseline: baseline.first_projected_shortfall,
          scenario: scenario.first_projected_shortfall,
        },
        daily_balance_changes: scenarioDaily.map((day, index) => ({
          date: day.date,
          balance_change: day.balance - baselineDaily[index].balance,
        })),
      },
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

  server.registerTool("preview_create_transaction", {
    description: "Preview an authorized transaction create and obtain a short-lived confirmation token. No money movement occurs in this step.",
    inputSchema: createTransactionSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, async input => {
    if (input.budget_effect === "credit_card_payment") {
      const { data: accounts, error: accountError } = await client.from("budget_accounts")
        .select("id,type").in("id", [input.account_id, input.destination_account_id!]);
      const source = accounts?.find(account => account.id === input.account_id);
      const destination = accounts?.find(account => account.id === input.destination_account_id);
      if (accountError || !source || !destination
        || !LIQUID_ACCOUNT_TYPES.has(source.type)
        || destination.type !== "credit_card") {
        return jsonResult({
          ok: false,
          error: { code: "validation", message: "A card payment must transfer from an eligible cash account to a credit card." },
        });
      }
    }
    const { data, error } = await client.rpc("preview_budget_mcp_create_transaction", { p_payload: input });
    if (error) return jsonResult({
      ok: false,
      error: { code: "server", message: "The write preview could not be completed." },
    });
    return writeResult(data);
  });

  server.registerTool("confirm_create_transaction", {
    description: "Confirm and execute a previously previewed create_transaction write. Retries with the same key and payload return the original result.",
    inputSchema: z.object({
      confirmation_token: z.uuid(),
      idempotency_key: z.string().min(8).max(200),
      payload: createTransactionSchema,
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async input => {
    const { data, error } = await client.rpc("execute_budget_mcp_create_transaction", {
      p_confirmation_token: input.confirmation_token,
      p_idempotency_key: input.idempotency_key,
      p_payload: input.payload,
    });
    if (error) return jsonResult({
      ok: false,
      error: { code: "retryable", message: "The write result is uncertain. Retry with the same idempotency key." },
    });
    return writeResult(data);
  });

  server.registerTool("preview_update_transaction", {
    description: "Preview an authorized transaction edit and obtain a short-lived confirmation token. No data changes in this step.",
    inputSchema: updateTransactionSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, async input => {
    const { data, error } = await client.rpc("preview_budget_mcp_update_transaction", { p_payload: input });
    if (error) return jsonResult({
      ok: false,
      error: { code: "server", message: "The write preview could not be completed." },
    });
    return writeResult(data);
  });

  server.registerTool("confirm_update_transaction", {
    description: "Confirm and execute a previously previewed update_transaction write. Retries with the same key and payload return the original result.",
    inputSchema: z.object({
      confirmation_token: z.uuid(),
      idempotency_key: z.string().min(8).max(200),
      payload: updateTransactionSchema,
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async input => {
    const { data, error } = await client.rpc("execute_budget_mcp_update_transaction", {
      p_confirmation_token: input.confirmation_token,
      p_idempotency_key: input.idempotency_key,
      p_payload: input.payload,
    });
    if (error) return jsonResult({
      ok: false,
      error: { code: "retryable", message: "The write result is uncertain. Query list_transactions, then retry with the same idempotency key." },
    });
    return writeResult(data);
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
