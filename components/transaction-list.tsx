import { useEffect, useState } from "react";
import { Account, Category, Transaction } from "../lib/budget";
import { convertCurrencyAmount, currentWeekRange, formatCurrency, formatCurrencyInput, formatDate } from "../lib/budget-format";
import BudgetActionIcon from "./budget-action-icon";

type Filters = { q: string; from: string; to: string; account: string; category: string; type: string };
const emptyFilters: Filters = { q: "", from: "", to: "", account: "", category: "", type: "" };
const filterKeys = Object.keys(emptyFilters) as (keyof Filters)[];
const input = "budget-field w-full";
function readFilters(): Filters {
  const params = new URLSearchParams(window.location.search);
  return Object.fromEntries(filterKeys.map(key => [key, params.get(key) || ""])) as Filters;
}

export default function TransactionList({ transactions, accounts, categories, busy, locale, defaultCurrency, firstDayOfWeek, onCategoryChange, onEdit, redesign = false, accountId, onAdd, onDelete }: {
  transactions: Transaction[];
  accounts: Account[];
  categories: Category[];
  busy: boolean;
  locale: string;
  defaultCurrency: string;
  firstDayOfWeek: 0 | 1;
  onCategoryChange: (transaction: Transaction, categoryId: string) => void;
  onEdit: (transaction: Transaction, trigger: HTMLButtonElement) => void;
  redesign?: boolean;
  accountId?: string;
  onAdd: (trigger: HTMLButtonElement) => void;
  onDelete: (transaction: Transaction) => void;
}) {
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [dateOrder, setDateOrder] = useState<"newest" | "oldest">("newest");

  useEffect(() => {
    const sync = () => setFilters(readFilters());
    sync();
    window.addEventListener("popstate", sync);
    window.addEventListener("budget-register-navigation", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("budget-register-navigation", sync);
    };
  }, []);

  function updateFilters(next: Filters) {
    setFilters(next);
    const url = new URL(window.location.href);
    filterKeys.forEach(key => next[key] ? url.searchParams.set(key, next[key]) : url.searchParams.delete(key));
    window.history.replaceState(window.history.state, "", url);
  }

  const query = filters.q.trim().toLocaleLowerCase();
  const ledgerAmount = (transaction: Transaction, registerAccountId = accountId) => {
    const source = accounts.find(account => account.id === transaction.account_id);
    const destination = accounts.find(account => account.id === transaction.destination_account_id);
    const incomingTransfer = transaction.kind === "transfer" && registerAccountId === transaction.destination_account_id;
    const incoming = transaction.kind === "income" || (transaction.kind === "adjustment" && transaction.adjustment_direction === "increase") || incomingTransfer;
    const currency = incomingTransfer ? destination?.currency_code ?? defaultCurrency : source?.currency_code ?? defaultCurrency;
    const amount = incomingTransfer && source && destination
      ? transaction.destination_amount ?? convertCurrencyAmount(transaction.amount, source.currency_code ?? defaultCurrency, currency, (source.exchange_rate ?? 1) / (destination.exchange_rate ?? 1))
      : transaction.amount;
    return { amount, currency, incoming };
  };
  const money = (transaction: Transaction) => {
    const { amount, currency } = ledgerAmount(transaction);
    return formatCurrency(amount, currency, locale);
  };
  const matchesQuery = (transaction: Transaction, registerAccountId?: string) => {
    const { amount, currency } = ledgerAmount(transaction, registerAccountId);
    const values = [transaction.payee || "", transaction.description, formatCurrency(amount, currency, locale)];
    if (redesign) values.push(formatCurrencyInput(amount, currency, locale),
      accounts.find(account => account.id === transaction.account_id)?.name ?? "",
      accounts.find(account => account.id === transaction.destination_account_id)?.name ?? "");
    else values.push((transaction.amount / 100).toFixed(2), String(transaction.amount / 100));
    return values.some(value => value.toLocaleLowerCase().includes(query));
  };
  const matches = transactions.filter(t =>
    (!query || redesign || matchesQuery(t))
    && (!accountId || t.account_id === accountId || t.destination_account_id === accountId)
    && (!filters.from || t.date >= filters.from)
    && (!filters.to || t.date <= filters.to)
    && (Boolean(accountId) || !filters.account || t.account_id === filters.account || t.destination_account_id === filters.account)
    && (redesign || !filters.category || (filters.category === "uncategorized" ? !t.category_id : t.category_id === filters.category))
    && (!filters.type || t.kind === filters.type));
  const field = (label: string, child: React.ReactNode) => <label className="grid min-w-0 gap-2 text-sm font-medium">{label}{child}</label>;
  const change = (key: keyof Filters, value: string) => updateFilters({ ...filters, [key]: value });
  const activeFilters = filterKeys.filter(key => key !== "q" && !(accountId && key === "account") && filters[key]).length;
  const registerEntries = matches.flatMap(transaction => {
    if (!accountId && transaction.kind === "transfer" && transaction.destination_account_id) {
      return [transaction.account_id, transaction.destination_account_id]
        .filter(id => !filters.account || id === filters.account)
        .map(id => ({ transaction, accountId: id }));
    }
    return [{ transaction, accountId: accountId || transaction.account_id }];
  }).filter(entry => {
    const categoryId = entry.transaction.kind === "transfer" && entry.accountId === entry.transaction.destination_account_id
      ? null : entry.transaction.category_id;
    return (!query || matchesQuery(entry.transaction, entry.accountId))
      && (!filters.category || (filters.category === "uncategorized" ? !categoryId : categoryId === filters.category));
  }).sort((a, b) => dateOrder === "newest"
    ? b.transaction.date.localeCompare(a.transaction.date)
    : a.transaction.date.localeCompare(b.transaction.date));
  const hasVisibleFilters = filterKeys.some(key => !(accountId && key === "account") && filters[key]);

  if (redesign) return <section aria-label="Transaction register" className="space-y-4">
    <div className="flex flex-wrap items-end gap-3">
      <button type="button" className="min-h-11 rounded-md border border-[#777bcb] bg-[#5357a3] px-4 text-sm font-semibold text-white hover:bg-[#666ab6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#aaaaff] disabled:opacity-50" disabled={busy} aria-haspopup="dialog" aria-controls="add-transaction-dialog" onClick={event => onAdd(event.currentTarget)}>Add transaction</button>
      <label className="grid min-w-[12rem] flex-1 gap-1 text-xs font-medium text-[#d4d5e8] sm:max-w-xs">Search transactions<input className={input} type="search" placeholder="Payee, description, or amount" value={filters.q} onChange={event => change("q", event.target.value)} /></label>
      <label className="grid min-w-[9rem] gap-1 text-xs font-medium text-[#d4d5e8]">Sort by date<select className={input} value={dateOrder} onChange={event => setDateOrder(event.target.value === "oldest" ? "oldest" : "newest")}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></label>
    </div>
    <details className="rounded-md border border-[#343550] bg-[#17182e] px-4">
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-[#d4d5fa] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#aaaaff]">Filters{activeFilters > 0 ? ` (${activeFilters} active)` : ""}</summary>
      <div className="grid gap-3 pb-4 sm:grid-cols-2 lg:grid-cols-3">
        {field("From date", <input className={input} type="date" value={filters.from} onChange={event => change("from", event.target.value)} />)}
        {field("To date", <input className={input} type="date" value={filters.to} onChange={event => change("to", event.target.value)} />)}
        <div className="flex items-end"><button type="button" className="min-h-11 rounded-md border border-[#555675] px-3 text-sm font-semibold hover:bg-[#292a45]" onClick={() => updateFilters({ ...filters, ...currentWeekRange(new Date(), firstDayOfWeek) })}>This week</button></div>
        {!accountId && field("Filter account", <select className={input} value={filters.account} onChange={event => change("account", event.target.value)}><option value="">All accounts</option>{accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}</select>)}
        {field("Filter category", <select className={input} value={filters.category} onChange={event => change("category", event.target.value)}><option value="">All categories</option><option value="uncategorized">Uncategorized</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select>)}
        {field("Filter type", <select className={input} value={filters.type} onChange={event => change("type", event.target.value)}><option value="">All types</option><option value="income">Income</option><option value="expense">Expense</option><option value="transfer">Transfer</option><option value="adjustment">Adjustment</option></select>)}
      </div>
    </details>
    <div className="overflow-hidden rounded-md border border-[#343550] bg-[#15162b] xl:overflow-x-auto">
      <div className="flex flex-wrap items-center justify-between gap-x-3 px-4 py-2">
        <p className="py-1 text-sm text-[#c4c5d6]" aria-live="polite">{registerEntries.length} {registerEntries.length === 1 ? "entry" : "entries"}{hasVisibleFilters ? " matching" : ""}</p>
        {hasVisibleFilters && <button type="button" className="min-h-10 rounded px-2 text-sm font-semibold text-[#c4c6ff] underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#aaaaff]" onClick={() => updateFilters(emptyFilters)}>Clear filters</button>}
      </div>
      {registerEntries.length === 0 ? <p className="border-t border-[#343550] px-4 py-6 text-sm text-[#d4d5e8]">{transactions.length === 0 ? "No transactions yet. Add one to start your register." : "No transactions match your filters."}</p> :
        <table role="table" className="block w-full border-collapse text-left text-sm xl:table xl:min-w-[52rem]">
          <thead role="rowgroup" className="sr-only border-y border-[#343550] bg-[#20213a] text-xs uppercase tracking-wide text-[#c4c5d6] xl:not-sr-only"><tr role="row">
            {!accountId && <th scope="col" className="px-4 py-3">Account</th>}
            <th scope="col" className="px-4 py-3">Date</th><th scope="col" className="px-4 py-3">Payee</th><th scope="col" className="px-4 py-3">Category</th><th scope="col" className="px-4 py-3">Memo</th><th scope="col" className="px-4 py-3 text-right">Outflow</th><th scope="col" className="px-4 py-3 text-right">Inflow</th><th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>
          </tr></thead>
          <tbody role="rowgroup" className="block xl:table-row-group">{registerEntries.map(({ transaction, accountId: entryAccountId }) => {
            const source = accounts.find(account => account.id === transaction.account_id);
            const destination = accounts.find(account => account.id === transaction.destination_account_id);
            const incomingTransfer = transaction.kind === "transfer" && entryAccountId === transaction.destination_account_id;
            const { incoming, currency, amount } = ledgerAmount(transaction, entryAccountId);
            const title = transaction.description.trim() || (transaction.kind === "adjustment" ? "Balance adjustment" : transaction.kind[0].toUpperCase() + transaction.kind.slice(1));
            const protectedEntry = Boolean(transaction.protected_reason) || transaction.kind === "adjustment";
            const editableCategory = !protectedEntry && !incomingTransfer && (transaction.kind === "expense" || (transaction.kind === "transfer" && transaction.budget_effect === "loan_repayment"));
            const categoryName = incomingTransfer ? "—" : categories.find(category => category.id === transaction.category_id)?.name ?? (editableCategory ? "Uncategorized" : "—");
            const payee = transaction.kind === "transfer"
              ? incomingTransfer ? `Transfer from ${source?.name ?? "unknown account"}` : `Transfer to ${destination?.name ?? "unknown account"}`
              : transaction.payee || (transaction.kind === "adjustment" ? "Balance adjustment" : "—");
            return <tr role="row" key={`${transaction.id}:${entryAccountId}`} className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-t border-[#303149] px-4 py-3 hover:bg-[#1d1e37] xl:table-row xl:border-b xl:border-t-0 xl:p-0">
              {!accountId && <td role="cell" className="order-1 block min-w-0 break-words text-xs text-[#c4c5d6] xl:table-cell xl:px-4 xl:py-3 xl:text-sm"><span className="sr-only">Account: </span>{accounts.find(account => account.id === entryAccountId)?.name ?? "Unknown account"}</td>}
              <td role="cell" className={`order-2 block whitespace-nowrap text-xs text-[#c4c5d6] xl:table-cell xl:px-4 xl:py-3 xl:text-sm ${accountId ? "col-span-2" : "text-right xl:text-left"}`}><span className="sr-only">Date: </span>{formatDate(transaction.date, locale)}</td>
              <td role="cell" className="order-3 block min-w-0 break-words pt-2 font-semibold text-[#f2f1fa] xl:table-cell xl:max-w-[14rem] xl:px-4 xl:py-3 xl:font-normal"><span className="sr-only">Payee: </span>{payee}</td>
              <td role="cell" className="order-5 col-span-2 block min-w-0 break-words pt-1 text-xs text-[#c4c5d6] md:pt-3 md:text-sm xl:table-cell xl:px-4 xl:py-3"><span className="sr-only md:not-sr-only md:mb-1 md:block xl:sr-only">Category: </span>{editableCategory ? <><span className="md:hidden">{categoryName}</span><select aria-label={`Category for ${title} on ${transaction.date}`} className="budget-field hidden w-full md:block xl:max-w-48" value={transaction.category_id || ""} disabled={busy} onChange={event => onCategoryChange(transaction, event.target.value)}>{!transaction.category_id && <option value="">Uncategorized</option>}{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></> : categoryName}</td>
              <td role="cell" className="order-6 col-span-2 block min-w-0 break-words pt-1 text-xs text-[#c4c5d6] md:pt-2 md:text-sm xl:table-cell xl:max-w-[16rem] xl:px-4 xl:py-3"><span className="mr-1 text-xs xl:sr-only">Memo:</span>{title}{protectedEntry && <span className="mt-1 block text-xs text-[#f5c27b]">Protected balance entry</span>}</td>
              <td role="cell" className={`${incoming ? "sr-only xl:not-sr-only xl:table-cell" : "block xl:table-cell"} order-4 whitespace-nowrap pt-2 text-right font-semibold tabular-nums text-[#ffabb3] xl:px-4 xl:py-3 xl:font-normal`}><span className="sr-only">Outflow: </span>{!incoming ? <><span aria-hidden="true" className="xl:hidden">−</span>{formatCurrency(amount, currency, locale)}</> : "—"}</td>
              <td role="cell" className={`${incoming ? "block xl:table-cell" : "sr-only xl:not-sr-only xl:table-cell"} order-4 whitespace-nowrap pt-2 text-right font-semibold tabular-nums text-[#a2e8bf] xl:px-4 xl:py-3 xl:font-normal`}><span className="sr-only">Inflow: </span>{incoming ? <><span aria-hidden="true" className="xl:hidden">+</span>{formatCurrency(amount, currency, locale)}</> : "—"}</td>
              <td role="cell" className="absolute inset-0 md:static md:order-7 md:col-span-2 md:block md:space-x-1 md:whitespace-nowrap md:pt-1 xl:table-cell xl:px-4 xl:py-3">
                {!protectedEntry && <button type="button" aria-label={`Open ${title} transaction${!accountId && transaction.kind === "transfer" ? ` (${incomingTransfer ? destination?.name : source?.name})` : ""}`} title="Edit transaction" aria-haspopup="dialog" aria-controls="add-transaction-dialog" className="absolute inset-0 h-full w-full rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#aaaaff] disabled:cursor-not-allowed md:hidden" disabled={busy} onClick={event => onEdit(transaction, event.currentTarget)} />}
                {!protectedEntry && <button type="button" aria-label={`Edit ${title}${!accountId && transaction.kind === "transfer" ? ` (${incomingTransfer ? destination?.name : source?.name})` : ""}`} title="Edit transaction" aria-haspopup="dialog" aria-controls="add-transaction-dialog" className="hidden h-11 w-11 place-items-center rounded bg-[#24253e] text-[#c4c6ff] hover:bg-[#343651] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#aaaaff] disabled:opacity-50 md:inline-grid" disabled={busy} onClick={event => onEdit(transaction, event.currentTarget)}><BudgetActionIcon action="edit" /></button>}
                <button type="button" aria-label={`Delete ${title}${!accountId && transaction.kind === "transfer" ? ` (${incomingTransfer ? destination?.name : source?.name})` : ""}`} title="Delete transaction" className="hidden h-11 w-11 place-items-center rounded bg-[#30202f] text-[#ffabb3] hover:bg-[#472838] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ffabb3] disabled:opacity-50 md:inline-grid" disabled={busy} onClick={() => onDelete(transaction)}><BudgetActionIcon action="delete" /></button>
              </td>
            </tr>;
          })}</tbody>
        </table>}
    </div>
  </section>;

  return <section className="space-y-4">
    <div><h2 className="text-2xl font-semibold tracking-tight">Transactions</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Search and filter all transactions.</p></div>
    <div className="budget-panel space-y-3 rounded-md border border-[#283a60] bg-[#111a2e] p-4">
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
    <div className="budget-panel rounded-md border border-[#283a60] bg-[#111a2e] p-4">
      <p className="text-sm text-slate-600 dark:text-slate-300" aria-live="polite">{matches.length} {matches.length === 1 ? "transaction" : "transactions"}</p>
      {matches.length === 0 ? <div className="py-4 text-sm"><p>No transactions match your filters.</p></div> :
        <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-700">{matches.map(t => {
          const title = t.description.trim() || (t.kind === "adjustment" ? "Balance adjustment" : t.kind[0].toUpperCase() + t.kind.slice(1));
          const protectedEntry = Boolean(t.protected_reason) || t.kind === "adjustment";
          const canEdit = !protectedEntry;
          const editable = !protectedEntry && (t.kind === "expense" || (t.kind === "transfer" && t.budget_effect === "loan_repayment"));
          return <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0"><strong className="break-words text-sm">{title}</strong><p className="mt-1 break-words text-xs text-slate-600 dark:text-slate-400">{formatDate(t.date, locale)} · {t.kind} · {accounts.find(a => a.id === t.account_id)?.name}{t.kind === "transfer" ? ` → ${accounts.find(a => a.id === t.destination_account_id)?.name}` : ""}{t.payee ? ` · ${t.payee}` : ""}</p>
              {editable ? <select aria-label={`Category for ${title} on ${t.date}`} className="budget-field mt-2 max-w-full" value={t.category_id || ""} disabled={busy} onChange={e => onCategoryChange(t, e.target.value)}>{!t.category_id && <option value="">Uncategorized</option>}{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                : protectedEntry ? <p className="mt-2 text-xs text-amber-800 dark:text-amber-300">Protected from edits. Reconcile to correct the balance, or delete it from account details if removing it.</p>
                  : <span className="mt-2 inline-block rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700 dark:bg-slate-700 dark:text-slate-200">Uncategorized</span>}
            </div><div className="flex items-center gap-2"><span className="text-sm font-semibold tabular-nums">{money(t)}</span>
              {canEdit && <button type="button" aria-label={`Edit ${title}`} title="Edit transaction" aria-haspopup="dialog" aria-controls="add-transaction-dialog" className="inline-grid h-11 w-11 place-items-center rounded-lg bg-blue-50 text-blue-800 hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50 dark:bg-blue-900/30 dark:text-blue-300 dark:hover:bg-blue-900/50" disabled={busy} onClick={event => onEdit(t, event.currentTarget)}><BudgetActionIcon action="edit" /></button>}
            </div>
          </li>;
        })}</ul>}
    </div>
  </section>;
}
