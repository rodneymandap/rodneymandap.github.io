import { FormEvent, useState } from "react";
import { Account } from "../lib/budget";
import { formatCurrency, formatCurrencyInput, formatDate, parseCurrencyAmount } from "../lib/budget-format";
import { RecurringOccurrence, RecurringSeries, UpcomingOccurrence, upcomingBillsTotal, upcomingOccurrences } from "../lib/recurring";

const input = "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";
const button = "min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50 dark:border-slate-600";

export default function UpcomingBills({ series, occurrences, accounts, today, locale, currency, busy, onResolve, onUpdate, onDelete }: {
  series: RecurringSeries[];
  occurrences: RecurringOccurrence[];
  accounts: Account[];
  today: string;
  locale: string;
  currency: string;
  busy: boolean;
  onResolve: (item: UpcomingOccurrence, action: "confirm" | "skip" | "edit", amount?: number, description?: string) => Promise<boolean>;
  onUpdate: (rule: RecurringSeries, changes: Partial<RecurringSeries>) => Promise<boolean>;
  onDelete: (rule: RecurringSeries) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState<{ item: UpcomingOccurrence; scope: "occurrence" | "series" } | null>(null);
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [payee, setPayee] = useState("");
  const [endDate, setEndDate] = useState("");
  const [error, setError] = useState("");
  const items = upcomingOccurrences(series, occurrences, today);
  const total = upcomingBillsTotal(items.filter(item => item.date >= today), accounts, currency);
  const accountCurrency = (rule: RecurringSeries) => accounts.find(account => account.id === rule.account_id)?.currency_code ?? currency;

  function edit(item: UpcomingOccurrence, scope: "occurrence" | "series") {
    setEditing({ item, scope });
    setAmount(formatCurrencyInput(scope === "series" ? item.series.amount : item.amount, accountCurrency(item.series), locale));
    setDescription(scope === "series" ? item.series.description : item.description);
    setPayee(item.series.payee);
    setEndDate(item.series.end_date ?? "");
    setError("");
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const cents = parseCurrencyAmount(amount, accountCurrency(editing.item.series), locale);
    if (!cents || (editing.scope === "series" && (!payee.trim() || (endDate && endDate < editing.item.series.start_date)))) {
      setError("Enter a positive amount, a payee, and a valid end date."); return;
    }
    const saved = editing.scope === "occurrence"
      ? await onResolve(editing.item, "edit", cents, description.trim())
      : await onUpdate(editing.item.series, { amount: cents, description: description.trim(), payee: payee.trim(), end_date: endDate || null });
    if (saved) setEditing(null);
  }

  return <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-800" aria-labelledby="upcoming-title">
    <h3 id="upcoming-title" className="text-lg font-semibold">Upcoming bills and recurring income</h3>
    <p className="mt-1 text-sm">Upcoming 30-day bills total: <strong>{formatCurrency(total, currency, locale)}</strong></p>
    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Confirm an occurrence to add it to your transactions. The earliest overdue item is shown until resolved.</p>
    {items.length === 0 ? <p className="mt-3 text-sm">No upcoming recurring items.</p> : <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-700">{items.map(item => {
      const title = item.description || item.series.payee;
      const soon = item.date <= new Date(new Date(`${today}T00:00:00Z`).getTime() + 7 * 86400000).toISOString().slice(0, 10);
      return <li key={`${item.series.id}:${item.scheduledDate}`} className="py-3">
        <p className="text-sm"><strong>{title}</strong> · {formatDate(item.date, locale)} · {formatCurrency(item.amount, accountCurrency(item.series), locale)} · {item.series.kind}
          {soon && <span className="ml-2 font-semibold text-amber-700 dark:text-amber-300">{item.date < today ? "Overdue" : "Due soon"}</span>}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={button} disabled={busy || item.date > today} onClick={() => void onResolve(item, "confirm")}>Confirm {title}</button>
          <button type="button" className={button} disabled={busy} onClick={() => void onResolve(item, "skip")}>Skip {title}</button>
          <button type="button" className={button} disabled={busy} onClick={() => edit(item, "occurrence")}>Edit occurrence</button>
        </div>
      </li>;
    })}</ul>}
    {editing && <form onSubmit={save} className="mt-4 grid max-w-md gap-3 border-t border-slate-200 pt-4 dark:border-slate-700">
      <h4 className="font-semibold">Edit {editing.scope === "series" ? "series" : "occurrence"}</h4>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <label className="grid gap-1 text-sm">Amount<input className={input} value={amount} onChange={event => setAmount(event.target.value)} required /></label>
      <label className="grid gap-1 text-sm">Description<input className={input} value={description} onChange={event => setDescription(event.target.value)} maxLength={200} /></label>
      {editing.scope === "series" && <>
        <label className="grid gap-1 text-sm">Payee<input className={input} value={payee} onChange={event => setPayee(event.target.value)} maxLength={200} required /></label>
        <label className="grid gap-1 text-sm">End date (optional)<input className={input} type="date" value={endDate} onChange={event => setEndDate(event.target.value)} /></label>
      </>}
      <div className="flex gap-2"><button className={button} disabled={busy}>Save changes</button><button type="button" className={button} disabled={busy} onClick={() => setEditing(null)}>Cancel</button></div>
    </form>}
    {series.length > 0 && <div className="mt-4 border-t border-slate-200 pt-4 dark:border-slate-700">
      <h4 className="font-semibold">Recurring series</h4>
      <ul className="mt-2 divide-y divide-slate-200 dark:divide-slate-700">{series.map(rule => {
        const title = rule.description || rule.payee;
        const item: UpcomingOccurrence = { series: rule, scheduledDate: rule.start_date, date: rule.start_date, amount: rule.amount, description: rule.description };
        return <li key={rule.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span className="text-sm">{title} · {rule.frequency}{rule.end_date ? ` · Ends ${formatDate(rule.end_date, locale)}` : ""}{!rule.active && " · Stopped"}</span>
          <span className="flex flex-wrap gap-2">{!!rule.active && <><button type="button" className={button} disabled={busy} onClick={() => edit(item, "series")}>Edit series {title}</button>
            <button type="button" className={button} disabled={busy} onClick={() => { if (window.confirm(`Stop the ${title} series?`)) void onUpdate(rule, { active: 0 }); }}>Stop series {title}</button></>}
            <button type="button" className={button} disabled={busy} onClick={() => { if (window.confirm(`Delete the ${title} series? Existing transactions will remain.`)) void onDelete(rule); }}>Delete series {title}</button></span>
        </li>;
      })}</ul>
    </div>}
  </section>;
}
