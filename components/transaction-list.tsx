import { useEffect, useState } from "react";
import { Account, Category, Transaction } from "../lib/budget";
import { currentWeekRange, formatCurrency, formatDate } from "../lib/budget-format";

type Filters = { q: string; from: string; to: string; account: string; category: string; type: string };
const emptyFilters: Filters = { q: "", from: "", to: "", account: "", category: "", type: "" };
const filterKeys = Object.keys(emptyFilters) as (keyof Filters)[];
const input = "min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-blue-600 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";
function readFilters(): Filters {
  const params = new URLSearchParams(window.location.search);
  return Object.fromEntries(filterKeys.map(key => [key, params.get(key) || ""])) as Filters;
}

export default function TransactionList({ transactions, accounts, categories, busy, locale, defaultCurrency, firstDayOfWeek, onCategoryChange, onEdit }: {
  transactions: Transaction[];
  accounts: Account[];
  categories: Category[];
  busy: boolean;
  locale: string;
  defaultCurrency: string;
  firstDayOfWeek: 0 | 1;
  onCategoryChange: (transaction: Transaction, categoryId: string) => void;
  onEdit: (transaction: Transaction, trigger: HTMLButtonElement) => void;
}) {
  const [filters, setFilters] = useState<Filters>(emptyFilters);

  useEffect(() => {
    const sync = () => setFilters(readFilters());
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  function updateFilters(next: Filters) {
    setFilters(next);
    const url = new URL(window.location.href);
    filterKeys.forEach(key => next[key] ? url.searchParams.set(key, next[key]) : url.searchParams.delete(key));
    window.history.replaceState(window.history.state, "", url);
  }

  const query = filters.q.trim().toLocaleLowerCase();
  const money = (transaction: Transaction) => formatCurrency(
    transaction.amount, accounts.find(account => account.id === transaction.account_id)?.currency_code ?? defaultCurrency, locale,
  );
  const matches = transactions.filter(t =>
    (!query || [t.payee || "", t.description, (t.amount / 100).toFixed(2), String(t.amount / 100), money(t)].some(value => value.toLocaleLowerCase().includes(query)))
    && (!filters.from || t.date >= filters.from)
    && (!filters.to || t.date <= filters.to)
    && (!filters.account || t.account_id === filters.account || t.destination_account_id === filters.account)
    && (!filters.category || (filters.category === "uncategorized" ? !t.category_id : t.category_id === filters.category))
    && (!filters.type || t.kind === filters.type));
  const field = (label: string, child: React.ReactNode) => <label className="grid min-w-0 gap-2 text-sm font-medium">{label}{child}</label>;
  const change = (key: keyof Filters, value: string) => updateFilters({ ...filters, [key]: value });
  const activeFilters = filterKeys.filter(key => key !== "q" && filters[key]).length;

  return <section className="space-y-4">
    <div><h2 className="text-2xl font-semibold tracking-tight">Transactions</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Search and filter all transactions.</p></div>
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
      {field("Search transactions", <input className={input} type="search" placeholder="Payee, description, or amount" value={filters.q} onChange={e => change("q", e.target.value)} />)}
      <details>
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-blue-300">More filters{activeFilters > 0 ? ` (${activeFilters} active)` : ""}</summary>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {field("From date", <input className={input} type="date" value={filters.from} onChange={e => change("from", e.target.value)} />)}
      {field("To date", <input className={input} type="date" value={filters.to} onChange={e => change("to", e.target.value)} />)}
      <div className="flex items-end"><button type="button" className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700" onClick={() => updateFilters({ ...filters, ...currentWeekRange(new Date(), firstDayOfWeek) })}>This week</button></div>
      {field("Filter account", <select className={input} value={filters.account} onChange={e => change("account", e.target.value)}><option value="">All accounts</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>)}
      {field("Filter category", <select className={input} value={filters.category} onChange={e => change("category", e.target.value)}><option value="">All categories</option><option value="uncategorized">Uncategorized</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>)}
      {field("Filter type", <select className={input} value={filters.type} onChange={e => change("type", e.target.value)}><option value="">All types</option><option value="income">Income</option><option value="expense">Expense</option><option value="transfer">Transfer</option><option value="adjustment">Adjustment</option></select>)}
      </div>
      </details>
      {filterKeys.some(key => filters[key]) && <button type="button" className="min-h-11 text-sm font-semibold text-blue-800 underline focus-visible:outline focus-visible:outline-2 dark:text-blue-300" onClick={() => updateFilters(emptyFilters)}>Clear filters</button>}
    </div>
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
      <p className="text-sm text-slate-600 dark:text-slate-300" aria-live="polite">{matches.length} {matches.length === 1 ? "transaction" : "transactions"}</p>
      {matches.length === 0 ? <div className="py-4 text-sm"><p>No transactions match your filters.</p></div> :
        <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-700">{matches.map(t => {
          const title = t.description.trim() || (t.kind === "adjustment" ? "Balance adjustment" : t.kind[0].toUpperCase() + t.kind.slice(1));
          const protectedEntry = Boolean(t.protected_reason) || t.kind === "adjustment";
          const canEdit = !protectedEntry;
          const editable = !protectedEntry && (t.kind === "expense" || (t.kind === "transfer" && t.budget_effect === "loan_repayment"));
          return <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0"><strong className="break-words text-sm">{title}</strong><p className="mt-1 break-words text-xs text-slate-600 dark:text-slate-400">{formatDate(t.date, locale)} · {t.kind} · {accounts.find(a => a.id === t.account_id)?.name}{t.kind === "transfer" ? ` → ${accounts.find(a => a.id === t.destination_account_id)?.name}` : ""}{t.payee ? ` · ${t.payee}` : ""}</p>
              {editable ? <select aria-label={`Category for ${title} on ${t.date}`} className="mt-2 min-h-11 max-w-full rounded-full border border-blue-200 bg-blue-50 px-3 text-sm text-blue-900 focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-blue-600 disabled:opacity-50 dark:border-blue-700 dark:bg-blue-900 dark:text-blue-100" value={t.category_id || ""} disabled={busy} onChange={e => onCategoryChange(t, e.target.value)}>{!t.category_id && <option value="">Uncategorized</option>}{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                : protectedEntry ? <p className="mt-2 text-xs text-amber-800 dark:text-amber-300">Protected from edits. Reconcile to correct the balance, or delete it from account details if removing it.</p>
                  : <span className="mt-2 inline-block rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700 dark:bg-slate-700 dark:text-slate-200">Uncategorized</span>}
            </div><div className="flex items-center gap-2"><span className="text-sm font-semibold tabular-nums">{money(t)}</span>
              {canEdit && <button type="button" aria-label={`Edit ${title}`} aria-haspopup="dialog" aria-controls="add-transaction-dialog" className="min-h-11 rounded-lg px-3 text-sm font-semibold text-blue-800 underline hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50 dark:text-blue-300 dark:hover:bg-blue-900/30" disabled={busy} onClick={event => onEdit(t, event.currentTarget)}>Edit</button>}
            </div>
          </li>;
        })}</ul>}
    </div>
  </section>;
}
