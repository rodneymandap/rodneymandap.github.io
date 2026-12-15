import Head from "next/head";
import { createClient, Session, SupabaseClient } from "@supabase/supabase-js";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  Account, Assignment, Category, CategoryGroup, DEFAULT_CATEGORIES, TargetPeriod, Transaction,
  accountBalance, categoryAvailable, dashboardSummary, monthlyCashflow, parseAmount, parseBalance, readyToAssign,
} from "../lib/budget";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const client: SupabaseClient | null = url && key ? createClient(url, key) : null;
const money = (cents: number) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(cents / 100);
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const input = "min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 placeholder:text-slate-500 focus:border-blue-600 focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-blue-400 dark:focus:outline-blue-400";
const button = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 active:bg-blue-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500 dark:focus-visible:outline-blue-400";
const secondaryButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:focus-visible:outline-blue-400";
const panel = "rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800";
const themeKey = "budget-tracker-theme";
const sectionPaths = {
  dashboard: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  budget: "M4 4h16v16H4z M8 8h8 M8 12h3 M8 16h3 M15 12h1 M15 16h1",
  transactions: "M4 7h15 M15 3l4 4-4 4 M20 17H5 M9 13l-4 4 4 4",
  accounts: "M3 7h18v13H3z M3 7V4h15v3 M16 12h5v4h-5z",
};

function SectionIcon({ name }: { name: keyof typeof sectionPaths }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0"><path d={sectionPaths[name]} /></svg>;
}

type ChartEntry = { id: string; label: string; amount: number };
const categoryColors = [
  { fill: "fill-blue-700 dark:fill-blue-400", dot: "bg-blue-700 dark:bg-blue-400" },
  { fill: "fill-emerald-700 dark:fill-emerald-400", dot: "bg-emerald-700 dark:bg-emerald-400" },
  { fill: "fill-amber-600 dark:fill-amber-400", dot: "bg-amber-600 dark:bg-amber-400" },
  { fill: "fill-violet-700 dark:fill-violet-400", dot: "bg-violet-700 dark:bg-violet-400" },
  { fill: "fill-rose-700 dark:fill-rose-400", dot: "bg-rose-700 dark:bg-rose-400" },
  { fill: "fill-cyan-700 dark:fill-cyan-400", dot: "bg-cyan-700 dark:bg-cyan-400" },
  { fill: "fill-orange-700 dark:fill-orange-400", dot: "bg-orange-700 dark:bg-orange-400" },
];
const monthLabel = (month: string, includeYear = true) => new Intl.DateTimeFormat("en-PH", {
  month: "short", year: includeYear ? "numeric" : undefined, timeZone: "UTC",
}).format(new Date(`${month}-01T00:00:00Z`));

function CashflowChart({ months }: { months: ReturnType<typeof monthlyCashflow> }) {
  const hasActivity = months.some(month => month.income > 0 || month.expenses > 0);
  return <figure aria-label="Cashflow by month" className="mt-4">
    <figcaption className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
      <span>{monthLabel(months[0].month)} – {monthLabel(months[months.length - 1].month)}</span>
      <span className="flex gap-3"><span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-700 dark:bg-emerald-400" />Income</span><span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-rose-700 dark:bg-rose-400" />Expenses</span></span>
    </figcaption>
    {!hasActivity ? <p className="text-sm text-slate-600 dark:text-slate-300">No income or expenses in these six months.</p> : <>
      <ResponsiveContainer width="100%" height={240} minWidth={0}>
        <BarChart data={months} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} stroke="currentColor" strokeDasharray="3 4" className="text-slate-200 dark:text-slate-700" />
          <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "currentColor", fontSize: 11 }} tickFormatter={value => monthLabel(value, false)} interval={0} minTickGap={0} />
          <YAxis width={48} domain={[0, "auto"]} axisLine={false} tickLine={false} tick={{ fill: "currentColor", fontSize: 11 }} tickFormatter={value => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", notation: "compact", maximumFractionDigits: 1 }).format(value / 100)} />
          <Tooltip cursor={false} content={({ active, payload }) => active && payload?.length ? <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-md dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
            <p className="mb-1 font-semibold">{monthLabel(payload[0].payload.month)}</p>
            <p>Income: {money(payload[0].payload.income)}</p><p>Expenses: {money(payload[0].payload.expenses)}</p><p className="font-semibold">Cashflow: {money(payload[0].payload.cashflow)}</p>
          </div> : null} />
          <Bar dataKey="income" name="Income" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} className="fill-emerald-700 dark:fill-emerald-400" />
          <Bar dataKey="expenses" name="Expenses" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} className="fill-rose-700 dark:fill-rose-400" />
        </BarChart>
      </ResponsiveContainer>
      <div className="sr-only"><table><caption>Monthly income, expenses, and net cashflow</caption><thead><tr><th>Month</th><th>Income</th><th>Expenses</th><th>Cashflow</th></tr></thead>
        <tbody>{months.map(month => <tr key={month.month}><th scope="row">{monthLabel(month.month)}</th><td>{money(month.income)}</td><td>{money(month.expenses)}</td><td>{money(month.cashflow)}</td></tr>)}</tbody>
      </table></div>
    </>}
  </figure>;
}

function SpendingChart({ entries }: { entries: ChartEntry[] }) {
  const total = entries.reduce((sum, entry) => sum + entry.amount, 0);
  const share = (amount: number) => new Intl.NumberFormat("en-PH", { style: "percent", maximumFractionDigits: 1 }).format(amount / total);
  return <figure aria-label="Spending by category" className="mt-4">
    <figcaption className="sr-only">Expense distribution for the selected month</figcaption>
    {total === 0 ? <p className="text-sm text-slate-600 dark:text-slate-300">No expenses in this month.</p> : <>
      <div className="relative">
        <ResponsiveContainer width="100%" height={240} minWidth={0}>
          <PieChart accessibilityLayer>
            <Pie data={entries} dataKey="amount" nameKey="label" innerRadius="60%" outerRadius="85%" paddingAngle={entries.length > 1 ? 2 : 0} stroke="none" isAnimationActive={false}>
              {entries.map((entry, index) => <Cell key={entry.id} className={categoryColors[index % categoryColors.length].fill} />)}
            </Pie>
            <Tooltip content={({ active, payload }) => active && payload?.length ? <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-md dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"><p>{payload[0].name}</p><p className="font-semibold tabular-nums">{money(Number(payload[0].value))} · {share(Number(payload[0].value))}</p></div> : null} />
          </PieChart>
        </ResponsiveContainer>
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><span className="text-xs text-slate-600 dark:text-slate-300">Total expenses</span><span className="mt-1 text-base font-semibold tabular-nums">{money(total)}</span></div>
      </div>
      <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
        {entries.map((entry, index) => <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-1.5 text-sm">
          <span className="flex min-w-0 items-baseline gap-2"><span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-sm ${categoryColors[index % categoryColors.length].dot}`} /><span className="min-w-0 break-words">{entry.label}</span></span>
          <span className="flex gap-3 tabular-nums"><span className="text-slate-600 dark:text-slate-300">{share(entry.amount)}</span><span className="font-semibold">{money(entry.amount)}</span></span>
        </li>)}
      </ul>
    </>}
  </figure>;
}

async function readAll<T>(db: SupabaseClient, table: string, columns: string, order: string): Promise<T[]> {
  const rows: T[] = [];
  let total: number;
  do {
    let query = db.from(table).select(columns, { count: "exact" }).order(order);
    if (table === "budget_assignments") query = query.order("month");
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

export default function BudgetPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [groups, setGroups] = useState<CategoryGroup[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [month, setMonth] = useState(today().slice(0, 7));
  const [dashboardMonth, setDashboardMonth] = useState(today().slice(0, 7));
  const [accountName, setAccountName] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [newCategoryGroup, setNewCategoryGroup] = useState("");
  const [groupName, setGroupName] = useState("");
  const [createCategoryForm, setCreateCategoryForm] = useState<"category" | "group" | null>(null);
  const createDialogRef = useRef<HTMLDialogElement>(null);
  const createTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [selectedCategory, setSelectedCategory] = useState("");
  const categoryDetailsRef = useRef<HTMLElement>(null);
  const [detailGroup, setDetailGroup] = useState("");
  const [detailDescription, setDetailDescription] = useState("");
  const [detailNotes, setDetailNotes] = useState("");
  const [detailTarget, setDetailTarget] = useState("");
  const [detailPeriod, setDetailPeriod] = useState<TargetPeriod>("monthly");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState(today());
  const [kind, setKind] = useState<"income" | "expense" | "transfer">("expense");
  const [account, setAccount] = useState("");
  const [destination, setDestination] = useState("");
  const [category, setCategory] = useState("");
  const [assignAmount, setAssignAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"dashboard" | "budget" | "transactions" | "accounts">("dashboard");
  const [openTransactionOnArrival, setOpenTransactionOnArrival] = useState(false);
  const transactionDetails = useRef<HTMLDetailsElement>(null);
  const [reconcileAccount, setReconcileAccount] = useState("");
  const [actualBalance, setActualBalance] = useState("");
  const [reconcileCategory, setReconcileCategory] = useState("");
  const [reconcileNotice, setReconcileNotice] = useState("");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [themeError, setThemeError] = useState("");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(themeKey);
      if (saved === "light" || saved === "dark") setTheme(saved);
    } catch {
      setThemeError("Theme preference is unavailable; changes apply only for this visit.");
    }
  }, []);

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
    if (!client || !session) return;
    const { data: allowed, error: accessError } = await client.rpc("is_budget_owner");
    if (accessError || !allowed) {
      setAuthorized(false);
      setError(accessError?.message || "This account is not authorized to use the tracker.");
      return;
    }
    let loadedAccounts: Account[], loadedCategories: Category[], loadedGroups: CategoryGroup[], loadedTransactions: Transaction[], loadedAssignments: Assignment[];
    try {
      [loadedAccounts, loadedCategories, loadedGroups, loadedTransactions, loadedAssignments] = await Promise.all([
        readAll<Account>(client, "budget_accounts", "id,name", "id"),
        readAll<Category>(client, "budget_categories", "id,name,group_id,description,notes,target_amount,target_period", "id"),
        readAll<CategoryGroup>(client, "budget_category_groups", "id,name", "id"),
        readAll<Transaction>(client, "budget_transactions", "id,account_id,destination_account_id,category_id,date,description,amount,kind", "id"),
        readAll<Assignment>(client, "budget_assignments", "category_id,month,amount", "category_id"),
      ]);
    } catch (loadError) {
      setAuthorized(false);
      setError(loadError instanceof Error ? loadError.message : "Could not load the budget.");
      return;
    }
    if (loadedCategories.length === 0) {
      const { error: seedError } = await client.from("budget_categories").upsert(
        DEFAULT_CATEGORIES.map(name => ({ user_id: session.user.id, name })),
        { onConflict: "user_id,name", ignoreDuplicates: true },
      );
      if (seedError) { setError(seedError.message); return; }
      try {
        [loadedCategories, loadedGroups] = await Promise.all([
          readAll<Category>(client, "budget_categories", "id,name,group_id,description,notes,target_amount,target_period", "id"),
          readAll<CategoryGroup>(client, "budget_category_groups", "id,name", "id"),
        ]);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Could not load the budget.");
        return;
      }
    }
    setAccounts(loadedAccounts.sort((a, b) => a.name.localeCompare(b.name)));
    setCategories(loadedCategories.sort((a, b) => a.name.localeCompare(b.name)));
    setGroups(loadedGroups.sort((a, b) => a.name.localeCompare(b.name)));
    setTransactions(loadedTransactions.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)));
    setAssignments(loadedAssignments);
    setAuthorized(true);
  }, [session]);

  useEffect(() => {
    setAuthorized(false);
    setAccounts([]); setCategories([]); setGroups([]); setTransactions([]); setAssignments([]);
    setSelectedCategory(""); setNewCategoryGroup(""); setCreateCategoryForm(null);
    setView("dashboard"); setOpenTransactionOnArrival(false);
    setReconcileAccount(""); setActualBalance(""); setReconcileCategory(""); setReconcileNotice("");
    if (session) void load();
  }, [session, load]);

  useEffect(() => {
    if (selectedCategory && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 1279px)").matches) {
      categoryDetailsRef.current?.scrollIntoView({ block: "start" });
    }
  }, [selectedCategory]);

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
    if (view === "transactions" && openTransactionOnArrival && transactionDetails.current) {
      transactionDetails.current.open = true;
      transactionDetails.current.querySelector("select")?.focus();
      setOpenTransactionOnArrival(false);
    }
  }, [view, openTransactionOnArrival]);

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
    const cents = parseAmount(amount);
    if (!cents || !account || (kind === "expense" && !category) || (kind === "transfer" && (!destination || destination === account))) {
      setError("Enter a positive amount and choose valid accounts and category."); return;
    }
    await perform(() => client!.from("budget_transactions").insert({
      user_id: session.user.id, account_id: account, category_id: kind === "expense" ? category : null,
      destination_account_id: kind === "transfer" ? destination : null, date, kind, description, amount: cents,
    }), () => { setAmount(""); setDescription(""); });
  }
  async function assign(event: FormEvent) {
    event.preventDefault();
    if (!client || !session) return;
    const cents = parseAmount(assignAmount);
    if (cents === null || !selectedCategory) { setError("Select a category and enter a valid amount."); return; }
    await perform(() => client!.from("budget_assignments").upsert({
      user_id: session.user.id, category_id: selectedCategory, month: `${month}-01`, amount: cents,
    }, { onConflict: "user_id,category_id,month" }), () => setAssignAmount((cents / 100).toFixed(2)));
  }
  function assignmentValue(categoryId: string, budgetMonth: string) {
    const assigned = assignments.find(a => a.category_id === categoryId && a.month === `${budgetMonth}-01`);
    return assigned ? (assigned.amount / 100).toFixed(2) : "";
  }
  function changeMonth(next: string) {
    setMonth(next);
    setAssignAmount(assignmentValue(selectedCategory, next));
  }
  function stepMonth(step: number) {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    const [year, value] = month.split("-").map(Number);
    const index = year * 12 + value - 1 + step;
    const nextYear = Math.floor(index / 12);
    if (nextYear < 1 || nextYear > 9999) return;
    changeMonth(`${String(nextYear).padStart(4, "0")}-${String(index % 12 + 1).padStart(2, "0")}`);
  }
  function selectCategory(item: Category) {
    if (selectedCategory === item.id) { setSelectedCategory(""); return; }
    setSelectedCategory(item.id);
    setDetailGroup(item.group_id);
    setDetailDescription(item.description);
    setDetailNotes(item.notes);
    setDetailTarget(item.target_amount === null ? "" : (item.target_amount / 100).toFixed(2));
    setDetailPeriod(item.target_period || "monthly");
    setAssignAmount(assignmentValue(item.id, month));
    setError("");
  }
  async function saveCategory(event: FormEvent) {
    event.preventDefault();
    if (!client || !selectedCategory) return;
    const target = detailTarget.trim() === "" ? null : parseAmount(detailTarget.trim());
    if ((detailTarget.trim() !== "" && target === null) || !groups.some(g => g.id === detailGroup)) {
      setError("Choose a group and enter a valid target amount with up to two decimal places."); return;
    }
    await perform(() => client!.from("budget_categories").update({
      group_id: detailGroup, description: detailDescription, notes: detailNotes,
      target_amount: target, target_period: target === null ? null : detailPeriod,
    }).eq("id", selectedCategory));
  }
  async function reconcile(event: FormEvent) {
    event.preventDefault();
    if (!client || !session) return;
    const target = parseBalance(actualBalance);
    const selectedAccount = accounts.find(a => a.id === reconcileAccount);
    const current = accountBalance(reconcileAccount, transactions);
    const difference = target === null ? null : target - current;
    if (!selectedAccount || difference === null || !Number.isSafeInteger(current) || !Number.isSafeInteger(difference)) {
      setError("Enter a valid balance with up to two decimal places."); return;
    }
    if (difference === 0) { setError("The balances already match; no adjustment is needed."); return; }
    if (difference < 0 && !categories.some(c => c.id === reconcileCategory)) {
      setError("Choose a category for the expense adjustment."); return;
    }
    await perform(async () => {
      const latest = await readAll<Transaction>(client!, "budget_transactions", "id,account_id,destination_account_id,category_id,date,description,amount,kind", "id");
      if (accountBalance(selectedAccount.id, latest) !== current) {
        setTransactions(latest.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)));
        return { error: { message: "The account balance changed. Review the updated difference before saving." } };
      }
      return client!.from("budget_transactions").insert({
        user_id: session.user.id, account_id: selectedAccount.id, category_id: difference < 0 ? reconcileCategory : null,
        destination_account_id: null, date: today(), kind: difference < 0 ? "expense" : "income",
        description: "Balance reconciliation", amount: Math.abs(difference),
      });
    }, () => {
      setReconcileAccount(""); setActualBalance(""); setReconcileCategory("");
      setReconcileNotice(`${selectedAccount.name} reconciled. The adjustment was added to transactions.`);
    });
  }
  const field = (label: string, child: React.ReactNode) => <label className="grid min-w-0 gap-2 text-sm font-medium">{label}{child}</label>;
  const ready = readyToAssign(month, assignments, transactions);
  const selected = categories.find(c => c.id === selectedCategory);
  const dashboard = dashboardSummary(accounts, transactions, dashboardMonth);
  const cashflowMonths = monthlyCashflow(transactions, dashboardMonth);
  const breakdown = categories
    .map(c => ({ ...c, amount: dashboard.expensesByCategory.get(c.id) ?? 0 }))
    .filter(c => c.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  const selectedBalance = reconcileAccount ? accountBalance(reconcileAccount, transactions) : 0;
  const parsedBalance = parseBalance(actualBalance);
  const difference = parsedBalance === null ? null : parsedBalance - selectedBalance;
  const validDifference = difference !== null && Number.isSafeInteger(selectedBalance) && Number.isSafeInteger(difference);

  return <div className={theme === "dark" ? "dark" : ""}><main className="min-h-screen bg-slate-50 text-slate-900 antialiased dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]">
    <Head><title>Budget tracker</title><meta name="robots" content="noindex, nofollow" /></Head>
    <div className="w-full px-4 py-4 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div className="flex items-center gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white"><SectionIcon name="accounts" /></span><div><h1 className="text-lg font-semibold tracking-tight">Budget tracker</h1><p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">Give your money a purpose.</p></div></div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={toggleTheme} className={secondaryButton} aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4">{theme === "light" ? <path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5Z" /> : <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></>}</svg>
            <span>{theme === "light" ? "Dark mode" : "Light mode"}</span>
          </button>
          {session && <button className={secondaryButton} onClick={async () => { const result = await client!.auth.signOut(); if (result.error) setError(result.error.message); }}>Sign out</button>}
        </div>
      </header>
      {themeError && <p role="status" className="mt-5 text-sm text-slate-700 dark:text-slate-300">{themeError}</p>}
      {error && !createCategoryForm && <p role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error}</p>}
      {!client ? <p className="mt-8">Supabase is not configured. Set the project URL and public key before using the tracker.</p>
        : checking ? <p className="mt-8">Loading…</p>
        : !session ? <form onSubmit={signIn} className={`${panel} mx-auto my-12 grid max-w-md gap-5 p-6 sm:my-20 sm:p-8`}>
          <div><h2 className="text-2xl font-semibold tracking-tight">Sign in</h2><p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Your budget, all in one place.</p></div>
          {field("Email", <input className={input} type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />)}
          {field("Password", <input className={input} type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />)}
          <button className={button} disabled={busy}>Sign in</button>
        </form> : !authorized ? <p className="mt-8">Your budget is unavailable. Check your account access or sign out.</p> : <div className="mt-5 grid items-start gap-5 md:grid-cols-[12rem_minmax(0,1fr)] lg:gap-6">
          <aside className={`${panel} min-w-0 p-2 md:sticky md:top-6 md:p-3`}>
          <nav aria-label="Budget tracker sections" className="grid grid-cols-4 gap-1 md:grid-cols-1 md:gap-2">
            {(["dashboard", "budget", "transactions", "accounts"] as const).map(section => <button
              key={section}
              type="button"
              aria-current={view === section ? "page" : undefined}
              onClick={() => setView(section)}
              className={`flex min-h-11 min-w-0 flex-col items-center justify-center gap-2 rounded-lg px-1 py-3 text-xs font-medium capitalize transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400 md:flex-row md:justify-start md:px-3 md:text-sm ${view === section ? "bg-blue-50 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"}`}
            ><SectionIcon name={section} />{section}</button>)}
          </nav>
          {view === "budget" && <div className="mt-6 hidden border-t border-slate-200 px-2 pb-2 pt-5 dark:border-slate-700 md:block">
            <div className="flex items-center justify-between gap-2"><h2 className="text-sm font-bold">Accounts</h2><button type="button" className="text-sm font-semibold text-blue-800 underline dark:text-blue-300" onClick={() => setView("accounts")}>Manage</button></div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">Current balances</p>
            {accounts.length === 0 ? <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">No accounts yet.</p> : <ul className="mt-3 space-y-3">{accounts.map(a => <li key={a.id} className="text-sm"><span className="block break-words font-medium">{a.name}</span><span className="tabular-nums text-slate-600 dark:text-slate-300">{money(accountBalance(a.id, transactions))}</span></li>)}</ul>}
          </div>}
          {view === "budget" && <details className="mx-2 mt-3 border-t border-slate-200 py-3 dark:border-slate-700 md:hidden">
            <summary className="cursor-pointer text-sm font-bold">Account overview</summary>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">Current balances</p>
            {accounts.length === 0 ? <p className="mt-2 text-sm">No accounts yet.</p> : <ul className="mt-2 space-y-2">{accounts.map(a => <li key={a.id} className="flex justify-between gap-4 text-sm"><span className="break-words">{a.name}</span><span className="tabular-nums">{money(accountBalance(a.id, transactions))}</span></li>)}</ul>}
            <button type="button" className="mt-3 text-sm font-semibold text-blue-800 underline dark:text-blue-300" onClick={() => setView("accounts")}>Manage accounts</button>
          </details>}
          </aside>
          <div className="min-w-0">
          {view === "dashboard" && <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div><h2 className="text-2xl font-semibold tracking-tight">Dashboard</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">See where your money stands.</p></div>
              <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
              <div className="min-w-0 flex-1 basis-40 sm:w-44 sm:flex-none sm:basis-auto">{field("Dashboard month", <input className={input} type="month" required value={dashboardMonth} onChange={e => { if (e.target.validity.valid && e.target.value) setDashboardMonth(e.target.value); }} />)}</div>
              <button type="button" className={button} onClick={() => { setOpenTransactionOnArrival(true); setView("transactions"); }}><span aria-hidden="true" className="text-lg leading-none">+</span>Add transaction</button>
              </div>
            </div>
            <dl className={`${panel} grid grid-cols-2 xl:grid-cols-4`}>
              <div className="p-4 sm:p-5">
                <dt className="text-sm font-medium text-slate-600 dark:text-slate-400">Total balance</dt>
                <dd className="mt-2 break-words text-lg font-semibold tracking-tight tabular-nums sm:text-2xl">{money(dashboard.balance)}</dd>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Across all accounts</p>
              </div>
              {([["Monthly income", dashboard.income], ["Monthly expense", dashboard.expenses], ["Cashflow", dashboard.cashflow]] as const).map(([label, value]) => <div key={label} className="p-4 sm:p-5">
                <dt className="text-sm font-medium text-slate-600 dark:text-slate-400">{label}</dt>
                <dd className={`mt-2 break-words text-lg font-semibold tracking-tight tabular-nums sm:text-2xl ${label === "Cashflow" && value < 0 ? "text-red-800 dark:text-red-300" : label === "Monthly income" ? "text-emerald-700 dark:text-emerald-400" : ""}`}>{money(value)}</dd>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{label === "Cashflow" ? "Income minus expenses" : "Selected month"}</p>
              </div>)}
            </dl>
            {accounts.length === 0 && <p className="text-sm">Start by <button type="button" className="font-semibold text-blue-800 underline dark:text-blue-300" onClick={() => setView("accounts")}>adding an account</button>.</p>}
            <div className="grid items-start gap-4 xl:grid-cols-2">
            <div className={`${panel} min-w-0 p-5`}><h3 className="text-lg font-semibold tracking-tight">Cashflow</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Income and expenses by month. Transfers are excluded.</p>
            <CashflowChart months={cashflowMonths} />
            </div>
            <div className={`${panel} min-w-0 p-5 xl:col-start-2 xl:row-span-2 xl:row-start-1`}><h3 className="text-lg font-semibold tracking-tight">Cashflow breakdown</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Expenses by category for the selected month.</p>
              <SpendingChart entries={breakdown.map(c => ({ id: c.id, label: c.name, amount: c.amount }))} />
            </div>
            <div className={`${panel} min-w-0 p-5 xl:col-start-1 xl:row-start-2`}><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-semibold tracking-tight">Recent transactions</h3><button type="button" className={secondaryButton} onClick={() => setView("transactions")}>View all transactions</button></div>
              <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                {transactions.length === 0 ? <p className="py-3 text-sm text-slate-600 dark:text-slate-300">No transactions yet. Add one to get started.</p> : transactions.slice(0, 5).map(t => <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><strong className="break-words text-sm font-semibold">{t.description}</strong><p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">{t.date} · {t.kind} · {accounts.find(a => a.id === t.account_id)?.name}{t.kind === "expense" ? ` · ${categories.find(c => c.id === t.category_id)?.name}` : t.kind === "transfer" ? ` → ${accounts.find(a => a.id === t.destination_account_id)?.name}` : ""}</p></div><span className={`text-sm font-semibold tabular-nums ${t.kind === "income" ? "text-emerald-700 dark:text-emerald-400" : ""}`}>{money(t.amount)}</span></div>)}
              </div>
            </div>
            </div>
          </section>}
          {view === "budget" && <section>
            <div className="flex flex-wrap items-end justify-between gap-5">
              <div><h2 className="text-2xl font-semibold tracking-tight">Your budget</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Plan what your money needs to do this month.</p></div>
              <div className="flex items-end gap-2">
                <button type="button" aria-label="Previous month" disabled={busy} onClick={() => stepMonth(-1)} className={`${secondaryButton} h-11 w-11 shrink-0 text-xl`}>‹</button>
                <div className="w-40">{field("Budget month", <input className={input} type="month" required disabled={busy} value={month} onChange={e => changeMonth(e.target.value)} />)}</div>
                <button type="button" aria-label="Next month" disabled={busy} onClick={() => stepMonth(1)} className={`${secondaryButton} h-11 w-11 shrink-0 text-xl`}>›</button>
              </div>
            </div>
            <div className={`mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-5 py-5 ${ready < 0 ? "border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-900/30" : "border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-900/30"}`}>
              <div><p className="font-semibold">Ready to assign</p><p className={`mt-1 text-sm ${ready < 0 ? "text-red-800 dark:text-red-200" : "text-emerald-800 dark:text-emerald-200"}`}>Income not yet assigned to categories</p></div>
              <p className={`text-2xl font-bold tabular-nums ${ready < 0 ? "text-red-800 dark:text-red-300" : "text-emerald-800 dark:text-emerald-300"}`}>{money(ready)}</p>
              {ready < 0 && <p className="w-full text-sm text-red-800 dark:text-red-300">You have assigned more than your income.</p>}
            </div>
            {accounts.length === 0 && <p className="mt-5 text-sm text-slate-700 dark:text-slate-300">Start by <button type="button" className="font-semibold text-blue-800 dark:text-blue-300 underline" onClick={() => setView("accounts")}>adding an account</button>, then record income to fund your budget.</p>}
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
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Available balances include spending and carry over from previous months.</p>
                <dialog ref={createDialogRef} id="create-category-dialog" aria-modal="true" aria-labelledby="create-dialog-title" onCancel={e => { e.preventDefault(); if (!busy) { setCreateCategoryForm(null); setError(""); } }} className="fixed inset-0 m-auto max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:p-6 [&::backdrop]:bg-slate-900/60">
                  <div className="flex items-start justify-between gap-4">
                    <h4 id="create-dialog-title" className="text-xl font-bold">{createCategoryForm === "group" ? "Add a category group" : "Add a category"}</h4>
                    <button type="button" aria-label="Close dialog" disabled={busy} onClick={() => { setCreateCategoryForm(null); setError(""); }} className={`${secondaryButton} h-11 w-11 shrink-0 text-xl`}>×</button>
                  </div>
                  {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error}</p>}
                  {createCategoryForm === "category" && <form className="mt-5 grid gap-4" onSubmit={e => { e.preventDefault(); if (!categoryName.trim() || !(newCategoryGroup || groups[0]?.id)) return; void perform(() => client.from("budget_categories").insert({ user_id: session.user.id, name: categoryName.trim(), group_id: newCategoryGroup || groups[0].id }), () => { setCategoryName(""); setCreateCategoryForm(null); }); }}>
                    {field("New category name", <input className={input} placeholder="New category name" value={categoryName} onChange={e => setCategoryName(e.target.value)} required maxLength={100} />)}
                    {field("New category group", <select className={input} value={newCategoryGroup || groups[0]?.id || ""} onChange={e => setNewCategoryGroup(e.target.value)} required>{groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select>)}
                    <div className="flex flex-wrap gap-3"><button className={button} disabled={busy || groups.length === 0}>Add category</button><button type="button" disabled={busy} onClick={() => { setCreateCategoryForm(null); setError(""); }} className={secondaryButton}>Cancel</button></div>
                  </form>}
                  {createCategoryForm === "group" && <form className="mt-5 grid gap-4" onSubmit={e => { e.preventDefault(); if (!groupName.trim()) return; void perform(() => client.from("budget_category_groups").insert({ user_id: session.user.id, name: groupName.trim() }), () => { setGroupName(""); setCreateCategoryForm(null); }); }}>
                    {field("Group name", <input className={input} value={groupName} onChange={e => setGroupName(e.target.value)} required maxLength={100} />)}
                    <div className="flex flex-wrap gap-3"><button className={button} disabled={busy}>Add group</button><button type="button" disabled={busy} onClick={() => { setCreateCategoryForm(null); setError(""); }} className={secondaryButton}>Cancel</button></div>
                  </form>}
                </dialog>
                <div className="mt-4 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
                <div className={`${panel} min-w-0 overflow-hidden`}>
                <div className="hidden grid-cols-[minmax(0,1fr)_7rem_7rem] gap-3 border-b border-slate-200 px-4 py-4 text-right text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-400 sm:grid"><span className="text-left">Category</span><span>Assigned</span><span>Available</span></div>
                <div className="divide-y divide-slate-200 dark:divide-slate-700">{groups.map(group => {
                  const groupCategories = categories.filter(c => c.group_id === group.id);
                  const groupAvailable = groupCategories.reduce((sum, c) => sum + categoryAvailable(c.id, month, assignments, transactions), 0);
                  return <details key={group.id} open>
                    <summary className="cursor-pointer bg-slate-50 px-4 py-4 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-600 dark:bg-slate-800/60 dark:focus-visible:outline-blue-400"><span className="inline-flex w-[calc(100%-1.5rem)] items-center justify-between gap-2"><span className="min-w-0 break-words font-semibold">{group.name}</span><span className="shrink-0 text-sm font-semibold tabular-nums">{money(groupAvailable)}</span></span></summary>
                    {groupCategories.length === 0 && <p className="px-3 py-3 text-sm text-slate-600 dark:text-slate-300">No categories in this group yet.</p>}
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">{groupCategories.map(c => {
                      const available = categoryAvailable(c.id, month, assignments, transactions);
                      const assigned = assignments.find(a => a.category_id === c.id && a.month === `${month}-01`)?.amount || 0;
                      return <div key={c.id} className={`grid w-full grid-cols-2 gap-x-3 gap-y-2 px-4 py-4 text-left sm:grid-cols-[minmax(0,1fr)_7rem_7rem] ${selectedCategory === c.id ? "bg-blue-50 dark:bg-blue-900/30" : "hover:bg-slate-50 dark:hover:bg-slate-700"}`}>
                        <span className="col-span-2 min-w-0 sm:col-span-1"><button type="button" disabled={busy} aria-pressed={selectedCategory === c.id} aria-controls="category-details" onClick={() => selectCategory(c)} className="text-left text-blue-800 underline focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-blue-800 disabled:opacity-50 dark:text-blue-300 dark:focus:outline-blue-300"><strong className="break-words">{c.name}</strong></button>{c.target_amount !== null && c.target_amount > 0 && <span className="mt-2 block"><progress className="block h-2 w-full accent-emerald-700 dark:accent-emerald-400" aria-label={`${c.name} target progress`} value={Math.max(0, Math.min(available, c.target_amount))} max={c.target_amount} /><span className="mt-1 block text-xs text-slate-600 dark:text-slate-300">{money(available)} available of {money(c.target_amount)} {c.target_period} target</span></span>}</span>
                        <span className="text-sm tabular-nums sm:text-right"><span className="text-slate-600 dark:text-slate-300 sm:sr-only">Assigned </span>{money(assigned)}</span>
                        <span className={`text-right text-sm tabular-nums ${available < 0 ? "font-bold text-red-800 dark:text-red-300" : "font-semibold"}`}><span className="text-slate-600 dark:text-slate-300 sm:sr-only">Available </span>{money(available)}{available < 0 && <span className="block text-xs">Overspent</span>}</span>
                      </div>;
                    })}</div>
                  </details>;
                })}</div>
                </div>
                <aside ref={categoryDetailsRef} id="category-details" aria-label="Category details" className={`${panel} scroll-mt-4 p-5 xl:sticky xl:top-6`}>
                  {!selected ? <div><h4 className="font-bold">Category details</h4><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Select a category to assign money and view its target and notes.</p></div> : <>
                    <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h4 className="break-words text-xl font-semibold tracking-tight">{selected.name}</h4><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{groups.find(g => g.id === selected.group_id)?.name}</p></div><button type="button" disabled={busy} aria-label="Close category details" onClick={() => setSelectedCategory("")} className={`${secondaryButton} h-11 w-11 shrink-0 text-xl`}>×</button></div>
                    <div className="mt-5 border-y border-slate-200 py-4 dark:border-slate-600"><p className="text-sm text-slate-600 dark:text-slate-300">Available balance</p><p className="mt-1 text-2xl font-bold tabular-nums">{money(categoryAvailable(selected.id, month, assignments, transactions))}</p>
                      {selected.target_amount !== null && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Target: {money(selected.target_amount)} · {selected.target_period}</p>}
                    </div>
                    <form onSubmit={assign} className="mt-5 grid gap-3">
                      {field("Set this month’s assignment (PHP)", <input className={input} inputMode="decimal" value={assignAmount} onChange={e => setAssignAmount(e.target.value)} required placeholder="0.00" />)}
                      <p className="text-xs text-slate-600 dark:text-slate-300">This sets the total assigned for the selected month.</p>
                      <button className={button} disabled={busy}>Set amount</button>
                    </form>
                    <form onSubmit={saveCategory} className="mt-6 grid gap-4 border-t border-slate-200 pt-5 dark:border-slate-600">
                      <h5 className="font-bold">Details &amp; target</h5>
                      {field("Category group", <select className={input} value={detailGroup} onChange={e => setDetailGroup(e.target.value)} required>{groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select>)}
                      {field("Category description", <textarea className={input} rows={2} value={detailDescription} onChange={e => setDetailDescription(e.target.value)} />)}
                      {field("Target budget (PHP)", <input className={input} inputMode="decimal" value={detailTarget} onChange={e => setDetailTarget(e.target.value)} placeholder="No target set" />)}
                      {field("Target frequency", <select className={input} value={detailPeriod} onChange={e => setDetailPeriod(e.target.value as TargetPeriod)} disabled={!detailTarget.trim()}><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="one-time">One-time</option></select>)}
                      <p className="text-xs text-slate-600 dark:text-slate-300">Progress compares available balance with the target. Weekly amounts are not converted to monthly amounts.</p>
                      {field("Category notes", <textarea className={input} rows={3} value={detailNotes} onChange={e => setDetailNotes(e.target.value)} />)}
                      <button className={button} disabled={busy}>Save category details</button>
                    </form>
                  </>}
                </aside>
                </div>
              </div>
          </section>}
          {view === "transactions" && <section>
                <h2 className="text-2xl font-semibold tracking-tight">Transactions</h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Record income, spending, and transfers between accounts.</p>
                {accounts.length === 0 && <p className="mt-4 text-sm text-slate-700 dark:text-slate-300">You’ll need to <button type="button" className="font-semibold text-blue-800 dark:text-blue-300 underline" onClick={() => setView("accounts")}>add an account</button> before recording a transaction.</p>}
                <details ref={transactionDetails} className="mt-6">
                  <summary className={`${button} cursor-pointer`}>New transaction</summary>
                <form onSubmit={addTransaction} className={`${panel} mt-4 grid max-w-3xl gap-5 p-5 sm:grid-cols-2 sm:p-6`}>
                  {field("Type", <select className={input} value={kind} onChange={e => setKind(e.target.value as typeof kind)}><option value="expense">Expense</option><option value="income">Income</option><option value="transfer">Transfer</option></select>)}
                  {field("Account", <select className={input} value={account} onChange={e => setAccount(e.target.value)} required><option value="">Select account</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>)}
                  {kind === "expense" && field("Category", <select className={input} value={category} onChange={e => setCategory(e.target.value)} required><option value="">Select category</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>)}
                  {kind === "transfer" && field("Destination account", <select className={input} value={destination} onChange={e => setDestination(e.target.value)} required><option value="">Select account</option>{accounts.filter(a => a.id !== account).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>)}
                  {field("Amount (PHP)", <input className={input} inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} required />)}
                  {field("Date", <input className={input} type="date" max={today()} value={date} onChange={e => setDate(e.target.value)} required />)}
                  {field("Description", <input className={input} value={description} onChange={e => setDescription(e.target.value)} required maxLength={200} />)}
                  <div className="sm:col-span-2"><button className={button} disabled={busy}>Add transaction</button></div>
                </form>
                </details>
                <div className={`${panel} mt-6 divide-y divide-slate-100 dark:divide-slate-800`}>
                  {transactions.length === 0 ? <p className="p-6 text-sm text-slate-600 dark:text-slate-400">No transactions yet.</p> : transactions.map(t => <div key={t.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-6">
                    <div className="min-w-0 flex-1 basis-52"><strong className="break-words text-sm font-semibold">{t.description}</strong><p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">{t.date} · {t.kind} · {accounts.find(a => a.id === t.account_id)?.name}{t.kind === "expense" ? ` · ${categories.find(c => c.id === t.category_id)?.name}` : t.kind === "transfer" ? ` → ${accounts.find(a => a.id === t.destination_account_id)?.name}` : ""}</p></div>
                    <div className="flex items-center gap-4"><span className={`text-sm font-semibold tabular-nums ${t.kind === "income" ? "text-emerald-700 dark:text-emerald-400" : ""}`}>{money(t.amount)}</span><button type="button" className="min-h-11 rounded-lg px-3 text-xs font-medium text-red-800 underline decoration-red-300 underline-offset-4 hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-900/30" disabled={busy} onClick={() => { if (window.confirm("Delete this transaction?")) void perform(() => client.from("budget_transactions").delete().eq("id", t.id)); }}>Delete<span className="sr-only"> {t.description}</span></button></div>
                  </div>)}
                </div>
              </section>}
            {view === "accounts" && <section><h2 className="text-2xl font-semibold tracking-tight">Accounts</h2><p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">Add income to record an opening balance, or reconcile an account to match its current balance.</p>
              {reconcileNotice && <p role="status" className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200">{reconcileNotice}</p>}
              <div className={`${panel} mt-6 divide-y divide-slate-100 dark:divide-slate-800`}>{accounts.length === 0 ? <p className="p-6 text-sm text-slate-600 dark:text-slate-400">Add your first savings account.</p> : accounts.map(a => <div key={a.id} className="px-5 py-5 sm:px-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"><SectionIcon name="accounts" /></span><strong className="break-words text-sm font-semibold">{a.name}</strong></div>
                  <div className="flex flex-wrap items-center gap-4">
                    <span className={`text-lg font-semibold tracking-tight tabular-nums ${accountBalance(a.id, transactions) < 0 ? "text-red-800 dark:text-red-300" : ""}`}>{money(accountBalance(a.id, transactions))}</span>
                    <button type="button" className={secondaryButton} aria-expanded={reconcileAccount === a.id} aria-controls={`reconcile-${a.id}`} onClick={() => { setReconcileAccount(reconcileAccount === a.id ? "" : a.id); setActualBalance(""); setReconcileCategory(""); setReconcileNotice(""); setError(""); }}>Reconcile<span className="sr-only"> {a.name}</span></button>
                  </div>
                </div>
                {reconcileAccount === a.id && <form id={`reconcile-${a.id}`} onSubmit={reconcile} className="mt-5 grid max-w-xl gap-5 border-t border-slate-200 pt-5 dark:border-slate-700">
                  <div><h3 className="font-bold">Reconcile {a.name}</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Enter your current balance. We’ll add one adjustment dated today; existing transactions stay unchanged.</p></div>
                  {field("Actual balance (PHP)", <input className={input} inputMode="decimal" value={actualBalance} onChange={e => setActualBalance(e.target.value)} placeholder="e.g. 1250.00" required />)}
                  {actualBalance && !validDifference && <p className="text-sm text-red-800 dark:text-red-300">Enter a valid balance with up to two decimal places.</p>}
                  {validDifference && <div aria-live="polite" className="text-sm text-slate-700 dark:text-slate-300">
                    <p>Tracked balance: <strong>{money(selectedBalance)}</strong></p>
                    {difference === 0 ? <p className="mt-1 font-semibold">Balances match. No adjustment needed.</p> : <p className="mt-1">Adjustment: <strong>{difference! > 0 ? "+" : "−"}{money(Math.abs(difference!))}</strong> {difference! > 0 ? "as income, ready to assign." : "as an expense in the selected category."}</p>}
                  </div>}
                  {validDifference && difference! < 0 && field("Adjustment category", <select className={input} value={reconcileCategory} onChange={e => setReconcileCategory(e.target.value)} required><option value="">Select category</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>)}
                  <div className="flex flex-wrap gap-3"><button className={button} disabled={busy || !validDifference || difference === 0 || (difference! < 0 && !reconcileCategory)}>Save adjustment</button><button type="button" className={secondaryButton} onClick={() => { setReconcileAccount(""); setActualBalance(""); setReconcileCategory(""); setError(""); }}>Cancel</button></div>
                </form>}
              </div>)}</div>
              <form className={`${panel} mt-6 grid max-w-md gap-4 p-5 sm:p-6`} onSubmit={e => { e.preventDefault(); if (!accountName.trim()) return; void perform(() => client.from("budget_accounts").insert({ user_id: session.user.id, name: accountName.trim() }), () => setAccountName("")); }}>
                <h3 className="text-lg font-semibold tracking-tight">Add an account</h3>
                {field("Account name", <input className={input} value={accountName} onChange={e => setAccountName(e.target.value)} required maxLength={100} />)}<button className={button} disabled={busy}>Add account</button>
              </form>
            </section>}
          </div>
        </div>}
    </div>
  </main></div>;
}
