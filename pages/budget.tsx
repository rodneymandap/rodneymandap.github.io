import Head from "next/head";
import MonthPicker from "../components/month-picker";
import { createClient, Session, SupabaseClient } from "@supabase/supabase-js";
import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  Account, AccountType, ACCOUNT_TYPES, Assignment, BUDGET_COLORS, BUDGET_ICONS, BudgetColor, BudgetIcon, Category, CategoryGroup, DEFAULT_CATEGORIES, SavingsGoal, STARTER_CATEGORY_TEMPLATE, TargetPeriod, Transaction,
  accountBalance, categoryAvailable, categorySpendingStatus, creditCardPaymentMetrics, dashboardSummary, isLiability, monthlyCashflow, monthlyNetWorth, readyToAssign, savingsGoalMetrics, spendingInsights,
} from "../lib/budget";
import { BACKUP_COLLECTIONS, BackupCollection, BackupRecord, BudgetBackup, BudgetBackupPreview, validateBudgetBackup } from "../lib/budget-backup";
import LoanScheduleEditor from "../components/loan-schedule-editor";
import DebtPayoffPlanner from "../components/debt-payoff-planner";
import TransactionList from "../components/transaction-list";
import BudgetActionIcon from "../components/budget-action-icon";
import UpcomingBills from "../components/upcoming-bills";
import { RecurringOccurrence, RecurringSeries, UpcomingOccurrence } from "../lib/recurring";
import { LoanSchedule } from "../lib/loan-schedule";
import { LIQUID_ACCOUNT_TYPES } from "../lib/cashflow";
import BudgetReports from "../components/budget-reports";
import {
  BudgetPreferences, CURRENCIES, DEFAULT_BUDGET_PREFERENCES, LOCALES, convertCurrencyAmount, formatCompactCurrency,
  formatCurrency, formatCurrencyInput, formatDate, formatExchangeRate, parseCurrencyAmount, parseCurrencyBalance, parseCurrencyExpression, parseExchangeRate,
} from "../lib/budget-format";

const url = process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_COPILOT_LOCAL_BUDGET === "1" && typeof window !== "undefined"
  ? `${window.location.origin}/__local_supabase`
  : process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const client: SupabaseClient | null = url && key ? createClient(url, key) : null;
const typeLabel = (type: AccountType) => ACCOUNT_TYPES.find(item => item.value === type)?.label ?? "Other";
const accountBalanceLabel = (account: Account, balance: number, locale: string) => {
  const money = (amount: number) => formatCurrency(amount, account.currency_code ?? "PHP", locale);
  return isLiability(account.type) ? `${money(Math.abs(balance))} ${balance > 0 ? "credit" : "owed"}` : money(balance);
};
const transactionTitle = (transaction: Transaction) => transaction.description.trim() || (
  transaction.kind === "income" ? "Income" : transaction.kind === "expense" ? "Expense" : transaction.kind === "adjustment" ? "Balance adjustment" : "Transfer"
);
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const input = "budget-field w-full font-normal";
const button = "inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[#5e87d8] bg-[#4f73ba] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#6488d1] active:bg-[#3f62a3] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#75a7ff] disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[#34466a] bg-[#141f33] px-3 py-2 text-sm font-semibold text-[#d7e2f5] transition-colors hover:bg-[#1a2943] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#75a7ff] disabled:cursor-not-allowed disabled:opacity-50";
const panel = "budget-panel rounded-md border border-[#283a60] bg-[#111a2e]";
const themeKey = "budget-tracker-theme";
const viewStorageKey = "budget-tracker-view";
const visualColorStyles: Record<BudgetColor, { fill: string; dot: string; badge: string; swatch: string }> = {
  blue: { fill: "fill-blue-700 dark:fill-blue-400", dot: "bg-blue-700 dark:bg-blue-400", badge: "bg-blue-100 text-blue-900 dark:bg-blue-900/50 dark:text-blue-200", swatch: "bg-blue-700" },
  emerald: { fill: "fill-emerald-700 dark:fill-emerald-400", dot: "bg-emerald-700 dark:bg-emerald-400", badge: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200", swatch: "bg-emerald-700" },
  amber: { fill: "fill-amber-600 dark:fill-amber-400", dot: "bg-amber-600 dark:bg-amber-400", badge: "bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200", swatch: "bg-amber-600" },
  violet: { fill: "fill-violet-700 dark:fill-violet-400", dot: "bg-violet-700 dark:bg-violet-400", badge: "bg-violet-100 text-violet-900 dark:bg-violet-900/50 dark:text-violet-200", swatch: "bg-violet-700" },
  rose: { fill: "fill-rose-700 dark:fill-rose-400", dot: "bg-rose-700 dark:bg-rose-400", badge: "bg-rose-100 text-rose-900 dark:bg-rose-900/50 dark:text-rose-200", swatch: "bg-rose-700" },
  cyan: { fill: "fill-cyan-700 dark:fill-cyan-400", dot: "bg-cyan-700 dark:bg-cyan-400", badge: "bg-cyan-100 text-cyan-900 dark:bg-cyan-900/50 dark:text-cyan-200", swatch: "bg-cyan-700" },
  orange: { fill: "fill-orange-700 dark:fill-orange-400", dot: "bg-orange-700 dark:bg-orange-400", badge: "bg-orange-100 text-orange-900 dark:bg-orange-900/50 dark:text-orange-200", swatch: "bg-orange-700" },
};
const sectionPaths = {
  home: "M3 10.5 12 3l9 7.5 M5 9v11h14V9 M9 20v-6h6v6",
  dashboard: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  reports: "M4 19V5m0 14h16M8 15v-4m4 4V7m4 8V9",
  goals: "M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1 M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
  budget: "M4 4h16v16H4z M8 8h8 M8 12h3 M8 16h3 M15 12h1 M15 16h1",
  accounts: "M3 7h18v13H3z M3 7V4h15v3 M16 12h5v4h-5z",
  transactions: "M4 5h16M4 10h16M4 15h16M4 20h16",
  settings: "M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Zm0-6v2m0 15v2m9-9h-2M5 12H3m15.36-6.36-1.42 1.42M7.06 16.94l-1.42 1.42m12.72 0-1.42-1.42M7.06 7.06 5.64 5.64",
};
type BudgetView = "dashboard" | "reports" | "goals" | "budget" | "accounts" | "transactions" | "settings";
type BudgetFilter = "all" | "overspent" | "underfunded" | "available" | "to-fill";
const budgetFilterOptions: { value: BudgetFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "overspent", label: "Overspent" },
  { value: "underfunded", label: "Underfunded" },
  { value: "available", label: "Available" },
  { value: "to-fill", label: "To fill" },
];
const redesignedNavigation: { section: BudgetView; label: string }[] = [
  { section: "budget", label: "Plan" },
  { section: "dashboard", label: "Reflect" },
  { section: "transactions", label: "All Accounts" },
  { section: "reports", label: "Reports" },
  { section: "goals", label: "Goals" },
  { section: "settings", label: "Settings" },
];

function SectionIcon({ name, className = "h-5 w-5" }: { name: keyof typeof sectionPaths; className?: string }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={`${className} shrink-0`}><path d={sectionPaths[name]} /></svg>;
}

type ChartEntry = { id: string; label: string; amount: number; icon: BudgetIcon; color: BudgetColor };
type BudgetDrag = { kind: "group"; id: string } | { kind: "category"; id: string; groupId: string };
type PendingBudgetDrag = { item: BudgetDrag; pointerId: number; x: number; y: number; currentX: number; currentY: number; started: boolean };
type MobileAssignmentDraft = { categoryId: string; month: string; value: string; expectedAmount: number | null; error?: string };
type BudgetDrop = { id: string; groupId: string; index: number; placement: "before" | "after" | "inside" };
const isBudgetView = (value: unknown): value is BudgetView =>
  value === "dashboard" || value === "reports" || value === "goals" || value === "budget"
  || value === "accounts" || value === "transactions" || value === "settings";
function restoredBudgetView(value: unknown, redesign: boolean): BudgetView {
  return isBudgetView(value) && !(redesign && value === "accounts") ? value : redesign ? "budget" : "dashboard";
}
function initialBudgetView(redesign: boolean): BudgetView {
  if (typeof window === "undefined") return redesign ? "budget" : "dashboard";
  const params = new URLSearchParams(window.location.search);
  const requested = params.get("view");
  if (redesign && requested === "account" && params.get("budgetAccount")) return "accounts";
  if (requested === "transactions" || requested === "reports") return requested;
  if (isBudgetView(window.history.state?.budgetView)) return restoredBudgetView(window.history.state.budgetView, redesign);
  try {
    const saved = window.sessionStorage.getItem(viewStorageKey);
    return restoredBudgetView(saved, redesign);
  } catch {
    return redesign ? "budget" : "dashboard";
  }
}
const iconEmoji = (icon: BudgetIcon | undefined) => BUDGET_ICONS.find(item => item.value === icon)?.emoji ?? BUDGET_ICONS[0].emoji;
const colorValue = (color: string | undefined, fallback: BudgetColor = "blue"): BudgetColor =>
  BUDGET_COLORS.some(item => item.value === color) ? color as BudgetColor : fallback;
const compareBudgetOrder = (a: Category | CategoryGroup, b: Category | CategoryGroup) => {
  if (a.sort_order !== undefined || b.sort_order !== undefined) {
    return (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.id.localeCompare(b.id);
  }
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
};

function VisualMark({ icon, color, className = "" }: { icon: BudgetIcon; color: BudgetColor; className?: string }) {
  return <span aria-hidden="true" className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg ${visualColorStyles[color].badge} ${className}`}>{iconEmoji(icon)}</span>;
}

function VisualPickers({ icon, color, onIconChange, onColorChange, label }: {
  icon: BudgetIcon;
  color: BudgetColor;
  onIconChange: (value: BudgetIcon) => void;
  onColorChange: (value: BudgetColor) => void;
  label: string;
}) {
  return <div className="grid gap-4 sm:grid-cols-2">
    <label className="grid min-w-0 gap-2 text-sm font-medium">{label} icon
      <select className={input} value={icon} onChange={event => onIconChange(event.target.value as BudgetIcon)}>
        {BUDGET_ICONS.map(item => <option key={item.value} value={item.value}>{item.emoji} {item.label}</option>)}
      </select>
    </label>
    <label className="grid min-w-0 gap-2 text-sm font-medium">{label} color
      <span className="flex min-w-0 items-center gap-2"><span aria-hidden="true" className={`h-5 w-5 shrink-0 rounded-full ring-1 ring-black/10 ${visualColorStyles[color].swatch}`} />
        <select className={input} value={color} onChange={event => onColorChange(event.target.value as BudgetColor)}>
          {BUDGET_COLORS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </span>
    </label>
  </div>;
}

function usePrefersReducedMotion() {
  const [reducedMotion, setReducedMotion] = useState(true);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(preference.matches);
    update();
    preference.addEventListener?.("change", update);
    return () => preference.removeEventListener?.("change", update);
  }, []);
  return reducedMotion;
}
const monthLabel = (month: string, locale: string, includeYear = true) => new Intl.DateTimeFormat(locale, {
  month: "short", year: includeYear ? "numeric" : undefined, timeZone: "UTC",
}).format(new Date(`${month}-01T00:00:00Z`));

function Trend({ change, text, inverse = false }: { change: number | null; text: string; inverse?: boolean }) {
  if (change === null) return <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">Not enough data to compare</p>;
  const positive = inverse ? change < 0 : change > 0;
  return <p className={`mt-1 text-xs font-medium ${change === 0 ? "text-slate-600 dark:text-slate-300" : positive ? "text-emerald-800 dark:text-emerald-300" : "text-red-800 dark:text-red-300"}`}>
    {change > 0 ? "▲ Increased" : change < 0 ? "▼ Decreased" : "— No change"} {text} vs previous month
  </p>;
}

function DashboardSkeleton() {
  return <div role="status" aria-label="Loading budget" className="mt-8 space-y-4">
    <span className="sr-only">Loading budget…</span>
    <div aria-hidden="true" className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      {[0, 1, 2, 3].map(index => <div key={index} className={`${panel} animate-pulse p-5 motion-reduce:animate-none`}><div className="h-4 w-24 rounded bg-slate-200 dark:bg-slate-700" /><div className="mt-4 h-7 w-32 max-w-full rounded bg-slate-200 dark:bg-slate-700" /></div>)}
    </div>
    <div aria-hidden="true" className={`${panel} h-64 animate-pulse bg-slate-200 motion-reduce:animate-none dark:bg-slate-700`} />
  </div>;
}

function NetWorthChart({ months, money, compactMoney, locale }: {
  months: ReturnType<typeof monthlyNetWorth>; money: (amount: number) => string;
  compactMoney: (amount: number) => string; locale: string;
}) {
  return <figure aria-label="Net worth by month" className="mt-4">
    {months.length === 0 ? <p className="text-sm text-slate-600 dark:text-slate-300">No balance history for these months.</p> : <>
      <ResponsiveContainer width="100%" height={240} minWidth={0}>
        <LineChart data={months} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} stroke="currentColor" strokeDasharray="3 4" className="text-slate-200 dark:text-slate-700" />
          <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "currentColor", fontSize: 11 }} tickFormatter={value => monthLabel(value, locale, false)} interval={0} />
          <YAxis width={48} axisLine={false} tickLine={false} tick={{ fill: "currentColor", fontSize: 11 }} tickFormatter={compactMoney} />
          <Tooltip content={({ active, payload }) => active && payload?.length ? <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-md dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">{monthLabel(payload[0].payload.month, locale)}: {money(Number(payload[0].value))}</div> : null} />
          <Line type="linear" dataKey="balance" name="Net worth" stroke="currentColor" strokeWidth={2} className="text-blue-700 dark:text-blue-400" isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
      <div className="sr-only"><table><caption>Month-end net worth</caption><thead><tr><th>Month</th><th>Net worth</th></tr></thead><tbody>{months.map(month => <tr key={month.month}><th scope="row">{monthLabel(month.month, locale)}</th><td>{money(month.balance)}</td></tr>)}</tbody></table></div>
    </>}
  </figure>;
}

function CashflowChart({ months, onAddTransaction, money, compactMoney, locale, animate }: {
  months: ReturnType<typeof monthlyCashflow>; onAddTransaction: React.MouseEventHandler<HTMLButtonElement>; money: (amount: number) => string;
  compactMoney: (amount: number) => string; locale: string; animate: boolean;
}) {
  const hasActivity = months.some(month => month.income > 0 || month.expenses > 0);
  return <figure aria-label="Cashflow by month" className="mt-4">
    <figcaption className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
      <span>{monthLabel(months[0].month, locale)} – {monthLabel(months[months.length - 1].month, locale)}</span>
      <span className="flex gap-3"><span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-700 dark:bg-emerald-400" />Income</span><span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-rose-700 dark:bg-rose-400" />Expenses</span></span>
    </figcaption>
    {!hasActivity ? <div className="grid justify-items-start gap-3"><span aria-hidden="true" className="text-3xl">📈</span><p className="text-sm text-slate-600 dark:text-slate-300">No income or expenses in these six months.</p><button type="button" className={button} onClick={onAddTransaction}>Record income or expenses</button></div> : <>
      <ResponsiveContainer width="100%" height={240} minWidth={0}>
        <BarChart data={months} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} stroke="currentColor" strokeDasharray="3 4" className="text-slate-200 dark:text-slate-700" />
          <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "currentColor", fontSize: 11 }} tickFormatter={value => monthLabel(value, locale, false)} interval={0} minTickGap={0} />
          <YAxis width={48} domain={[0, "auto"]} axisLine={false} tickLine={false} tick={{ fill: "currentColor", fontSize: 11 }} tickFormatter={compactMoney} />
          <Tooltip cursor={false} content={({ active, payload }) => active && payload?.length ? <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-md dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
            <p className="mb-1 font-semibold">{monthLabel(payload[0].payload.month, locale)}</p>
            <p>Income: {money(payload[0].payload.income)}</p><p>Expenses: {money(payload[0].payload.expenses)}</p><p className="font-semibold">Cashflow: {money(payload[0].payload.cashflow)}</p>
          </div> : null} />
          <Bar dataKey="income" name="Income" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={animate} animationDuration={450} className="fill-emerald-700 dark:fill-emerald-400" />
          <Bar dataKey="expenses" name="Expenses" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={animate} animationDuration={450} className="fill-rose-700 dark:fill-rose-400" />
        </BarChart>
      </ResponsiveContainer>
      <div className="sr-only"><table><caption>Monthly income, expenses, and net cashflow</caption><thead><tr><th>Month</th><th>Income</th><th>Expenses</th><th>Cashflow</th></tr></thead>
        <tbody>{months.map(month => <tr key={month.month}><th scope="row">{monthLabel(month.month, locale)}</th><td>{money(month.income)}</td><td>{money(month.expenses)}</td><td>{money(month.cashflow)}</td></tr>)}</tbody>
      </table></div>
    </>}
  </figure>;
}

function SpendingChart({ entries, onAddTransaction, money, locale, animate }: {
  entries: ChartEntry[]; onAddTransaction: React.MouseEventHandler<HTMLButtonElement>; money: (amount: number) => string; locale: string; animate: boolean;
}) {
  const total = entries.reduce((sum, entry) => sum + entry.amount, 0);
  const share = (amount: number) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(amount / total);
  return <figure aria-label="Spending by category" className="mt-4">
    <figcaption className="sr-only">Expense distribution for the selected month</figcaption>
    {total === 0 ? <div className="grid justify-items-start gap-3"><span aria-hidden="true" className="text-3xl">🪴</span><p className="text-sm text-slate-600 dark:text-slate-300">No expenses in this month.</p><button type="button" className={button} onClick={onAddTransaction}>Add an expense</button></div> : <>
      <div className="relative">
        <ResponsiveContainer width="100%" height={240} minWidth={0}>
          <PieChart accessibilityLayer>
            <Pie data={entries} dataKey="amount" nameKey="label" innerRadius="60%" outerRadius="85%" paddingAngle={entries.length > 1 ? 2 : 0} stroke="none" isAnimationActive={animate} animationDuration={450}>
              {entries.map(entry => <Cell key={entry.id} className={visualColorStyles[entry.color].fill} />)}
            </Pie>
            <Tooltip content={({ active, payload }) => active && payload?.length ? <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-md dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"><p>{payload[0].name}</p><p className="font-semibold tabular-nums">{money(Number(payload[0].value))} · {share(Number(payload[0].value))}</p></div> : null} />
          </PieChart>
        </ResponsiveContainer>
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><span className="text-xs text-slate-600 dark:text-slate-300">Total expenses</span><span className="mt-1 text-base font-semibold tabular-nums">{money(total)}</span></div>
      </div>
      <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
        {entries.map(entry => <li key={entry.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm">
          <span className="flex min-w-0 items-center gap-2"><VisualMark icon={entry.icon} color={entry.color} className="h-7 w-7 rounded-lg text-sm" /><span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-sm ${visualColorStyles[entry.color].dot}`} /><span className="min-w-0 break-words">{entry.label}</span></span>
          <span className="flex gap-3 tabular-nums"><span className="text-slate-600 dark:text-slate-300">{share(entry.amount)}</span><span className="font-semibold">{money(entry.amount)}</span></span>
        </li>)}
      </ul>
    </>}
  </figure>;
}

function GoalProgressRing({ name, progress }: { name: string; progress: number }) {
  return <div role="progressbar" aria-label={`${name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-valuetext={`${progress}% complete`} className="relative h-16 w-16 shrink-0">
    <svg aria-hidden="true" viewBox="0 0 40 40" className="h-full w-full -rotate-90">
      <circle cx="20" cy="20" r="16" fill="none" stroke="currentColor" strokeWidth="4" className="text-slate-200 dark:text-slate-700" />
      <circle cx="20" cy="20" r="16" fill="none" stroke="currentColor" strokeWidth="4" strokeDasharray="100.53" strokeDashoffset={100.53 * (1 - progress / 100)} strokeLinecap="round" className={`transition-[stroke-dashoffset] duration-500 motion-reduce:transition-none ${progress === 100 ? "text-emerald-600 dark:text-emerald-400" : "text-blue-700 dark:text-blue-400"}`} />
    </svg>
    <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-xs font-bold tabular-nums">{progress}%</span>
  </div>;
}

async function readAll<T>(db: SupabaseClient, table: string, columns: string, order: string): Promise<T[]> {
  const rows: T[] = [];
  let total: number;
  do {
    let query = db.from(table).select(columns, { count: "exact" }).order(order);
    if (table === "budget_categories" || table === "budget_category_groups") query = query.order("id");
    if (table === "budget_assignments") query = query.order("month");
    if (table === "budget_recurring_occurrences") query = query.order("series_id");
    const result = await query.range(rows.length, rows.length + 999);
    if (result.error) throw new Error(result.error.message);
    if (result.count === null || (!result.data.length && rows.length < result.count)) {
      throw new Error(`Could not load all ${table} records.`);
    }
    rows.push(...result.data as T[]);
    total = result.count;
  } while (rows.length < total);
  return rows;
}

export function BudgetApp({ redesign = false }: { redesign?: boolean } = {}) {
  const reducedMotion = usePrefersReducedMotion();
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [loadingBudget, setLoadingBudget] = useState(true);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [inlineDrafts, setInlineDrafts] = useState<Record<string, string>>({});
  const [inlineErrors, setInlineErrors] = useState<Record<string, string>>({});
  const [activeInlineEdit, setActiveInlineEdit] = useState("");
  const [reorderAnnouncement, setReorderAnnouncement] = useState("");
  const [draggingItem, setDraggingItem] = useState("");
  const [dragTarget, setDragTarget] = useState("");
  const [dragPlacement, setDragPlacement] = useState<"before" | "after" | "inside">("before");
  const inlineSaveLock = useRef(false);
  const activeDrag = useRef<PendingBudgetDrag | null>(null);
  const dragPreview = useRef<HTMLDivElement | null>(null);
  const suppressDragClick = useRef("");
  const groupDetails = useRef(new Map<string, HTMLDetailsElement>());
  const categoryRows = useRef(new Map<string, HTMLElement>());
  const mobileCategoryRows = useRef(new Map<string, HTMLButtonElement>());
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [groups, setGroups] = useState<CategoryGroup[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [recurringSeries, setRecurringSeries] = useState<RecurringSeries[]>([]);
  const [recurringOccurrences, setRecurringOccurrences] = useState<RecurringOccurrence[]>([]);
  const [loanSchedules, setLoanSchedules] = useState<LoanSchedule[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [month, setMonth] = useState(today().slice(0, 7));
  const [dashboardMonth, setDashboardMonth] = useState(today().slice(0, 7));
  const [accountName, setAccountName] = useState("");
  const [accountType, setAccountType] = useState<AccountType>("other");
  const [editAccountIcon, setEditAccountIcon] = useState<BudgetIcon>("wallet");
  const [editAccountColor, setEditAccountColor] = useState<BudgetColor>("emerald");
  const [editAccountType, setEditAccountType] = useState<AccountType>("other");
  const [editingType, setEditingType] = useState(false);
  const [editingAppearance, setEditingAppearance] = useState(false);
  const [openingBalance, setOpeningBalance] = useState("");
  const [openingCategory, setOpeningCategory] = useState("");
  const [createAccountOpen, setCreateAccountOpen] = useState(false);
  const accountDialogRef = useRef<HTMLDialogElement>(null);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);
  const accountDialogWasOpen = useRef(false);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [collapsedAccountGroups, setCollapsedAccountGroups] = useState<Set<string>>(() => new Set());
  const [renameAccount, setRenameAccount] = useState("");
  const [editingAccount, setEditingAccount] = useState(false);
  const accountDetailsRef = useRef<HTMLElement>(null);
  const [categoryName, setCategoryName] = useState("");
  const [newCategoryGroup, setNewCategoryGroup] = useState("");
  const [groupName, setGroupName] = useState("");
  const [createCategoryForm, setCreateCategoryForm] = useState<"category" | "group" | null>(null);
  const createDialogRef = useRef<HTMLDialogElement>(null);
  const createTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [selectedCategory, setSelectedCategory] = useState("");
  const categoryDetailsRef = useRef<HTMLElement>(null);
  const mobileCategoryDialogRef = useRef<HTMLDialogElement>(null);
  const mobileCategoryTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mobileTargetWasOpen = useRef(false);
  const [mobileCategoryOpen, setMobileCategoryOpen] = useState(false);
  const [mobileTargetOpen, setMobileTargetOpen] = useState(false);
  const [mobilePlanMenu, setMobilePlanMenu] = useState(false);
  const [mobilePlanScreen, setMobilePlanScreen] = useState<"manage" | "reorder" | null>(null);
  const mobilePlanMenuRef = useRef<HTMLDivElement>(null);
  const mobilePlanMenuButtonRef = useRef<HTMLButtonElement>(null);
  const mobilePlanDialogRef = useRef<HTMLDialogElement>(null);
  const mobilePlanScrollRef = useRef<HTMLDivElement>(null);
  const [mobileAssignmentKey, setMobileAssignmentKey] = useState("");
  const [mobileAssignmentDrafts, setMobileAssignmentDrafts] = useState<Record<string, MobileAssignmentDraft>>({});
  const [detailName, setDetailName] = useState("");
  const [detailIcon, setDetailIcon] = useState<BudgetIcon>("tag");
  const [detailColor, setDetailColor] = useState<BudgetColor>("blue");
  const [detailGroup, setDetailGroup] = useState("");
  const [detailDescription, setDetailDescription] = useState("");
  const [detailNotes, setDetailNotes] = useState("");
  const [detailTarget, setDetailTarget] = useState("");
  const [detailPeriod, setDetailPeriod] = useState<TargetPeriod>("monthly");
  const [detailThreshold, setDetailThreshold] = useState("75");
  const [coverSource, setCoverSource] = useState("");
  const [goalFormOpen, setGoalFormOpen] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState("");
  const [goalName, setGoalName] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [goalDeadline, setGoalDeadline] = useState("");
  const [goalSourceType, setGoalSourceType] = useState<"category" | "account">("category");
  const [goalCategoryId, setGoalCategoryId] = useState("");
  const [goalAccountId, setGoalAccountId] = useState("");
  const [goalNotice, setGoalNotice] = useState("");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [payee, setPayee] = useState("");
  const [date, setDate] = useState(today());
  const [kind, setKind] = useState<"income" | "expense" | "transfer">("expense");
  const [destination, setDestination] = useState("");
  const [budgetEffect, setBudgetEffect] = useState<"none" | "loan_disbursement" | "loan_repayment" | "credit_card_payment">("none");
  const [category, setCategory] = useState("");
  const [frequency, setFrequency] = useState<"" | RecurringSeries["frequency"]>("");
  const [recurringEnd, setRecurringEnd] = useState("");
  const [transactionOpen, setTransactionOpen] = useState(false);
  const [transactionAccountId, setTransactionAccountId] = useState("");
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const transactionDialogRef = useRef<HTMLDialogElement>(null);
  const transactionTriggerRef = useRef<HTMLButtonElement>(null);
  const transactionDialogWasOpen = useRef(false);
  const [assignAmount, setAssignAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<BudgetView>(() => initialBudgetView(redesign));
  const [budgetFilter, setBudgetFilter] = useState<BudgetFilter>("all");
  const [selectedCategories, setSelectedCategories] = useState<Set<string>>(() => new Set());
  const [reconcileAccount, setReconcileAccount] = useState("");
  const [actualBalance, setActualBalance] = useState("");
  const [reconcileCategory, setReconcileCategory] = useState("");
  const [reconcileNotice, setReconcileNotice] = useState("");
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [themeError, setThemeError] = useState("");
  const [onboardingUser, setOnboardingUser] = useState("");
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [preferences, setPreferences] = useState<BudgetPreferences>(DEFAULT_BUDGET_PREFERENCES);
  const [backupPreview, setBackupPreview] = useState<BudgetBackupPreview | null>(null);
  const [pendingBackup, setPendingBackup] = useState<BudgetBackup | null>(null);
  const [backupFileName, setBackupFileName] = useState("");
  const [backupError, setBackupError] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoreConfirmed, setRestoreConfirmed] = useState(false);
  const backupInput = useRef<HTMLInputElement>(null);
  const [newAccountCurrency, setNewAccountCurrency] = useState("PHP");
  const [newAccountRate, setNewAccountRate] = useState("1");
  const [editAccountCurrency, setEditAccountCurrency] = useState("PHP");
  const [editAccountRate, setEditAccountRate] = useState("1");
  const [editingCurrency, setEditingCurrency] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState("");
  const [viewStorageError, setViewStorageError] = useState("");
  const previousUserId = useRef<string | null | undefined>(undefined);
  const userId = session?.user.id ?? "";

  const money = (amount: number, currency = preferences.default_currency) => formatCurrency(amount, currency, preferences.locale);
  const compactMoney = (amount: number) => formatCompactCurrency(amount, preferences.default_currency, preferences.locale);
  const dateLabel = (date: string) => formatDate(date, preferences.locale);
  const currencyInputLabel = (currency: string) => `Amount (${currency})`;

  function navigate(next: BudgetView, accountId?: string, clearRegisterFilters = false) {
    setView(next);
    const url = new URL(window.location.href);
    if (redesign && clearRegisterFilters) {
      for (const key of ["q", "from", "to", "account", "category", "type"]) url.searchParams.delete(key);
    }
    if (redesign && next === "accounts" && accountId) {
      url.searchParams.set("view", "account");
      url.searchParams.set("budgetAccount", accountId);
    } else if (next === "transactions" || next === "reports") url.searchParams.set("view", next);
    else url.searchParams.delete("view");
    if (next !== "accounts" || !accountId) url.searchParams.delete("budgetAccount");
    window.history.pushState({ ...window.history.state, budgetView: next }, "", url);
    if (redesign && clearRegisterFilters) window.dispatchEvent(new Event("budget-register-navigation"));
  }

  useEffect(() => {
    const sync = () => {
      const saved = window.history.state?.budgetView;
      const params = new URLSearchParams(window.location.search);
      const requested = params.get("view");
      const accountId = redesign && requested === "account" ? params.get("budgetAccount") : null;
      if (redesign) {
        setSelectedAccountId(accountId ?? "");
        setEditingAccount(false); setEditingType(false); setEditingCurrency(false); setEditingAppearance(false);
        setReconcileAccount(""); setError("");
      }
      setView(accountId ? "accounts" : requested === "transactions" || requested === "reports" ? requested
        : restoredBudgetView(saved, redesign));
    };
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("view");
    const accountId = redesign && requested === "account" ? params.get("budgetAccount") : null;
    if (accountId) setSelectedAccountId(accountId);
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [redesign]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(viewStorageKey, view);
      setViewStorageError("");
    } catch {
      setViewStorageError("The active section could not be saved for this tab; it will not be restored after a reload.");
    }
  }, [view]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(themeKey);
      if (saved === "light" || saved === "dark") setTheme(saved);
    } catch {
      setThemeError("Theme preference is unavailable; changes apply only for this visit.");
    }
  }, []);

  useEffect(() => {
    const userId = session?.user.id ?? "";
    setOnboardingUser(userId);
    if (!userId) {
      setOnboardingDismissed(false);
      return;
    }
    try {
      setOnboardingDismissed(window.localStorage.getItem(`budget-onboarding-dismissed-${userId}`) === "true");
    } catch {
      setOnboardingDismissed(false);
    }
  }, [session?.user.id]);

  function dismissOnboarding() {
    setOnboardingDismissed(true);
    if (!session) return;
    try {
      window.localStorage.setItem(`budget-onboarding-dismissed-${session.user.id}`, "true");
    } catch {
      setOnboardingDismissed(true);
    }
  }

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    try {
      window.localStorage.setItem(themeKey, next);
      setThemeError("");
    } catch {
      setThemeError("Could not save your theme preference; the change applies only for this visit.");
    }
  }

  async function signOut() {
    const result = await client!.auth.signOut();
    if (result.error) setError(result.error.message);
  }

  useEffect(() => {
    if (!client) { setChecking(false); return; }
    client.auth.getSession().then(({ data, error: authError }) => {
      if (authError) setError(authError.message);
      setSession(data.session);
      setChecking(false);
    });
    const { data: subscription } = client.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => subscription.subscription.unsubscribe();
  }, []);

  const load = useCallback(async () => {
    if (!client || !userId) return;
    const { data: allowed, error: accessError } = await client.rpc("is_budget_owner");
    if (accessError || !allowed) {
      setAuthorized(false);
      setError(accessError?.message || "This account is not authorized to use the tracker.");
      return;
    }
    let loadedAccounts: Account[], loadedCategories: Category[], loadedGroups: CategoryGroup[], loadedTransactions: Transaction[], loadedAssignments: Assignment[], loadedSchedules: LoanSchedule[], loadedGoals: SavingsGoal[], loadedPreferences: BudgetPreferences[], loadedRecurring: RecurringSeries[], loadedOccurrences: RecurringOccurrence[];
    try {
      [loadedAccounts, loadedCategories, loadedGroups, loadedTransactions, loadedAssignments, loadedSchedules, loadedGoals, loadedPreferences, loadedRecurring, loadedOccurrences] = await Promise.all([
        readAll<Account>(client, "budget_accounts", "id,name,type,icon,color,currency_code,exchange_rate,exchange_rate_updated_at", "id"),
        readAll<Category>(client, "budget_categories", "id,name,icon,color,group_id,description,notes,target_amount,target_period,warning_threshold,sort_order,credit_card_account_id", "sort_order"),
        readAll<CategoryGroup>(client, "budget_category_groups", "id,name,sort_order,system_key", "sort_order"),
        readAll<Transaction>(client, "budget_transactions", "id,account_id,destination_account_id,category_id,date,description,payee,amount,kind,adjustment_direction,budget_effect,base_amount,exchange_rate_snapshot,exchange_rate_date,conversion_source,destination_amount,destination_base_amount,destination_exchange_rate_snapshot,destination_exchange_rate_date,recurring_series_id,recurring_scheduled_date,protected_reason,credit_card_reserve_eligible", "id"),
        readAll<Assignment>(client, "budget_assignments", "category_id,month,amount", "category_id"),
        readAll<LoanSchedule>(client, "budget_loan_schedules", "account_id,principal,annual_rate_bps,term_months,first_due_date,installments", "account_id"),
        readAll<SavingsGoal>(client, "budget_savings_goals", "id,name,target_amount,deadline,category_id,account_id,archived_at,created_at", "deadline"),
        readAll<BudgetPreferences>(client, "budget_preferences", "default_currency,locale,first_day_of_week", "user_id"),
        readAll<RecurringSeries>(client, "budget_recurring_series", "id,account_id,category_id,kind,description,payee,amount,start_date,end_date,frequency,active", "id"),
        readAll<RecurringOccurrence>(client, "budget_recurring_occurrences", "series_id,scheduled_date,status,amount,description", "scheduled_date"),
      ]);
    } catch (loadError) {
      setAuthorized(false);
      setError(loadError instanceof Error ? loadError.message : "Could not load the budget.");
      return;
    }
    if (loadedCategories.length === 0) {
      const { error: seedError } = await client.from("budget_categories").upsert(
        DEFAULT_CATEGORIES.map((name, sort_order) => ({ user_id: userId, name, sort_order })),
        { onConflict: "user_id,name", ignoreDuplicates: true },
      );
      if (seedError) { setError(seedError.message); return; }
      try {
        [loadedCategories, loadedGroups] = await Promise.all([
          readAll<Category>(client, "budget_categories", "id,name,icon,color,group_id,description,notes,target_amount,target_period,warning_threshold,sort_order,credit_card_account_id", "sort_order"),
          readAll<CategoryGroup>(client, "budget_category_groups", "id,name,sort_order,system_key", "sort_order"),
        ]);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Could not load the budget.");
        return;
      }
    }
    const savedPreferences = loadedPreferences[0];
    const nextPreferences = savedPreferences
      ? { ...savedPreferences, first_day_of_week: Number(savedPreferences.first_day_of_week) as 0 | 1 }
      : DEFAULT_BUDGET_PREFERENCES;
    setPreferences(nextPreferences);
    setNewAccountCurrency(nextPreferences.default_currency);
    setAccounts(loadedAccounts.map(account => ({
      ...account,
      currency_code: account.currency_code ?? "PHP",
      exchange_rate: Number(account.exchange_rate ?? 1),
    })).sort((a, b) => a.name.localeCompare(b.name)));
    setCategories(loadedCategories.sort(compareBudgetOrder));
    setSelectedCategories(current => new Set([...current].filter(id => loadedCategories.some(category => category.id === id))));
    setGoals(loadedGoals.sort((a, b) => a.deadline.localeCompare(b.deadline) || a.name.localeCompare(b.name)));
    setGroups(loadedGroups.sort(compareBudgetOrder));
    setTransactions(loadedTransactions.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)));
    setRecurringSeries(loadedRecurring);
    setRecurringOccurrences(loadedOccurrences);
    setAssignments(loadedAssignments);
    setLoanSchedules(loadedSchedules);
    setAuthorized(true);
  }, [userId]);

  useEffect(() => {
    if (checking) return;
    const previous = previousUserId.current;
    const userChanged = previous !== undefined && previous !== userId;
    previousUserId.current = userId;

    if (!userChanged) {
      if (userId) {
        setLoadingBudget(true);
        void load().finally(() => setLoadingBudget(false));
      }
      return;
    }

    setAuthorized(false);
    setAccounts([]); setCategories([]); setGoals([]); setGroups([]); setTransactions([]); setAssignments([]); setLoanSchedules([]); setRecurringSeries([]); setRecurringOccurrences([]);
    setPreferences(DEFAULT_BUDGET_PREFERENCES); setNewAccountCurrency(DEFAULT_BUDGET_PREFERENCES.default_currency); setNewAccountRate("1");
    setBackupPreview(null); setPendingBackup(null); setBackupFileName(""); setBackupError(""); setBackupBusy(false); setRestoreConfirmed(false);
    if (backupInput.current) backupInput.current.value = "";
    setEditingCurrency(false);
    setSelectedCategory(""); setSelectedCategories(new Set()); setNewCategoryGroup(""); setCreateCategoryForm(null);
    setInlineDrafts({}); setInlineErrors({}); setReorderAnnouncement(""); setDraggingItem(""); setDragTarget(""); activeDrag.current = null;
    setMobileAssignmentDrafts({}); setMobileAssignmentKey(""); setMobileCategoryOpen(false); setMobileTargetOpen(false); setMobilePlanMenu(false); setMobilePlanScreen(null);
    setGoalFormOpen(false); setEditingGoalId(""); setGoalName(""); setGoalTarget(""); setGoalDeadline(""); setGoalCategoryId(""); setGoalAccountId(""); setGoalNotice("");
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("view");
    const accountId = redesign && requested === "account" ? params.get("budgetAccount") : null;
    setView(accountId ? "accounts" : requested === "transactions" || requested === "reports" ? requested : redesign ? "budget" : "dashboard");
    setReconcileAccount(""); setActualBalance(""); setReconcileCategory(""); setReconcileNotice("");
    setAccountName(""); setAccountType("other"); setEditAccountIcon("wallet"); setEditAccountColor("emerald"); setEditingType(false); setEditingAppearance(false); setOpeningBalance(""); setOpeningCategory(""); setCreateAccountOpen(false); setSelectedAccountId(accountId ?? ""); setRenameAccount(""); setEditingAccount(false);
    accountDialogWasOpen.current = false;
    setTransactionOpen(false); setAmount(""); setDescription(""); setPayee(""); setDate(today()); setKind("expense"); setDestination(""); setBudgetEffect("none"); setCategory(""); setFrequency(""); setRecurringEnd("");
    transactionDialogWasOpen.current = false;
    if (userId) {
      setLoadingBudget(true);
      void load().finally(() => setLoadingBudget(false));
    } else {
      setLoadingBudget(false);
    }
  }, [checking, userId, load, redesign]);

  useEffect(() => {
    if (selectedCategory && !mobileCategoryOpen && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 1279px)").matches) {
      categoryDetailsRef.current?.scrollIntoView({ block: "start" });
    }
  }, [selectedCategory, mobileCategoryOpen]);

  useEffect(() => {
    const dialog = mobileCategoryDialogRef.current;
    if (!dialog) return;
    if (mobileCategoryOpen && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLButtonElement>("button")?.focus();
    } else if (!mobileCategoryOpen && dialog.open) {
      dialog.close();
      mobileCategoryTriggerRef.current?.focus({ preventScroll: true });
      mobileCategoryTriggerRef.current = null;
    }
  }, [mobileCategoryOpen]);

  useEffect(() => {
    if (mobileCategoryOpen && mobileTargetOpen) {
      mobileCategoryDialogRef.current?.querySelector<HTMLInputElement>("form input")?.focus();
    } else if (mobileCategoryOpen && mobileTargetWasOpen.current) {
      mobileCategoryDialogRef.current?.querySelector<HTMLButtonElement>("[data-mobile-target-trigger]")?.focus();
    }
    mobileTargetWasOpen.current = mobileTargetOpen;
  }, [mobileCategoryOpen, mobileTargetOpen]);

  useEffect(() => {
    const dialog = createDialogRef.current;
    if (!dialog) return;
    if (createCategoryForm && !dialog.open) {
      dialog.showModal();
      dialog.querySelector("input")?.focus();
    } else if (!createCategoryForm && dialog.open) {
      dialog.close();
    }
    if (!createCategoryForm && !busy && createTriggerRef.current) {
      createTriggerRef.current.focus();
      createTriggerRef.current = null;
    }
  }, [createCategoryForm, busy]);

  useEffect(() => {
    if (!mobilePlanMenu) return;
    const dismiss = (event: PointerEvent) => {
      if (!mobilePlanMenuRef.current?.contains(event.target as Node)) setMobilePlanMenu(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobilePlanMenu(false);
        mobilePlanMenuButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [mobilePlanMenu]);

  useEffect(() => {
    const resize = () => {
      if (window.innerWidth >= 768) {
        setMobilePlanMenu(false);
        setMobilePlanScreen(null);
        activeDrag.current = null;
        setDraggingItem("");
        setDragTarget("");
      }
    };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  useEffect(() => {
    const dialog = mobilePlanDialogRef.current;
    if (!dialog) return;
    if (mobilePlanScreen && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLButtonElement>("[data-plan-back]")?.focus();
    } else if (!mobilePlanScreen && dialog.open) {
      dialog.close();
      mobilePlanMenuButtonRef.current?.focus({ preventScroll: true });
    } else if (mobilePlanScreen) {
      dialog.querySelector<HTMLButtonElement>("[data-plan-back]")?.focus();
    }
  }, [mobilePlanScreen]);

  useEffect(() => {
    const dialog = accountDialogRef.current;
    if (!dialog) return;
    if (createAccountOpen && !dialog.open) {
      dialog.showModal();
      accountDialogWasOpen.current = true;
      dialog.querySelector("input")?.focus();
    } else if (!createAccountOpen && dialog.open) {
      dialog.close();
    }
    if (!createAccountOpen && !busy && accountDialogWasOpen.current) {
      accountTriggerRef.current?.focus();
      accountDialogWasOpen.current = false;
    }
  }, [createAccountOpen, busy]);

  useEffect(() => {
    const dialog = transactionDialogRef.current;
    if (!dialog) return;
    if (transactionOpen && !dialog.open) {
      dialog.showModal();
      transactionDialogWasOpen.current = true;
      (dialog.querySelector("select") ?? dialog.querySelector("button"))?.focus();
    } else if (!transactionOpen && dialog.open) {
      dialog.close();
    }
    if (!transactionOpen && !busy && transactionDialogWasOpen.current) {
      transactionTriggerRef.current?.focus();
      transactionDialogWasOpen.current = false;
    }
  }, [transactionOpen, busy]);

  async function perform(action: () => PromiseLike<{ error: { message: string } | null }>, clear?: () => void) {
    setBusy(true); setError("");
    try {
      const result = await action();
      if (result.error) setError(result.error.message);
      else { clear?.(); await load(); }
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "The change could not be saved.");
    } finally { setBusy(false); }
  }
  async function saveRecurring(action: () => PromiseLike<{ error: { message: string } | null }>): Promise<boolean> {
    setBusy(true); setError("");
    try {
      const result = await action();
      if (result.error) { setError(result.error.message); return false; }
      await load();
      return true;
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "The change could not be saved.");
      return false;
    } finally { setBusy(false); }
  }
  function resolveRecurring(item: UpcomingOccurrence, action: "confirm" | "skip" | "edit", editedAmount?: number, editedDescription?: string) {
    return saveRecurring(() => client!.rpc("resolve_recurring_occurrence", {
      rule_id: item.series.id, occurrence_date: item.scheduledDate, action,
      edited_amount: editedAmount ?? null, edited_description: editedDescription ?? null,
    }));
  }
  async function signIn(event: FormEvent) {
    event.preventDefault();
    if (!client) return;
    setBusy(true); setError("");
    const { error: signInError } = await client.auth.signInWithPassword({ email, password });
    if (signInError) setError(signInError.message);
    setPassword(""); setBusy(false);
  }
  async function addTransaction(event: FormEvent) {
    event.preventDefault();
    if (!client || !session) return;
    const source = accounts.find(item => item.id === transactionAccountId);
    const targetAccount = accounts.find(item => item.id === destination);
    const cents = source ? parseCurrencyAmount(amount, source.currency_code ?? "PHP", preferences.locale) : null;
    if (!cents || !source || (kind === "expense" && !categories.some(item => item.id === category && !item.credit_card_account_id))
      || (kind === "transfer" && (!accounts.some(item => item.id === destination) || destination === source.id))) {
      setError("Enter a positive amount and choose a valid category or destination account."); return;
    }
    const destinationCents = kind === "transfer" && targetAccount
      ? convertCurrencyAmount(cents, source.currency_code ?? "PHP", targetAccount.currency_code ?? "PHP", (source.exchange_rate ?? 1) / (targetAccount.exchange_rate ?? 1))
      : null;
    if (kind === "transfer" && (destinationCents === null || !Number.isSafeInteger(destinationCents) || destinationCents < 1)) {
      setError("This transfer rounds to less than one unit of the destination currency. Increase the amount or adjust the exchange rate."); return;
    }
    if (kind === "transfer" && budgetEffect !== "none") {
      const sourceSpending = source && !isLiability(source.type);
      const targetSpending = targetAccount && !isLiability(targetAccount.type);
      if ((budgetEffect === "loan_disbursement" && !(source?.type === "loan" && targetSpending))
        || (budgetEffect === "loan_repayment" && !(targetAccount?.type === "loan" && sourceSpending))) {
        setError("Choose a loan and a spending account for this transfer."); return;
      }
      if (budgetEffect === "credit_card_payment"
        && (!LIQUID_ACCOUNT_TYPES.has(source.type) || targetAccount?.type !== "credit_card")) {
        setError("Choose a cash account and a credit card for this payment."); return;
      }
      if (budgetEffect === "loan_repayment" && !categories.some(item => item.id === category && !item.credit_card_account_id)) {
        setError("Choose a category for the loan principal payment."); return;
      }
    }
    if (kind !== "transfer" && !payee.trim()) {
      setError(kind === "income" ? "Enter who the money was received from." : "Enter a payee."); return;
    }
    if (editingTransaction) {
      await perform(() => client!.rpc("update_budget_transaction", {
        p_transaction_id: editingTransaction.id, p_amount: cents, p_date: date, p_description: description.trim(),
        p_payee: kind === "transfer" ? null : payee.trim(),
        p_category_id: kind === "expense" || (kind === "transfer" && budgetEffect === "loan_repayment") ? category : null,
      }), () => {
        resetTransactionDraft(); setTransactionOpen(false); setReconcileNotice("Transaction updated.");
      });
      return;
    }
    if (frequency && kind !== "transfer") {
      if (recurringEnd && recurringEnd < date) { setError("The recurring end date must not be before the transaction date."); return; }
      await perform(() => client!.rpc("create_recurring_transaction", {
        account_id: source.id, category_id: kind === "expense" ? category : null, kind, description: description.trim(),
        payee: payee.trim(), amount: cents, start_date: date, end_date: recurringEnd || null, frequency,
      }), () => { resetTransactionDraft(); setTransactionOpen(false); setReconcileNotice("Recurring transaction added."); });
      return;
    }
    await perform(() => client!.from("budget_transactions").insert({
      user_id: session.user.id, account_id: source.id, category_id: kind === "expense" || (kind === "transfer" && budgetEffect === "loan_repayment") ? category : null,
      destination_account_id: kind === "transfer" ? destination : null, date, kind, description: description.trim(),
      payee: kind === "transfer" ? null : payee.trim(), amount: cents, budget_effect: kind === "transfer" ? budgetEffect : "none",
    }), () => {
      resetTransactionDraft(); setTransactionOpen(false); setReconcileNotice("Transaction added.");
    });
  }
  function resetTransactionDraft() {
    setAmount(""); setDescription(""); setPayee(""); setDate(today()); setKind("expense"); setDestination(""); setBudgetEffect("none"); setCategory(""); setFrequency(""); setRecurringEnd("");
    setEditingTransaction(null);
  }
  function closeTransactionDialog() {
    if (busy) return;
    setTransactionOpen(false); resetTransactionDraft(); setError("");
  }
  function openTransactionDialog(trigger: HTMLButtonElement, accountId = "", transaction?: Transaction) {
    transactionTriggerRef.current = trigger;
    setEditingTransaction(transaction ?? null);
    setTransactionAccountId(transaction?.account_id ?? (accountId || accounts[0]?.id || ""));
    setKind(transaction?.kind === "income" || transaction?.kind === "transfer" ? transaction.kind : "expense");
    setAmount(transaction ? formatCurrencyInput(transaction.amount, accounts.find(item => item.id === transaction.account_id)?.currency_code ?? "PHP", preferences.locale) : "");
    setDescription(transaction?.description ?? "");
    setPayee(transaction?.payee ?? "");
    setDate(transaction?.date ?? today());
    setDestination(transaction?.destination_account_id ?? "");
    setBudgetEffect(transaction?.budget_effect ?? "none");
    setCategory(transaction?.category_id ?? "");
    setFrequency("");
    setRecurringEnd("");
    setError(""); setReconcileNotice(""); setTransactionOpen(true);
  }
  function showAccountsForTransactions() {
    setSelectedAccountId(""); setEditingAccount(false); setRenameAccount("");
    setReconcileAccount(""); setActualBalance(""); setReconcileCategory(""); setReconcileNotice(""); setError("");
    const mobile = redesign && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 767px)").matches;
    navigate(redesign && !mobile ? "budget" : "accounts");
    if (mobile) window.scrollTo({ top: 0, behavior: "auto" });
  }
  async function deleteTransaction(transaction: Transaction) {
    if (!client) return;
    const protectedEntry = Boolean(transaction.protected_reason) || transaction.kind === "adjustment";
    const message = protectedEntry
      ? "Delete this protected balance entry? This changes the account's recorded balance; reconcile instead if you meant to correct it."
      : transaction.kind === "transfer" ? "Delete this transfer from both accounts?" : "Delete this transaction?";
    if (!window.confirm(message)) return;
    await perform(() => client!.from("budget_transactions").delete().eq("id", transaction.id), () => setReconcileNotice("Transaction deleted."));
  }
  async function recategorize(transaction: Transaction, categoryId: string) {
    if (!client || transaction.protected_reason || transaction.kind === "adjustment" || !categories.some(item => item.id === categoryId)
      || !(transaction.kind === "expense" || (transaction.kind === "transfer" && transaction.budget_effect === "loan_repayment"))) return;
    await perform(() => client!.from("budget_transactions").update({ category_id: categoryId }).eq("id", transaction.id));
  }
  async function assign(event: FormEvent) {
    event.preventDefault();
    if (!client || !session) return;
    const cents = parseCurrencyBalance(assignAmount, preferences.default_currency, preferences.locale);
    if (cents === null || !selectedCategory) { setError("Select a category and enter a valid amount."); return; }
    const current = assignments.find(item => item.category_id === selectedCategory && item.month === `${month}-01`);
    await perform(() => client!.rpc("set_budget_assignment", {
      p_category_id: selectedCategory, p_month: `${month}-01`, p_amount: cents,
      p_expected_amount: current?.amount ?? null,
    }), () => setAssignAmount(formatCurrencyInput(cents, preferences.default_currency, preferences.locale)));
  }
  function assignmentValue(categoryId: string, budgetMonth: string) {
    const assigned = assignments.find(a => a.category_id === categoryId && a.month === `${budgetMonth}-01`);
    return assigned ? formatCurrencyInput(assigned.amount, preferences.default_currency, preferences.locale) : "";
  }
  function nextCategoryOrder(groupId: string) {
    return Math.max(-1, ...categories.filter(item => item.group_id === groupId).map(item => item.sort_order ?? -1)) + 1;
  }
  function nextGroupOrder() {
    return Math.max(-1, ...groups.map(item => item.sort_order ?? -1)) + 1;
  }
  function updateInlineDraft(key: string, value: string) {
    setInlineDrafts(current => ({ ...current, [key]: value }));
    setInlineErrors(current => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  }
  function cancelInlineDraft(key: string) {
    setInlineDrafts(current => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    setInlineErrors(current => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  }
  async function saveInlineName(categoryId: string, draft: string) {
    const key = `name:${categoryId}`;
    const current = categories.find(item => item.id === categoryId);
    if (!client || !session || !current) return;
    if (current.credit_card_account_id) {
      setInlineErrors(errors => ({ ...errors, [key]: "Payment category names follow their credit card account." }));
      return;
    }
    const name = draft.trim();
    if (!name || name.length > 100) {
      setInlineErrors(errors => ({ ...errors, [key]: "Enter a category name of up to 100 characters." }));
      return;
    }
    if (selectedCategory === categoryId && detailName.trim() !== current.name) {
      setInlineErrors(errors => ({ ...errors, [key]: "Save or discard the unsaved category-details name first." }));
      return;
    }
    if (categories.some(item => item.id !== categoryId && item.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase())) {
      setInlineErrors(errors => ({ ...errors, [key]: "A category with this name already exists." }));
      return;
    }
    if (name === current.name) { cancelInlineDraft(key); return; }
    if (busy || inlineSaveLock.current) {
      setInlineErrors(errors => ({ ...errors, [key]: "Another budget change is being saved. Try again." }));
      return;
    }
    inlineSaveLock.current = true;
    setBusy(true);
    setInlineErrors(errors => { const next = { ...errors }; delete next[key]; return next; });
    try {
      const result = await client.rpc("rename_budget_category", {
        p_category_id: categoryId, p_expected_name: current.name, p_name: name,
      });
      if (result.error) throw new Error(result.error.message);
      if (selectedCategory === categoryId) setDetailName(name);
      cancelInlineDraft(key);
      await load();
    } catch (saveError) {
      setInlineErrors(errors => ({
        ...errors,
        [key]: saveError instanceof Error ? saveError.message : "The category name could not be saved.",
      }));
    } finally {
      inlineSaveLock.current = false;
      setBusy(false);
    }
  }
  async function saveInlineAssignment(categoryId: string, selectedMonth: string, draft: string) {
    const key = `assignment:${categoryId}:${selectedMonth}`;
    if (!client || !session) return;
    const current = assignments.find(item => item.category_id === categoryId && item.month === `${selectedMonth}-01`);
    const amount = redesign && !draft.trim() ? 0 : redesign
      ? parseCurrencyExpression(draft.trim(), preferences.default_currency, preferences.locale)
      : parseCurrencyBalance(draft.trim(), preferences.default_currency, preferences.locale);
    if (amount === null) {
      setInlineErrors(errors => ({ ...errors, [key]: "Enter a valid assignment amount." }));
      return;
    }
    if (redesign && amount === (current?.amount ?? 0)) { cancelInlineDraft(key); return; }
    if (selectedCategory === categoryId && month === selectedMonth && assignAmount !== assignmentValue(categoryId, selectedMonth)) {
      setInlineErrors(errors => ({ ...errors, [key]: "Save or discard the unsaved assignment in category details first." }));
      return;
    }
    if (amount === (current?.amount ?? null)) { cancelInlineDraft(key); return; }
    if (busy || inlineSaveLock.current) {
      setInlineErrors(errors => ({ ...errors, [key]: "Another budget change is being saved. Try again." }));
      return;
    }
    inlineSaveLock.current = true;
    setBusy(true);
    setInlineErrors(errors => { const next = { ...errors }; delete next[key]; return next; });
    try {
      const result = await client.rpc("set_budget_assignment", {
        p_category_id: categoryId, p_month: `${selectedMonth}-01`, p_amount: amount,
        p_expected_amount: current?.amount ?? null,
      });
      if (result.error) throw new Error(result.error.message);
      if (selectedCategory === categoryId && month === selectedMonth) {
        setAssignAmount(formatCurrencyInput(amount, preferences.default_currency, preferences.locale));
      }
      cancelInlineDraft(key);
      await load();
    } catch (saveError) {
      setInlineErrors(errors => ({
        ...errors,
        [key]: saveError instanceof Error ? saveError.message : "The assignment could not be saved.",
      }));
    } finally {
      inlineSaveLock.current = false;
      setBusy(false);
    }
  }
  function beginBudgetDrag(event: React.PointerEvent<HTMLElement>, item: BudgetDrag) {
    if ((event.button !== 0 && event.button !== undefined) || busy || activeDrag.current) return;
    if (item.kind === "category" && mobilePlanScreen !== "reorder" && categories.some(category => category.id === item.id && category.credit_card_account_id)) return;
    const control = (event.target as HTMLElement).closest("button, input, select, textarea, a, [contenteditable=true]");
    if (control && !control.hasAttribute("data-budget-drag-source")) return;
    activeDrag.current = { item, pointerId: event.pointerId, x: event.clientX, y: event.clientY, currentX: event.clientX, currentY: event.clientY, started: false };
  }
  function positionDragPreview(element: HTMLDivElement, x: number, y: number) {
    const left = Math.max(8, Math.min(x + 16, window.innerWidth - element.offsetWidth - 8));
    const top = Math.max(8, Math.min(y + 16, window.innerHeight - element.offsetHeight - 8));
    element.style.transform = `translate3d(${left}px, ${top}px, 0)`;
  }
  function preventDragClick(event: React.MouseEvent<HTMLElement>, id: string) {
    if (suppressDragClick.current !== id) return;
    suppressDragClick.current = "";
    event.preventDefault();
    event.stopPropagation();
  }
  const saveReorder = useCallback(async (action: string, args: Record<string, unknown>, announcement: string, onSuccess?: () => void) => {
    if (!client || busy || inlineSaveLock.current) return;
    const focused = document.activeElement as HTMLElement | null;
    const focusRow = mobilePlanDialogRef.current?.contains(focused) ? focused?.closest<HTMLElement>("[data-budget-category], [data-budget-group]") : null;
    const focusId = focusRow?.dataset.budgetCategory || focusRow?.dataset.budgetGroup;
    const focusLabel = focused?.getAttribute("aria-label");
    setBusy(true);
    setError("");
    let saved = false;
    try {
      const result = await client.rpc(action, args);
      if (result.error) throw new Error(result.error.message);
      saved = true;
      await load();
      onSuccess?.();
      setReorderAnnouncement(announcement);
    } catch (reorderError) {
      setError(saved ? "The order was saved, but the plan could not be refreshed. Reload to confirm the order." : reorderError instanceof Error ? reorderError.message : "The order could not be saved.");
      setReorderAnnouncement(saved ? "Reload to confirm the saved order." : "The order was not changed.");
    } finally {
      setBusy(false);
      if (focusId) requestAnimationFrame(() => {
        const row = Array.from(mobilePlanDialogRef.current?.querySelectorAll<HTMLElement>("[data-budget-category], [data-budget-group]") ?? [])
          .find(element => element.dataset.budgetCategory === focusId || element.dataset.budgetGroup === focusId);
        const control = Array.from(row?.querySelectorAll<HTMLElement>("button, select") ?? [])
          .find(element => element.getAttribute("aria-label") === focusLabel && !element.hasAttribute("disabled"));
        (control ?? row?.querySelector<HTMLElement>("[data-budget-drag-source]"))?.focus({ preventScroll: true });
      });
    }
  }, [busy, load]);
  const moveGroup = useCallback((id: string, targetIndex: number) => {
    const current = [...groups].sort(compareBudgetOrder);
    const sourceIndex = current.findIndex(item => item.id === id);
    if (sourceIndex < 0 || targetIndex < 0 || targetIndex >= current.length || targetIndex === sourceIndex) return;
    const [item] = current.splice(sourceIndex, 1);
    current.splice(targetIndex, 0, item);
    void saveReorder("reorder_budget_category_groups", {
      p_group_ids: current.map(group => group.id),
      p_expected_group_ids: groups.map(group => group.id),
    }, `${item.name} moved to position ${targetIndex + 1} of ${current.length}.`);
  }, [groups, saveReorder]);
  const displayCategoryName = useCallback((category: Category) => {
    const account = accounts.find(item => item.id === category.credit_card_account_id);
    return category.credit_card_account_id ? `${account?.name ?? "Credit card"} Payment` : category.name;
  }, [accounts]);
  const moveCategory = useCallback((groupId: string, id: string, targetIndex: number) => {
    const current = categories.filter(item => item.group_id === groupId).sort(compareBudgetOrder);
    const sourceIndex = current.findIndex(item => item.id === id);
    if (sourceIndex < 0 || targetIndex < 0 || targetIndex >= current.length || targetIndex === sourceIndex) return;
    const [item] = current.splice(sourceIndex, 1);
    current.splice(targetIndex, 0, item);
    void saveReorder("reorder_budget_categories", {
      p_group_id: groupId,
      p_category_ids: current.map(category => category.id),
      p_expected_category_ids: categories.filter(category => category.group_id === groupId).sort(compareBudgetOrder).map(category => category.id),
    }, `${displayCategoryName(item)} moved to position ${targetIndex + 1} of ${current.length}.`);
  }, [categories, displayCategoryName, saveReorder]);
  const moveCategoryToGroup = useCallback((sourceGroupId: string, id: string, targetGroupId: string, targetIndex: number, restoreFocus = false) => {
    const source = categories.filter(item => item.group_id === sourceGroupId).sort(compareBudgetOrder);
    const target = categories.filter(item => item.group_id === targetGroupId).sort(compareBudgetOrder);
    const item = source.find(category => category.id === id);
    const targetGroup = groups.find(group => group.id === targetGroupId);
    if (!item || item.credit_card_account_id || !targetGroup || targetGroup.system_key || sourceGroupId === targetGroupId || targetIndex < 0 || targetIndex > target.length) return;
    void saveReorder("move_budget_category", {
      p_category_id: id,
      p_source_group_id: sourceGroupId,
      p_target_group_id: targetGroupId,
      p_target_index: targetIndex,
      p_expected_source_ids: source.map(category => category.id),
      p_expected_target_ids: target.map(category => category.id),
    }, `${item.name} moved to ${targetGroup.name}, position ${targetIndex + 1} of ${target.length + 1}.`, () => {
      if (selectedCategory === id) setDetailGroup(current => current === sourceGroupId ? targetGroupId : current);
      setCollapsedGroups(current => { const next = new Set(current); next.delete(targetGroupId); return next; });
      const details = groupDetails.current.get(targetGroupId);
      if (details) details.open = true;
      if (restoreFocus) requestAnimationFrame(() => categoryRows.current.get(id)?.focus());
    });
  }, [categories, groups, saveReorder, selectedCategory]);
  useEffect(() => {
    const redesignDrop = (drag: BudgetDrag, x: number, y: number): BudgetDrop | null => {
      const target = document.elementFromPoint(x, y);
      const groupElement = target?.closest<HTMLElement>("[data-budget-group]");
      if (!groupElement) return null;
      const groupId = groupElement.dataset.budgetGroup;
      const targetGroup = groups.find(group => group.id === groupId);
      if (!targetGroup || !groupId) return null;
      if (drag.kind === "group") {
        const sorted = [...groups].sort(compareBudgetOrder);
        const sourceIndex = sorted.findIndex(group => group.id === drag.id);
        const targetIndex = sorted.findIndex(group => group.id === groupId);
        const bounds = (groupElement.querySelector<HTMLElement>("[data-mobile-group-heading]") ?? groupElement).getBoundingClientRect();
        const placement = y < bounds.top + bounds.height / 2 ? "before" : "after";
        const index = targetIndex + (placement === "after" ? 1 : 0) - (sourceIndex < targetIndex + (placement === "after" ? 1 : 0) ? 1 : 0);
        if (sourceIndex < 0 || targetIndex < 0 || index === sourceIndex) return null;
        return { id: groupId, groupId, index, placement };
      }
      if (drag.groupId !== groupId && (targetGroup.system_key || categories.some(category => category.id === drag.id && category.credit_card_account_id))) return null;
      const groupCategories = categories.filter(category => category.group_id === groupId).sort(compareBudgetOrder);
      const categoryElement = target?.closest<HTMLElement>("[data-budget-category]");
      const targetIndex = categoryElement ? groupCategories.findIndex(category => category.id === categoryElement.dataset.budgetCategory) : -1;
      const bounds = categoryElement?.getBoundingClientRect();
      const placement = bounds ? (y < bounds.top + bounds.height / 2 ? "before" : "after") : "inside";
      let index = targetIndex < 0 ? groupCategories.length : targetIndex + (placement === "after" ? 1 : 0);
      if (drag.groupId === groupId) {
        const sourceIndex = groupCategories.findIndex(category => category.id === drag.id);
        if (sourceIndex < 0) return null;
        if (sourceIndex < index) index--;
        if (index === sourceIndex) return null;
      }
      return { id: categoryElement?.dataset.budgetCategory ?? groupId, groupId, index, placement };
    };
    const moveDrag = (event: PointerEvent) => {
      const pending = activeDrag.current;
      if (!pending || event.pointerId !== pending.pointerId) return;
      if (!pending.started && Math.hypot(event.clientX - pending.x, event.clientY - pending.y) < 6) return;
      pending.currentX = event.clientX;
      pending.currentY = event.clientY;
      if (!pending.started) {
        pending.started = true;
        setDraggingItem(pending.item.id);
        setReorderAnnouncement(`Moving ${pending.item.kind}. Drag to a new position, then release.`);
      }
      event.preventDefault();
      if (dragPreview.current) positionDragPreview(dragPreview.current, event.clientX, event.clientY);
      if (redesign) {
        const drop = redesignDrop(pending.item, event.clientX, event.clientY);
        setDragTarget(drop?.id ?? "");
        if (drop) setDragPlacement(drop.placement);
        return;
      }
      const target = document.elementFromPoint(event.clientX, event.clientY);
      const item = pending.item.kind === "group"
        ? target?.closest<HTMLElement>("[data-budget-group]")
        : target?.closest<HTMLElement>("[data-budget-category], [data-budget-group]");
      setDragTarget(item?.dataset.budgetCategory ?? item?.dataset.budgetGroup ?? "");
    };
    const finishDrag = (event: PointerEvent) => {
      const pending = activeDrag.current;
      if (!pending || event.pointerId !== pending.pointerId) return;
      activeDrag.current = null;
      setDraggingItem("");
      setDragTarget("");
      if (!pending.started) return;
      const drag = pending.item;
      suppressDragClick.current = drag.id;
      window.setTimeout(() => { if (suppressDragClick.current === drag.id) suppressDragClick.current = ""; }, 0);
      if (redesign) {
        const drop = redesignDrop(drag, event.clientX, event.clientY);
        if (!drop) { setReorderAnnouncement("The order was not changed."); return; }
        if (drag.kind === "group") moveGroup(drag.id, drop.index);
        else if (drop.groupId === drag.groupId) moveCategory(drag.groupId, drag.id, drop.index);
        else moveCategoryToGroup(drag.groupId, drag.id, drop.groupId, drop.index);
        return;
      }
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-budget-group], [data-budget-category]");
      if (!target) { setReorderAnnouncement("The order was not changed."); return; }
      if (drag.kind === "group") {
        const groupTarget = target.closest<HTMLElement>("[data-budget-group]");
        if (!groupTarget) { setReorderAnnouncement("The order was not changed."); return; }
        const sortedGroups = [...groups].sort(compareBudgetOrder);
        const index = sortedGroups.findIndex(group => group.id === groupTarget.dataset.budgetGroup);
        if (index === sortedGroups.findIndex(group => group.id === drag.id)) {
          setReorderAnnouncement("The group remains in its current position.");
          return;
        }
        moveGroup(drag.id, index);
      } else {
        const categoryTarget = target.closest<HTMLElement>("[data-budget-category]");
        const targetGroupId = categoryTarget?.dataset.budgetGroupId ?? target.closest<HTMLElement>("[data-budget-group]")?.dataset.budgetGroup;
        if (!targetGroupId) { setReorderAnnouncement("The order was not changed."); return; }
        const groupCategories = categories.filter(category => category.group_id === targetGroupId).sort(compareBudgetOrder);
        const index = categoryTarget ? groupCategories.findIndex(category => category.id === categoryTarget.dataset.budgetCategory) : groupCategories.length;
        if (targetGroupId !== drag.groupId) {
          moveCategoryToGroup(drag.groupId, drag.id, targetGroupId, index);
          return;
        }
        const sameGroupIndex = Math.min(index, groupCategories.length - 1);
        if (sameGroupIndex === groupCategories.findIndex(category => category.id === drag.id)) {
          setReorderAnnouncement("The category remains in its current position.");
          return;
        }
        moveCategory(drag.groupId, drag.id, sameGroupIndex);
      }
    };
    const cancelDrag = (event: PointerEvent) => {
      if (!activeDrag.current || event.pointerId !== activeDrag.current.pointerId) return;
      activeDrag.current = null;
      setDraggingItem("");
      setDragTarget("");
      setReorderAnnouncement("The order was not changed.");
    };
    const cancelWithEscape = (event: KeyboardEvent) => {
      if (!redesign || event.key !== "Escape" || !activeDrag.current?.started) return;
      event.preventDefault();
      suppressDragClick.current = activeDrag.current.item.id;
      window.setTimeout(() => { suppressDragClick.current = ""; }, 0);
      activeDrag.current = null;
      setDraggingItem("");
      setDragTarget("");
      setReorderAnnouncement("The order was not changed.");
    };
    window.addEventListener("pointermove", moveDrag, { passive: false });
    window.addEventListener("pointerup", finishDrag);
    window.addEventListener("pointercancel", cancelDrag);
    window.addEventListener("keydown", cancelWithEscape);
    return () => {
      window.removeEventListener("pointermove", moveDrag);
      window.removeEventListener("pointerup", finishDrag);
      window.removeEventListener("pointercancel", cancelDrag);
      window.removeEventListener("keydown", cancelWithEscape);
    };
  }, [categories, groups, moveCategory, moveCategoryToGroup, moveGroup, redesign]);

  useEffect(() => {
    if (mobilePlanScreen !== "reorder" || !draggingItem) return;
    let frame = 0;
    const scroll = () => {
      const container = mobilePlanScrollRef.current;
      const drag = activeDrag.current;
      if (!container || !drag?.started) return;
      const bounds = container.getBoundingClientRect();
      const edge = Math.min(80, bounds.height / 4);
      const speed = drag.currentY < bounds.top + edge ? -12 : drag.currentY > bounds.bottom - edge ? 12 : 0;
      if (speed) container.scrollBy(0, speed);
      frame = requestAnimationFrame(scroll);
    };
    frame = requestAnimationFrame(scroll);
    return () => cancelAnimationFrame(frame);
  }, [mobilePlanScreen, draggingItem]);
  function changeMonth(next: string) {
    setMonth(next);
    setAssignAmount(assignmentValue(selectedCategory, next));
    setCoverSource("");
  }
  function stepMonth(step: number) {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    const [year, value] = month.split("-").map(Number);
    const index = year * 12 + value - 1 + step;
    const nextYear = Math.floor(index / 12);
    if (nextYear < 1 || nextYear > 9999) return;
    changeMonth(`${String(nextYear).padStart(4, "0")}-${String(index % 12 + 1).padStart(2, "0")}`);
  }
  function selectCategory(item: Category, force = false) {
    if (redesign) setSelectedAccountId("");
    if (!force && selectedCategory === item.id) { setSelectedCategory(""); return; }
    setSelectedCategory(item.id);
    setDetailName(item.name);
    setDetailIcon(item.icon ?? "tag");
    setDetailColor(colorValue(item.color));
    setDetailGroup(item.group_id);
    setDetailDescription(item.description);
    setDetailNotes(item.notes);
    setDetailTarget(item.target_amount === null ? "" : formatCurrencyInput(item.target_amount, preferences.default_currency, preferences.locale));
    setDetailPeriod(item.target_period || "monthly");
    setDetailThreshold(String(item.warning_threshold ?? 75));
    setCoverSource("");
    setAssignAmount(assignmentValue(item.id, month));
    setError("");
  }
  function openMobileCategory(item: Category, trigger: HTMLButtonElement) {
    selectCategory(item, true);
    mobileCategoryTriggerRef.current = trigger;
    setMobileTargetOpen(false);
    setMobileCategoryOpen(true);
  }
  function openMobileAssignment(item: Category, trigger: HTMLButtonElement) {
    const key = `${item.id}:${month}`;
    const current = assignments.find(assignment => assignment.category_id === item.id && assignment.month === `${month}-01`);
    setMobileAssignmentDrafts(drafts => drafts[key] ? drafts : {
      ...drafts, [key]: { categoryId: item.id, month, value: formatCurrencyInput(current?.amount ?? 0, preferences.default_currency, preferences.locale), expectedAmount: current?.amount ?? null },
    });
    setMobileAssignmentKey(key);
    requestAnimationFrame(() => trigger.scrollIntoView?.({ block: "nearest" }));
  }
  function updateMobileAssignment(key: string, value: string) {
    setMobileAssignmentDrafts(drafts => ({ ...drafts, [key]: { ...drafts[key], value, error: undefined } }));
  }
  function discardMobileAssignment(key: string) {
    const categoryId = mobileAssignmentDrafts[key]?.categoryId;
    setMobileAssignmentDrafts(drafts => { const next = { ...drafts }; delete next[key]; return next; });
    setMobileAssignmentKey("");
    if (categoryId) requestAnimationFrame(() => mobileCategoryRows.current.get(categoryId)?.focus({ preventScroll: true }));
  }
  async function applyMobileAssignment(key: string) {
    const draft = mobileAssignmentDrafts[key];
    if (!draft || !client || !session || busy || inlineSaveLock.current) return;
    const amount = parseCurrencyExpression(draft.value.trim(), preferences.default_currency, preferences.locale);
    if (amount === null) {
      setMobileAssignmentDrafts(drafts => ({ ...drafts, [key]: { ...drafts[key], error: "Enter a valid assignment amount." } }));
      return;
    }
    if (selectedCategory === draft.categoryId && month === draft.month && assignAmount !== assignmentValue(draft.categoryId, draft.month)) {
      setMobileAssignmentDrafts(drafts => ({ ...drafts, [key]: { ...drafts[key], error: "Save or discard the unsaved assignment in category details first." } }));
      return;
    }
    inlineSaveLock.current = true;
    setBusy(true);
    try {
      const result = await client.rpc("set_budget_assignment", {
        p_category_id: draft.categoryId, p_month: `${draft.month}-01`, p_amount: amount, p_expected_amount: draft.expectedAmount,
      });
      if (result.error) throw new Error(result.error.message);
      if (selectedCategory === draft.categoryId && month === draft.month) setAssignAmount(formatCurrencyInput(amount, preferences.default_currency, preferences.locale));
      await load();
      discardMobileAssignment(key);
    } catch (saveError) {
      setMobileAssignmentDrafts(drafts => ({ ...drafts, [key]: { ...drafts[key], error: saveError instanceof Error ? saveError.message : "The assignment could not be saved." } }));
    } finally {
      inlineSaveLock.current = false;
      setBusy(false);
    }
  }
  function closeMobileCategory() {
    setMobileCategoryOpen(false);
    setMobileTargetOpen(false);
    setSelectedCategory("");
    setError("");
  }
  function cancelMobileTarget() {
    const category = categories.find(item => item.id === selectedCategory);
    if (category) {
      setDetailTarget(category.target_amount === null ? "" : formatCurrencyInput(category.target_amount, preferences.default_currency, preferences.locale));
      setDetailPeriod(category.target_period || "monthly");
    }
    setMobileTargetOpen(false);
    setError("");
  }
  async function saveMobileTarget(event: FormEvent) {
    event.preventDefault();
    if (!client || !selectedCategory || categories.some(category => category.id === selectedCategory && category.credit_card_account_id)) return;
    const target = detailTarget.trim() === "" ? null : parseCurrencyAmount(detailTarget.trim(), preferences.default_currency, preferences.locale);
    if (detailTarget.trim() !== "" && (target === null || target <= 0)) {
      setError("Enter a positive target amount, or clear the amount to remove the target.");
      return;
    }
    await perform(() => client!.from("budget_categories").update({
      target_amount: target, target_period: target === null ? null : detailPeriod,
    }).eq("id", selectedCategory), () => setMobileTargetOpen(false));
  }
  function openCategoryActivity(categoryId: string) {
    const [year, selectedMonth] = month.split("-").map(Number);
    const lastDay = new Date(Date.UTC(year, selectedMonth, 0)).getUTCDate();
    const url = new URL(window.location.href);
    for (const key of ["q", "account", "type", "budgetAccount"]) url.searchParams.delete(key);
    url.searchParams.set("view", "transactions");
    url.searchParams.set("category", categoryId);
    url.searchParams.set("from", `${month}-01`);
    url.searchParams.set("to", `${month}-${String(lastDay).padStart(2, "0")}`);
    window.history.pushState({ ...window.history.state, budgetView: "transactions" }, "", url);
    setView("transactions");
  }
  async function resetSelectedAssignments() {
    if (!client || !session) return;
    const selected = assignments.filter(assignment => selectedCategories.has(assignment.category_id) && assignment.month === `${month}-01` && assignment.amount !== 0);
    if (!selected.length) {
      setError("The selected categories have no assignments to reset for this month.");
      return;
    }
    if (!window.confirm(`Reset this month's assignments to zero for ${selected.length} selected ${selected.length === 1 ? "category" : "categories"}?`)) return;
    await perform(() => client!.rpc("reset_budget_assignments", {
      p_month: `${month}-01`,
      p_assignments: selected.map(assignment => ({ category_id: assignment.category_id, expected_amount: assignment.amount })),
    }), () => setSelectedCategories(new Set()));
  }
  async function saveCategory(event: FormEvent) {
    event.preventDefault();
    if (!client || !selectedCategory) return;
    if (categories.some(category => category.id === selectedCategory && category.credit_card_account_id)) {
      setError("Credit card payment categories are managed automatically.");
      return;
    }
    const target = detailTarget.trim() === "" ? null : parseCurrencyAmount(detailTarget.trim(), preferences.default_currency, preferences.locale);
    const threshold = Number(detailThreshold);
    if (!detailName.trim() || (detailTarget.trim() !== "" && target === null) || !groups.some(g => g.id === detailGroup && !g.system_key) || !/^\d+$/.test(detailThreshold) || threshold < 1 || threshold > 100) {
      setError("Enter a category name, choose a group, a valid target amount, and a warning threshold between 1 and 100."); return;
    }
    await perform(() => client!.from("budget_categories").update({
      name: detailName.trim(), icon: detailIcon, color: detailColor, group_id: detailGroup, description: detailDescription, notes: detailNotes,
      target_amount: target, target_period: target === null ? null : detailPeriod,
      warning_threshold: threshold,
    }).eq("id", selectedCategory));
  }
  async function coverOverspending() {
    if (!client || !session || !selectedCategory || coverSource === selectedCategory || !categories.some(c => c.id === coverSource)) return;
    if (categories.some(c => c.id === selectedCategory && c.credit_card_account_id)
      || categories.some(c => c.id === coverSource && c.credit_card_account_id)) return;
    const needed = -categoryAvailable(selectedCategory, month, assignments, transactions, accounts, preferences.default_currency);
    const sourceAvailable = categoryAvailable(coverSource, month, assignments, transactions, accounts, preferences.default_currency);
    const sourceAssigned = assignments.find(a => a.category_id === coverSource && a.month === `${month}-01`)?.amount ?? 0;
    const destinationAssigned = assignments.find(a => a.category_id === selectedCategory && a.month === `${month}-01`)?.amount ?? 0;
    if (needed <= 0 || sourceAvailable < needed || !Number.isSafeInteger(sourceAssigned - needed) || !Number.isSafeInteger(destinationAssigned + needed)) {
      setError("Choose a category with enough available to cover the overspending."); return;
    }
    await perform(() => client!.from("budget_assignments").upsert([
      { user_id: session.user.id, category_id: coverSource, month: `${month}-01`, amount: sourceAssigned - needed },
      { user_id: session.user.id, category_id: selectedCategory, month: `${month}-01`, amount: destinationAssigned + needed },
    ], { onConflict: "user_id,category_id,month" }), () => {
      setCoverSource("");
      setAssignAmount(formatCurrencyInput(destinationAssigned + needed, preferences.default_currency, preferences.locale));
    });
  }
  async function applyStarterTemplate() {
    if (!client || !session) return;
    if (hasStarterTemplate) return;
    setBusy(true); setError("");
    try {
      let groupOrder = nextGroupOrder();
      for (const { group } of STARTER_CATEGORY_TEMPLATE) {
        if (groups.some(item => item.name === group)) continue;
        const result = await client.from("budget_category_groups").insert({ user_id: session.user.id, name: group, sort_order: groupOrder++ });
        if (result.error) throw new Error(result.error.message);
      }
      const currentGroups = await readAll<CategoryGroup>(client, "budget_category_groups", "id,name,system_key", "id");
      for (const templateGroup of STARTER_CATEGORY_TEMPLATE) {
        const group = currentGroups.find(item => item.name === templateGroup.group);
        if (!group) throw new Error(`Could not load the ${templateGroup.group} category group.`);
        let categoryOrder = Math.max(-1, ...categories.filter(item => item.group_id === group.id).map(item => item.sort_order ?? -1)) + 1;
        for (const name of templateGroup.categories) {
          const current = categories.find(item => item.name.toLocaleLowerCase() === name.toLocaleLowerCase());
          const result = current
            ? current.group_id === group.id ? null : await client.from("budget_categories").update({ group_id: group.id, sort_order: categoryOrder++ }).eq("id", current.id)
            : await client.from("budget_categories").insert({ user_id: session.user.id, name, group_id: group.id, sort_order: categoryOrder++ });
          if (result?.error) throw new Error(result.error.message);
        }
      }
      await load();
    } catch (templateError) {
      setError(templateError instanceof Error ? templateError.message : "Could not apply the starter template.");
    } finally {
      setBusy(false);
    }
  }
  function openGoalForm(goal?: SavingsGoal) {
    setError(""); setGoalNotice("");
    setEditingGoalId(goal?.id ?? "");
    setGoalName(goal?.name ?? "");
    setGoalTarget(goal ? formatCurrencyInput(goal.target_amount, preferences.default_currency, preferences.locale) : "");
    setGoalDeadline(goal?.deadline ?? "");
    setGoalSourceType(goal?.account_id ? "account" : "category");
    setGoalCategoryId(goal?.category_id ?? categories[0]?.id ?? "");
    setGoalAccountId(goal?.account_id ?? accounts.find(account => !isLiability(account.type))?.id ?? "");
    setGoalFormOpen(true);
  }
  function resetGoalForm() {
    setGoalFormOpen(false); setEditingGoalId(""); setGoalName(""); setGoalTarget(""); setGoalDeadline("");
    setGoalSourceType("category"); setGoalCategoryId(""); setGoalAccountId(""); setError("");
  }
  async function saveGoal(event: FormEvent) {
    event.preventDefault();
    if (!client || !session) return;
    const target = parseCurrencyAmount(goalTarget.trim(), preferences.default_currency, preferences.locale);
    const selectedAccount = accounts.find(account => account.id === goalAccountId && !isLiability(account.type));
    const validDeadline = /^\d{4}-\d{2}-\d{2}$/.test(goalDeadline)
      && Number.isFinite(Date.parse(`${goalDeadline}T00:00:00Z`))
      && new Date(`${goalDeadline}T00:00:00Z`).toISOString().slice(0, 10) === goalDeadline;
    if (!goalName.trim() || goalName.trim().length > 100 || target === null || target <= 0 || !validDeadline
      || (goalSourceType === "category" && !categories.some(category => category.id === goalCategoryId && !category.credit_card_account_id))
      || (goalSourceType === "account" && !selectedAccount)) {
      setError("Enter a name, positive target, valid deadline, and a valid category or account source."); return;
    }
    const values = {
      name: goalName.trim(), target_amount: target, deadline: goalDeadline,
      category_id: goalSourceType === "category" ? goalCategoryId : null,
      account_id: goalSourceType === "account" ? goalAccountId : null,
    };
    await perform(
      () => editingGoalId
        ? client!.from("budget_savings_goals").update(values).eq("id", editingGoalId)
        : client!.from("budget_savings_goals").insert({ user_id: session!.user.id, ...values }),
      () => { resetGoalForm(); setGoalNotice(editingGoalId ? "Savings goal updated." : "Savings goal created."); },
    );
  }
  async function archiveGoal(goal: SavingsGoal) {
    if (!client || !window.confirm(`Archive ${goal.name}? You can still review it in archived goals.`)) return;
    await perform(
      () => client!.from("budget_savings_goals").update({ archived_at: new Date().toISOString() }).eq("id", goal.id),
      () => setGoalNotice(`${goal.name} archived.`),
    );
  }
  async function reconcile(event: FormEvent) {
    event.preventDefault();
    if (!client || !session) return;
    const selectedAccount = accounts.find(a => a.id === reconcileAccount);
    const entered = selectedAccount ? parseCurrencyBalance(actualBalance, selectedAccount.currency_code ?? "PHP", preferences.locale) : null;
    const target = entered !== null && selectedAccount && isLiability(selectedAccount.type) ? -entered : entered;
    const current = accountBalance(reconcileAccount, transactions, accounts);
    const difference = target === null ? null : target - current;
    if (!selectedAccount || difference === null || !Number.isSafeInteger(current) || !Number.isSafeInteger(difference)) {
      setError("Enter a valid balance for the selected currency."); return;
    }
    if (difference === 0) { setError("The balances already match; no adjustment is needed."); return; }
    if (!isLiability(selectedAccount.type) && difference < 0 && !categories.some(c => c.id === reconcileCategory && !c.credit_card_account_id)) {
      setError("Choose a category for the expense adjustment."); return;
    }
    await perform(async () => {
      const latest = await readAll<Transaction>(client!, "budget_transactions", "id,account_id,destination_account_id,category_id,date,description,payee,amount,kind,adjustment_direction,budget_effect,base_amount,exchange_rate_snapshot,exchange_rate_date,conversion_source,destination_amount,destination_base_amount,destination_exchange_rate_snapshot,destination_exchange_rate_date,credit_card_reserve_eligible", "id");
      if (accountBalance(selectedAccount.id, latest, accounts) !== current) {
        setTransactions(latest.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)));
        return { error: { message: "The account balance changed. Review the updated difference before saving." } };
      }
      return client!.from("budget_transactions").insert({
        user_id: session.user.id, account_id: selectedAccount.id, category_id: !isLiability(selectedAccount.type) && difference < 0 ? reconcileCategory : null,
        destination_account_id: null, date: today(), kind: isLiability(selectedAccount.type) ? "adjustment" : difference < 0 ? "expense" : "income",
        adjustment_direction: isLiability(selectedAccount.type) ? difference < 0 ? "decrease" : "increase" : null,
        protected_reason: "reconciliation",
        description: "Balance reconciliation", amount: Math.abs(difference),
      });
    }, () => {
      setReconcileAccount(""); setActualBalance(""); setReconcileCategory("");
      setReconcileNotice(`${selectedAccount.name} reconciled. The adjustment was added to transactions.`);
    });
  }
  async function createAccount(event: FormEvent) {
    event.preventDefault();
    if (!client || !session) return;
    const rate = parseExchangeRate(newAccountRate, preferences.locale);
    const entered = openingBalance.trim() ? parseCurrencyBalance(openingBalance.trim(), newAccountCurrency, preferences.locale) : 0;
    const balance = entered !== null && isLiability(accountType) ? -entered : entered;
    if (!accountName.trim()) { setError("Enter an account name."); return; }
    if (balance === null) { setError("Enter a valid opening balance for the selected currency."); return; }
    if (rate === null) { setError("Enter a positive exchange rate with up to 10 decimal places."); return; }
    if (!isLiability(accountType) && balance < 0 && !categories.some(c => c.id === openingCategory)) {
      setError("Choose a category for the negative opening balance."); return;
    }
    await perform(async () => {
      const result = await client!.rpc("create_budget_account", {
        account_name: accountName.trim(), opening_balance: balance,
        opening_category: !isLiability(accountType) && balance < 0 ? openingCategory : null, opening_date: today(), account_type: accountType,
        account_currency: newAccountCurrency, account_exchange_rate: rate,
      });
      if (!result.error && typeof result.data !== "string") return { error: { message: "The account was created, but its identifier could not be retrieved. Refresh before trying again." } };
      return result;
    }, () => {
      setAccountName(""); setAccountType("other"); setOpeningBalance(""); setOpeningCategory(""); setNewAccountCurrency(preferences.default_currency); setNewAccountRate("1");
      setCreateAccountOpen(false);
      setEditingAccount(false);
      setReconcileAccount(""); setReconcileNotice("Account added.");
    });
  }
  function closeAccountDialog() {
    if (busy) return;
    setCreateAccountOpen(false); setAccountName(""); setAccountType("other"); setOpeningBalance(""); setOpeningCategory(""); setNewAccountCurrency(preferences.default_currency); setNewAccountRate("1"); setError("");
  }
  function openAccountDialog() {
    setError("");
    if (!redesign) navigate("accounts");
    setCreateAccountOpen(true);
  }
  function startCategoryCreation() {
    setError(""); navigate("budget"); setCreateCategoryForm("category");
  }
  function startIncomeAssignment() {
    navigate("budget");
    if (categories[0]) selectCategory(categories[0]);
    else startCategoryCreation();
  }
  function startFirstTransaction(event: React.MouseEvent<HTMLButtonElement>) {
    openTransactionDialog(event.currentTarget);
  }
  function selectAccount(id: string) {
    setSelectedAccountId(id); setEditingAccount(false); setEditingType(false); setEditingCurrency(false); setRenameAccount("");
    const account = accounts.find(item => item.id === id);
    setEditAccountIcon(account?.icon ?? "wallet"); setEditAccountColor(colorValue(account?.color, "emerald")); setEditingAppearance(false);
    setReconcileAccount(""); setActualBalance(""); setReconcileCategory(""); setReconcileNotice(""); setError("");
    if (typeof window.matchMedia === "function") {
      if (redesign && window.matchMedia("(max-width: 767px)").matches) window.scrollTo({ top: 0, behavior: "auto" });
      else if (window.matchMedia("(max-width: 1279px)").matches) accountDetailsRef.current?.scrollIntoView({ block: "start" });
    }
  }
  async function saveAccountName(event: FormEvent) {
    event.preventDefault();
    if (!client || !activeAccount) return;
    const name = renameAccount.trim();
    if (!name) { setError("Enter an account name."); return; }
    await perform(() => client!.from("budget_accounts").update({ name }).eq("id", activeAccount.id), () => {
      setEditingAccount(false); setReconcileNotice("Account renamed.");
    });
  }
  async function saveAccountType(event: FormEvent) {
    event.preventDefault();
    if (!client || !activeAccount || !ACCOUNT_TYPES.some(item => item.value === editAccountType)) return;
    await perform(() => client!.from("budget_accounts").update({ type: editAccountType }).eq("id", activeAccount.id), () => {
      setEditingType(false); setReconcileAccount(""); setReconcileNotice("Account type updated. Existing transactions remain unchanged.");
    });
  }
  async function saveAccountCurrency(event: FormEvent) {
    event.preventDefault();
    if (!client || !activeAccount || !CURRENCIES.some(item => item.code === editAccountCurrency)) return;
    if ((activeTransactions.length > 0 || recurringSeries.some(rule => rule.account_id === activeAccount.id)) && editAccountCurrency !== activeAccount.currency_code) {
      setError(activeTransactions.length > 0 ? "Account currency cannot be changed after transactions exist." : "Account currency cannot be changed while recurring series exist.");
      return;
    }
    const rate = parseExchangeRate(editAccountRate, preferences.locale);
    if (rate === null) { setError("Enter a positive exchange rate with up to 10 decimal places."); return; }
    await perform(() => client!.from("budget_accounts").update({ currency_code: editAccountCurrency, exchange_rate: rate }).eq("id", activeAccount.id), () => {
      setEditingCurrency(false); setReconcileAccount(""); setReconcileNotice("Current exchange rate updated. Recorded historical conversions are unchanged.");
    });
  }
  async function savePreferences(event: FormEvent) {
    event.preventDefault();
    if (!client || !session) return;
    setSettingsNotice("");
    await perform(() => client!.from("budget_preferences").upsert({
      user_id: session!.user.id,
      default_currency: preferences.default_currency,
      locale: preferences.locale,
      first_day_of_week: preferences.first_day_of_week,
    }, { onConflict: "user_id" }), () => setSettingsNotice("Settings saved."));
  }
  async function changeDefaultCurrency(currency: string) {
    if (!client || !session || defaultCurrencyLocked || !CURRENCIES.some(item => item.code === currency)) return;
    setSettingsNotice("");
    await perform(() => client!.from("budget_preferences").upsert({
      user_id: session!.user.id,
      default_currency: currency,
      locale: preferences.locale,
      first_day_of_week: preferences.first_day_of_week,
    }, { onConflict: "user_id" }), () => setSettingsNotice("Default currency saved."));
  }
  async function exportBudgetBackup() {
    if (!client || !session) return;
    setBackupBusy(true);
    setBackupError("");
    try {
      const collections = await Promise.all([
        readAll<BackupRecord>(client, "budget_accounts", "*", "id"),
        readAll<BackupRecord>(client, "budget_category_groups", "*", "sort_order"),
        readAll<BackupRecord>(client, "budget_categories", "*", "sort_order"),
        readAll<BackupRecord>(client, "budget_transactions", "*", "id"),
        readAll<BackupRecord>(client, "budget_assignments", "*", "category_id"),
        readAll<BackupRecord>(client, "budget_preferences", "default_currency,locale,first_day_of_week", "user_id"),
        readAll<BackupRecord>(client, "budget_recurring_series", "*", "id"),
        readAll<BackupRecord>(client, "budget_recurring_occurrences", "*", "scheduled_date"),
        readAll<BackupRecord>(client, "budget_loan_schedules", "*", "account_id"),
        readAll<BackupRecord>(client, "budget_savings_goals", "*", "deadline"),
      ]);
      const data = Object.fromEntries(BACKUP_COLLECTIONS.map((name, index) => [name, collections[index]])) as Record<BackupCollection, BackupRecord[]>;
      const validation = validateBudgetBackup({
        format: "budget-tracker-backup",
        schema_version: 1,
        exported_at: new Date().toISOString(),
        data,
      });
      if (!validation.backup) throw new Error([...validation.errors, ...validation.duplicates, ...validation.missingReferences].join(" "));
      const blob = new Blob([JSON.stringify(validation.backup, null, 2)], { type: "application/json" });
      if (blob.size > 25 * 1024 * 1024) throw new Error("This backup is larger than the 25 MB restore limit and cannot be imported.");
      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = href;
      link.download = `budget-tracker-backup-${today()}.json`;
      link.click();
      URL.revokeObjectURL(href);
      setSettingsNotice("Your version 1 budget backup was downloaded.");
    } catch (exportError) {
      setBackupError(exportError instanceof Error ? exportError.message : "Could not export the budget backup.");
    } finally {
      setBackupBusy(false);
    }
  }
  async function selectBudgetBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    setBackupError("");
    setBackupPreview(null);
    setPendingBackup(null);
    setRestoreConfirmed(false);
    setBackupFileName(file?.name ?? "");
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      setBackupError("Backup files must be 25 MB or smaller.");
      return;
    }
    setBackupBusy(true);
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const preview = validateBudgetBackup(parsed);
      setBackupPreview(preview);
      setPendingBackup(preview.backup);
      if (preview.backup) setSettingsNotice("");
      else setBackupError("This backup needs attention before it can be restored.");
    } catch {
      setBackupError("Could not read this file as a Budget Tracker JSON backup.");
    } finally {
      setBackupBusy(false);
    }
  }
  async function restoreBudgetBackup() {
    if (!client || !session || !pendingBackup || !restoreConfirmed || backupBusy) return;
    setBackupBusy(true);
    setBackupError("");
    try {
      const { data, error: restoreError } = await client.rpc("restore_budget_backup", { p_backup: pendingBackup });
      if (restoreError) throw new Error(restoreError.message);
      const summary = data as Record<string, number> | null;
      setPendingBackup(null);
      setBackupPreview(null);
      setRestoreConfirmed(false);
      setBackupFileName("");
      await load();
      setSettingsNotice(`Backup restored: ${summary?.accounts ?? 0} accounts, ${summary?.categories ?? 0} categories, ${summary?.transactions ?? 0} transactions, ${summary?.assignments ?? 0} assignments, ${summary?.savings_goals ?? 0} goals, ${summary?.recurring_series ?? 0} recurring schedules and ${summary?.loan_schedules ?? 0} loan schedules.`);
    } catch (restoreError) {
      setBackupError(restoreError instanceof Error ? restoreError.message : "Could not restore this budget backup.");
    } finally {
      setBackupBusy(false);
    }
  }
  function cancelBudgetBackup() {
    setPendingBackup(null);
    setBackupPreview(null);
    setBackupFileName("");
    setBackupError("");
    setRestoreConfirmed(false);
    if (backupInput.current) backupInput.current.value = "";
  }
  async function saveAccountAppearance(event: FormEvent) {
    event.preventDefault();
    if (!client || !activeAccount) return;
    await perform(() => client!.from("budget_accounts").update({ icon: editAccountIcon, color: editAccountColor }).eq("id", activeAccount.id), () => {
      setEditingAppearance(false); setReconcileNotice("Account appearance updated.");
    });
  }
  async function deleteAccount(selectedAccount: Account) {
    if (!client) return;
    if (selectedAccount.type === "credit_card") {
      setError("Credit card accounts and their payment categories are kept to preserve payment history.");
      return;
    }
    if (transactions.some(t => t.account_id === selectedAccount.id || t.destination_account_id === selectedAccount.id)) {
      setError("This account has transactions. Delete them from account details before deleting the account."); return;
    }
    const linkedGoals = goals.filter(goal => goal.account_id === selectedAccount.id);
    const warning = linkedGoals.length
      ? `Delete ${selectedAccount.name}? This will also delete ${linkedGoals.length} linked savings goal${linkedGoals.length === 1 ? "" : "s"}. This cannot be undone.`
      : `Delete ${selectedAccount.name}? This cannot be undone.`;
    if (!window.confirm(warning)) return;
    await perform(async () => {
      const result = await client!.from("budget_accounts").delete().eq("id", selectedAccount.id);
      if (result.error?.code === "23503") return { error: { message: "This account has transactions. Delete them from account details before deleting the account." } };
      return result;
    }, () => {
      setSelectedAccountId(""); setEditingAccount(false); setEditingCurrency(false); setReconcileAccount("");
      if (redesign) navigate("budget");
      setReconcileNotice("Account deleted.");
    });
  }
  const field = (label: string, child: React.ReactNode) => <label className="grid min-w-0 gap-2 text-sm font-medium">{label}{child}</label>;
  const accountBalanceFor = (id: string) => accountBalance(id, transactions, accounts);
  const accountSidebarGroups = [
    { id: "cash", label: "Cash", accounts: accounts.filter(account => ["cash", "checking", "savings", "e_wallet"].includes(account.type)) },
    { id: "credit", label: "Credit", accounts: accounts.filter(account => account.type === "credit_card") },
    { id: "loans", label: "Loans", accounts: accounts.filter(account => account.type === "loan") },
    { id: "other", label: "Other", accounts: accounts.filter(account => account.type === "other") },
  ].filter(group => group.accounts.length > 0);
  const accountGroupBalance = (groupAccounts: Account[]) => groupAccounts.reduce((sum, account) =>
    sum + convertCurrencyAmount(accountBalanceFor(account.id), account.currency_code ?? "PHP", preferences.default_currency, account.exchange_rate ?? 1), 0);
  const ready = readyToAssign(month, assignments, transactions, accounts, preferences.default_currency);
  const mobileDraft = mobileAssignmentDrafts[mobileAssignmentKey];
  const mobileEditorOpen = view === "budget" && !!mobileDraft && mobileDraft.month === month;
  const cardPayments = creditCardPaymentMetrics(month, accounts, categories, assignments, transactions, preferences.default_currency);
  const cardPaymentsByCategory = new Map(cardPayments.map(metrics => [metrics.category_id, metrics]));
  const displayCategories = categories.map(category => ({ ...category, name: displayCategoryName(category) }));
  const selected = categories.find(c => c.id === selectedCategory);
  const hasStarterTemplate = STARTER_CATEGORY_TEMPLATE.every(templateGroup => groups.some(group => group.name === templateGroup.group));
  const onboardingSteps = [
    { label: "Add an account", complete: accounts.length > 0, action: openAccountDialog },
    { label: "Assign income to a category", complete: assignments.length > 0, action: startIncomeAssignment },
    { label: "Create categories", complete: hasStarterTemplate || categories.some(category => !DEFAULT_CATEGORIES.includes(category.name)), action: startCategoryCreation },
    { label: "Add your first transaction", complete: transactions.length > 0, action: startFirstTransaction },
  ];
  const dashboard = dashboardSummary(accounts, transactions, dashboardMonth, preferences.default_currency);
  const cashflowMonths = monthlyCashflow(transactions, dashboardMonth, accounts, preferences.default_currency);
  const previousMonth = cashflowMonths[4].month;
  const previousDashboard = dashboardSummary(accounts, transactions, previousMonth, preferences.default_currency);
  const netWorthMonths = monthlyNetWorth(accounts, transactions, dashboardMonth, preferences.default_currency);
  const monthEndTransactions = transactions.filter(transaction => transaction.date.slice(0, 7) <= dashboardMonth);
  const monthEndSummary = dashboardSummary(accounts, monthEndTransactions, dashboardMonth, preferences.default_currency);
  const previousNetWorth = netWorthMonths.length > 1 ? netWorthMonths[netWorthMonths.length - 2].balance : null;
  const netWorthChange = previousNetWorth === null ? null : monthEndSummary.balance - previousNetWorth;
  const incomeChange = previousDashboard.income > 0 && dashboard.income > 0 ? (dashboard.income - previousDashboard.income) / previousDashboard.income * 100 : null;
  const expenseChange = previousDashboard.expenses > 0 && dashboard.expenses > 0 ? (dashboard.expenses - previousDashboard.expenses) / previousDashboard.expenses * 100 : null;
  const savingsRate = dashboard.income > 0 ? dashboard.cashflow / dashboard.income * 100 : null;
  const previousSavingsRate = previousDashboard.income > 0 ? previousDashboard.cashflow / previousDashboard.income * 100 : null;
  const savingsChange = savingsRate !== null && previousSavingsRate !== null ? savingsRate - previousSavingsRate : null;
  const insights = spendingInsights(displayCategories, dashboard.expensesByCategory, previousDashboard.expensesByCategory);
  const breakdown = displayCategories
    .map(c => ({ ...c, icon: c.icon ?? "tag", color: colorValue(c.color), amount: dashboard.expensesByCategory.get(c.id) ?? 0 }))
    .filter(c => c.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  const selectedBalance = reconcileAccount ? accountBalance(reconcileAccount, transactions, accounts) : 0;
  const selectedReconcileAccount = accounts.find(account => account.id === reconcileAccount);
  const enteredBalance = selectedReconcileAccount && actualBalance.trim() ? parseCurrencyBalance(actualBalance, selectedReconcileAccount.currency_code ?? "PHP", preferences.locale) : actualBalance.trim() ? null : 0;
  const parsedBalance = enteredBalance !== null && accounts.find(a => a.id === reconcileAccount && isLiability(a.type)) ? -enteredBalance : enteredBalance;
  const difference = parsedBalance === null ? null : parsedBalance - selectedBalance;
  const validDifference = difference !== null && Number.isSafeInteger(selectedBalance) && Number.isSafeInteger(difference);
  const activeAccount = accounts.find(a => a.id === selectedAccountId);
  const transactionAccount = accounts.find(a => a.id === transactionAccountId);
  const transactionAmountPreview = transactionAccount ? parseCurrencyAmount(amount, transactionAccount.currency_code ?? "PHP", preferences.locale) : null;
  const transactionDestination = accounts.find(a => a.id === destination);
  const transferDestinationPreview = transactionAccount && transactionDestination && transactionAmountPreview !== null
    ? convertCurrencyAmount(transactionAmountPreview, transactionAccount.currency_code ?? "PHP", transactionDestination.currency_code ?? "PHP", (transactionAccount.exchange_rate ?? 1) / (transactionDestination.exchange_rate ?? 1))
    : null;
  const paymentCategory = categories.find(item => item.credit_card_account_id === transactionDestination?.id);
  const paymentReserve = paymentCategory ? cardPaymentsByCategory.get(paymentCategory.id)?.reserved ?? 0 : 0;
  const paymentAmountInDefault = transactionAccount && transactionAmountPreview !== null
    ? convertCurrencyAmount(transactionAmountPreview, transactionAccount.currency_code ?? "PHP", preferences.default_currency, transactionAccount.exchange_rate ?? 1)
    : null;
  const paymentOverage = budgetEffect === "credit_card_payment" && paymentAmountInDefault !== null
    ? Math.max(0, paymentAmountInDefault - paymentReserve)
    : 0;
  const activeTransactions = activeAccount ? transactions.filter(t => t.account_id === activeAccount.id || t.destination_account_id === activeAccount.id) : [];
  const defaultCurrencyLocked = accounts.length > 0 || transactions.length > 0 || assignments.length > 0
    || categories.some(category => category.target_amount !== null) || goals.length > 0 || loanSchedules.length > 0;
  const activeGoals = goals.filter(goal => !goal.archived_at);
  const archivedGoals = goals.filter(goal => Boolean(goal.archived_at));
  const topGoals = activeGoals.slice(0, 3);
  const metricsForGoal = (goal: SavingsGoal) => savingsGoalMetrics(goal, assignments, transactions, today(), accounts, preferences.default_currency);
  const matchesBudgetFilter = (category: Category, filter = budgetFilter) => {
    const status = categorySpendingStatus(category, month, assignments, transactions, accounts, preferences.default_currency, categories);
    if (filter === "overspent") return status.state === "overspent";
    if (filter === "underfunded") return redesign
      ? category.credit_card_account_id ? (cardPaymentsByCategory.get(category.id)?.unfunded ?? 0) > 0 : category.target_amount !== null && category.target_amount > 0 && status.available < category.target_amount
      : status.state === "warning";
    if (filter === "available") return status.available > 0;
    if (filter === "to-fill") return category.target_amount !== null && category.target_amount > 0 && status.available < category.target_amount;
    return true;
  };
  const budgetFilterCount = (filter: BudgetFilter) => categories.filter(category => matchesBudgetFilter(category, filter)).length;
  const hiddenSelectedCategories = categories.filter(category => selectedCategories.has(category.id) && !matchesBudgetFilter(category)).length;
  const changeBudgetFilter = (filter: BudgetFilter) => {
    if (filter !== "all" && filter !== budgetFilter) {
      const matchingGroups = new Set(categories.filter(category => matchesBudgetFilter(category, filter)).map(category => category.group_id));
      setCollapsedGroups(current => new Set([...current].filter(id => !matchingGroups.has(id))));
    }
    setBudgetFilter(filter);
  };
  const initialBalance = openingBalance.trim() ? parseCurrencyBalance(openingBalance.trim(), newAccountCurrency, preferences.locale) : 0;
  const draggedCategory = categories.find(category => category.id === draggingItem);
  const draggedGroup = groups.find(group => group.id === draggingItem);
  const AccountSettingsContainer = redesign ? "details" : "div";

  return <div className={theme === "dark" ? "dark" : ""}><main data-budget-redesign={redesign ? "true" : undefined} className={`budget-app min-h-screen antialiased dark:[color-scheme:dark] budget-mobile-view-${redesign ? view : "desktop"} ${mobileEditorOpen ? "budget-mobile-editing" : ""} ${redesign ? "bg-[#0d0e22] text-[#f2f1fb]" : "bg-[#080f20] text-[#edf3ff]"}`}>
    <Head><title>{redesign ? "Budget planner" : "Budget tracker"}</title><meta name="robots" content="noindex, nofollow" /></Head>
    {(draggedCategory || draggedGroup) && mobilePlanScreen !== "reorder" && <div ref={element => {
      dragPreview.current = element;
      if (element && activeDrag.current) positionDragPreview(element, activeDrag.current.currentX, activeDrag.current.currentY);
    }} aria-hidden="true" data-budget-drag-preview className="pointer-events-none fixed left-0 top-0 z-50 flex w-56 max-w-[calc(100vw-1rem)] items-center gap-3 rounded-lg border border-[#75a7ff] bg-[#1a2943] px-3 py-2 text-[#edf3ff] shadow-[0_12px_28px_rgba(0,0,0,0.45)]">
      <span className="text-lg text-[#9baac2]">⠿</span>
      {draggedCategory && <VisualMark icon={draggedCategory.icon ?? "tag"} color={colorValue(draggedCategory.color)} className="h-9 w-9 shrink-0 rounded-lg text-base" />}
      <span className="min-w-0"><span className="block truncate text-sm font-semibold">{draggedCategory ? displayCategoryName(draggedCategory) : draggedGroup?.name}</span><span className="block text-xs text-[#b8c8e2]">Moving {draggedCategory ? "category" : "group"}</span></span>
    </div>}
    {redesign && <div className="budget-mobile-chrome md:hidden">
      {view !== "transactions" && view !== "dashboard" && view !== "reports" && <div className="budget-mobile-appbar">
        {view === "accounts" && activeAccount ? <button type="button" className="min-h-11 rounded px-2 text-sm font-semibold text-[#c4c6ff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#aaaaff]" onClick={() => { setSelectedAccountId(""); navigate("accounts"); window.scrollTo({ top: 0, behavior: "auto" }); }}>‹ All accounts</button> : view !== "budget" && <span aria-hidden="true" />}
        {view === "budget" && <div className="budget-mobile-month"><MonthPicker label="Choose month" value={month} onChange={changeMonth} disabled={busy} align="center" hideLabel locale={preferences.locale} /></div>}
        {view === "budget" && client && session && authorized && !checking && <div ref={mobilePlanMenuRef} className="budget-mobile-plan-menu" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setMobilePlanMenu(false); }}>
          <button ref={mobilePlanMenuButtonRef} type="button" className="budget-mobile-icon" aria-label="Plan actions" aria-expanded={mobilePlanMenu} aria-controls="mobile-plan-actions" onClick={() => setMobilePlanMenu(open => !open)}>•••</button>
          {mobilePlanMenu && <div id="mobile-plan-actions" className="budget-mobile-plan-menu-list">
            <button type="button" onClick={() => { setMobilePlanMenu(false); setMobilePlanScreen("manage"); }}>Manage plan</button>
            <button type="button" onClick={() => { setMobilePlanMenu(false); setMobilePlanScreen("reorder"); }}>Reorder categories</button>
            <button type="button" disabled={busy} onClick={() => { createTriggerRef.current = mobilePlanMenuButtonRef.current; setMobilePlanMenu(false); setError(""); setCreateCategoryForm("category"); }}>Add category</button>
            <button type="button" disabled={busy} onClick={() => { createTriggerRef.current = mobilePlanMenuButtonRef.current; setMobilePlanMenu(false); setError(""); setCreateCategoryForm("group"); }}>Add group</button>
            <div role="group" aria-label="Plan filters" className="border-t border-[#4b4d72] pt-1">
              {budgetFilterOptions.map(option => <button key={option.value} type="button" aria-pressed={budgetFilter === option.value} onClick={() => { changeBudgetFilter(option.value); setMobilePlanMenu(false); mobilePlanMenuButtonRef.current?.focus(); }}>{option.label}</button>)}
            </div>
          </div>}
        </div>}
        {view === "accounts" && <button type="button" aria-label="Add account" onClick={event => { accountTriggerRef.current = event.currentTarget; openAccountDialog(); }} className="budget-mobile-icon">＋</button>}
      </div>}
      {view === "dashboard" && <h1 className="budget-mobile-heading">Dashboard</h1>}
      {view === "budget" && <h1 className="budget-mobile-heading sr-only">Plan</h1>}
      {view === "transactions" && <h1 className="budget-mobile-heading">Spending</h1>}
      {view === "accounts" && <h1 className="budget-mobile-heading">Accounts</h1>}
      {view === "reports" && <h1 className="budget-mobile-heading">Reflect</h1>}
    </div>}
    <div className="w-full px-3 py-3 sm:px-5 lg:px-6">
      <header className={`flex flex-wrap items-center justify-between gap-4 border-b pb-4 ${redesign ? "border-[#2b2c47]" : "border-[#26385c]"}`}>
        <div className="flex items-center gap-3"><span className={`flex h-11 w-11 shrink-0 items-center justify-center border text-white ${redesign ? "rounded-xl border-[#6265a8] bg-[#34365f]" : "rounded-md border-[#4f66a3] bg-[#273c72]"}`}><SectionIcon name={redesign ? "budget" : "accounts"} /></span><div><h1 className="text-lg font-semibold tracking-tight text-[#edf3ff]">{redesign ? "Budget planner" : "Budget tracker"}</h1><p className={`mt-0.5 text-xs ${redesign ? "text-[#aeb0c5]" : "text-[#93a3bd]"}`}>{redesign ? "A clear plan for the money you have." : "Give your money a purpose."}</p></div></div>
      </header>
      {themeError && <p role="status" className="mt-5 text-sm text-[#d7e2f5]">{themeError}</p>}
      {viewStorageError && <p role="status" className="mt-5 text-sm text-[#d7e2f5]">{viewStorageError}</p>}
      {error && !createCategoryForm && !createAccountOpen && !transactionOpen && !goalFormOpen && <p role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error}</p>}
      {!client ? <p className="mt-8">Supabase is not configured. Set the project URL and public key before using the tracker.</p>
        : checking ? <DashboardSkeleton />
        : !session ? <form onSubmit={signIn} className={`${panel} mx-auto my-12 grid max-w-md gap-5 p-6 sm:my-20 sm:p-8`}>
          <div><h2 className="text-2xl font-semibold tracking-tight">Sign in</h2><p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Your budget, all in one place.</p></div>
          {field("Email", <input className={input} type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />)}
          {field("Password", <input className={input} type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />)}
          <button className={button} disabled={busy}>Sign in</button>
        </form> : !authorized && loadingBudget ? <DashboardSkeleton />         : !authorized ? <div className="mt-8 space-y-4"><p>Your budget is unavailable. Check your account access or sign out.</p><button type="button" className={secondaryButton} onClick={() => void signOut()}>Sign out</button></div> : <div className={`mt-4 grid items-start gap-4 lg:gap-5 ${redesign ? "md:grid-cols-[15.5rem_minmax(0,1fr)]" : "md:grid-cols-[13rem_minmax(0,1fr)]"}`}>
          <aside className={`${redesign ? "min-w-0 rounded-xl border border-[#2b2c47] bg-[#151630] md:flex md:h-[calc(100dvh-2rem)] md:flex-col" : `${panel} min-w-0 md:max-h-[calc(100vh-5rem)]`} p-2 md:sticky md:top-4 md:overflow-y-auto md:p-3`}>
          <nav aria-label={redesign ? "Budget planner sections" : "Budget tracker sections"} className="flex gap-1 overflow-x-auto md:grid md:shrink-0 md:grid-cols-1 md:gap-2">
            {(redesign ? redesignedNavigation : (["dashboard", "reports", "goals", "budget", "accounts", "transactions", "settings"] as const).map(section => ({ section, label: section }))).map(({ section, label }) => <button
              key={section}
              type="button"
              aria-current={view === section ? "page" : undefined}
              onClick={() => { if (redesign && (section === "budget" || section === "transactions")) setSelectedAccountId(""); navigate(section, undefined, section === "transactions"); }}
              className={`flex min-h-11 shrink-0 items-center justify-center gap-2 px-3 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 md:justify-start ${redesign ? `rounded-lg focus-visible:outline-[#8588ff] ${view === section ? "bg-[#23245d] text-white" : "text-[#d4d5e8] hover:bg-[#20213b]"}` : `rounded-md capitalize focus-visible:outline-[#75a7ff] ${view === section ? "bg-[#213768] text-[#eaf1ff]" : "text-[#9baac2] hover:bg-[#17243b] hover:text-[#edf3ff]"}`}`}
            ><SectionIcon name={section === "dashboard" ? "dashboard" : section} />{label}</button>)}
            <button type="button" onClick={() => void signOut()} className="flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-[#9baac2] transition-colors hover:bg-[#17243b] hover:text-[#edf3ff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#75a7ff] md:mt-2 md:justify-start md:border-t md:border-[#34466a] md:rounded-t-none">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-5 w-5 shrink-0"><path d="M10 4H5v16h5m5-12 4 4-4 4m4-4H9" strokeLinecap="round" strokeLinejoin="round" /></svg>Sign out
            </button>
          </nav>
          {redesign && <div className="mt-5 border-t border-[#2b2c47] px-2 pb-2 pt-4 md:flex md:min-h-0 md:flex-1 md:flex-col">
            <div className="flex items-center justify-between gap-2"><h2 className="text-sm font-bold text-white">Accounts</h2>            <button type="button" aria-label="Add account" title="Add account" disabled={busy} onClick={event => { accountTriggerRef.current = event.currentTarget; openAccountDialog(); }} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#393a54] text-lg font-semibold text-white transition-colors hover:bg-[#44455f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8588ff] disabled:opacity-50">+</button></div>
            <p className="mt-1 text-xs text-[#b6b7c9]">Current balances</p>
            {accounts.length === 0 ? <p className="mt-3 text-sm text-[#c7c8d7]">No accounts yet. Add one to get started.</p> : <div className="mt-4 max-h-[min(45vh,28rem)] space-y-3 overflow-y-auto pr-1 md:min-h-0 md:max-h-none md:flex-1">{accountSidebarGroups.map(group => {
              const collapsed = collapsedAccountGroups.has(group.id);
              const groupBalance = accountGroupBalance(group.accounts);
              return <section key={group.id} aria-label={`${group.label} accounts`}>
                <h3 className="m-0">
                  <button type="button" aria-expanded={!collapsed} aria-controls={`sidebar-accounts-${group.id}`} onClick={() => setCollapsedAccountGroups(current => {
                    const next = new Set(current);
                    if (next.has(group.id)) next.delete(group.id); else next.add(group.id);
                    return next;
                  })} className="flex min-h-10 w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-2 py-2 text-left text-xs font-semibold text-[#c0c1d5] transition-colors hover:bg-[#20213b] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8588ff]">
                    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" className={`h-3.5 w-3.5 shrink-0 transition-transform ${collapsed ? "-rotate-90" : ""}`}><path d="m3 6 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    <span className="min-w-0 flex-1">{group.label}</span>
                    <span className={`max-w-full break-all text-right font-medium tabular-nums ${groupBalance < 0 ? "text-[#ff8793]" : "text-[#d6d6e4]"}`}>{money(groupBalance)}</span>
                  </button>
                </h3>
                <ul id={`sidebar-accounts-${group.id}`} hidden={collapsed} className="mt-1 space-y-1 border-t border-[#2b2c47] pt-1">{group.accounts.map(account => <li key={account.id}>
                  <button type="button" disabled={busy} aria-pressed={view === "accounts" && activeAccount?.id === account.id} onClick={() => { navigate("accounts", account.id, true); setSelectedCategory(""); selectAccount(account.id); }} className={`flex min-h-11 w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8588ff] disabled:opacity-50 ${view === "accounts" && activeAccount?.id === account.id ? "bg-[#292a50] text-white" : "text-[#e4e4f0] hover:bg-[#20213b]"}`}>
                    <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${accountBalanceFor(account.id) < 0 ? "bg-[#ed5867]" : "bg-[#a5a6c1]"}`} />
                    <span className="grid min-w-0 gap-0.5"><span className="break-words font-medium leading-snug">{account.name}</span>
                    <span className={`break-all text-xs leading-snug tabular-nums ${accountBalanceFor(account.id) < 0 ? "text-[#ff8793]" : "text-[#c0c1d5]"}`}>{accountBalanceLabel(account, accountBalanceFor(account.id), preferences.locale)}</span></span>
                  </button>
                </li>)}</ul>
              </section>;
            })}</div>}
          </div>}
          {!redesign && view === "budget" && <div className="mt-6 hidden border-t border-slate-200 px-2 pb-2 pt-5 dark:border-slate-700 md:block">
            <div className="flex items-center justify-between gap-2"><h2 className="text-sm font-bold">Accounts</h2><button type="button" className="min-h-11 text-sm font-semibold text-blue-800 underline dark:text-blue-300" onClick={() => navigate("accounts")}>Manage</button></div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">Current balances</p>
            {accounts.length === 0 ? <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">No accounts yet.</p> : <ul className="mt-3 space-y-3">{accounts.map(a => <li key={a.id} className="text-sm"><span className="block break-words font-medium">{a.name}</span><span className="tabular-nums text-slate-600 dark:text-slate-300">{accountBalanceLabel(a, accountBalanceFor(a.id), preferences.locale)}</span></li>)}</ul>}
          </div>}
          {!redesign && view === "budget" && <details className="mx-2 mt-3 border-t border-slate-200 py-3 dark:border-slate-700 md:hidden">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-bold">Account overview</summary>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">Current balances</p>
            {accounts.length === 0 ? <p className="mt-2 text-sm">No accounts yet.</p> : <ul className="mt-2 space-y-2">{accounts.map(a => <li key={a.id} className="flex items-center justify-between gap-3 text-sm"><span className="min-w-0 break-words">{a.name}</span><span className="shrink-0 tabular-nums">{accountBalanceLabel(a, accountBalanceFor(a.id), preferences.locale)}</span></li>)}</ul>}
            <button type="button" className="mt-3 min-h-11 text-sm font-semibold text-blue-800 underline dark:text-blue-300" onClick={() => navigate("accounts")}>Manage accounts</button>
          </details>}
          </aside>
          <div className="min-w-0">
          {view === "transactions" && <>{redesign ? <div className="mb-5"><h2 className="hidden text-2xl font-semibold tracking-tight md:block">All Accounts</h2><p className="mt-1 text-sm text-[#b6b7c9]">Review transactions across your accounts.</p>{reconcileNotice && <p role="status" className="mt-3 text-sm text-emerald-300">{reconcileNotice}</p>}</div> : <div className="mb-4 flex justify-end"><button type="button" className={button} disabled={busy} aria-haspopup="dialog" aria-controls="add-transaction-dialog" onClick={startFirstTransaction}>Add transaction</button></div>}<TransactionList transactions={transactions} accounts={accounts} categories={displayCategories} busy={busy} locale={preferences.locale} defaultCurrency={preferences.default_currency} firstDayOfWeek={preferences.first_day_of_week} redesign={redesign} onAdd={trigger => openTransactionDialog(trigger)} onDelete={transaction => void deleteTransaction(transaction)} onCategoryChange={(transaction, categoryId) => void recategorize(transaction, categoryId)} onEdit={(transaction, trigger) => openTransactionDialog(trigger, "", transaction)} />{redesign && <button type="button" className="budget-mobile-add-transaction md:hidden" aria-haspopup="dialog" aria-controls="add-transaction-dialog" disabled={busy} onClick={startFirstTransaction}>
            <span aria-hidden="true">＋</span> Add transaction
          </button>}</>}
          {view === "reports" && <BudgetReports accounts={accounts} categories={displayCategories} transactions={transactions} currency={preferences.default_currency} locale={preferences.locale} money={money} compactMoney={compactMoney} redesign={redesign} />}
          {view === "settings" && <section className="space-y-5">
            <div><h2 className="text-2xl font-semibold tracking-tight">Settings</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Choose your appearance and how amounts and dates are displayed.</p></div>
            <div className={`${panel} flex max-w-2xl flex-wrap items-center justify-between gap-4 p-5 sm:p-6`}>
              <div><h3 className="text-base font-semibold">Appearance</h3><p className="mt-1 text-sm text-[#aab9d1]">Current theme: {theme === "dark" ? "Dark" : "Light"}</p></div>
              <button type="button" className={secondaryButton} onClick={toggleTheme}>Switch to {theme === "light" ? "dark" : "light"} mode</button>
            </div>
            {settingsNotice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200">{settingsNotice}</p>}
            <form onSubmit={savePreferences} className={`${panel} grid max-w-2xl gap-5 p-5 sm:p-6`}>
              {field("Default currency", <select className={input} value={preferences.default_currency} disabled={busy || defaultCurrencyLocked} onChange={event => void changeDefaultCurrency(event.target.value)}>{CURRENCIES.map(currency => <option key={currency.code} value={currency.code}>{currency.code} — {currency.name}</option>)}</select>)}
              {field("Number and date format", <select className={input} value={preferences.locale} disabled={busy} onChange={event => setPreferences({ ...preferences, locale: event.target.value })}>{LOCALES.map(locale => <option key={locale.value} value={locale.value}>{locale.label}</option>)}</select>)}
              {field("First day of week", <select className={input} value={preferences.first_day_of_week} disabled={busy} onChange={event => setPreferences({ ...preferences, first_day_of_week: Number(event.target.value) as 0 | 1 })}><option value={0}>Sunday</option><option value={1}>Monday</option></select>)}
              <p className="text-sm text-slate-600 dark:text-slate-300">{defaultCurrencyLocked ? "Default currency is locked because existing budget amounts have no separate currency metadata." : "Choose the default currency before adding accounts, budgets, or goals."}</p>
              <div><button className={button} disabled={busy}>{busy ? "Saving…" : "Save settings"}</button></div>
            </form>
            <section aria-labelledby="backup-title" className={`${panel} grid max-w-2xl gap-5 p-5 sm:p-6`}>
              <div>
                <h3 id="backup-title" className="text-lg font-semibold">Import &amp; Export</h3>
                <p className="mt-1 text-sm text-[#aab9d1]">Download a versioned JSON backup or restore one into an empty budget.</p>
              </div>
              <p className="rounded-lg border border-amber-700/60 bg-amber-950/30 p-3 text-sm text-amber-100">
                Backup files contain sensitive financial information. Store them securely. Files are read in this browser and are not sent to the server unless you confirm a restore.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" className={secondaryButton} disabled={backupBusy || !client || !session} onClick={() => void exportBudgetBackup()}>
                  {backupBusy ? "Working…" : "Download JSON backup"}
                </button>
                <span className="text-xs text-[#aab9d1]">Includes accounts, categories, assignments, transactions, exchange snapshots, goals, recurring records, loan schedules and preferences.</span>
              </div>
              <label className="grid gap-2 text-sm font-medium">
                Choose a Budget Tracker backup (.json)
                <input
                  ref={backupInput}
                  type="file"
                  accept=".json,application/json"
                  className={input}
                  disabled={backupBusy || !client || !session}
                  onChange={event => void selectBudgetBackup(event)}
                />
              </label>
              {backupFileName && <p className="break-all text-sm text-[#aab9d1]">Selected file: {backupFileName}</p>}
              {backupPreview && <div aria-live="polite" className="grid gap-3 rounded-lg border border-[#34466a] p-4">
                <h4 className="font-semibold">Backup preview</h4>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
                  {BACKUP_COLLECTIONS.map(collection => <div key={collection} className="min-w-0">
                    <dt className="break-words capitalize text-[#aab9d1]">{collection.replaceAll("_", " ")}</dt>
                    <dd className="font-semibold tabular-nums">{backupPreview.counts[collection]}</dd>
                  </div>)}
                </dl>
                <div>
                  <h5 className="text-sm font-semibold">Accounts and current balances</h5>
                  {backupPreview.accounts.length ? <ul className="mt-1 space-y-1 text-sm">
                    {backupPreview.accounts.map(account => <li key={account.id} className="flex flex-wrap justify-between gap-2">
                      <span className="break-words">{account.name} <span className="text-[#aab9d1]">({account.currency})</span></span>
                      <span className="tabular-nums">{account.balance === null ? "Balance unavailable" : formatCurrency(account.balance, account.currency, preferences.locale)}</span>
                    </li>)}
                  </ul> : <p className="mt-1 text-sm text-[#aab9d1]">No accounts in this backup.</p>}
                </div>
                {(backupPreview.errors.length > 0 || backupPreview.duplicates.length > 0 || backupPreview.missingReferences.length > 0) && <div role="alert" className="grid gap-2 text-sm text-rose-200">
                  {backupPreview.errors.length > 0 && <p>{backupPreview.errors.length} validation error(s): {backupPreview.errors.slice(0, 5).join(" ")}</p>}
                  {backupPreview.duplicates.length > 0 && <p>{backupPreview.duplicates.length} duplicate record(s): {backupPreview.duplicates.slice(0, 5).join(" ")}</p>}
                  {backupPreview.missingReferences.length > 0 && <p>{backupPreview.missingReferences.length} missing reference(s): {backupPreview.missingReferences.slice(0, 5).join(" ")}</p>}
                </div>}
                {pendingBackup && <div className="grid gap-3 border-t border-[#34466a] pt-3">
                  <p className="text-sm text-amber-100">Restore is supported only when this budget is empty. The database will validate and apply all records atomically; failures leave the budget unchanged.</p>
                  <label className="flex items-start gap-3 text-sm">
                    <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-blue-500" checked={restoreConfirmed} onChange={event => setRestoreConfirmed(event.target.checked)} />
                    <span>I understand this restore is for an empty budget and confirm importing this backup.</span>
                  </label>
                  <div className="flex flex-wrap gap-3">
                    <button type="button" className={button} disabled={!restoreConfirmed || backupBusy} onClick={() => void restoreBudgetBackup()}>
                      {backupBusy ? "Restoring…" : "Restore backup"}
                    </button>
                    <button type="button" className={secondaryButton} disabled={backupBusy} onClick={cancelBudgetBackup}>Cancel</button>
                  </div>
                </div>}
              </div>}
              {backupError && <p role="alert" className="break-words text-sm text-rose-300">{backupError}</p>}
            </section>
          </section>}
          {view === "dashboard" && <section className={`space-y-4 ${redesign ? "budget-dashboard" : ""}`}>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div><h2 className={`${redesign ? "hidden md:block " : ""}text-2xl font-semibold tracking-tight`}>Dashboard</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">See where your money stands.</p></div>
              <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
              <div className={`min-w-0 flex-1 sm:w-48 sm:flex-none sm:basis-auto ${redesign ? "basis-full md:basis-auto" : "basis-40"}`}><MonthPicker label="Dashboard month" value={dashboardMonth} onChange={setDashboardMonth} locale={preferences.locale} /></div>
              <button type="button" className={`${button} ${redesign ? "budget-mobile-add-transaction" : ""}`} disabled={busy} aria-haspopup="dialog" aria-controls="add-transaction-dialog" onClick={startFirstTransaction}><span aria-hidden="true" className="text-lg leading-none">{redesign ? "＋" : "+"}</span>Add transaction</button>
              </div>
            </div>
            {onboardingUser === session.user.id && !onboardingDismissed && <section aria-labelledby="welcome-checklist-title" className={`${panel} p-5`}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div><h3 id="welcome-checklist-title" className="text-lg font-semibold">Welcome! Let’s get your budget started.</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">A few steps will help you make the most of your budget.</p></div>
                <button type="button" className={secondaryButton} onClick={dismissOnboarding}>Dismiss checklist</button>
              </div>
              <ol className="mt-4 grid gap-3 sm:grid-cols-2">
                {onboardingSteps.map((step, index) => <li key={step.label} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <span className="flex items-center gap-2 text-sm font-medium"><span aria-hidden="true" className={`flex h-7 w-7 items-center justify-center rounded-full ${step.complete ? "bg-emerald-900/50 text-emerald-200" : "bg-[#26385c] text-[#edf3ff]"}`}>{step.complete ? "✓" : index + 1}</span>{step.label}</span>
                  {step.complete ? <span className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">Done</span> : <button type="button" className={secondaryButton} onClick={step.action}>Start</button>}
                </li>)}
              </ol>
            </section>}
            <dl className={`${panel} ${redesign ? "budget-dashboard-metrics" : ""} grid grid-cols-1 min-[400px]:grid-cols-2 xl:grid-cols-5 [&>div]:min-w-0`}>
              <div className="p-4 sm:p-5">
                <dt className="text-sm font-medium text-slate-600 dark:text-slate-400">Net worth</dt>
                <dd className="mt-2 break-words text-lg font-semibold tracking-tight tabular-nums sm:text-2xl">{money(monthEndSummary.balance)}</dd>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Month end · Assets {money(monthEndSummary.assets)} · Debts {money(monthEndSummary.liabilities)}</p>
                <Trend change={netWorthChange} text={money(Math.abs(netWorthChange ?? 0))} />
              </div>
              {([["Monthly income", dashboard.income, incomeChange], ["Monthly expense", dashboard.expenses, expenseChange]] as const).map(([label, value, change]) => <div key={label} className="p-4 sm:p-5">
                <dt className="text-sm font-medium text-slate-600 dark:text-slate-400">{label}</dt>
                <dd className="mt-2 break-words text-lg font-semibold tracking-tight tabular-nums sm:text-2xl">{money(value)}</dd>
                <Trend change={change} text={`${Math.abs(change ?? 0).toFixed(1)}%`} inverse={label === "Monthly expense"} />
              </div>)}
              <div className="p-4 sm:p-5"><dt className="text-sm font-medium text-slate-600 dark:text-slate-400">Savings rate</dt>
                <dd className="mt-2 break-words text-lg font-semibold tracking-tight tabular-nums sm:text-2xl">{savingsRate === null ? "Unavailable" : `${savingsRate.toFixed(1)}%`}</dd>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Income minus expenses, divided by income</p>
                <Trend change={savingsChange} text={`${Math.abs(savingsChange ?? 0).toFixed(1)} percentage points`} />
              </div>
              <div className="p-4 min-[400px]:col-span-2 sm:p-5 xl:col-span-1"><dt className="text-sm font-medium text-slate-600 dark:text-slate-400">Cashflow</dt><dd className="mt-2 break-words text-lg font-semibold tracking-tight tabular-nums sm:text-2xl">{money(dashboard.cashflow)}</dd><p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Income minus expenses</p></div>
            </dl>
            <UpcomingBills series={recurringSeries} occurrences={recurringOccurrences} accounts={accounts} today={today()} locale={preferences.locale} currency={preferences.default_currency} busy={busy} onResolve={resolveRecurring} onUpdate={(rule, changes) => saveRecurring(() => client!.from("budget_recurring_series").update(changes).eq("id", rule.id))} onDelete={rule => saveRecurring(() => client!.from("budget_recurring_series").delete().eq("id", rule.id))} />
            <DebtPayoffPlanner key={session.user.id} userId={session.user.id} accounts={accounts} transactions={transactions} schedules={loanSchedules} currency={preferences.default_currency} locale={preferences.locale} startMonth={today().slice(0, 7)} />
            {insights.length > 0 && <section className={`${panel} p-5`} aria-labelledby="insights-title"><h3 id="insights-title" className="text-lg font-semibold">Insights</h3><ul className="mt-3 space-y-2 text-sm text-slate-700 dark:text-slate-300">{insights.map(insight => <li key={insight}>{insight}</li>)}</ul></section>}
            <section className={`${panel} min-w-0 p-5`}><h3 className="text-lg font-semibold tracking-tight">Net worth over time</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Historical transaction-date conversions are used; today’s manual account rates affect current balances only. Older entries without recorded rates use an estimate based on rates available during migration.</p><NetWorthChart months={netWorthMonths} money={money} compactMoney={compactMoney} locale={preferences.locale} /></section>
            <div className={`${panel} min-w-0 p-5`}>
              <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-semibold tracking-tight">Savings goals</h3><button type="button" className={secondaryButton} onClick={() => { setGoalNotice(""); navigate("goals"); }}>View all goals</button></div>
              {topGoals.length === 0 ? <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">No active goals yet. <button type="button" className="min-h-11 font-semibold text-blue-800 underline dark:text-blue-300" onClick={() => { navigate("goals"); openGoalForm(); }}>Create a savings goal</button>.</p>
                : <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{topGoals.map(goal => {
                  const metrics = metricsForGoal(goal);
                  return <li key={goal.id} className="flex min-w-0 items-center gap-4 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                    <GoalProgressRing name={goal.name} progress={metrics.progress} />
                    <div className="min-w-0"><h4 className="break-words font-semibold">{goal.name}</h4>
                      <p className={`mt-1 text-sm font-medium ${metrics.status === "Complete" ? "text-emerald-700 dark:text-emerald-400" : metrics.status === "Behind" ? "text-amber-800 dark:text-amber-300" : "text-blue-800 dark:text-blue-300"}`}>{metrics.status === "Complete" ? "🎉 Goal reached" : metrics.status}</p>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{money(metrics.currentAmount)} of {money(goal.target_amount)} · due {dateLabel(goal.deadline)}</p>
                    </div>
                  </li>;
                })}</ul>}
            </div>
            {accounts.length === 0 && <div className={`${panel} flex flex-wrap items-center justify-between gap-4 p-5`}><p className="text-sm text-slate-600 dark:text-slate-300">Start by adding an account to see your balances and track your money.</p><button type="button" className={button} onClick={openAccountDialog}>Add your first account</button></div>}
            <div className="grid items-start gap-4 xl:grid-cols-2">
            <div className={`${panel} min-w-0 p-5`}><h3 className="text-lg font-semibold tracking-tight">Cashflow</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Income and expenses by month. Transfers are excluded.</p>
            <CashflowChart months={cashflowMonths} onAddTransaction={startFirstTransaction} money={money} compactMoney={compactMoney} locale={preferences.locale} animate={!reducedMotion} />
            </div>
            <div className={`${panel} min-w-0 p-5 xl:col-start-2 xl:row-span-2 xl:row-start-1`}><h3 className="text-lg font-semibold tracking-tight">Cashflow breakdown</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Expenses by category for the selected month.</p>
              <SpendingChart entries={breakdown.map(c => ({ id: c.id, label: c.name, amount: c.amount, icon: c.icon, color: c.color }))} onAddTransaction={startFirstTransaction} money={money} locale={preferences.locale} animate={!reducedMotion} />
            </div>
            <div className={`${panel} min-w-0 p-5 xl:col-start-1 xl:row-start-2`}><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-semibold tracking-tight">Recent transactions</h3><button type="button" className={secondaryButton} onClick={showAccountsForTransactions}>View accounts</button></div>
              <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                {transactions.length === 0 ? <div className="py-3"><p className="text-sm text-slate-600 dark:text-slate-300">No transactions yet. Add one to get started.</p><button type="button" className={`${button} mt-3`} onClick={startFirstTransaction}>Add your first transaction</button></div> : transactions.slice(0, 5).map(t => <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><strong className="break-words text-sm font-semibold">{transactionTitle(t)}</strong><p className="mt-1 break-words text-xs leading-relaxed text-slate-600 dark:text-slate-400">{dateLabel(t.date)} · {t.kind} · {accounts.find(a => a.id === t.account_id)?.name}{t.kind === "expense" ? ` · ${displayCategories.find(c => c.id === t.category_id)?.name}` : t.kind === "transfer" ? ` → ${accounts.find(a => a.id === t.destination_account_id)?.name}` : ""}{t.payee ? ` · ${t.kind === "income" ? "From" : "To"} ${t.payee}` : ""}</p></div><span className={`text-sm font-semibold tabular-nums ${t.kind === "income" ? "text-emerald-700 dark:text-emerald-400" : ""}`}>{money(t.amount, accounts.find(a => a.id === t.account_id)?.currency_code ?? "PHP")}</span></div>)}
              </div>
            </div>
            </div>
          </section>}
          {view === "goals" && <section className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-4"><div><h2 className="text-2xl font-semibold tracking-tight">Savings goals</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Track progress toward the things you’re saving for.</p></div>
              {!goalFormOpen && <button type="button" className={button} disabled={busy} onClick={() => openGoalForm()}>Add a goal</button>}
            </div>
            {goalNotice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-900/30 dark:text-emerald-200">{goalNotice}</p>}
            {goalFormOpen && <form onSubmit={saveGoal} className={`${panel} grid gap-4 p-5 sm:p-6`}>
              <h3 className="text-lg font-semibold">{editingGoalId ? "Edit savings goal" : "Create a savings goal"}</h3>
              {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error}</p>}
              {field("Goal name", <input className={input} value={goalName} onChange={event => setGoalName(event.target.value)} required maxLength={100} placeholder="e.g. Emergency fund" />)}
              {field(`Target amount (${preferences.default_currency})`, <input className={input} inputMode="decimal" value={goalTarget} onChange={event => setGoalTarget(event.target.value)} required placeholder="e.g. 50000" />)}
              {field("Deadline", <input className={input} type="date" value={goalDeadline} onChange={event => setGoalDeadline(event.target.value)} required />)}
              {field("Track progress from", <select className={input} value={goalSourceType} onChange={event => setGoalSourceType(event.target.value as "category" | "account")}>
                <option value="category">Budget category</option><option value="account">Account</option>
              </select>)}
              {goalSourceType === "category"
                ? field("Category", <select className={input} value={goalCategoryId} onChange={event => setGoalCategoryId(event.target.value)} required><option value="">Select category</option>{categories.filter(category => !category.credit_card_account_id).map(category => <option key={category.id} value={category.id}>{displayCategoryName(category)}</option>)}</select>)
                : field("Account", <select className={input} value={goalAccountId} onChange={event => setGoalAccountId(event.target.value)} required><option value="">Select account</option>{accounts.filter(account => !isLiability(account.type)).map(account => <option key={account.id} value={account.id}>{account.name}</option>)}</select>)}
              <div className="flex flex-wrap gap-3"><button className={button} disabled={busy}>{editingGoalId ? "Save goal" : "Create goal"}</button><button type="button" className={secondaryButton} disabled={busy} onClick={resetGoalForm}>Cancel</button></div>
            </form>}
            {activeGoals.length === 0 ? <div className={`${panel} p-6 text-sm text-slate-600 dark:text-slate-300`}>No active savings goals. Add a goal to get started.</div>
              : <ul className="grid gap-4 xl:grid-cols-2">{activeGoals.map(goal => {
                const metrics = metricsForGoal(goal);
                const sourceName = goal.category_id ? displayCategories.find(category => category.id === goal.category_id)?.name : accounts.find(account => account.id === goal.account_id)?.name;
                return <li key={goal.id} className={`${panel} min-w-0 p-5`}>
                  <div className="flex items-start gap-4"><GoalProgressRing name={goal.name} progress={metrics.progress} />
                    <div className="min-w-0 flex-1"><div className="flex flex-wrap items-start justify-between gap-2"><h3 className="break-words text-lg font-semibold">{goal.name}</h3><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${metrics.status === "Complete" ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200" : metrics.status === "Behind" ? "bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200" : "bg-blue-100 text-blue-900 dark:bg-blue-900/50 dark:text-blue-200"}`}>{metrics.status === "Complete" ? "🎉 Goal reached" : metrics.status}</span></div>
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{money(metrics.currentAmount)} saved of {money(goal.target_amount)}</p>
                      <p className="mt-2 text-sm">Deadline: <time dateTime={goal.deadline}>{dateLabel(goal.deadline)}</time></p>
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Progress from {sourceName ?? "linked source"}</p>
                      {metrics.status !== "Complete" && <p className="mt-2 text-sm font-medium">Suggested monthly contribution: {money(metrics.monthlyContribution)}</p>}
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Projected completion: {metrics.status === "Complete" ? "Goal reached" : metrics.projectedCompletion ? monthLabel(metrics.projectedCompletion, preferences.locale) : "Not enough contribution history yet"}</p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-3 border-t border-slate-200 pt-4 dark:border-slate-700"><button type="button" className={secondaryButton} disabled={busy} onClick={() => openGoalForm(goal)}>Edit {goal.name}</button><button type="button" className={secondaryButton} disabled={busy} onClick={() => void archiveGoal(goal)}>Archive {goal.name}</button></div>
                </li>;
              })}</ul>}
            {archivedGoals.length > 0 && <details className={`${panel} p-5`}><summary className="cursor-pointer font-semibold">Archived goals ({archivedGoals.length})</summary>
              <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-700">{archivedGoals.map(goal => <li key={goal.id} className="flex flex-wrap justify-between gap-3 py-3 text-sm"><span>{goal.name} · {money(goal.target_amount)} · due {dateLabel(goal.deadline)}</span><span className="text-slate-600 dark:text-slate-300">Archived</span></li>)}</ul>
            </details>}
          </section>}
          {view === "budget" && <section>
            <dialog ref={createDialogRef} id="create-category-dialog" aria-modal="true" aria-labelledby="create-dialog-title" onCancel={e => { e.preventDefault(); if (!busy) { setCreateCategoryForm(null); setError(""); } }} className="fixed inset-0 m-auto max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:p-6 [&::backdrop]:bg-slate-900/60">
              <div className="flex items-start justify-between gap-4">
                <h4 id="create-dialog-title" className="text-xl font-bold">{createCategoryForm === "group" ? "Add a category group" : "Add a category"}</h4>
                <button type="button" aria-label="Close dialog" disabled={busy} onClick={() => { setCreateCategoryForm(null); setError(""); }} className={`${secondaryButton} h-11 w-11 shrink-0 text-xl`}>×</button>
              </div>
              {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error}</p>}
              {createCategoryForm === "category" && <form className="mt-5 grid gap-4" onSubmit={e => { e.preventDefault(); const groupId = newCategoryGroup || groups.find(group => !group.system_key)?.id; if (!categoryName.trim() || !groupId) return; void perform(() => client.from("budget_categories").insert({ user_id: session.user.id, name: categoryName.trim(), group_id: groupId, sort_order: nextCategoryOrder(groupId) }), () => { setCategoryName(""); setCreateCategoryForm(null); }); }}>
                {field("New category name", <input className={input} placeholder="New category name" value={categoryName} onChange={e => setCategoryName(e.target.value)} required maxLength={100} />)}
                {field("New category group", <select className={input} value={newCategoryGroup || groups.find(group => !group.system_key)?.id || ""} onChange={e => setNewCategoryGroup(e.target.value)} required>{groups.filter(group => !group.system_key).map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select>)}
                <div className="flex flex-wrap gap-3"><button className={button} disabled={busy || !groups.some(group => !group.system_key)}>Add category</button><button type="button" disabled={busy} onClick={() => { setCreateCategoryForm(null); setError(""); }} className={secondaryButton}>Cancel</button></div>
              </form>}
              {createCategoryForm === "group" && <form className="mt-5 grid gap-4" onSubmit={e => { e.preventDefault(); if (!groupName.trim()) return; void perform(() => client.from("budget_category_groups").insert({ user_id: session.user.id, name: groupName.trim(), sort_order: nextGroupOrder() }), () => { setGroupName(""); setCreateCategoryForm(null); }); }}>
                {field("Group name", <input className={input} value={groupName} onChange={e => setGroupName(e.target.value)} required maxLength={100} />)}
                <div className="flex flex-wrap gap-3"><button className={button} disabled={busy}>Add group</button><button type="button" disabled={busy} onClick={() => { setCreateCategoryForm(null); setError(""); }} className={secondaryButton}>Cancel</button></div>
              </form>}
            </dialog>
            {redesign && <div className="budget-mobile-plan md:hidden">
              <dialog ref={mobilePlanDialogRef} aria-labelledby="mobile-plan-title" aria-modal="true" onCancel={event => {
                event.preventDefault();
                if (!busy && !activeDrag.current?.started) setMobilePlanScreen(current => current === "reorder" ? "manage" : null);
              }} className="budget-mobile-plan-dialog">
                {mobilePlanScreen && <>
                  <header className="budget-mobile-plan-dialog-header">
                    <button data-plan-back type="button" className={secondaryButton} disabled={busy} onClick={() => setMobilePlanScreen(mobilePlanScreen === "reorder" ? "manage" : null)}>{mobilePlanScreen === "reorder" ? "‹ Back" : "‹ Plan"}</button>
                    <h2 id="mobile-plan-title">{mobilePlanScreen === "reorder" ? "Reorder categories" : "Manage plan"}</h2>
                    {mobilePlanScreen === "reorder" && <button type="button" className={secondaryButton} disabled={busy} onClick={() => setMobilePlanScreen("manage")}>Done</button>}
                  </header>
                  <div ref={mobilePlanScrollRef} className="budget-mobile-plan-dialog-scroll">
                    {error && <p role="alert" className="mb-3 rounded border border-red-500 bg-red-950 p-3 text-sm text-red-100">{error} Reload the plan and try again if it changed elsewhere.</p>}
                    <p role="status" aria-live="polite" className="mb-3 text-sm text-[#c7c8d7]">{reorderAnnouncement}</p>
                    {mobilePlanScreen === "reorder" ? <p className="mb-4 text-sm text-[#c7c8d7]">Drag a grip or use the buttons to move groups and categories. Changes save immediately.</p> : <>
                      <div className="mb-4 flex flex-wrap gap-2">
                        <button type="button" className={secondaryButton} onClick={() => setMobilePlanScreen("reorder")}>Reorder categories</button>
                        <button type="button" className={secondaryButton} disabled={busy} onClick={event => { createTriggerRef.current = event.currentTarget; setNewCategoryGroup(""); setError(""); setCreateCategoryForm("category"); }}>Add category</button>
                        <button type="button" className={secondaryButton} disabled={busy} onClick={event => { createTriggerRef.current = event.currentTarget; setError(""); setCreateCategoryForm("group"); }}>Add group</button>
                      </div>
                      {categories.every(category => category.target_amount == null || category.target_period === "monthly") && Number.isSafeInteger(categories.reduce((sum, category) => sum + (category.target_amount ?? 0), 0)) && <p className="mb-4 font-semibold">Monthly targets: {money(categories.reduce((sum, category) => sum + (category.target_amount ?? 0), 0))}</p>}
                    </>}
                    {[...groups].sort(compareBudgetOrder).map((group, groupIndex, orderedGroups) => {
                      const groupCategories = categories.filter(category => category.group_id === group.id).sort(compareBudgetOrder);
                      return <section key={group.id} data-budget-group={mobilePlanScreen === "reorder" ? group.id : undefined} className={`mb-4 rounded-lg border border-[#40415c] bg-[#17182e] ${dragTarget === group.id ? "ring-2 ring-[#8588ff]" : ""}`}>
                        <div data-mobile-group-heading className="flex items-center gap-2 border-b border-[#40415c] p-2">
                          {mobilePlanScreen === "reorder" && <button type="button" data-budget-drag-source aria-label={`Drag group ${group.name}`} className="budget-mobile-drag-handle" onPointerDown={event => beginBudgetDrag(event, { kind: "group", id: group.id })}>⠿</button>}
                          <h3 className="min-w-0 flex-1 break-words font-bold">{group.name}</h3>
                          {mobilePlanScreen === "reorder" ? <>
                            <button type="button" className={secondaryButton} aria-label={`Move group ${group.name} up`} disabled={busy || groupIndex === 0} onClick={() => moveGroup(group.id, groupIndex - 1)}>↑</button>
                            <button type="button" className={secondaryButton} aria-label={`Move group ${group.name} down`} disabled={busy || groupIndex === orderedGroups.length - 1} onClick={() => moveGroup(group.id, groupIndex + 1)}>↓</button>
                          </> : !group.system_key && <button type="button" className={secondaryButton} disabled={busy} onClick={event => { createTriggerRef.current = event.currentTarget; setNewCategoryGroup(group.id); setError(""); setCreateCategoryForm("category"); }}>Add category</button>}
                        </div>
                        {groupCategories.length === 0 && <p className="p-3 text-sm text-[#b6b7c9]">{mobilePlanScreen === "reorder" && !group.system_key ? "Drop categories here" : "No categories"}</p>}
                        {groupCategories.map((category, categoryIndex) => <div key={category.id} data-budget-category={mobilePlanScreen === "reorder" ? category.id : undefined} data-budget-group-id={group.id} className={`border-b border-[#33344c] p-2 last:border-0 ${dragTarget === category.id ? `budget-mobile-drop-${dragPlacement}` : ""}`}>
                          <div className="flex items-center gap-2">
                            {mobilePlanScreen === "reorder" && <button type="button" data-budget-drag-source aria-label={`Drag category ${displayCategoryName(category)}`} className="budget-mobile-drag-handle" onPointerDown={event => beginBudgetDrag(event, { kind: "category", id: category.id, groupId: group.id })}>⠿</button>}
                            <span className="min-w-0 flex-1 break-words text-sm font-semibold">{displayCategoryName(category)}</span>
                            {mobilePlanScreen === "reorder" ? <>
                              <button type="button" className={secondaryButton} aria-label={`Move ${displayCategoryName(category)} up`} disabled={busy || categoryIndex === 0} onClick={() => moveCategory(group.id, category.id, categoryIndex - 1)}>↑</button>
                              <button type="button" className={secondaryButton} aria-label={`Move ${displayCategoryName(category)} down`} disabled={busy || categoryIndex === groupCategories.length - 1} onClick={() => moveCategory(group.id, category.id, categoryIndex + 1)}>↓</button>
                            </> : <button type="button" className={secondaryButton} disabled={busy} aria-label={`${category.target_amount == null ? category.credit_card_account_id ? "Details" : "Add target" : "Edit target"} for ${displayCategoryName(category)}`} onClick={event => { openMobileCategory(category, event.currentTarget); if (category.target_amount == null && !category.credit_card_account_id) setMobileTargetOpen(true); }}>{category.target_amount == null ? category.credit_card_account_id ? "Details" : "Add target" : `${money(category.target_amount)} · ${category.target_period}`}</button>}
                          </div>
                          {mobilePlanScreen === "reorder" && !category.credit_card_account_id && <label className="mt-2 flex items-center gap-2 text-xs text-[#c7c8d7]">Move {displayCategoryName(category)} to
                            <select className={`${input} flex-1`} aria-label={`Move ${displayCategoryName(category)} to group`} value={group.id} disabled={busy} onChange={event => moveCategoryToGroup(group.id, category.id, event.target.value, categories.filter(item => item.group_id === event.target.value).length)}>
                              {groups.filter(item => !item.system_key || item.id === group.id).sort(compareBudgetOrder).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                            </select>
                          </label>}
                        </div>)}
                      </section>;
                    })}
                  </div>
                  {(draggedCategory || draggedGroup) && mobilePlanScreen === "reorder" && <div ref={element => {
                    dragPreview.current = element;
                    if (element && activeDrag.current) positionDragPreview(element, activeDrag.current.currentX, activeDrag.current.currentY);
                  }} aria-hidden="true" className="pointer-events-none fixed left-0 top-0 z-50 rounded-lg border border-[#75a7ff] bg-[#1a2943] p-3 text-sm shadow-xl">{draggedCategory ? displayCategoryName(draggedCategory) : draggedGroup?.name}</div>}
                </>}
              </dialog>
              <button type="button" onClick={() => navigate("budget")} className="budget-mobile-ready-banner">
                <strong>{money(ready)}</strong>
                <span>Ready to assign</span>
                <em>›</em>
              </button>
              {budgetFilter !== "all" && <button type="button" onClick={() => changeBudgetFilter("all")} className="budget-mobile-clear-filter">Showing {budgetFilterOptions.find(option => option.value === budgetFilter)?.label ?? "filtered"} categories · Show all</button>}
              {categories.filter(category => categorySpendingStatus(category, month, assignments, transactions, accounts, preferences.default_currency, categories).state === "overspent").length > 0 && <button type="button" onClick={() => changeBudgetFilter("overspent")} className="budget-mobile-overspent">
                <b>{categories.filter(category => categorySpendingStatus(category, month, assignments, transactions, accounts, preferences.default_currency, categories).state === "overspent").length}</b>
                <span>Overspent categories</span><strong>Cover</strong>
              </button>}
              {[...groups].sort(compareBudgetOrder).map(group => {
                const groupCategories = categories.filter(category => category.group_id === group.id && matchesBudgetFilter(category)).sort(compareBudgetOrder);
                if (!groupCategories.length) return null;
                const collapsed = collapsedGroups.has(group.id);
                return <section key={group.id} className="budget-mobile-category-group">
                  <button type="button" aria-expanded={!collapsed} onClick={() => setCollapsedGroups(current => { const next = new Set(current); next.has(group.id) ? next.delete(group.id) : next.add(group.id); return next; })} className="budget-mobile-category-heading">
                    <span>{collapsed ? "›" : "⌄"}</span><strong>{group.name}</strong>
                  </button>
                  {!collapsed && <div>{groupCategories.map(category => {
                    const status = categorySpendingStatus(category, month, assignments, transactions, accounts, preferences.default_currency, categories);
                    const assigned = assignments.find(item => item.category_id === category.id && item.month === `${month}-01`)?.amount ?? 0;
                    const key = `${category.id}:${month}`;
                    return <button key={category.id} ref={element => { if (element) mobileCategoryRows.current.set(category.id, element); else mobileCategoryRows.current.delete(category.id); }} type="button" disabled={busy} aria-pressed={mobileEditorOpen && mobileAssignmentKey === key} onClick={event => openMobileAssignment(category, event.currentTarget)} className="budget-mobile-category-row">
                      <span>{displayCategoryName(category)}<small className="block text-xs text-[#b6b7c9]">Assigned {money(assigned)}{mobileAssignmentDrafts[key] ? " · Draft" : ""}</small></span>
                      <strong className={status.available < 0 ? "negative" : status.available > 0 ? "positive" : ""}>{money(status.available)}</strong>
                    </button>;
                  })}</div>}
                </section>;
              })}
              {mobileEditorOpen && (() => {
                const category = categories.find(item => item.id === mobileDraft.categoryId);
                if (!category) return null;
                const status = categorySpendingStatus(category, month, assignments, transactions, accounts, preferences.default_currency, categories);
                const assigned = assignments.find(item => item.category_id === category.id && item.month === `${month}-01`)?.amount ?? 0;
                const parsed = parseCurrencyExpression(mobileDraft.value.trim(), preferences.default_currency, preferences.locale);
                const delta = parsed === null ? null : parsed - assigned;
                const previewReady = delta === null ? null : ready - delta;
                const previewAvailable = delta === null ? null : status.available + delta;
                const shortfall = category.target_amount === null ? 0 : Math.max(0, category.target_amount - status.available);
                const suggestion = assigned + shortfall;
                const decimal = new Intl.NumberFormat(preferences.locale).formatToParts(1.1).find(part => part.type === "decimal")?.value ?? ".";
                return <section className="budget-mobile-assignment" aria-label={`Assign to ${displayCategoryName(category)}`} onKeyDown={event => { if (event.key === "Escape" && !busy) { event.preventDefault(); discardMobileAssignment(mobileAssignmentKey); } }}>
                  <div className="flex items-start justify-between gap-2">
                    <div><h3 className="font-bold">{displayCategoryName(category)}</h3><p className="text-xs text-[#b6b7c9]">{groups.find(group => group.id === category.group_id)?.name} · {monthLabel(month, preferences.locale)}</p></div>
                    <button type="button" className={secondaryButton} disabled={busy} onClick={event => openMobileCategory(category, event.currentTarget)}>Details</button>
                  </div>
                  <label className="block text-xs" htmlFor="mobile-assignment-amount">Set total assigned ({preferences.default_currency})</label>
                  <input id="mobile-assignment-amount" className={`${input} text-right`} value={mobileDraft.value} readOnly aria-describedby="mobile-assignment-preview" aria-invalid={Boolean(mobileDraft.error)} />
                  <p id="mobile-assignment-preview" className="text-xs text-[#b6b7c9]">{delta !== null && Number.isSafeInteger(delta) && previewReady !== null && previewAvailable !== null && Number.isSafeInteger(previewReady) && Number.isSafeInteger(previewAvailable) ? `Ready to assign: ${money(previewReady)} · Available: ${money(previewAvailable)}` : "Enter a valid amount to preview."}</p>
                  {shortfall > 0 && Number.isSafeInteger(shortfall) && Number.isSafeInteger(suggestion) && <button type="button" className="text-left text-xs text-[#b8d5ff] underline" disabled={busy} onClick={() => updateMobileAssignment(mobileAssignmentKey, formatCurrencyInput(suggestion, preferences.default_currency, preferences.locale))}>Add target shortfall {money(shortfall)} to total</button>}
                  {mobileDraft.error && <p role="alert" className="text-xs text-red-300">{mobileDraft.error}</p>}
                  <div className="budget-mobile-keypad">
                    {["7", "8", "9", "+", "4", "5", "6", "-", "1", "2", "3", "backspace", "clear", "0", decimal, "apply"].map(key => key === "apply"
                      ? <button key={key} type="button" disabled={busy} onClick={() => void applyMobileAssignment(mobileAssignmentKey)}>Apply</button>
                      : <button key={key} type="button" disabled={busy} aria-label={key === "backspace" ? "Backspace" : key === "clear" ? "Clear" : key} onClick={() => updateMobileAssignment(mobileAssignmentKey, key === "clear" ? "" : key === "backspace" ? mobileDraft.value.slice(0, -1) : mobileDraft.value + key)}>{key === "backspace" ? "⌫" : key === "clear" ? "Clear" : key}</button>)}
                  </div>
                  <button type="button" className={secondaryButton} disabled={busy} onClick={() => discardMobileAssignment(mobileAssignmentKey)}>Cancel</button>
                </section>;
              })()}
              {redesign && <dialog ref={mobileCategoryDialogRef} className="budget-mobile-category-detail" aria-labelledby="mobile-category-title" onCancel={event => { event.preventDefault(); if (!busy) { if (mobileTargetOpen) cancelMobileTarget(); else closeMobileCategory(); } }}>
              {mobileCategoryOpen && selectedCategory && (() => {
                const selected = categories.find(category => category.id === selectedCategory);
                if (!selected) return null;
                const status = categorySpendingStatus(selected, month, assignments, transactions, accounts, preferences.default_currency, categories);
                const assigned = assignments.find(item => item.category_id === selected.id && item.month === `${month}-01`)?.amount ?? 0;
                const [year, selectedMonth] = month.split("-").map(Number);
                const previousMonths = Array.from({ length: 6 }, (_, index) => {
                  const date = new Date(Date.UTC(year, selectedMonth - 2 - index, 1));
                  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
                });
                const hasHistory = transactions.some(transaction => transaction.category_id === selected.id && (transaction.kind === "expense" || transaction.budget_effect === "loan_repayment") && previousMonths.includes(transaction.date.slice(0, 7)));
                const history = previousMonths.map(previous => categorySpendingStatus(selected, previous, assignments, transactions, accounts, preferences.default_currency, categories).spent);
                const average = Math.round(history.reduce((sum, value) => sum + value, 0) / history.length);
                const card = cardPaymentsByCategory.get(selected.id);
                return <section aria-label={`${displayCategoryName(selected)} details`}>
                  <button type="button" className={secondaryButton} disabled={busy} onClick={mobileTargetOpen ? cancelMobileTarget : closeMobileCategory}>← {mobileTargetOpen ? "Back to details" : "Back to plan"}</button>
                  <h3 id="mobile-category-title" className="mt-4 break-words">{displayCategoryName(selected)}</h3>
                  <p className="mt-1 text-sm text-[#b6b7c9]">{monthLabel(month, preferences.locale)} · {groups.find(group => group.id === selected.group_id)?.name}</p>
                  {error && <p role="alert" className="mt-4 rounded-md border border-red-300 bg-red-950 p-3 text-sm text-red-100">{error}</p>}
                  {mobileTargetOpen ? <form onSubmit={saveMobileTarget} className="mt-5 grid gap-4">
                    <h4 className="font-semibold">Edit target</h4>
                    {field(`Target amount (${preferences.default_currency})`, <input className={input} inputMode="decimal" value={detailTarget} onChange={event => setDetailTarget(event.target.value)} placeholder="No target" />)}
                    {field("Target period", <select className={input} value={detailPeriod} onChange={event => setDetailPeriod(event.target.value as TargetPeriod)} disabled={!detailTarget.trim()}><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="one-time">One-time</option></select>)}
                    <p className="text-xs text-[#b6b7c9]">Progress compares available balance with the target. Weekly amounts are not converted to monthly amounts. Clear the amount to remove the target.</p>
                    <button className={button} disabled={busy}>Save target</button>
                    <button type="button" className={secondaryButton} disabled={busy} onClick={cancelMobileTarget}>Cancel</button>
                  </form> : <>
                  <dl><div><dt>Assigned</dt><dd>{money(assigned)}</dd></div><div><dt>Activity (spent)</dt><dd>{money(status.spent)}</dd></div><div><dt>Available</dt><dd className={status.available < 0 ? "negative" : status.available > 0 ? "positive" : ""}>{money(status.available)}</dd></div></dl>
                  {status.available < 0 && <p role="status" className="text-red-300">Overspent by {money(-status.available)}</p>}
                  {!selected.credit_card_account_id && status.available < 0 && <div className="grid gap-2 py-3">
                    {field("Cover from category", <select className={input} value={coverSource} onChange={event => setCoverSource(event.target.value)} disabled={busy}><option value="">Select category</option>{categories.filter(category => category.id !== selected.id && !category.credit_card_account_id && categoryAvailable(category.id, month, assignments, transactions, accounts, preferences.default_currency, categories) >= -status.available).map(category => <option key={category.id} value={category.id}>{displayCategoryName(category)}</option>)}</select>)}
                    <button type="button" className={secondaryButton} disabled={busy || !coverSource} onClick={() => void coverOverspending()}>Cover from another category</button>
                  </div>}
                  {status.state === "warning" && <p role="status" className="text-amber-300">Spending has reached this category’s warning threshold.</p>}
                  {selected.credit_card_account_id ? <div className="grid gap-2 border-t border-[#35364d] py-4 text-sm">{card ? <><p>Reserved: {money(card.reserved)}</p><p>Current amount owed: {money(card.owed)}</p><p>Unfunded remainder: {money(card.unfunded)}</p></> : <p>Card payment metrics are unavailable.</p>}<p>This linked payment category is managed by its credit card account.</p></div> : <>
                    <section className="grid gap-2 border-t border-[#35364d] py-4">
                      <h4 className="font-semibold">Target</h4>
                      {selected.target_amount === null ? <p>No target set.</p> : <><p>{money(selected.target_amount)} · {selected.target_period}</p>{selected.target_amount > 0 && <progress aria-label="Target progress" className="w-full" max={selected.target_amount} value={Math.max(0, Math.min(status.available, selected.target_amount))} />}<p>{status.available >= selected.target_amount ? "Funded" : `${money(selected.target_amount - status.available)} needed`}</p></>}
                      <button type="button" data-mobile-target-trigger className={secondaryButton} onClick={() => { setError(""); setMobileTargetOpen(true); }}>{selected.target_amount === null ? "Set target" : "Edit target"}</button>
                    </section>
                    <section className="grid gap-2 border-t border-[#35364d] py-4">
                      <h4 className="font-semibold">Spending insights</h4>
                      {hasHistory ? <><p>Last month: {money(history[0])}</p><p>Monthly average: {money(average)}</p><p className="text-xs text-[#b6b7c9]">Average over the six complete months before {monthLabel(month, preferences.locale)}, including months with no spending.</p>{average > 0 && <button type="button" className={secondaryButton} onClick={() => { setDetailTarget(formatCurrencyInput(average, preferences.default_currency, preferences.locale)); setDetailPeriod("monthly"); setError(""); setMobileTargetOpen(true); }}>Use average as target</button>}</> : <p>No spending history in the six complete months before {monthLabel(month, preferences.locale)}.</p>}
                    </section>
                    <form onSubmit={saveCategory} className="grid gap-4 border-t border-[#35364d] py-4">
                      <h4 className="font-semibold">Category details</h4>
                      {field("Category name", <input className={input} value={detailName} onChange={event => setDetailName(event.target.value)} required maxLength={100} />)}
                      {field("Category group", <select className={input} value={detailGroup} onChange={event => setDetailGroup(event.target.value)} required>{groups.filter(group => !group.system_key).map(group => <option key={group.id} value={group.id}>{group.name}</option>)}</select>)}
                      {field("Category description", <textarea className={input} rows={2} value={detailDescription} onChange={event => setDetailDescription(event.target.value)} />)}
                      {field("Spending warning threshold (%)", <input className={input} type="number" min="1" max="100" step="1" value={detailThreshold} onChange={event => setDetailThreshold(event.target.value)} required />)}
                      {field("Category notes", <textarea className={input} rows={3} value={detailNotes} onChange={event => setDetailNotes(event.target.value)} />)}
                      <button className={button} disabled={busy}>Save category details</button>
                    </form>
                  </>}
                  </>}
                </section>;
              })()}
              </dialog>}
              <button type="button" className="budget-mobile-add-transaction" aria-haspopup="dialog" aria-controls="add-transaction-dialog" disabled={busy} onClick={startFirstTransaction}>
                <span aria-hidden="true">＋</span> Add transaction
              </button>
            </div>}
            <div className="flex flex-wrap items-end justify-between gap-5">
              <div><h2 className="text-2xl font-semibold tracking-tight">{redesign ? "Plan your budget" : "Your budget"}</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Plan what your money needs to do this month.</p></div>
              <div className="flex items-end gap-2">
                <button type="button" aria-label="Previous month" disabled={busy} onClick={() => stepMonth(-1)} className={`${secondaryButton} h-11 w-11 shrink-0 text-xl`}>‹</button>
                <div className="w-44 sm:w-48"><MonthPicker label="Budget month" value={month} onChange={changeMonth} disabled={busy} align="end" locale={preferences.locale} /></div>
                <button type="button" aria-label="Next month" disabled={busy} onClick={() => stepMonth(1)} className={`${secondaryButton} h-11 w-11 shrink-0 text-xl`}>›</button>
              </div>
            </div>
            <div className={`mt-5 flex flex-wrap items-center justify-between gap-3 rounded-md border px-5 py-4 ${ready < 0 ? "border-[#884b59] bg-[#241927]" : "border-[#3d5c3d] bg-[#1b2a22]"}`}>
              <div><p className="flex items-center gap-2 font-semibold">Ready to assign <span className="group relative inline-flex"><button type="button" aria-label="About Ready to assign" aria-describedby="ready-to-assign-help" title="Income and loan funding not yet assigned to categories. A negative balance means you assigned more than you have." className="flex h-11 w-11 items-center justify-center rounded-full border border-current text-xs font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">i</button><span id="ready-to-assign-help" role="tooltip" className="pointer-events-none absolute left-0 top-full z-10 mt-2 hidden w-64 rounded-lg bg-slate-900 p-3 text-xs font-normal text-white shadow-lg group-hover:block group-focus-within:block">Income and loan funding not yet assigned to categories. A negative balance means you assigned more than you have.</span></span></p><p className={`mt-1 text-sm ${ready < 0 ? "text-red-800 dark:text-red-200" : "text-emerald-800 dark:text-emerald-200"}`}>Income and loan funding not yet assigned to categories</p></div>
              <p className={`text-2xl font-bold tabular-nums ${ready < 0 ? "text-red-800 dark:text-red-300" : "text-emerald-800 dark:text-emerald-300"}`}>{money(ready)}</p>
              {ready < 0 && <p className="w-full text-sm text-red-800 dark:text-red-300">You have assigned more than your available funds.</p>}
            </div>
            {redesign && <div role="group" aria-label="Filter budget categories" className="mt-5 flex flex-wrap gap-2">
              {budgetFilterOptions.map(option => <button key={option.value} type="button" aria-pressed={budgetFilter === option.value} onClick={() => changeBudgetFilter(option.value)} className={`min-h-10 rounded-lg px-3 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8588ff] ${budgetFilter === option.value ? option.value === "overspent" ? "bg-[#c33141] text-white ring-1 ring-[#e25462]" : "bg-[#292a5a] text-white ring-2 ring-[#777bff]" : option.value === "overspent" ? "bg-[#a92636] text-white hover:bg-[#bd3040]" : "bg-[#393a52] text-[#eeeeF7] hover:bg-[#45465f]"}`}>{option.label}{option.value === "all" ? "" : ` · ${budgetFilterCount(option.value)}`}</button>)}
            </div>}
            {redesign && selectedCategories.size > 0 && <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-[#e4e4f0]">
              <span role="status">{selectedCategories.size} {selectedCategories.size === 1 ? "category" : "categories"} selected{hiddenSelectedCategories > 0 ? ` (${hiddenSelectedCategories} hidden by filter)` : ""}</span>
              <button type="button" className={secondaryButton} disabled={busy} onClick={() => void resetSelectedAssignments()}>Reset assigned amounts</button>
              <button type="button" className={secondaryButton} onClick={() => setSelectedCategories(new Set())}>Clear selection</button>
            </div>}
            {accounts.length === 0 && <p className="mt-5 text-sm text-slate-700 dark:text-slate-300">Start by <button type="button" className="font-semibold text-blue-800 dark:text-blue-300 underline" onClick={openAccountDialog}>adding an account</button>, then record income to fund your budget.</p>}
              <div className="mt-8">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="mr-auto text-lg font-semibold tracking-tight">Categories</h3>
                  <button type="button" title="Add a category" aria-label="Add a category" aria-haspopup="dialog" aria-controls="create-category-dialog" disabled={busy} onClick={e => { createTriggerRef.current = e.currentTarget; setError(""); setCreateCategoryForm("category"); }} className={`${secondaryButton} h-11 w-11`}>
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5"><path d="M4 5h10M4 10h10M4 15h6M18 12v8M14 16h8" strokeLinecap="round" /></svg>
                  </button>
                  <button type="button" title="Add a category group" aria-label="Add a category group" aria-haspopup="dialog" aria-controls="create-category-dialog" disabled={busy} onClick={e => { createTriggerRef.current = e.currentTarget; setError(""); setCreateCategoryForm("group"); }} className={`${secondaryButton} h-11 w-11`}>
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5"><path d="M3 19V5h6l2 2h10v5M3 19h8M18 14v7M14.5 17.5h7" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </button>
                </div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-600 dark:text-slate-300">Available balances include spending and carry over from previous months.</p><button type="button" className={secondaryButton} disabled={busy || hasStarterTemplate} onClick={() => void applyStarterTemplate()}>{hasStarterTemplate ? "Starter template applied" : "Apply Needs / Wants / Savings template"}</button></div>
                <p id="budget-reorder-help" className="mt-3 text-sm text-slate-600 dark:text-slate-300">{redesign ? "Select a category for details, use its edit button to rename it, or click an assignment to edit." : "Click a name or assignment to edit."} Drag rows to reorder or move categories between groups; on touchscreens, drag the grip. Focus a row and use up or down to reorder, or left or right to move between groups.{redesign ? " Press Escape to cancel a drag." : ""}</p>
                <p role="status" aria-live="polite" className="sr-only">{reorderAnnouncement}</p>
                <div className={`mt-4 grid items-start gap-5 ${redesign ? "xl:grid-cols-[minmax(0,1fr)_21rem]" : "xl:grid-cols-[minmax(0,1fr)_20rem]"}`}>
                <div className={`${panel} min-w-0 overflow-hidden`}>
                {redesign && <div className="overflow-x-auto">
                  {budgetFilter !== "all" && budgetFilterCount(budgetFilter) === 0 && <div className="px-4 py-6 text-sm text-[#b6b7c9]" role="status">No categories match this filter. <button type="button" className="min-h-10 rounded px-1 font-semibold text-[#c4c6ff] underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8588ff]" onClick={() => changeBudgetFilter("all")}>Show all categories</button></div>}
                  <table className="w-full min-w-[700px] table-fixed border-collapse text-left">
                    <colgroup><col className="w-[46%]" /><col className="w-[18%]" /><col className="w-[18%]" /><col className="w-[18%]" /></colgroup>
                    <thead className="sticky top-0 z-10 bg-[#111227] text-xs font-bold uppercase tracking-[0.12em] text-[#a6a7bc]">
                      <tr className="h-10 border-b border-[#2b2c47]">
                        <th scope="col" className="px-4 sm:px-6">
                          <span className="flex items-center gap-2">
                            <button type="button" disabled={!groups.length} aria-label={groups.length > 0 && groups.every(group => collapsedGroups.has(group.id)) ? "Expand all category groups" : "Collapse all category groups"} onClick={() => setCollapsedGroups(groups.length > 0 && groups.every(group => collapsedGroups.has(group.id)) ? new Set() : new Set(groups.map(group => group.id)))} className="grid h-7 w-7 shrink-0 place-items-center rounded text-[#b6b7ca] hover:bg-[#34354e] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8588ff] disabled:opacity-40">
                              <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" className={`h-3.5 w-3.5 transition-transform ${groups.length > 0 && groups.every(group => collapsedGroups.has(group.id)) ? "-rotate-90" : ""}`}><path d="m3 6 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                            </button>
                            Category
                          </span>
                        </th>
                        <th scope="col" className="px-3 text-right">Assigned</th>
                        <th scope="col" className="px-3 text-right">Activity</th>
                        <th scope="col" className="px-4 text-right sm:px-6">Available</th>
                      </tr>
                    </thead>
                    {[...groups].sort(compareBudgetOrder).map((group, groupIndex) => {
                      const allGroupCategories = categories.filter(category => category.group_id === group.id).sort(compareBudgetOrder);
                      const groupCategories = allGroupCategories.filter(category => matchesBudgetFilter(category));
                      if (!groupCategories.length && budgetFilter !== "all") return null;
                      const groupAssigned = assignments.filter(assignment => assignment.month === `${month}-01` && groupCategories.some(category => category.id === assignment.category_id)).reduce((sum, assignment) => sum + assignment.amount, 0);
                      const groupSpent = groupCategories.reduce((sum, category) => sum + categorySpendingStatus(category, month, assignments, transactions, accounts, preferences.default_currency, categories).spent, 0);
                      const groupAvailable = groupCategories.reduce((sum, category) => sum + categoryAvailable(category.id, month, assignments, transactions, accounts, preferences.default_currency, categories), 0);
                      return <tbody key={group.id} data-budget-group={group.id} className={draggedGroup && dragTarget === group.id ? `budget-table-group-drop-${dragPlacement}` : ""}>
                        <tr tabIndex={0} aria-label={`Category group ${group.name}`} aria-describedby="budget-reorder-help" aria-keyshortcuts="ArrowUp ArrowDown" onPointerDown={event => beginBudgetDrag(event, { kind: "group", id: group.id })} onClickCapture={event => preventDragClick(event, group.id)} onKeyDown={event => {
                          if (event.target !== event.currentTarget || busy || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
                          event.preventDefault(); event.stopPropagation();
                          moveGroup(group.id, groupIndex + (event.key === "ArrowUp" ? -1 : 1));
                        }} className={`h-10 cursor-grab bg-[#1b1c32] active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#8588ff] ${draggingItem === group.id ? "opacity-50" : ""} ${draggedCategory && dragTarget === group.id ? `budget-table-drop-${dragPlacement}` : ""}`}>
                          <th scope="rowgroup" className="px-4 text-left text-xs font-bold tracking-wide text-[#efeff8] sm:px-6">
                            <span className="flex min-w-0 items-center gap-1">
                              <span aria-hidden="true" className="shrink-0 touch-none px-1 text-base text-[#9baac2]">⠿</span>
                              <button type="button" aria-label={`${collapsedGroups.has(group.id) ? "Expand" : "Collapse"} ${group.name} categories`} aria-expanded={!collapsedGroups.has(group.id)} onClick={() => setCollapsedGroups(current => {
                                const next = new Set(current);
                                if (next.has(group.id)) next.delete(group.id); else next.add(group.id);
                                return next;
                              })} className="grid h-7 w-7 shrink-0 place-items-center rounded text-[#b6b7ca] hover:bg-[#34354e] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8588ff]">
                                <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" className={`h-3.5 w-3.5 transition-transform ${collapsedGroups.has(group.id) ? "-rotate-90" : ""}`}><path d="m3 6 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                              </button>
                              <span className="min-w-0 truncate">{group.name}</span>
                            </span>
                          </th>
                          <td className="px-3 text-right text-xs font-semibold tabular-nums text-[#e7e7f0]">{money(groupAssigned)}</td>
                          <td className="px-3 text-right text-xs font-semibold tabular-nums text-[#c5c6d6]">{groupSpent > 0 ? `−${money(groupSpent)}` : money(0)}</td>
                          <td className={`px-4 text-right text-xs font-semibold tabular-nums sm:px-6 ${groupAvailable < 0 ? "text-[#ff8790]" : "text-[#e7e7f0]"}`}>{money(groupAvailable)}</td>
                        </tr>
                        {!collapsedGroups.has(group.id) && (groupCategories.length === 0
                          ? <tr><td colSpan={4} className="px-6 py-4 text-sm text-[#b6b7c9]">No categories in this group yet.</td></tr>
                          : groupCategories.map(category => {
                            const categoryIndex = allGroupCategories.findIndex(item => item.id === category.id);
                            const { available, spent, budget, percent, state } = categorySpendingStatus(category, month, assignments, transactions, accounts, preferences.default_currency, categories);
                            const assignment = assignments.find(item => item.category_id === category.id && item.month === `${month}-01`);
                            const assigned = assignment?.amount || 0;
                            const nameKey = `name:${category.id}`;
                            const assignmentKey = `assignment:${category.id}:${month}`;
                            const cardMetrics = cardPaymentsByCategory.get(category.id);
                            const hasTarget = category.target_amount !== null && category.target_amount > 0;
                            const targetRemaining = hasTarget ? Math.max(0, category.target_amount! - Math.max(0, available)) : 0;
                            const targetPeriod = category.target_period === "weekly" ? "this week" : category.target_period === "one-time" ? "one time" : "this month";
                            const statusText = category.credit_card_account_id && cardMetrics
                              ? `Owed ${money(cardMetrics.owed)} · Unfunded ${money(cardMetrics.unfunded)}`
                              : state === "overspent" ? `Overspent · ${money(spent)} of ${money(budget)}`
                                : hasTarget
                                ? targetRemaining === 0 ? "Funded" : `${money(targetRemaining)} more needed ${targetPeriod}`
                                : budget > 0 ? `${state === "warning" ? "Nearing budget" : "Within budget"} · ${money(spent)} of ${money(budget)}`
                                  : "";
                            const progressMax = hasTarget ? category.target_amount! : budget;
                            const progressValue = hasTarget ? Math.min(Math.max(0, available), progressMax) : Math.min(spent, progressMax);
                            const progressTone = available < 0 || state === "overspent" ? "accent-red-500" : hasTarget && targetRemaining > 0 || state === "warning" ? "accent-amber-400" : "accent-lime-500";
                            const amountTone = available < 0 || state === "overspent"
                              ? "bg-[#c53243] text-white"
                              : hasTarget && targetRemaining > 0 || state === "warning"
                                ? "bg-[#f4ca19] text-[#171400]"
                                : available > 0
                                  ? "bg-[#78c61d] text-[#122007]"
                                  : "bg-[#45465d] text-[#e5e5ef]";
                            const amountIcon = available < 0 || state === "overspent" ? "!" : hasTarget && targetRemaining > 0 || state === "warning" ? "◷" : available > 0 ? "✓" : "";
                            return <tr key={category.id} ref={element => { if (element) categoryRows.current.set(category.id, element); else categoryRows.current.delete(category.id); }} data-budget-category={category.id} data-budget-group-id={group.id} tabIndex={0} aria-label={`Category ${displayCategoryName(category)}`} aria-selected={selectedCategory === category.id} aria-describedby="budget-reorder-help" aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight" onPointerDown={event => beginBudgetDrag(event, { kind: "category", id: category.id, groupId: group.id })} onClickCapture={event => preventDragClick(event, category.id)} onKeyDown={event => {
                              if (event.target !== event.currentTarget || busy || category.credit_card_account_id || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
                              event.preventDefault(); event.stopPropagation();
                              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                                const orderedGroups = [...groups].sort(compareBudgetOrder);
                                const nextGroup = orderedGroups[groupIndex + (event.key === "ArrowLeft" ? -1 : 1)];
                                if (nextGroup) moveCategoryToGroup(group.id, category.id, nextGroup.id, categories.filter(item => item.group_id === nextGroup.id).length, true);
                              } else moveCategory(group.id, category.id, categoryIndex + (event.key === "ArrowUp" ? -1 : 1));
                            }} className={`relative border-b border-[#282940] transition-colors ${draggingItem === category.id ? "opacity-50" : ""} ${dragTarget === category.id ? `budget-table-drop-${dragPlacement}` : ""} ${selectedCategory === category.id ? "bg-[#232448]" : "hover:bg-[#17182e]"}`}>
                              <th scope="row" className="px-4 py-2 text-left font-medium sm:px-6">
                                <div className="flex min-h-12 min-w-0 items-center gap-2">
                                  <span aria-hidden="true" className="shrink-0 touch-none px-1 text-base text-[#9baac2]">⠿</span>
                                  <input type="checkbox" aria-label={`Select ${displayCategoryName(category)}`} checked={selectedCategories.has(category.id)} onChange={event => {
                                    const checked = event.currentTarget.checked;
                                    setSelectedCategories(current => { const next = new Set(current); if (checked) next.add(category.id); else next.delete(category.id); return next; });
                                  }} className="h-4 w-4 shrink-0 accent-[#8588ff]" />
                                  {activeInlineEdit === nameKey ? <input autoFocus aria-label={`Category name for ${displayCategoryName(category)}`} aria-invalid={Boolean(inlineErrors[nameKey])} aria-describedby={inlineErrors[nameKey] ? `inline-error-${category.id}-name` : undefined} disabled={busy} maxLength={100} value={inlineDrafts[nameKey] ?? category.name} onFocus={event => event.currentTarget.select()} onChange={event => updateInlineDraft(nameKey, event.target.value)} onBlur={event => { setActiveInlineEdit(""); void saveInlineName(category.id, event.currentTarget.value); }} onKeyDown={event => {
                                    if (event.key === "Enter") { event.preventDefault(); setActiveInlineEdit(""); void saveInlineName(category.id, event.currentTarget.value); requestAnimationFrame(() => categoryRows.current.get(category.id)?.focus()); }
                                    if (event.key === "Escape") { event.preventDefault(); setActiveInlineEdit(""); cancelInlineDraft(nameKey); requestAnimationFrame(() => categoryRows.current.get(category.id)?.focus()); }
                                  }} className={`${input} min-h-10 min-w-0 flex-1 select-text px-2 text-sm`} /> : <>
                                    <button type="button" data-budget-drag-source disabled={busy} aria-pressed={selectedCategory === category.id} aria-controls="category-details" onClick={() => selectCategory(category)} className="min-w-0 truncate text-left text-sm font-medium text-[#f2f1fa] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#8588ff]">{displayCategoryName(category)}</button>
                                    {!category.credit_card_account_id && <button type="button" disabled={busy} aria-label={`Edit category name: ${displayCategoryName(category)}`} title="Edit category name" onClick={() => { if (inlineDrafts[nameKey] === undefined) updateInlineDraft(nameKey, category.name); setActiveInlineEdit(nameKey); }} className="grid h-8 w-8 shrink-0 place-items-center rounded text-[#b6b7ca] hover:bg-[#34354e] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8588ff] disabled:opacity-50">
                                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4"><path d="m4 20 4-.8L19 8.2 15.8 5 4.8 16 4 20ZM14.5 6.3l3.2 3.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                                    </button>}
                                  </>}
                                  {statusText && <span title={statusText} className={`max-w-[45%] truncate text-xs font-medium ${state === "overspent" ? "text-[#ff8790]" : state === "warning" || hasTarget && targetRemaining > 0 ? "text-[#f4ca19]" : "text-[#b7b8cb]"}`}>{statusText}</span>}
                                </div>
                                {inlineErrors[nameKey] && <span id={`inline-error-${category.id}-name`} role="alert" className="ml-8 block text-xs text-[#ff8790]">{inlineErrors[nameKey]}</span>}
                                {progressMax > 0 && <div className="ml-8"><progress className={`block h-1.5 w-full ${progressTone}`} aria-label={`${displayCategoryName(category)} progress`} aria-valuetext={statusText || `${Math.round(percent)}% spent`} value={Math.max(0, Math.min(progressValue, progressMax))} max={progressMax} /></div>}
                              </th>
                              <td className="px-3 text-right text-xs tabular-nums text-[#e7e7f0]">
                                {activeInlineEdit === assignmentKey ? <input autoFocus aria-label={`Assignment (${preferences.default_currency}) for ${displayCategoryName(category)} in ${monthLabel(month, preferences.locale)}`} aria-invalid={Boolean(inlineErrors[assignmentKey])} aria-describedby={`inline-help-${category.id}-assignment${inlineErrors[assignmentKey] ? ` inline-error-${category.id}-assignment` : ""}`} disabled={busy} inputMode="decimal" value={inlineDrafts[assignmentKey] ?? (assigned === 0 && !assignment ? "" : formatCurrencyInput(assigned, preferences.default_currency, preferences.locale))} placeholder="0.00" onFocus={event => event.currentTarget.select()} onChange={event => updateInlineDraft(assignmentKey, event.target.value)} onBlur={event => { setActiveInlineEdit(""); void saveInlineAssignment(category.id, month, event.currentTarget.value); }} onKeyDown={event => {
                                  if (event.key === "Enter") { event.preventDefault(); setActiveInlineEdit(""); void saveInlineAssignment(category.id, month, event.currentTarget.value); requestAnimationFrame(() => categoryRows.current.get(category.id)?.focus()); }
                                  if (event.key === "Escape") { event.preventDefault(); setActiveInlineEdit(""); cancelInlineDraft(assignmentKey); requestAnimationFrame(() => categoryRows.current.get(category.id)?.focus()); }
                                }} className={`${input} min-h-10 select-text px-2 text-right text-xs tabular-nums`} /> : <button type="button" data-budget-drag-source disabled={busy} aria-label={`Edit assignment for ${displayCategoryName(category)}`} onClick={() => { if (inlineDrafts[assignmentKey] === undefined) updateInlineDraft(assignmentKey, assigned === 0 && !assignment ? "" : formatCurrencyInput(assigned, preferences.default_currency, preferences.locale)); setActiveInlineEdit(assignmentKey); }} className="min-h-10 w-full px-2 text-right text-xs tabular-nums text-[#e7e7f0] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8588ff]">{money(assigned)}</button>}
                                {activeInlineEdit === assignmentKey && <span id={`inline-help-${category.id}-assignment`} className="block text-left text-xs text-[#b6b7c9]">Use +, −, * or / to calculate.</span>}
                                {inlineErrors[assignmentKey] && <span id={`inline-error-${category.id}-assignment`} role="alert" className="block text-left text-xs text-[#ff8790]">{inlineErrors[assignmentKey]}</span>}
                              </td>
                              <td className="px-3 text-right text-xs tabular-nums text-[#c5c6d6]"><button type="button" aria-label={`View ${displayCategoryName(category)} activity for ${monthLabel(month, preferences.locale)}`} className="min-h-10 rounded px-2 hover:bg-[#292a50] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8588ff]" onClick={() => openCategoryActivity(category.id)}>{spent > 0 ? `−${money(spent)}` : money(0)}</button></td>
                              <td className="px-4 text-right sm:px-6">
                                <span title={state === "overspent" ? "Overspent" : hasTarget && targetRemaining > 0 ? "Target not yet funded" : state === "warning" ? "Nearing budget" : available > 0 ? "Available" : "No available balance"} className={`inline-flex min-h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold tabular-nums ${amountTone}`}>
                                  {amountIcon && <span aria-hidden="true">{amountIcon}</span>}{money(available)}
                                </span>
                                {available < 0 && <span className="mt-1 block"><button type="button" aria-label={`Cover ${displayCategoryName(category)} overspending`} className="min-h-8 text-xs text-[#ff8790] underline" disabled={busy} onClick={() => { if (selectedCategory !== category.id) selectCategory(category); }}>Cover</button></span>}
                              </td>
                            </tr>;
                          }))}
                      </tbody>;
                    })}
                  </table>
                </div>}
                {!redesign && <>
                <div className={`hidden gap-3 border-b border-slate-200 px-4 py-4 text-right text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-400 sm:grid ${redesign ? "grid-cols-[minmax(0,1fr)_7rem_7rem_7rem]" : "grid-cols-[minmax(0,1fr)_7rem_7rem]"}`}><span className="text-left">Category</span><span>Assigned ({preferences.default_currency})</span>{redesign && <span>Activity</span>}<span>Available</span></div>
                <div className="divide-y divide-slate-200 dark:divide-slate-700">{redesign && budgetFilter !== "all" && budgetFilterCount(budgetFilter) === 0 && <p className="px-4 py-6 text-sm text-[#b6b7c9]">No categories match this filter.</p>}{[...groups].sort(compareBudgetOrder).map((group, groupIndex) => {
                  const allGroupCategories = categories.filter(c => c.group_id === group.id).sort(compareBudgetOrder);
                  const groupCategories = allGroupCategories.filter(category => matchesBudgetFilter(category));
                  if (!groupCategories.length && budgetFilter !== "all") return null;
                  const groupAvailable = allGroupCategories.reduce((sum, c) => sum + categoryAvailable(c.id, month, assignments, transactions, accounts, preferences.default_currency, categories), 0);
                  return <details key={group.id} ref={element => { if (element) groupDetails.current.set(group.id, element); else groupDetails.current.delete(group.id); }} data-budget-group={group.id} className={`${draggingItem === group.id ? "opacity-50" : ""} ${dragTarget === group.id && draggingItem !== group.id ? "ring-2 ring-inset ring-[#75a7ff]" : ""}`} open>
                    <summary aria-keyshortcuts="ArrowUp ArrowDown" aria-describedby="budget-reorder-help" onPointerDown={event => beginBudgetDrag(event, { kind: "group", id: group.id })} onClickCapture={event => preventDragClick(event, group.id)} onKeyDown={event => {
                      if (busy || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
                      event.preventDefault(); event.stopPropagation();
                      moveGroup(group.id, groupIndex + (event.key === "ArrowUp" ? -1 : 1));
                    }} className="cursor-grab select-none bg-slate-50 px-4 py-4 text-sm active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-600 dark:bg-slate-800/60 dark:focus-visible:outline-blue-400"><span className="inline-flex w-full items-center gap-2"><span aria-hidden="true" className="flex h-11 w-11 shrink-0 touch-none items-center justify-center text-lg text-[#9baac2]">⠿</span><span className="min-w-0 flex-1 break-words font-semibold">{group.name}</span><span className="shrink-0 text-sm font-semibold tabular-nums">{money(groupAvailable)}</span></span></summary>
                    {groupCategories.length === 0 && <p className="px-3 py-3 text-sm text-slate-600 dark:text-slate-300">No categories in this group yet.</p>}
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">{groupCategories.map(c => {
                      const categoryIndex = allGroupCategories.findIndex(category => category.id === c.id);
                      const { available, spent, budget, percent, state } = categorySpendingStatus(c, month, assignments, transactions, accounts, preferences.default_currency, categories);
                      const assigned = assignments.find(a => a.category_id === c.id && a.month === `${month}-01`)?.amount || 0;
                      const cardMetrics = cardPaymentsByCategory.get(c.id);
                      const nameKey = `name:${c.id}`;
                      const assignmentKey = `assignment:${c.id}:${month}`;
                      return <div key={c.id} ref={element => { if (element) categoryRows.current.set(c.id, element); else categoryRows.current.delete(c.id); }} data-budget-category={c.id} data-budget-group-id={group.id} role="group" tabIndex={0} aria-label={`Category ${displayCategoryName(c)}`} aria-describedby="budget-reorder-help" aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight" onPointerDown={event => beginBudgetDrag(event, { kind: "category", id: c.id, groupId: group.id })} onClickCapture={event => preventDragClick(event, c.id)} onKeyDown={event => {
                            if (event.target !== event.currentTarget || busy || c.credit_card_account_id || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
                            event.preventDefault(); event.stopPropagation();
                            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                              const orderedGroups = [...groups].sort(compareBudgetOrder);
                              const nextGroup = orderedGroups[groupIndex + (event.key === "ArrowLeft" ? -1 : 1)];
                              if (nextGroup) moveCategoryToGroup(group.id, c.id, nextGroup.id, categories.filter(category => category.group_id === nextGroup.id).length, true);
                            } else moveCategory(group.id, c.id, categoryIndex + (event.key === "ArrowUp" ? -1 : 1));
                          }} className={`relative grid w-full cursor-grab select-none grid-cols-2 gap-x-3 gap-y-2 px-4 py-4 text-left active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#75a7ff] ${draggingItem === c.id ? "opacity-50" : ""} ${dragTarget === c.id && draggingItem !== c.id ? draggedCategory?.group_id === group.id && allGroupCategories.findIndex(category => category.id === draggingItem) < categoryIndex ? "budget-drop-after" : "budget-drop-before" : ""} ${selectedCategory === c.id ? "bg-blue-50 dark:bg-blue-900/30" : "hover:bg-slate-50 dark:hover:bg-slate-700"} ${redesign ? "sm:grid-cols-[minmax(0,1fr)_7rem_7rem_7rem]" : "sm:grid-cols-[minmax(0,1fr)_7rem_7rem]"}`}>
                        <span className="col-span-2 flex min-w-0 items-center gap-3 sm:col-span-1"><span aria-hidden="true" className="flex h-11 w-11 shrink-0 touch-none items-center justify-center text-lg text-[#9baac2]">⠿</span><span className="min-w-0 flex-1"><span className="flex min-w-0 items-center gap-2">
                            {activeInlineEdit === nameKey ? <input autoFocus aria-label={`Category name for ${displayCategoryName(c)}`} aria-invalid={Boolean(inlineErrors[nameKey])} aria-describedby={inlineErrors[nameKey] ? `inline-error-${c.id}-name` : undefined} disabled={busy || Boolean(c.credit_card_account_id)} maxLength={100} value={inlineDrafts[nameKey] ?? c.name} onChange={event => updateInlineDraft(nameKey, event.target.value)} onBlur={event => { setActiveInlineEdit(""); void saveInlineName(c.id, event.currentTarget.value); }} onKeyDown={event => {
                              if (event.key === "Enter") { event.preventDefault(); setActiveInlineEdit(""); void saveInlineName(c.id, event.currentTarget.value); }
                              if (event.key === "Escape") { event.preventDefault(); setActiveInlineEdit(""); cancelInlineDraft(nameKey); }
                            }} className={`${input} min-h-11 min-w-0 flex-1 select-text px-2 text-left font-semibold`} /> : c.credit_card_account_id ? <span className="min-w-0 flex-1 truncate px-2 font-semibold">{displayCategoryName(c)}</span> : <button type="button" data-budget-drag-source disabled={busy} aria-label={`Edit category name: ${displayCategoryName(c)}`} onClick={() => { if (inlineDrafts[nameKey] === undefined) updateInlineDraft(nameKey, c.name); setActiveInlineEdit(nameKey); }} className="min-h-11 min-w-0 flex-1 truncate px-2 text-left font-semibold hover:text-[#b8d5ff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#75a7ff]">{displayCategoryName(c)}</button>}
                            <button type="button" disabled={busy} aria-pressed={selectedCategory === c.id} aria-controls="category-details" aria-label={`Category details: ${displayCategoryName(c)}`} onClick={() => selectCategory(c)} className={`${secondaryButton} min-h-11 shrink-0 px-2 text-xs`}>Details</button></span>
                          {inlineErrors[nameKey] && <span id={`inline-error-${c.id}-name`} role="alert" className="mt-1 block text-xs text-red-800 dark:text-red-300">{inlineErrors[nameKey]}</span>}
                          {c.credit_card_account_id && cardMetrics ? <span className="mt-2 block text-xs text-slate-600 dark:text-slate-300">Owed {money(cardMetrics.owed)} · Unfunded {money(cardMetrics.unfunded)}</span> : (budget > 0 || state === "overspent") && <span className="mt-2 block"><progress className={`block h-2 w-full ${state === "overspent" ? "accent-red-700 dark:accent-red-400" : state === "warning" ? "accent-amber-700 dark:accent-amber-400" : "accent-emerald-700 dark:accent-emerald-400"}`} aria-label={`${displayCategoryName(c)} spending progress`} aria-valuetext={budget > 0 ? `${Math.round(percent)}% spent` : "Overspent with no budget"} value={budget > 0 ? Math.min(spent, budget) : 1} max={budget || 1} /><span className="mt-1 block text-xs"><span aria-hidden="true">{state === "overspent" ? "✕" : state === "warning" ? "⚠" : "✓"}</span> {state === "overspent" ? "Overspent" : state === "warning" ? "Nearing budget" : "Within budget"} · {money(spent)} spent{budget > 0 ? ` of ${money(budget)}` : " · no budget"}</span></span>}
                          {c.target_amount !== null && c.target_amount > 0 && <span className="mt-2 block"><progress className="block h-2 w-full accent-emerald-700 dark:accent-emerald-400" aria-label={`${displayCategoryName(c)} target progress`} value={Math.max(0, Math.min(available, c.target_amount))} max={c.target_amount} /><span className="mt-1 block text-xs text-slate-600 dark:text-slate-300">{money(available)} available of {money(c.target_amount)} {c.target_period} target</span></span>}</span></span>
                        <label className="text-sm tabular-nums sm:text-right"><span className="sr-only">Assigned ({preferences.default_currency}) </span>
                          {activeInlineEdit === assignmentKey ? <input autoFocus aria-label={`Assignment (${preferences.default_currency}) for ${displayCategoryName(c)} in ${monthLabel(month, preferences.locale)}`} aria-invalid={Boolean(inlineErrors[assignmentKey])} aria-describedby={inlineErrors[assignmentKey] ? `inline-error-${c.id}-assignment` : undefined} disabled={busy} inputMode="decimal" value={inlineDrafts[assignmentKey] ?? (assigned === 0 && !assignments.some(a => a.category_id === c.id && a.month === `${month}-01`) ? "" : formatCurrencyInput(assigned, preferences.default_currency, preferences.locale))} placeholder="0.00" onChange={event => updateInlineDraft(assignmentKey, event.target.value)} onBlur={event => { setActiveInlineEdit(""); void saveInlineAssignment(c.id, month, event.currentTarget.value); }} onKeyDown={event => {
                            if (event.key === "Enter") { event.preventDefault(); setActiveInlineEdit(""); void saveInlineAssignment(c.id, month, event.currentTarget.value); }
                            if (event.key === "Escape") { event.preventDefault(); setActiveInlineEdit(""); cancelInlineDraft(assignmentKey); }
                          }} className={`${input} min-h-11 select-text px-2 text-right tabular-nums`} /> : <button type="button" data-budget-drag-source disabled={busy} aria-label={`Edit assignment for ${displayCategoryName(c)}`} onClick={() => { if (inlineDrafts[assignmentKey] === undefined) updateInlineDraft(assignmentKey, assigned === 0 && !assignments.some(a => a.category_id === c.id && a.month === `${month}-01`) ? "" : formatCurrencyInput(assigned, preferences.default_currency, preferences.locale)); setActiveInlineEdit(assignmentKey); }} className="min-h-11 w-full px-2 text-right font-semibold tabular-nums hover:text-[#b8d5ff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#75a7ff]">{assigned === 0 ? "0.00" : formatCurrencyInput(assigned, preferences.default_currency, preferences.locale)}</button>}
                          {inlineErrors[assignmentKey] && <span id={`inline-error-${c.id}-assignment`} role="alert" className="mt-1 block text-xs text-red-800 dark:text-red-300">{inlineErrors[assignmentKey]}</span>}<span className="sr-only">This sets the total assignment for the selected month.</span>
                        </label>
                        {redesign && <span className="hidden text-right text-sm tabular-nums sm:block">{money(spent)}</span>}
                        <span className={`text-right text-sm tabular-nums ${available < 0 ? "font-bold text-red-800 dark:text-red-300" : "font-semibold"}`}><span className="text-slate-600 dark:text-slate-300 sm:sr-only">Available </span>{money(available)}{available < 0 && <span className="block text-xs">Overspent <button type="button" aria-label={`Cover ${displayCategoryName(c)} overspending`} className="min-h-11 min-w-[2.75rem] underline" disabled={busy} onClick={() => { if (selectedCategory !== c.id) selectCategory(c); }}>Cover</button></span>}</span>
                      </div>;
                    })}</div>
                  </details>;
                })}</div>
                </>}
                </div>
                <aside ref={categoryDetailsRef} id="category-details" aria-label={redesign && activeAccount ? "Account details" : "Category details"} className={`${panel} scroll-mt-4 p-5 xl:sticky xl:top-6`}>
                  {redesign && activeAccount ? <>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3"><VisualMark icon={activeAccount.icon ?? "wallet"} color={colorValue(activeAccount.color, "emerald")} className="rounded-xl" /><div className="min-w-0"><h4 className="truncate text-lg font-bold">{activeAccount.name}</h4><p className="mt-1 text-xs text-[#b6b7c9]">{typeLabel(activeAccount.type)} · {activeAccount.currency_code ?? "PHP"}</p></div></div>
                      <button type="button" disabled={busy} aria-label="Close account details" onClick={() => setSelectedAccountId("")} className={`${secondaryButton} h-11 w-11 shrink-0 text-xl`}>×</button>
                    </div>
                    <section className="mt-5 rounded-xl bg-[#1b1c32] p-4">
                      <p className="text-xs font-medium text-[#b7b8cb]">Current balance</p>
                      <p className={`mt-2 text-2xl font-bold tabular-nums ${accountBalanceFor(activeAccount.id) < 0 ? "text-[#ff6878]" : "text-white"}`}>{accountBalanceLabel(activeAccount, accountBalanceFor(activeAccount.id), preferences.locale)}</p>
                      <p className="mt-1 text-xs text-[#b6b7c9]">Tracked balance · 1 {activeAccount.currency_code ?? "PHP"} = {formatExchangeRate(activeAccount.exchange_rate ?? 1, preferences.locale)} {preferences.default_currency}</p>
                    </section>
                    <dl className="mt-4 space-y-3 rounded-xl bg-[#1b1c32] p-4 text-xs">
                      <div className="flex justify-between gap-3 text-[#b8b8ca]"><dt>Transactions this month</dt><dd className="tabular-nums text-white">{activeTransactions.filter(transaction => transaction.date.slice(0, 7) === month).length}</dd></div>
                      <div className="flex justify-between gap-3 text-[#b8b8ca]"><dt>All transactions</dt><dd className="tabular-nums text-white">{activeTransactions.length}</dd></div>
                    </dl>
                    <div className="mt-4 grid grid-cols-2 gap-2">
                      <button type="button" className={`${button} col-span-2`} disabled={busy} aria-haspopup="dialog" aria-controls="add-transaction-dialog" onClick={event => openTransactionDialog(event.currentTarget, activeAccount.id)}>Add transaction</button>
                      <button type="button" className={secondaryButton} disabled={busy} onClick={() => { setRenameAccount(activeAccount.name); setEditingAccount(true); setError(""); }}>Rename</button>
                      <button type="button" className={secondaryButton} disabled={busy} aria-expanded={reconcileAccount === activeAccount.id} onClick={() => { setReconcileAccount(reconcileAccount === activeAccount.id ? "" : activeAccount.id); setActualBalance(""); setReconcileCategory(""); setReconcileNotice(""); setError(""); }}>Reconcile</button>
                    </div>
                    {editingAccount && <form onSubmit={saveAccountName} className="mt-4 grid gap-3">{field("Account name", <input className={input} value={renameAccount} onChange={event => setRenameAccount(event.target.value)} required maxLength={100} />)}<div className="flex gap-2"><button className={button} disabled={busy}>Save name</button><button type="button" className={secondaryButton} onClick={() => setEditingAccount(false)}>Cancel</button></div></form>}
                    <details className="mt-3 rounded-xl bg-[#1b1c32] p-4">
                      <summary className="min-h-10 cursor-pointer py-2 text-sm font-semibold">Account settings</summary>
                      <div className="mt-3 grid gap-2">
                        <button type="button" className={secondaryButton} disabled={busy} onClick={() => { setEditAccountIcon(activeAccount.icon ?? "wallet"); setEditAccountColor(colorValue(activeAccount.color, "emerald")); setEditingAppearance(true); }}>Change icon &amp; color</button>
                        <button type="button" className={secondaryButton} disabled={busy || activeAccount.type === "credit_card"} onClick={() => { setEditAccountType(activeAccount.type); setEditingType(true); }}>Change type</button>
                        <button type="button" className={secondaryButton} disabled={busy} onClick={() => { setEditAccountCurrency(activeAccount.currency_code ?? "PHP"); setEditAccountRate(formatExchangeRate(activeAccount.exchange_rate ?? 1, preferences.locale)); setEditingCurrency(true); }}>Currency and rate</button>
                        <button type="button" className="min-h-11 rounded-lg px-3 text-sm font-semibold text-[#ff8792] hover:bg-[#3b202d] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ff8792] disabled:opacity-50" disabled={busy || activeAccount.type === "credit_card"} onClick={() => void deleteAccount(activeAccount)}>Delete account</button>
                      </div>
                      {editingAppearance && <form onSubmit={saveAccountAppearance} className="mt-4 grid gap-3 border-t border-[#35364d] pt-4"><VisualPickers label="Account" icon={editAccountIcon} color={editAccountColor} onIconChange={setEditAccountIcon} onColorChange={setEditAccountColor} /><div className="flex flex-wrap gap-2"><button className={button} disabled={busy}>Save appearance</button><button type="button" className={secondaryButton} onClick={() => setEditingAppearance(false)}>Cancel</button></div></form>}
                      {editingType && <form onSubmit={saveAccountType} className="mt-4 grid gap-3 border-t border-[#35364d] pt-4">{field("Account type", <select className={input} value={editAccountType} onChange={event => setEditAccountType(event.target.value as AccountType)}>{ACCOUNT_TYPES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select>)}<div className="flex flex-wrap gap-2"><button className={button} disabled={busy}>Save type</button><button type="button" className={secondaryButton} onClick={() => setEditingType(false)}>Cancel</button></div></form>}
                      {editingCurrency && <form onSubmit={saveAccountCurrency} className="mt-4 grid gap-3 border-t border-[#35364d] pt-4">{field("Account currency", <select className={input} value={editAccountCurrency} disabled={busy || activeTransactions.length > 0 || recurringSeries.some(rule => rule.account_id === activeAccount.id)} onChange={event => setEditAccountCurrency(event.target.value)}>{CURRENCIES.map(currency => <option key={currency.code} value={currency.code}>{currency.code} — {currency.name}</option>)}</select>)}{field(`Exchange rate (1 ${editAccountCurrency} = ${preferences.default_currency})`, <input className={input} inputMode="decimal" value={editAccountRate} onChange={event => setEditAccountRate(event.target.value)} required />)}<p className="text-xs text-[#b6b7c9]">{activeTransactions.length > 0 ? "Currency cannot be changed after transactions exist." : recurringSeries.some(rule => rule.account_id === activeAccount.id) ? "Currency cannot be changed while recurring series exist." : "The rate applies to current valuations and future transactions; recorded conversions stay unchanged."}</p><div className="flex flex-wrap gap-2"><button className={button} disabled={busy}>Save currency</button><button type="button" className={secondaryButton} onClick={() => setEditingCurrency(false)}>Cancel</button></div></form>}
                    </details>
                    {reconcileAccount === activeAccount.id && <form onSubmit={reconcile} className="mt-4 grid gap-3 border-t border-[#35364d] pt-4">
                      <div><h5 className="font-semibold">Reconcile balance</h5><p className="mt-1 text-xs text-[#b6b7c9]">An adjustment will be added for today; existing transactions stay unchanged.</p></div>
                      {field(isLiability(activeAccount.type) ? `Amount owed (${activeAccount.currency_code ?? "PHP"})` : `Actual balance (${activeAccount.currency_code ?? "PHP"})`, <input className={input} inputMode="decimal" value={actualBalance} onChange={event => setActualBalance(event.target.value)} placeholder="e.g. 1250.00" required />)}
                      {actualBalance && !validDifference && <p className="text-sm text-red-300">Enter a valid balance for this currency.</p>}
                      {validDifference && <p className="text-xs text-[#d4d5e8]">Adjustment: {difference === 0 ? "No change needed." : `${difference! > 0 ? "+" : "−"}${money(Math.abs(difference!))}`}</p>}
                      {validDifference && difference! < 0 && !isLiability(activeAccount.type) && field("Adjustment category", <select className={input} value={reconcileCategory} onChange={event => setReconcileCategory(event.target.value)} required><option value="">Select category</option>{categories.filter(category => !category.credit_card_account_id).map(category => <option key={category.id} value={category.id}>{displayCategoryName(category)}</option>)}</select>)}
                      <button className={button} disabled={busy || !validDifference || difference === 0 || (!isLiability(activeAccount.type) && difference! < 0 && !reconcileCategory)}>Save adjustment</button>
                    </form>}
                    {reconcileNotice && <p role="status" className="mt-3 rounded-lg bg-[#183724] p-3 text-xs text-[#c1f1d1]">{reconcileNotice}</p>}
                    <section className="mt-5 border-t border-[#35364d] pt-4">
                      <div className="flex items-center justify-between gap-2"><h5 className="text-sm font-semibold">Recent activity</h5><button type="button" className="min-h-10 text-xs font-semibold text-[#c4c6ff] underline" onClick={() => navigate("transactions")}>All transactions</button></div>
                      {activeTransactions.length === 0 ? <p className="mt-3 text-xs text-[#b6b7c9]">No transactions for this account yet.</p> : <ul className="mt-2 divide-y divide-[#35364d]">{[...activeTransactions].sort((first, second) => second.date.localeCompare(first.date)).slice(0, 4).map(transaction => <li key={transaction.id} className="py-3"><p className="truncate text-xs font-medium text-white">{transactionTitle(transaction)}</p><p className="mt-1 text-[0.6875rem] text-[#b6b7c9]">{dateLabel(transaction.date)} · {transaction.kind}</p></li>)}</ul>}
                    </section>
                  </> : !selected ? <div><h4 className="font-bold">Category details</h4><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Select a category to assign money and view its target and notes.</p></div> : <>
                    <div className="flex items-start justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><VisualMark icon={selected.icon ?? "tag"} color={colorValue(selected.color)} /><div className="min-w-0"><h4 className="break-words text-xl font-semibold tracking-tight">{displayCategoryName(selected)}</h4><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{groups.find(g => g.id === selected.group_id)?.name}</p></div></div><button type="button" disabled={busy} aria-label="Close category details" onClick={() => setSelectedCategory("")} className={`${secondaryButton} h-11 w-11 shrink-0 text-xl`}>×</button></div>
                    <div className="mt-5 border-y border-slate-200 py-4 dark:border-slate-600"><p className="text-sm text-slate-600 dark:text-slate-300">Available to pay</p><p className="mt-1 text-2xl font-bold tabular-nums">{money(categoryAvailable(selected.id, month, assignments, transactions, accounts, preferences.default_currency, categories))}</p>
                      {selected.target_amount !== null && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Target: {money(selected.target_amount)} · {selected.target_period}</p>}
                    </div>
                    {selected.credit_card_account_id && cardPaymentsByCategory.get(selected.id) && <div className="grid gap-2 border-b border-slate-200 py-4 text-sm dark:border-slate-600">
                      <p>Current amount owed <strong className="float-right tabular-nums">{money(cardPaymentsByCategory.get(selected.id)!.owed)}</strong></p>
                      <p>Unfunded remainder <strong className="float-right tabular-nums">{money(cardPaymentsByCategory.get(selected.id)!.unfunded)}</strong></p>
                      {cardPaymentsByCategory.get(selected.id)!.overpayment > 0 && <p role="status" className="text-red-800 dark:text-red-300">Payment exceeds reserved money by {money(cardPaymentsByCategory.get(selected.id)!.overpayment)}.</p>}
                    </div>}
                    {!selected.credit_card_account_id && categoryAvailable(selected.id, month, assignments, transactions, accounts, preferences.default_currency, categories) < 0 && <div role="status" className="mt-4 grid gap-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">
                      <p><span aria-hidden="true">⚠ </span>Overspent by {money(-categoryAvailable(selected.id, month, assignments, transactions, accounts, preferences.default_currency, categories))}.</p>
                      {field("Cover from category", <select className={input} value={coverSource} onChange={e => setCoverSource(e.target.value)} disabled={busy}><option value="">Select category</option>{categories.filter(c => c.id !== selected.id && !c.credit_card_account_id && categoryAvailable(c.id, month, assignments, transactions, accounts, preferences.default_currency, categories) >= -categoryAvailable(selected.id, month, assignments, transactions, accounts, preferences.default_currency, categories)).map(c => <option key={c.id} value={c.id}>{displayCategoryName(c)}</option>)}</select>)}
                      <button type="button" className={secondaryButton} disabled={busy || !coverSource} onClick={() => void coverOverspending()}>Cover from another category</button>
                    </div>}
                    <form onSubmit={assign} className="mt-5 grid gap-3">
                      {field(`Set this month’s assignment (${preferences.default_currency})`, <input className={input} inputMode="decimal" value={assignAmount} onChange={e => setAssignAmount(e.target.value)} required placeholder="0.00" />)}
                      <p className="text-xs text-slate-600 dark:text-slate-300">This sets the total assigned for the selected month.</p>
                      <button className={button} disabled={busy}>Set amount</button>
                    </form>
                    {selected.credit_card_account_id ? <p className="mt-5 border-t border-slate-200 pt-5 text-sm text-slate-600 dark:border-slate-600 dark:text-slate-300">This linked payment category is managed by its credit card account. Assign money above to reserve funds for existing debt.</p> : <form onSubmit={saveCategory} className="mt-6 grid gap-4 border-t border-slate-200 pt-5 dark:border-slate-600">
                      <h5 className="font-bold">Details &amp; target</h5>
                      {field("Category name", <input className={input} value={detailName} onChange={e => setDetailName(e.target.value)} required maxLength={100} />)}
                      <VisualPickers label="Category" icon={detailIcon} color={detailColor} onIconChange={setDetailIcon} onColorChange={setDetailColor} />
                      {field("Category group", <select className={input} value={detailGroup} onChange={e => setDetailGroup(e.target.value)} required>{groups.filter(g => !g.system_key).map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select>)}
                      {field("Category description", <textarea className={input} rows={2} value={detailDescription} onChange={e => setDetailDescription(e.target.value)} />)}
                      {field(`Target budget (${preferences.default_currency})`, <input className={input} inputMode="decimal" value={detailTarget} onChange={e => setDetailTarget(e.target.value)} placeholder="No target set" />)}
                      {field("Target frequency", <select className={input} value={detailPeriod} onChange={e => setDetailPeriod(e.target.value as TargetPeriod)} disabled={!detailTarget.trim()}><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="one-time">One-time</option></select>)}
                      <p className="text-xs text-slate-600 dark:text-slate-300">Progress compares available balance with the target. Weekly amounts are not converted to monthly amounts.</p>
                      {field("Spending warning threshold (%)", <input className={input} type="number" min="1" max="100" step="1" value={detailThreshold} onChange={e => setDetailThreshold(e.target.value)} required />)}
                      <p className="text-xs text-slate-600 dark:text-slate-300">Warn when spending reaches this percentage of the available monthly budget, including carryover. If no money is assigned, the target is used.</p>
                      {field("Category notes", <textarea className={input} rows={3} value={detailNotes} onChange={e => setDetailNotes(e.target.value)} />)}
                      <button className={button} disabled={busy}>Save category details</button>
                    </form>}
                  </>}
                </aside>
                </div>
              </div>
          </section>}
            {view === "accounts" && <section><div className={`flex flex-wrap items-start justify-between gap-4 ${redesign ? "hidden md:flex" : ""}`}><div><h2 className="text-2xl font-semibold tracking-tight">{redesign && activeAccount ? activeAccount.name : "Accounts"}</h2><p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">{redesign ? "Review transactions, manage this account, and reconcile its balance." : "Review your balances, manage accounts, and reconcile them with your records."}</p></div>{!redesign && <button ref={accountTriggerRef} type="button" className={button} disabled={busy} aria-haspopup="dialog" aria-controls="create-account-dialog" onClick={openAccountDialog}>Add account</button>}</div>
              {redesign && <div className={`budget-mobile-accounts md:hidden ${activeAccount ? "hidden" : ""}`}>
                {accountSidebarGroups.map(group => <section key={group.id}>
                  <button type="button" aria-expanded={!collapsedAccountGroups.has(group.id)} onClick={() => setCollapsedAccountGroups(current => { const next = new Set(current); if (next.has(group.id)) next.delete(group.id); else next.add(group.id); return next; })} className="budget-mobile-account-heading"><span>{collapsedAccountGroups.has(group.id) ? "›" : "⌄"}</span><strong>{group.label}</strong><em>{money(accountGroupBalance(group.accounts))}</em></button>
                  {!collapsedAccountGroups.has(group.id) && <div>{group.accounts.map(account => <button key={account.id} type="button" onClick={() => { navigate("accounts", account.id, true); selectAccount(account.id); }} className="budget-mobile-account-row">
                    <span className="budget-mobile-account-dot" aria-hidden="true" />
                    <span>{account.name}</span>
                    <strong className={accountBalanceFor(account.id) < 0 ? "negative" : "positive"}>{accountBalanceLabel(account, accountBalanceFor(account.id), preferences.locale)}</strong>
                    <b aria-hidden="true">›</b>
                  </button>)}</div>}
                </section>)}
              </div>}
              {reconcileNotice && <p role="status" className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200">{reconcileNotice}</p>}
              {!redesign && <div className={`${panel} mt-6 flex flex-wrap items-baseline justify-between gap-3 px-5 py-4 sm:px-6`}>
                <div><h3 className="font-semibold">Net worth</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Assets {money(dashboard.assets)} · Debts {money(dashboard.liabilities)}</p></div>
                <p className={`break-words text-2xl font-semibold tabular-nums ${dashboard.balance < 0 ? "text-red-800 dark:text-red-300" : ""}`}>{money(dashboard.balance)}</p>
              </div>}
              <div className={`mt-6 grid items-start gap-6 ${redesign ? !activeAccount && accounts.length ? "hidden md:grid" : "" : "xl:grid-cols-[minmax(18rem,0.8fr)_minmax(0,1.2fr)]"}`}>
              {!redesign && <div className={`${panel} overflow-hidden`}><h3 className="border-b border-slate-200 px-5 py-4 font-semibold dark:border-slate-700">Your accounts</h3>
                {accounts.length === 0 ? <p className="p-5 text-sm text-slate-600 dark:text-slate-300">Add your first account to start tracking a balance.</p> : <ul className="divide-y divide-slate-100 dark:divide-slate-700">{accounts.map(a => <li key={a.id}>
                  <button type="button" disabled={busy} aria-label={`View ${a.name}`} aria-pressed={activeAccount?.id === a.id} aria-controls="account-details" onClick={() => selectAccount(a.id)} className={`flex min-h-16 w-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50 dark:focus-visible:outline-blue-400 ${activeAccount?.id === a.id ? "bg-blue-50 dark:bg-blue-900/30" : "hover:bg-slate-50 dark:hover:bg-slate-700"}`}>
                    <span className="min-w-0"><strong className="block break-words text-sm font-semibold">{a.name}</strong><span className="text-xs text-slate-600 dark:text-slate-300">{typeLabel(a.type)} · {a.currency_code}</span></span><span className={`min-w-0 break-all text-sm font-semibold tabular-nums ${accountBalanceFor(a.id) < 0 ? "text-red-800 dark:text-red-300" : ""}`}>{accountBalanceLabel(a, accountBalanceFor(a.id), preferences.locale)}</span>
                  </button>
                </li>)}</ul>}
              </div>}
              <aside ref={accountDetailsRef} id="account-details" aria-label="Account details" className={`${panel} min-w-0 scroll-mt-4 p-5 sm:p-6`}>
                {!activeAccount ? <div><h3 className="font-semibold">Account details</h3><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{accounts.length ? "Select an account to see its balance and transactions." : "Add an account to see its balance and transactions."}</p></div> : <>
                  <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex min-w-0 items-start gap-3"><VisualMark icon={activeAccount.icon ?? "wallet"} color={colorValue(activeAccount.color, "emerald")} /><div className="min-w-0"><h3 className="break-words text-xl font-semibold">{activeAccount.name}</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{typeLabel(activeAccount.type)} · Tracked balance</p><p className={`mt-1 break-words text-2xl font-semibold tabular-nums ${accountBalanceFor(activeAccount.id) < 0 ? "text-red-800 dark:text-red-300" : ""}`}>{accountBalanceLabel(activeAccount, accountBalanceFor(activeAccount.id), preferences.locale)}</p><p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Current manual rate: 1 {activeAccount.currency_code ?? "PHP"} = {formatExchangeRate(activeAccount.exchange_rate ?? 1, preferences.locale)} {preferences.default_currency}{activeAccount.exchange_rate_updated_at ? ` · set ${dateLabel(activeAccount.exchange_rate_updated_at)}` : ""}</p></div></div>
                    <button type="button" className={secondaryButton} aria-expanded={reconcileAccount === activeAccount.id} aria-controls={reconcileAccount === activeAccount.id ? `reconcile-${activeAccount.id}` : undefined} onClick={() => { setReconcileAccount(reconcileAccount === activeAccount.id ? "" : activeAccount.id); setActualBalance(""); setReconcileCategory(""); setReconcileNotice(""); setError(""); }}>Reconcile<span className="sr-only"> {activeAccount.name}</span></button>
                  </div>
                  {reconcileAccount === activeAccount.id && <form id={`reconcile-${activeAccount.id}`} onSubmit={reconcile} className="mt-5 grid gap-5 border-t border-slate-200 pt-5 dark:border-slate-700">
                  <div><h4 className="font-bold">Reconcile {activeAccount.name}</h4><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Enter your current balance. We’ll add one adjustment dated today; existing transactions stay unchanged.</p></div>
                  {field(isLiability(activeAccount.type) ? `Actual amount owed (${activeAccount.currency_code})` : `Actual balance (${activeAccount.currency_code})`, <input className={input} inputMode="decimal" value={actualBalance} onChange={e => setActualBalance(e.target.value)} placeholder="e.g. 1250.00" required />)}
                  {isLiability(activeAccount.type) && <p className="text-xs text-slate-600 dark:text-slate-300">Enter a positive amount owed, or a negative amount for a credit balance. The adjustment does not affect the budget.</p>}
                  {actualBalance && !validDifference && <p className="text-sm text-red-800 dark:text-red-300">Enter a valid balance for the selected currency.</p>}
                  {validDifference && <div aria-live="polite" className="text-sm text-slate-700 dark:text-slate-300">
                    <p>Tracked balance: <strong>{accountBalanceLabel(activeAccount, selectedBalance, preferences.locale)}</strong></p>
                    {difference === 0 ? <p className="mt-1 font-semibold">Balances match. No adjustment needed.</p> : <p className="mt-1">Adjustment: <strong>{difference! > 0 ? "+" : "−"}{money(Math.abs(difference!), activeAccount.currency_code ?? "PHP")}</strong> {isLiability(activeAccount.type) ? "to the signed balance; excluded from budget and cashflow." : difference! > 0 ? "as income, ready to assign." : "as an expense in the selected category."}</p>}
                  </div>}
                  {validDifference && difference! < 0 && !isLiability(activeAccount.type) && field("Adjustment category", <select className={input} value={reconcileCategory} onChange={e => setReconcileCategory(e.target.value)} required><option value="">Select category</option>{categories.filter(c => !c.credit_card_account_id).map(c => <option key={c.id} value={c.id}>{displayCategoryName(c)}</option>)}</select>)}
                  <div className="flex flex-wrap gap-3"><button className={button} disabled={busy || !validDifference || difference === 0 || (!isLiability(activeAccount.type) && difference! < 0 && !reconcileCategory)}>Save adjustment</button><button type="button" className={secondaryButton} onClick={() => { setReconcileAccount(""); setActualBalance(""); setReconcileCategory(""); setError(""); }}>Cancel</button></div>
                </form>}
                <AccountSettingsContainer className="mt-5 border-t border-slate-200 pt-5 dark:border-slate-700">
                  {redesign && <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-[#d4d5fa] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#aaaaff]">Account settings</summary>}
                <div className="flex flex-wrap gap-3">
                  <button type="button" className={secondaryButton} disabled={busy} onClick={() => { setRenameAccount(activeAccount.name); setEditingAccount(true); setError(""); setReconcileNotice(""); }}>Rename account</button>
                  <button type="button" className={secondaryButton} disabled={busy} onClick={() => { setEditAccountIcon(activeAccount.icon ?? "wallet"); setEditAccountColor(colorValue(activeAccount.color, "emerald")); setEditingAppearance(true); setError(""); setReconcileNotice(""); }}>Change icon &amp; color</button>
                  <button type="button" className={secondaryButton} disabled={busy || activeAccount.type === "credit_card"} onClick={() => { setEditAccountType(activeAccount.type); setEditingType(true); setError(""); setReconcileNotice(""); }}>Change type</button>
                  <button type="button" className={secondaryButton} disabled={busy} onClick={() => { setEditAccountCurrency(activeAccount.currency_code ?? "PHP"); setEditAccountRate(formatExchangeRate(activeAccount.exchange_rate ?? 1, preferences.locale)); setEditingCurrency(true); setError(""); setReconcileNotice(""); }}>Currency and rate</button>
                  <button type="button" className={secondaryButton} disabled={busy || activeAccount.type === "credit_card"} onClick={() => void deleteAccount(activeAccount)}>Delete account</button>
                  {activeAccount.type === "credit_card" && <p className="text-sm text-slate-600 dark:text-slate-300">Credit card accounts stay in the tracker so their linked payment category and history remain available.</p>}
                </div>
                {editingAccount && <form onSubmit={saveAccountName} className="mt-4 grid gap-3">{field("New account name", <input className={input} value={renameAccount} onChange={e => setRenameAccount(e.target.value)} required maxLength={100} />)}<div className="flex flex-wrap gap-3"><button className={button} disabled={busy}>Save name</button><button type="button" className={secondaryButton} onClick={() => { setEditingAccount(false); setError(""); }}>Cancel rename</button></div></form>}
                {editingAppearance && <form onSubmit={saveAccountAppearance} className="mt-4 grid gap-3"><VisualPickers label="Account" icon={editAccountIcon} color={editAccountColor} onIconChange={setEditAccountIcon} onColorChange={setEditAccountColor} /><div className="flex flex-wrap gap-3"><button className={button} disabled={busy}>Save appearance</button><button type="button" className={secondaryButton} onClick={() => setEditingAppearance(false)}>Cancel appearance</button></div></form>}
                {editingType && <form onSubmit={saveAccountType} className="mt-4 grid gap-3">{field("New account type", <select className={input} value={editAccountType} onChange={e => setEditAccountType(e.target.value as AccountType)}>{ACCOUNT_TYPES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select>)}<p className="text-sm text-slate-600 dark:text-slate-300">Existing transactions and historical reports will not change.</p><div className="flex flex-wrap gap-3"><button className={button} disabled={busy}>Save type</button><button type="button" className={secondaryButton} onClick={() => setEditingType(false)}>Cancel type change</button></div></form>}
                {editingCurrency && <form onSubmit={saveAccountCurrency} className="mt-4 grid gap-3">{field("Account currency", <select className={input} value={editAccountCurrency} disabled={busy || activeTransactions.length > 0 || recurringSeries.some(rule => rule.account_id === activeAccount.id)} onChange={e => setEditAccountCurrency(e.target.value)}>{CURRENCIES.map(currency => <option key={currency.code} value={currency.code}>{currency.code} — {currency.name}</option>)}</select>)}{field(`Exchange rate (1 ${editAccountCurrency} = ${preferences.default_currency})`, <input className={input} inputMode="decimal" value={editAccountRate} onChange={e => setEditAccountRate(e.target.value)} required />)}<p className="text-sm text-slate-600 dark:text-slate-300">{activeTransactions.length > 0 ? "Currency cannot be changed after transactions exist. The manual rate is used for current account valuations; recorded conversions, historical budgets, cashflow, net worth, and transfer amounts are unchanged." : recurringSeries.some(rule => rule.account_id === activeAccount.id) ? "Currency cannot be changed while recurring series exist. The manual rate is used for current account valuations; recorded transaction conversions remain unchanged." : "The manual rate is used for current account valuations and future transactions. Updating it does not change recorded conversions."}</p><div className="flex flex-wrap gap-3"><button className={button} disabled={busy}>Save currency</button><button type="button" className={secondaryButton} onClick={() => setEditingCurrency(false)}>Cancel currency change</button></div></form>}
                </AccountSettingsContainer>
                {activeAccount.type === "loan" && <LoanScheduleEditor key={activeAccount.id} accountId={activeAccount.id} balance={accountBalanceFor(activeAccount.id)} currency={activeAccount.currency_code ?? "PHP"} locale={preferences.locale} saved={loanSchedules.find(schedule => schedule.account_id === activeAccount.id)} busy={busy} onSave={schedule => void perform(() => client!.from("budget_loan_schedules").upsert({ ...schedule, user_id: session!.user.id }, { onConflict: "user_id,account_id" }), () => setReconcileNotice("Loan estimate saved."))} />}
                {redesign ? <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-700"><h4 className="mb-4 font-semibold">Transactions</h4><TransactionList key={activeAccount.id} transactions={activeTransactions} accounts={accounts} categories={displayCategories} busy={busy} locale={preferences.locale} defaultCurrency={preferences.default_currency} firstDayOfWeek={preferences.first_day_of_week} redesign accountId={activeAccount.id} onAdd={trigger => openTransactionDialog(trigger, activeAccount.id)} onDelete={transaction => void deleteTransaction(transaction)} onCategoryChange={(transaction, categoryId) => void recategorize(transaction, categoryId)} onEdit={(transaction, trigger) => openTransactionDialog(trigger, "", transaction)} /></div> : <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-700"><div className="flex flex-wrap items-center justify-between gap-3"><h4 className="font-semibold">Transactions</h4><button type="button" className={button} disabled={busy} aria-haspopup="dialog" aria-controls="add-transaction-dialog" onClick={event => openTransactionDialog(event.currentTarget, activeAccount.id)}>Add transaction</button></div>
                  {activeTransactions.length === 0 ? <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">No transactions for this account yet.</p> : <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-700">{activeTransactions.map(t => {
                    const incoming = t.kind === "income" || (t.kind === "adjustment" && t.adjustment_direction === "increase") || (t.kind === "transfer" && t.destination_account_id === activeAccount.id);
                    const counterpart = t.kind === "transfer" ? accounts.find(a => a.id === (incoming ? t.account_id : t.destination_account_id))?.name : undefined;
                    const sourceAccount = accounts.find(account => account.id === t.account_id);
                    const destinationAccount = accounts.find(account => account.id === t.destination_account_id);
                    const shownCurrency = incoming && t.kind === "transfer" ? activeAccount.currency_code ?? "PHP" : sourceAccount?.currency_code ?? "PHP";
                    const shownAmount = incoming && t.kind === "transfer" && sourceAccount
                      ? t.destination_amount ?? convertCurrencyAmount(t.amount, sourceAccount.currency_code ?? "PHP", shownCurrency, (sourceAccount.exchange_rate ?? 1) / (activeAccount.exchange_rate ?? 1))
                      : t.amount;
                    const protectedEntry = Boolean(t.protected_reason) || t.kind === "adjustment";
                    return <li key={t.id} className="flex flex-wrap items-start justify-between gap-3 py-3"><div className="min-w-0"><p className="break-words text-sm font-semibold">{transactionTitle(t)}</p><p className="mt-1 break-words text-xs text-slate-600 dark:text-slate-300">{dateLabel(t.date)} · {t.kind === "transfer" ? `${incoming ? "Transfer from" : "Transfer to"} ${counterpart ?? "unknown account"}${t.budget_effect === "loan_repayment" ? ` · Principal payment · ${displayCategories.find(c => c.id === t.category_id)?.name ?? "Unknown category"}` : t.budget_effect === "loan_disbursement" ? " · Loan funding" : ""}` : t.kind === "expense" ? `Expense · ${displayCategories.find(c => c.id === t.category_id)?.name ?? "Unknown category"}` : t.kind === "adjustment" ? "Balance adjustment" : "Income"}{t.payee ? ` · ${t.kind === "income" ? "From" : "To"} ${t.payee}` : ""}</p>{t.exchange_rate_snapshot !== null && t.exchange_rate_snapshot !== undefined && <p className="mt-1 break-words text-xs text-slate-600 dark:text-slate-400">{t.conversion_source === "legacy_estimate" ? "Estimated legacy conversion" : "Recorded conversion"}: 1 {sourceAccount?.currency_code ?? "PHP"} = {formatExchangeRate(Number(t.exchange_rate_snapshot), preferences.locale)} {preferences.default_currency}{t.exchange_rate_date ? ` · rate date ${dateLabel(t.exchange_rate_date)}` : ""}{t.destination_exchange_rate_snapshot !== null && t.destination_exchange_rate_snapshot !== undefined && destinationAccount ? ` · received at 1 ${destinationAccount.currency_code ?? "PHP"} = ${formatExchangeRate(Number(t.destination_exchange_rate_snapshot), preferences.locale)} ${preferences.default_currency}${t.destination_exchange_rate_date ? ` · rate date ${dateLabel(t.destination_exchange_rate_date)}` : ""}` : ""}</p>}
                      {protectedEntry && <p className="mt-2 text-xs text-amber-800 dark:text-amber-300">Balance entries cannot be edited. Reconcile to correct one; delete only if intentionally removing the balance entry.</p>}</div>
                      <div className="flex flex-wrap items-center gap-2"><span className={`text-sm font-semibold tabular-nums ${incoming ? "text-emerald-700 dark:text-emerald-400" : ""}`}>{incoming ? "+" : "−"}{money(shownAmount, shownCurrency)}</span>
                        {!protectedEntry && <button type="button" aria-label={`Edit ${transactionTitle(t)}`} title="Edit transaction" aria-haspopup="dialog" aria-controls="add-transaction-dialog" className="inline-grid h-11 w-11 place-items-center rounded-lg bg-blue-50 text-blue-800 hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50 dark:bg-blue-900/30 dark:text-blue-300 dark:hover:bg-blue-900/50" disabled={busy} onClick={event => openTransactionDialog(event.currentTarget, "", t)}><BudgetActionIcon action="edit" /></button>}
                        <button type="button" aria-label={`Delete ${transactionTitle(t)}`} title="Delete transaction" className="inline-grid h-11 w-11 place-items-center rounded-lg bg-red-50 text-red-800 hover:bg-red-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:opacity-50 dark:bg-red-900/30 dark:text-red-300 dark:hover:bg-red-900/50" disabled={busy} onClick={() => void deleteTransaction(t)}><BudgetActionIcon action="delete" /></button>
                      </div></li>;
                  })}</ul>}
                </div>}
                </>}
              </aside>
              </div>
            </section>}
          {redesign && <nav aria-label="Budget mobile navigation" className="budget-mobile-bottom md:hidden">
            {([
              ["dashboard", "Home", "home"],
              ["budget", "Plan", "budget"],
              ["transactions", "Spending", "transactions"],
              ["accounts", "Accounts", "accounts"],
              ["reports", "Reflect", "reports"],
            ] as const).map(([section, label, icon]) => <button key={section} type="button" aria-label={`Mobile ${label}`} aria-current={view === section ? "page" : undefined} onClick={() => { setSelectedAccountId(""); navigate(section, undefined, section === "transactions"); }} className={view === section ? "active" : ""}>
              <span className="budget-mobile-nav-icon"><SectionIcon name={icon} className="h-6 w-6" /></span>
              <span>{label}</span>
            </button>)}
          </nav>}
          </div>
          {(view === "accounts" || createAccountOpen) && <dialog ref={accountDialogRef} id="create-account-dialog" aria-modal="true" aria-labelledby="create-account-title" onCancel={e => { e.preventDefault(); closeAccountDialog(); }} className="fixed inset-0 m-auto max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:p-6 [&::backdrop]:bg-slate-900/60">
            <div className="flex items-start justify-between gap-4"><h3 id="create-account-title" className="text-xl font-bold">Add an account</h3><button type="button" aria-label="Close dialog" disabled={busy} onClick={closeAccountDialog} className={`${secondaryButton} h-11 w-11 shrink-0 text-xl`}>×</button></div>
            {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error}</p>}
            <form className="mt-5 grid gap-4" onSubmit={createAccount}>
              {field("Account name", <input className={input} value={accountName} onChange={e => setAccountName(e.target.value)} required maxLength={100} />)}
              {field("Account type", <select className={input} value={accountType} onChange={e => setAccountType(e.target.value as AccountType)}>{ACCOUNT_TYPES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select>)}
              {field("Account currency", <select className={input} value={newAccountCurrency} onChange={e => setNewAccountCurrency(e.target.value)}>{CURRENCIES.map(currency => <option key={currency.code} value={currency.code}>{currency.code} — {currency.name}</option>)}</select>)}
              {field(`Exchange rate (1 ${newAccountCurrency} = ${preferences.default_currency})`, <input className={input} inputMode="decimal" value={newAccountRate} onChange={e => setNewAccountRate(e.target.value)} required />)}
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">Set the manual rate used to convert this account into your default currency for budgets and totals.</p>
              {field(isLiability(accountType) ? `Initial amount owed (${newAccountCurrency})` : `Initial balance (${newAccountCurrency})`, <input className={input} inputMode="decimal" value={openingBalance} onChange={e => setOpeningBalance(e.target.value)} placeholder="0.00" aria-describedby="opening-balance-help" />)}
              <p id="opening-balance-help" className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{isLiability(accountType) ? "Optional. Enter a positive amount owed or a negative credit balance. This is a balance adjustment, not income or an expense." : "Optional. A positive balance is income ready to assign; a negative balance is an expense in the selected category. Both are recorded today."}</p>
              {!isLiability(accountType) && initialBalance !== null && initialBalance < 0 && field("Opening balance category", <select className={input} value={openingCategory} onChange={e => setOpeningCategory(e.target.value)} required><option value="">Select category</option>{categories.filter(c => !c.credit_card_account_id).map(c => <option key={c.id} value={c.id}>{displayCategoryName(c)}</option>)}</select>)}
              <div className="flex flex-wrap gap-3"><button className={button} disabled={busy}>Add account</button><button type="button" className={secondaryButton} disabled={busy} onClick={closeAccountDialog}>Cancel</button></div>
            </form>
          </dialog>}
          <dialog ref={transactionDialogRef} id="add-transaction-dialog" aria-modal="true" aria-labelledby="add-transaction-title" onCancel={e => { e.preventDefault(); closeTransactionDialog(); }} className="fixed inset-0 m-auto max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:p-6 [&::backdrop]:bg-slate-900/60">
            <div className="flex items-start justify-between gap-4"><h4 id="add-transaction-title" className="text-xl font-bold">{editingTransaction ? "Edit transaction" : "Add transaction"}</h4><button type="button" aria-label="Close dialog" disabled={busy} onClick={closeTransactionDialog} className={`${secondaryButton} h-11 w-11 shrink-0 text-xl`}>×</button></div>
            {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error}</p>}
            {transactionOpen && (!accounts.length ? <div className="mt-5 grid justify-items-start gap-4"><p className="text-sm text-slate-600 dark:text-slate-300">Add an account before recording a transaction.</p><button type="button" className={button} onClick={() => { closeTransactionDialog(); openAccountDialog(); }}>Add account</button><button type="button" className={secondaryButton} onClick={closeTransactionDialog}>Cancel</button></div> : <form onSubmit={addTransaction} className="mt-5 grid gap-4">
              {editingTransaction && <p className="text-sm text-slate-600 dark:text-slate-300">{editingTransaction.recurring_series_id ? "Only this confirmed occurrence will change; its recurring link and future occurrences are preserved." : kind === "transfer" ? "The amount, date, and description can be changed. Source, destination, and transfer purpose stay unchanged." : "Changes recalculate account balances, budget availability, goals, and reports."}</p>}
              {field("Source account", <select className={input} value={transactionAccountId} disabled={busy || Boolean(editingTransaction)} onChange={e => { setTransactionAccountId(e.target.value); setDestination(""); setBudgetEffect("none"); setError(""); }} required><option value="">Select account</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>)}
              {field("Type", <select className={input} value={kind} disabled={busy || Boolean(editingTransaction)} onChange={e => { setKind(e.target.value as typeof kind); setBudgetEffect("none"); setError(""); }}><option value="expense">Expense</option><option value="income">Income</option><option value="transfer">Transfer</option></select>)}
              {kind === "expense" && field("Category", <select className={input} value={category} disabled={busy} onChange={e => setCategory(e.target.value)} required><option value="">Select category</option>{categories.filter(c => !c.credit_card_account_id).map(c => <option key={c.id} value={c.id}>{displayCategoryName(c)}</option>)}</select>)}
              {kind === "transfer" && <>{field("Destination account", <select className={input} value={destination} disabled={busy || accounts.length < 2 || Boolean(editingTransaction)} onChange={e => { setDestination(e.target.value); setBudgetEffect("none"); }} required><option value="">Select account</option>{accounts.filter(a => a.id !== transactionAccountId).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>)}{accounts.length < 2 && <p className="text-sm text-slate-600 dark:text-slate-300">Add another account before making a transfer.</p>}
              {transactionDestination && transferDestinationPreview !== null && <p className="text-sm text-slate-600 dark:text-slate-300">{transferDestinationPreview > 0 ? `Estimated destination amount: ${money(transferDestinationPreview, transactionDestination.currency_code ?? "PHP")}. The rounded amount is saved with the transfer.` : "This amount rounds to zero in the destination currency. Increase it or adjust the exchange rate."}</p>}
              {paymentOverage > 0 && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-200">Warning: this payment exceeds the reserved amount by {money(paymentOverage)}. It will not take money from another category.</p>}
              {destination && transactionAccount && <>{field("Transfer purpose", <select className={input} value={budgetEffect} disabled={busy || Boolean(editingTransaction)} onChange={e => setBudgetEffect(e.target.value as typeof budgetEffect)}><option value="none">Ordinary transfer</option>{transactionAccount.type === "loan" && !isLiability(accounts.find(a => a.id === destination)?.type ?? "other") && <option value="loan_disbursement">Loan funding to budget</option>}{!isLiability(transactionAccount.type) && accounts.find(a => a.id === destination)?.type === "loan" && <option value="loan_repayment">Loan principal payment</option>}{LIQUID_ACCOUNT_TYPES.has(transactionAccount.type) && accounts.find(a => a.id === destination)?.type === "credit_card" && <option value="credit_card_payment">Credit card payment</option>}</select>)}
              {budgetEffect === "loan_disbursement" && <p className="text-sm text-slate-600 dark:text-slate-300">This adds funds to Ready to assign without counting as income.</p>}
              {budgetEffect === "loan_repayment" && <>{field("Principal payment category", <select className={input} value={category} disabled={busy} onChange={e => setCategory(e.target.value)} required><option value="">Select category</option>{categories.filter(c => !c.credit_card_account_id).map(c => <option key={c.id} value={c.id}>{displayCategoryName(c)}</option>)}</select>)}<p className="text-sm text-slate-600 dark:text-slate-300">The principal reduces this category’s available balance but is not a cashflow expense. Enter interest separately as an expense on the loan.</p></>}
              {budgetEffect === "credit_card_payment" && <p className="text-sm text-slate-600 dark:text-slate-300">This transfer reduces the card balance and available payment reserve without adding another expense.</p>}</>}
              </>}
              {kind !== "transfer" && field(kind === "income" ? "Received from" : "Payee", <input className={input} value={payee} disabled={busy} onChange={e => setPayee(e.target.value)} required maxLength={200} placeholder={kind === "income" ? "e.g. employer or client" : "e.g. person or business"} />)}
              {field(currencyInputLabel(transactionAccount?.currency_code ?? "PHP"), <input className={input} inputMode="decimal" value={amount} disabled={busy} onChange={e => setAmount(e.target.value)} required />)}
              {field("Date", <input className={input} type="date" max={today()} value={date} disabled={busy} onChange={e => setDate(e.target.value)} required />)}
              {field("Description (optional)", <input className={input} value={description} disabled={busy} onChange={e => setDescription(e.target.value)} maxLength={200} />)}
              {!editingTransaction && kind !== "transfer" && <>{field("Repeat", <select className={input} value={frequency} disabled={busy} onChange={e => setFrequency(e.target.value as typeof frequency)}><option value="">Does not repeat</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select>)}
                {frequency && field("Repeat until (optional)", <input className={input} type="date" min={date} value={recurringEnd} disabled={busy} onChange={e => setRecurringEnd(e.target.value)} />)}</>}
              <div className="flex flex-wrap gap-3"><button className={button} disabled={busy || (kind === "transfer" && accounts.length < 2)}>{busy ? editingTransaction ? "Saving…" : "Adding…" : editingTransaction ? "Save changes" : "Add transaction"}</button><button type="button" className={secondaryButton} disabled={busy} onClick={closeTransactionDialog}>Cancel</button></div>
            </form>)}
          </dialog>
        </div>}
    </div>
  </main></div>;
}

export default function BudgetPage() {
  return <BudgetApp redesign />;
}
