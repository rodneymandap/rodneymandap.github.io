import Head from "next/head";
import { createClient, Session, SupabaseClient } from "@supabase/supabase-js";
import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  Account, Assignment, Category, DEFAULT_CATEGORIES, Transaction,
  accountBalance, categoryAvailable, parseAmount, readyToAssign,
} from "../lib/budget";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const client: SupabaseClient | null = url && key ? createClient(url, key) : null;
const money = (cents: number) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(cents / 100);
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const input = "w-full border border-slate-400 bg-white px-3 py-2 text-slate-900 focus:outline focus:outline-2 focus:outline-blue-700";
const button = "bg-blue-800 px-4 py-2 font-semibold text-white hover:bg-blue-900 focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-blue-800 disabled:opacity-50";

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
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [month, setMonth] = useState(today().slice(0, 7));
  const [accountName, setAccountName] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState(today());
  const [kind, setKind] = useState<"income" | "expense" | "transfer">("expense");
  const [account, setAccount] = useState("");
  const [destination, setDestination] = useState("");
  const [category, setCategory] = useState("");
  const [assignCategory, setAssignCategory] = useState("");
  const [assignAmount, setAssignAmount] = useState("");
  const [busy, setBusy] = useState(false);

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
    let loadedAccounts: Account[], loadedCategories: Category[], loadedTransactions: Transaction[], loadedAssignments: Assignment[];
    try {
      [loadedAccounts, loadedCategories, loadedTransactions, loadedAssignments] = await Promise.all([
        readAll<Account>(client, "budget_accounts", "id,name", "id"),
        readAll<Category>(client, "budget_categories", "id,name", "id"),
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
      const result = await client.from("budget_categories").select("id,name").order("name");
      if (result.error) { setError(result.error.message); return; }
      loadedCategories = result.data as Category[];
    }
    setAccounts(loadedAccounts.sort((a, b) => a.name.localeCompare(b.name)));
    setCategories(loadedCategories.sort((a, b) => a.name.localeCompare(b.name)));
    setTransactions(loadedTransactions.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)));
    setAssignments(loadedAssignments);
    setAuthorized(true);
  }, [session]);

  useEffect(() => {
    setAuthorized(false);
    setAccounts([]); setCategories([]); setTransactions([]); setAssignments([]);
    if (session) void load();
  }, [session, load]);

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
    if (cents === null || !assignCategory) { setError("Choose a category and enter a valid amount."); return; }
    await perform(() => client!.from("budget_assignments").upsert({
      user_id: session.user.id, category_id: assignCategory, month: `${month}-01`, amount: cents,
    }, { onConflict: "user_id,category_id,month" }), () => setAssignAmount(""));
  }
  const field = (label: string, child: React.ReactNode) => <label className="grid gap-1 text-sm font-semibold">{label}{child}</label>;
  const ready = readyToAssign(month, assignments, transactions);

  return <main className="min-h-screen bg-slate-50 text-slate-900">
    <Head><title>Budget tracker</title><meta name="robots" content="noindex, nofollow" /></Head>
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-300 pb-5">
        <div><h1 className="text-3xl font-bold tracking-tight">Budget tracker</h1><p className="mt-1 text-slate-600">Give your money a purpose.</p></div>
        {session && <button className="underline" onClick={async () => { const result = await client!.auth.signOut(); if (result.error) setError(result.error.message); }}>Sign out</button>}
      </header>
      {error && <p role="alert" className="mt-5 border border-red-800 bg-red-50 p-3 text-red-900">{error}</p>}
      {!client ? <p className="mt-8">Supabase is not configured. Set the project URL and public key before using the tracker.</p>
        : checking ? <p className="mt-8">Loading…</p>
        : !session ? <form onSubmit={signIn} className="mt-10 grid max-w-sm gap-4">
          <h2 className="text-xl font-bold">Sign in</h2>
          {field("Email", <input className={input} type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />)}
          {field("Password", <input className={input} type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />)}
          <button className={button} disabled={busy}>Sign in</button>
        </form> : !authorized ? <p className="mt-8">Your budget is unavailable. Check your account access or sign out.</p> : <>
          <section className="mt-8 grid gap-6 sm:grid-cols-2 sm:items-end">
            {field("Budget month", <input className={input} type="month" required value={month} onChange={e => setMonth(e.target.value)} />)}
            <div><p className="text-sm font-semibold text-slate-600">Ready to assign</p><p className={`text-3xl font-bold ${ready < 0 ? "text-red-800" : ""}`}>{money(ready)}</p>{ready < 0 && <p className="text-red-800">You have assigned more than your income.</p>}</div>
          </section>
          <div className="mt-10 grid gap-12 lg:grid-cols-[2fr_1fr]">
            <div className="space-y-12">
              <section><h2 className="text-2xl font-bold">Categories</h2><p className="mt-1 text-sm text-slate-600">Balances include allocations and spending through this month. Unused money and overspending carry forward.</p>
                <div className="mt-4 divide-y divide-slate-200 border-y border-slate-300">{categories.map(c => {
                  const available = categoryAvailable(c.id, month, assignments, transactions);
                  const assigned = assignments.find(a => a.category_id === c.id && a.month === `${month}-01`)?.amount || 0;
                  return <div key={c.id} className="flex items-center justify-between gap-4 py-3"><div><strong>{c.name}</strong><p className="text-sm text-slate-600">{money(assigned)} assigned this month</p></div><div className={`text-right ${available < 0 ? "font-bold text-red-800" : ""}`}>{money(available)}{available < 0 && <p className="text-sm">Overspent</p>}</div></div>;
                })}</div>
                <form onSubmit={assign} className="mt-5 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                  {field("Category", <select className={input} value={assignCategory} onChange={e => setAssignCategory(e.target.value)} required><option value="">Select category</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>)}
                  {field("Set this month’s assignment (PHP)", <input className={input} inputMode="decimal" value={assignAmount} onChange={e => setAssignAmount(e.target.value)} required />)}
                  <button className={button} disabled={busy}>Set amount</button>
                </form>
                <form className="mt-5 flex gap-2" onSubmit={e => { e.preventDefault(); if (!categoryName.trim()) return; void perform(() => client.from("budget_categories").insert({ user_id: session.user.id, name: categoryName.trim() }), () => setCategoryName("")); }}>
                  <label className="sr-only" htmlFor="category-name">New category name</label><input id="category-name" className={input} placeholder="New category name" value={categoryName} onChange={e => setCategoryName(e.target.value)} required maxLength={100} /><button className={button} disabled={busy}>Add category</button>
                </form>
              </section>
              <section><h2 className="text-2xl font-bold">Transactions</h2>
                <form onSubmit={addTransaction} className="mt-4 grid gap-3 sm:grid-cols-2">
                  {field("Type", <select className={input} value={kind} onChange={e => setKind(e.target.value as typeof kind)}><option value="expense">Expense</option><option value="income">Income</option><option value="transfer">Transfer</option></select>)}
                  {field("Account", <select className={input} value={account} onChange={e => setAccount(e.target.value)} required><option value="">Select account</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>)}
                  {kind === "expense" && field("Category", <select className={input} value={category} onChange={e => setCategory(e.target.value)} required><option value="">Select category</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>)}
                  {kind === "transfer" && field("Destination account", <select className={input} value={destination} onChange={e => setDestination(e.target.value)} required><option value="">Select account</option>{accounts.filter(a => a.id !== account).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>)}
                  {field("Amount (PHP)", <input className={input} inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} required />)}
                  {field("Date", <input className={input} type="date" max={today()} value={date} onChange={e => setDate(e.target.value)} required />)}
                  {field("Description", <input className={input} value={description} onChange={e => setDescription(e.target.value)} required maxLength={200} />)}
                  <div className="sm:col-span-2"><button className={button} disabled={busy}>Add transaction</button></div>
                </form>
                <div className="mt-6 divide-y divide-slate-200 border-y border-slate-300">{transactions.length === 0 ? <p className="py-4 text-slate-600">No transactions yet.</p> : transactions.map(t => <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><strong>{t.description}</strong><p className="text-sm text-slate-600">{t.date} · {t.kind} · {accounts.find(a => a.id === t.account_id)?.name}{t.kind === "expense" ? ` · ${categories.find(c => c.id === t.category_id)?.name}` : t.kind === "transfer" ? ` → ${accounts.find(a => a.id === t.destination_account_id)?.name}` : ""}</p></div><div className="flex items-center gap-4"><span>{money(t.amount)}</span><button type="button" className="text-red-800 underline" disabled={busy} onClick={() => { if (window.confirm("Delete this transaction?")) void perform(() => client.from("budget_transactions").delete().eq("id", t.id)); }}>Delete<span className="sr-only"> {t.description}</span></button></div></div>)}</div>
              </section>
            </div>
            <aside><h2 className="text-2xl font-bold">Accounts</h2><p className="mt-1 text-sm text-slate-600">Add income to record an opening balance.</p>
              <div className="mt-4 divide-y divide-slate-200 border-y border-slate-300">{accounts.length === 0 ? <p className="py-4 text-slate-600">Add your first savings account.</p> : accounts.map(a => <div className="flex justify-between gap-3 py-3" key={a.id}><strong>{a.name}</strong><span className={accountBalance(a.id, transactions) < 0 ? "font-bold text-red-800" : ""}>{money(accountBalance(a.id, transactions))}</span></div>)}</div>
              <form className="mt-4 grid gap-3" onSubmit={e => { e.preventDefault(); if (!accountName.trim()) return; void perform(() => client.from("budget_accounts").insert({ user_id: session.user.id, name: accountName.trim() }), () => setAccountName("")); }}>
                {field("Account name", <input className={input} value={accountName} onChange={e => setAccountName(e.target.value)} required maxLength={100} />)}<button className={button} disabled={busy}>Add account</button>
              </form>
            </aside>
          </div>
        </>}
    </div>
  </main>;
}
