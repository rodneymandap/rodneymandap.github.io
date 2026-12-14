import Head from "next/head";
import { createClient, Session, SupabaseClient } from "@supabase/supabase-js";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  Account, Assignment, Category, CategoryGroup, DEFAULT_CATEGORIES, TargetPeriod, Transaction,
  accountBalance, categoryAvailable, parseAmount, parseBalance, readyToAssign,
} from "../lib/budget";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const client: SupabaseClient | null = url && key ? createClient(url, key) : null;
const money = (cents: number) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(cents / 100);
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const input = "min-h-11 w-full border border-slate-400 bg-white px-3 py-2 text-slate-900 focus:outline focus:outline-2 focus:outline-blue-700 dark:border-slate-500 dark:bg-slate-800 dark:text-slate-100 dark:focus:outline-blue-300";
const button = "bg-blue-800 px-4 py-2 font-semibold text-white hover:bg-blue-900 focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-blue-800 disabled:opacity-50 dark:bg-blue-700 dark:hover:bg-blue-600 dark:focus:outline-blue-300";
const themeKey = "budget-tracker-theme";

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
  const [view, setView] = useState<"budget" | "transactions" | "accounts">("budget");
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
  const field = (label: string, child: React.ReactNode) => <label className="grid gap-1 text-sm font-semibold">{label}{child}</label>;
  const ready = readyToAssign(month, assignments, transactions);
  const selected = categories.find(c => c.id === selectedCategory);
  const selectedBalance = reconcileAccount ? accountBalance(reconcileAccount, transactions) : 0;
  const parsedBalance = parseBalance(actualBalance);
  const difference = parsedBalance === null ? null : parsedBalance - selectedBalance;
  const validDifference = difference !== null && Number.isSafeInteger(selectedBalance) && Number.isSafeInteger(difference);

  return <div className={theme === "dark" ? "dark" : ""}><main className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]">
    <Head><title>Budget tracker</title><meta name="robots" content="noindex, nofollow" /></Head>
    <div className="w-full px-4 py-6 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-300 dark:border-slate-600 pb-5">
        <div><h1 className="text-3xl font-bold tracking-tight">Budget tracker</h1><p className="mt-1 text-slate-600 dark:text-slate-300">Give your money a purpose.</p></div>
        <div className="flex items-center gap-5">
          <button type="button" onClick={toggleTheme} className="border border-slate-400 px-3 py-2 text-sm font-semibold hover:bg-slate-100 focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-blue-800 dark:border-slate-500 dark:hover:bg-slate-800 dark:focus:outline-blue-300" aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}>{theme === "light" ? "Dark mode" : "Light mode"}</button>
          {session && <button className="underline" onClick={async () => { const result = await client!.auth.signOut(); if (result.error) setError(result.error.message); }}>Sign out</button>}
        </div>
      </header>
      {themeError && <p role="status" className="mt-5 text-sm text-slate-700 dark:text-slate-300">{themeError}</p>}
      {error && !createCategoryForm && <p role="alert" className="mt-5 border border-red-800 dark:border-red-400 bg-red-50 dark:bg-red-900 p-3 text-red-900 dark:text-red-100">{error}</p>}
      {!client ? <p className="mt-8">Supabase is not configured. Set the project URL and public key before using the tracker.</p>
        : checking ? <p className="mt-8">Loading…</p>
        : !session ? <form onSubmit={signIn} className="mt-10 grid max-w-sm gap-4">
          <h2 className="text-xl font-bold">Sign in</h2>
          {field("Email", <input className={input} type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />)}
          {field("Password", <input className={input} type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />)}
          <button className={button} disabled={busy}>Sign in</button>
        </form> : !authorized ? <p className="mt-8">Your budget is unavailable. Check your account access or sign out.</p> : <div className="md:grid md:grid-cols-[12rem_minmax(0,1fr)] md:gap-6 lg:gap-8">
          <aside className="md:sticky md:top-6 md:self-start">
          <nav aria-label="Budget tracker sections" className="mt-6 flex gap-1 overflow-x-auto border-b border-slate-300 dark:border-slate-600 md:flex-col md:overflow-visible md:border-b-0">
            {(["budget", "transactions", "accounts"] as const).map(section => <button
              key={section}
              type="button"
              aria-current={view === section ? "page" : undefined}
              onClick={() => setView(section)}
              className={`whitespace-nowrap border-b-2 px-4 py-3 text-left text-sm font-semibold capitalize text-blue-900 dark:text-blue-200 focus:outline focus:outline-2 focus:outline-offset-[-2px] focus:outline-blue-800 dark:focus:outline-blue-300 md:border-b-0 md:border-l-2 ${view === section ? "border-blue-800 dark:border-blue-300 bg-blue-50 dark:bg-slate-700" : "border-transparent hover:bg-blue-50 dark:hover:bg-slate-700"}`}
            >{section}</button>)}
          </nav>
          {view === "budget" && <div className="mt-6 hidden border-t border-slate-300 pt-5 dark:border-slate-600 md:block">
            <div className="flex items-center justify-between gap-2"><h2 className="text-sm font-bold">Accounts</h2><button type="button" className="text-sm font-semibold text-blue-800 underline dark:text-blue-300" onClick={() => setView("accounts")}>Manage</button></div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">Current balances</p>
            {accounts.length === 0 ? <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">No accounts yet.</p> : <ul className="mt-3 space-y-3">{accounts.map(a => <li key={a.id} className="text-sm"><span className="block break-words font-medium">{a.name}</span><span className="tabular-nums text-slate-600 dark:text-slate-300">{money(accountBalance(a.id, transactions))}</span></li>)}</ul>}
          </div>}
          {view === "budget" && <details className="mt-4 border-b border-slate-300 pb-4 dark:border-slate-600 md:hidden">
            <summary className="cursor-pointer text-sm font-bold">Account overview</summary>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">Current balances</p>
            {accounts.length === 0 ? <p className="mt-2 text-sm">No accounts yet.</p> : <ul className="mt-2 space-y-2">{accounts.map(a => <li key={a.id} className="flex justify-between gap-4 text-sm"><span className="break-words">{a.name}</span><span className="tabular-nums">{money(accountBalance(a.id, transactions))}</span></li>)}</ul>}
            <button type="button" className="mt-3 text-sm font-semibold text-blue-800 underline dark:text-blue-300" onClick={() => setView("accounts")}>Manage accounts</button>
          </details>}
          </aside>
          <div className="min-w-0">
          {view === "budget" && <section className="mt-8">
            <div className="flex flex-wrap items-end justify-between gap-5">
              <div><h2 className="text-2xl font-bold">Your budget</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Plan what your money needs to do this month.</p></div>
              <div className="flex items-end gap-2">
                <button type="button" aria-label="Previous month" disabled={busy} onClick={() => stepMonth(-1)} className="h-11 w-11 border border-slate-400 text-xl hover:bg-slate-100 focus:outline focus:outline-2 focus:outline-blue-800 disabled:opacity-50 dark:border-slate-500 dark:hover:bg-slate-800 dark:focus:outline-blue-300">‹</button>
                <div className="w-40">{field("Budget month", <input className={input} type="month" required disabled={busy} value={month} onChange={e => changeMonth(e.target.value)} />)}</div>
                <button type="button" aria-label="Next month" disabled={busy} onClick={() => stepMonth(1)} className="h-11 w-11 border border-slate-400 text-xl hover:bg-slate-100 focus:outline focus:outline-2 focus:outline-blue-800 disabled:opacity-50 dark:border-slate-500 dark:hover:bg-slate-800 dark:focus:outline-blue-300">›</button>
              </div>
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border border-emerald-200 bg-emerald-50 px-5 py-4 dark:border-emerald-900 dark:bg-emerald-950">
              <div><p className="font-semibold">Ready to assign</p><p className="text-sm text-slate-600 dark:text-slate-300">Income not yet assigned to categories</p></div>
              <p className={`text-2xl font-bold tabular-nums ${ready < 0 ? "text-red-800 dark:text-red-300" : "text-emerald-800 dark:text-emerald-300"}`}>{money(ready)}</p>
              {ready < 0 && <p className="w-full text-sm text-red-800 dark:text-red-300">You have assigned more than your income.</p>}
            </div>
            {accounts.length === 0 && <p className="mt-5 text-sm text-slate-700 dark:text-slate-300">Start by <button type="button" className="font-semibold text-blue-800 dark:text-blue-300 underline" onClick={() => setView("accounts")}>adding an account</button>, then record income to fund your budget.</p>}
              <div className="mt-8">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="mr-1 text-xl font-bold">Categories</h3>
                  <button type="button" title="Add a category" aria-label="Add a category" aria-haspopup="dialog" aria-controls="create-category-dialog" disabled={busy} onClick={e => { createTriggerRef.current = e.currentTarget; setError(""); setCreateCategoryForm("category"); }} className="inline-flex h-11 w-11 items-center justify-center border border-slate-400 text-blue-800 hover:bg-blue-50 focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-blue-800 disabled:opacity-50 dark:border-slate-500 dark:text-blue-300 dark:hover:bg-slate-800 dark:focus:outline-blue-300">
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5"><path d="M4 5h10M4 10h10M4 15h6M18 12v8M14 16h8" strokeLinecap="round" /></svg>
                  </button>
                  <button type="button" title="Add a category group" aria-label="Add a category group" aria-haspopup="dialog" aria-controls="create-category-dialog" disabled={busy} onClick={e => { createTriggerRef.current = e.currentTarget; setError(""); setCreateCategoryForm("group"); }} className="inline-flex h-11 w-11 items-center justify-center border border-slate-400 text-blue-800 hover:bg-blue-50 focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-blue-800 disabled:opacity-50 dark:border-slate-500 dark:text-blue-300 dark:hover:bg-slate-800 dark:focus:outline-blue-300">
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5"><path d="M3 19V5h6l2 2h10v5M3 19h8M18 14v7M14.5 17.5h7" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </button>
                </div>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Available balances include spending and carry over from previous months.</p>
                <dialog ref={createDialogRef} id="create-category-dialog" aria-modal="true" aria-labelledby="create-dialog-title" onCancel={e => { e.preventDefault(); if (!busy) { setCreateCategoryForm(null); setError(""); } }} className="fixed inset-0 m-auto max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto border border-slate-300 bg-white p-5 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 sm:p-6 [&::backdrop]:bg-slate-900/60">
                  <div className="flex items-start justify-between gap-4">
                    <h4 id="create-dialog-title" className="text-xl font-bold">{createCategoryForm === "group" ? "Add a category group" : "Add a category"}</h4>
                    <button type="button" aria-label="Close dialog" disabled={busy} onClick={() => { setCreateCategoryForm(null); setError(""); }} className="flex h-11 w-11 shrink-0 items-center justify-center text-2xl focus:outline focus:outline-2 focus:outline-blue-800 disabled:opacity-50 dark:focus:outline-blue-300">×</button>
                  </div>
                  {error && <p role="alert" className="mt-4 border border-red-800 bg-red-50 p-3 text-red-900 dark:border-red-400 dark:bg-red-900 dark:text-red-100">{error}</p>}
                  {createCategoryForm === "category" && <form className="mt-5 grid gap-4" onSubmit={e => { e.preventDefault(); if (!categoryName.trim() || !(newCategoryGroup || groups[0]?.id)) return; void perform(() => client.from("budget_categories").insert({ user_id: session.user.id, name: categoryName.trim(), group_id: newCategoryGroup || groups[0].id }), () => { setCategoryName(""); setCreateCategoryForm(null); }); }}>
                    {field("New category name", <input className={input} placeholder="New category name" value={categoryName} onChange={e => setCategoryName(e.target.value)} required maxLength={100} />)}
                    {field("New category group", <select className={input} value={newCategoryGroup || groups[0]?.id || ""} onChange={e => setNewCategoryGroup(e.target.value)} required>{groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select>)}
                    <div className="flex flex-wrap gap-3"><button className={button} disabled={busy || groups.length === 0}>Add category</button><button type="button" disabled={busy} onClick={() => { setCreateCategoryForm(null); setError(""); }} className="px-3 py-2 font-semibold underline disabled:opacity-50">Cancel</button></div>
                  </form>}
                  {createCategoryForm === "group" && <form className="mt-5 grid gap-4" onSubmit={e => { e.preventDefault(); if (!groupName.trim()) return; void perform(() => client.from("budget_category_groups").insert({ user_id: session.user.id, name: groupName.trim() }), () => { setGroupName(""); setCreateCategoryForm(null); }); }}>
                    {field("Group name", <input className={input} value={groupName} onChange={e => setGroupName(e.target.value)} required maxLength={100} />)}
                    <div className="flex flex-wrap gap-3"><button className={button} disabled={busy}>Add group</button><button type="button" disabled={busy} onClick={() => { setCreateCategoryForm(null); setError(""); }} className="px-3 py-2 font-semibold underline disabled:opacity-50">Cancel</button></div>
                  </form>}
                </dialog>
                <div className="mt-4 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
                <div className="min-w-0">
                <div className="hidden grid-cols-[minmax(0,1fr)_7rem_7rem] gap-3 border-b border-slate-300 px-3 pb-2 text-right text-xs font-bold uppercase tracking-wide text-slate-600 dark:border-slate-600 dark:text-slate-300 sm:grid"><span className="text-left">Category</span><span>Assigned</span><span>Available</span></div>
                <div className="border-t border-slate-300 dark:border-slate-600 sm:border-t-0">{groups.map(group => {
                  const groupCategories = categories.filter(c => c.group_id === group.id);
                  const groupAvailable = groupCategories.reduce((sum, c) => sum + categoryAvailable(c.id, month, assignments, transactions), 0);
                  return <details key={group.id} open className="border-b border-slate-300 dark:border-slate-600">
                    <summary className="cursor-pointer bg-slate-100 px-3 py-3 focus:outline focus:outline-2 focus:outline-blue-800 dark:bg-slate-800 dark:focus:outline-blue-300"><span className="inline-flex w-[calc(100%-1.5rem)] items-center justify-between gap-2"><span className="font-bold">{group.name}</span><span className="text-sm font-semibold tabular-nums">{money(groupAvailable)}</span></span></summary>
                    {groupCategories.length === 0 && <p className="px-3 py-3 text-sm text-slate-600 dark:text-slate-300">No categories in this group yet.</p>}
                    <div className="divide-y divide-slate-200 dark:divide-slate-700">{groupCategories.map(c => {
                      const available = categoryAvailable(c.id, month, assignments, transactions);
                      const assigned = assignments.find(a => a.category_id === c.id && a.month === `${month}-01`)?.amount || 0;
                      return <div key={c.id} className={`grid w-full grid-cols-2 gap-x-3 gap-y-1 px-3 py-3 text-left sm:grid-cols-[minmax(0,1fr)_7rem_7rem] ${selectedCategory === c.id ? "bg-blue-100 dark:bg-blue-950" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`}>
                        <span className="col-span-2 min-w-0 sm:col-span-1"><button type="button" disabled={busy} aria-pressed={selectedCategory === c.id} aria-controls="category-details" onClick={() => selectCategory(c)} className="text-left text-blue-800 underline focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-blue-800 disabled:opacity-50 dark:text-blue-300 dark:focus:outline-blue-300"><strong className="break-words">{c.name}</strong></button>{c.target_amount !== null && c.target_amount > 0 && <span className="mt-2 block"><progress className="block h-2 w-full accent-emerald-700 dark:accent-emerald-400" aria-label={`${c.name} target progress`} value={Math.max(0, Math.min(available, c.target_amount))} max={c.target_amount} /><span className="mt-1 block text-xs text-slate-600 dark:text-slate-300">{money(available)} available of {money(c.target_amount)} {c.target_period} target</span></span>}</span>
                        <span className="text-sm tabular-nums sm:text-right"><span className="text-slate-600 dark:text-slate-300 sm:sr-only">Assigned </span>{money(assigned)}</span>
                        <span className={`text-right text-sm tabular-nums ${available < 0 ? "font-bold text-red-800 dark:text-red-300" : "font-semibold"}`}><span className="text-slate-600 dark:text-slate-300 sm:sr-only">Available </span>{money(available)}{available < 0 && <span className="block text-xs">Overspent</span>}</span>
                      </div>;
                    })}</div>
                  </details>;
                })}</div>
                </div>
                <aside ref={categoryDetailsRef} id="category-details" aria-label="Category details" className="scroll-mt-4 border border-slate-300 bg-white p-5 dark:border-slate-600 dark:bg-slate-800">
                  {!selected ? <div><h4 className="font-bold">Category details</h4><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Select a category to assign money and view its target and notes.</p></div> : <>
                    <div className="flex items-start justify-between gap-3"><div><p className="text-sm text-slate-600 dark:text-slate-300">{groups.find(g => g.id === selected.group_id)?.name}</p><h4 className="mt-1 text-xl font-bold break-words">{selected.name}</h4></div><button type="button" disabled={busy} aria-label="Close category details" onClick={() => setSelectedCategory("")} className="px-2 text-xl focus:outline focus:outline-2 focus:outline-blue-800 disabled:opacity-50 dark:focus:outline-blue-300">×</button></div>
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
          {view === "transactions" && <section className="mt-8">
                <h2 className="text-2xl font-bold">Transactions</h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Record income, spending, and transfers between accounts.</p>
                {accounts.length === 0 && <p className="mt-4 text-sm text-slate-700 dark:text-slate-300">You’ll need to <button type="button" className="font-semibold text-blue-800 dark:text-blue-300 underline" onClick={() => setView("accounts")}>add an account</button> before recording a transaction.</p>}
                <details className="mt-6">
                  <summary className="inline-block cursor-pointer bg-blue-800 dark:bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-900 dark:hover:bg-blue-600 focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-blue-800 dark:focus:outline-blue-300">New transaction</summary>
                <form onSubmit={addTransaction} className="mt-4 grid max-w-3xl gap-3 border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 p-5 sm:grid-cols-2">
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
                <div className="mt-6 divide-y divide-slate-200 dark:divide-slate-700 border-y border-slate-300 dark:border-slate-600">{transactions.length === 0 ? <p className="py-4 text-slate-600 dark:text-slate-300">No transactions yet.</p> : transactions.map(t => <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><strong>{t.description}</strong><p className="text-sm text-slate-600 dark:text-slate-300">{t.date} · {t.kind} · {accounts.find(a => a.id === t.account_id)?.name}{t.kind === "expense" ? ` · ${categories.find(c => c.id === t.category_id)?.name}` : t.kind === "transfer" ? ` → ${accounts.find(a => a.id === t.destination_account_id)?.name}` : ""}</p></div><div className="flex items-center gap-4"><span>{money(t.amount)}</span><button type="button" className="text-red-800 dark:text-red-300 underline" disabled={busy} onClick={() => { if (window.confirm("Delete this transaction?")) void perform(() => client.from("budget_transactions").delete().eq("id", t.id)); }}>Delete<span className="sr-only"> {t.description}</span></button></div></div>)}</div>
              </section>}
            {view === "accounts" && <section className="mt-8"><h2 className="text-2xl font-bold">Accounts</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Add income to record an opening balance, or reconcile an account to match its current balance.</p>
              {reconcileNotice && <p role="status" className="mt-5 border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 p-3 text-sm text-slate-800 dark:text-slate-200">{reconcileNotice}</p>}
              <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-700 border-y border-slate-300 dark:border-slate-600">{accounts.length === 0 ? <p className="py-4 text-slate-600 dark:text-slate-300">Add your first savings account.</p> : accounts.map(a => <div key={a.id} className="py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <strong>{a.name}</strong>
                  <div className="flex items-center gap-5">
                    <span className={`tabular-nums ${accountBalance(a.id, transactions) < 0 ? "font-bold text-red-800 dark:text-red-300" : ""}`}>{money(accountBalance(a.id, transactions))}</span>
                    <button type="button" className="font-semibold text-blue-800 dark:text-blue-300 underline focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-blue-800 dark:focus:outline-blue-300" aria-expanded={reconcileAccount === a.id} aria-controls={`reconcile-${a.id}`} onClick={() => { setReconcileAccount(reconcileAccount === a.id ? "" : a.id); setActualBalance(""); setReconcileCategory(""); setReconcileNotice(""); setError(""); }}>Reconcile<span className="sr-only"> {a.name}</span></button>
                  </div>
                </div>
                {reconcileAccount === a.id && <form id={`reconcile-${a.id}`} onSubmit={reconcile} className="mt-4 grid max-w-xl gap-4 bg-white dark:bg-slate-800 p-4 sm:p-5">
                  <div><h3 className="font-bold">Reconcile {a.name}</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Enter your current balance. We’ll add one adjustment dated today; existing transactions stay unchanged.</p></div>
                  {field("Actual balance (PHP)", <input className={input} inputMode="decimal" value={actualBalance} onChange={e => setActualBalance(e.target.value)} placeholder="e.g. 1250.00" required />)}
                  {actualBalance && !validDifference && <p className="text-sm text-red-800 dark:text-red-300">Enter a valid balance with up to two decimal places.</p>}
                  {validDifference && <div aria-live="polite" className="text-sm text-slate-700 dark:text-slate-300">
                    <p>Tracked balance: <strong>{money(selectedBalance)}</strong></p>
                    {difference === 0 ? <p className="mt-1 font-semibold">Balances match. No adjustment needed.</p> : <p className="mt-1">Adjustment: <strong>{difference! > 0 ? "+" : "−"}{money(Math.abs(difference!))}</strong> {difference! > 0 ? "as income, ready to assign." : "as an expense in the selected category."}</p>}
                  </div>}
                  {validDifference && difference! < 0 && field("Adjustment category", <select className={input} value={reconcileCategory} onChange={e => setReconcileCategory(e.target.value)} required><option value="">Select category</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>)}
                  <div className="flex flex-wrap gap-3"><button className={button} disabled={busy || !validDifference || difference === 0 || (difference! < 0 && !reconcileCategory)}>Save adjustment</button><button type="button" className="px-3 py-2 font-semibold text-slate-700 dark:text-slate-300 underline" onClick={() => { setReconcileAccount(""); setActualBalance(""); setReconcileCategory(""); setError(""); }}>Cancel</button></div>
                </form>}
              </div>)}</div>
              <form className="mt-6 grid max-w-md gap-3" onSubmit={e => { e.preventDefault(); if (!accountName.trim()) return; void perform(() => client.from("budget_accounts").insert({ user_id: session.user.id, name: accountName.trim() }), () => setAccountName("")); }}>
                {field("Account name", <input className={input} value={accountName} onChange={e => setAccountName(e.target.value)} required maxLength={100} />)}<button className={button} disabled={busy}>Add account</button>
              </form>
            </section>}
          </div>
        </div>}
    </div>
  </main></div>;
}
