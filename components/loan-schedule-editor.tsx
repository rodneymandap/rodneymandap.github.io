import { FormEvent, useState } from "react";
import { parseAmount } from "../lib/budget";
import { calculateLoanSchedule, generateLoanSchedule, LoanSchedule } from "../lib/loan-schedule";
import { formatCurrency, formatCurrencyInput, parseCurrencyAmount } from "../lib/budget-format";

type Props = {
  accountId: string;
  balance: number;
  saved?: LoanSchedule;
  busy: boolean;
  currency: string;
  locale: string;
  onSave: (schedule: LoanSchedule) => void;
};

const input = "min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline focus:outline-2 focus:outline-blue-600 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";
const button = "min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-50 dark:border-slate-600";
const pesos = (amount: number) => (amount / 100).toFixed(2);

export default function LoanScheduleEditor({ accountId, balance, saved, busy, currency, locale, onSave }: Props) {
  const money = (amount: number) => formatCurrency(amount, currency, locale);
  const amountValue = (amount: number) => formatCurrencyInput(amount, currency, locale);
  const [rate, setRate] = useState(saved ? pesos(saved.annual_rate_bps) : "");
  const [term, setTerm] = useState(saved ? String(saved.term_months) : "");
  const [firstDate, setFirstDate] = useState(saved?.first_due_date ?? "");
  const [draft, setDraft] = useState<LoanSchedule | null>(saved ?? null);
  const [payments, setPayments] = useState(() => saved?.installments.map(item => amountValue(item.payment)) ?? []);
  const [error, setError] = useState("");

  function generate(event: FormEvent) {
    event.preventDefault();
    const annualRateBps = parseAmount(rate);
    const months = Number(term);
    if (draft && !window.confirm("Replace the current schedule and any edits?")) return;
    try {
      if (annualRateBps === null || !/^\d+$/.test(term)) throw new Error("Enter a valid annual rate and term.");
      const rows = generateLoanSchedule(-balance, annualRateBps, months, firstDate);
      setDraft({ account_id: accountId, principal: -balance, annual_rate_bps: annualRateBps, term_months: months, first_due_date: firstDate, installments: rows.map(({ due_date, payment }) => ({ due_date, payment })) });
      setPayments(rows.map(row => amountValue(row.payment)));
      setError("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not generate the schedule."); }
  }

  function save() {
    if (!draft) return;
    try {
      const installments = draft.installments.map((item, index) => {
        const payment = parseCurrencyAmount(payments[index], currency, locale);
        if (payment === null) throw new Error("Enter a valid amount for each installment.");
        return { ...item, payment };
      });
      calculateLoanSchedule(draft.principal, draft.annual_rate_bps, installments);
      onSave({ ...draft, installments });
      setError("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save the schedule."); }
  }

  let rows: ReturnType<typeof calculateLoanSchedule> | null = null;
  if (draft) {
    const amounts = payments.map(value => parseCurrencyAmount(value, currency, locale));
    if (amounts.every(amount => amount !== null)) {
      try {
        rows = calculateLoanSchedule(draft.principal, draft.annual_rate_bps, draft.installments.map((item, index) => ({ ...item, payment: amounts[index]! })));
      } catch {
        rows = null;
      }
    }
  }

  return <section className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-700" aria-labelledby="loan-schedule-heading">
    <h4 id="loan-schedule-heading" className="font-semibold">Loan repayment estimate</h4>
    <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Monthly estimates use a fixed annual rate and exclude fees and rate changes. Edited dates do not change the monthly interest calculation. Record actual interest as an expense and payments as transfers; this schedule does not post transactions or send reminders.</p>
    <form onSubmit={generate} className="mt-4 grid gap-3 sm:grid-cols-3">
      <label className="grid gap-1 text-sm font-medium">Annual rate (%)<input className={input} inputMode="decimal" value={rate} onChange={event => setRate(event.target.value)} required disabled={busy} /></label>
      <label className="grid gap-1 text-sm font-medium">Term (months)<input className={input} inputMode="numeric" value={term} onChange={event => setTerm(event.target.value)} required disabled={busy} /></label>
      <label className="grid gap-1 text-sm font-medium">First due date<input className={input} type="date" value={firstDate} onChange={event => setFirstDate(event.target.value)} required disabled={busy} /></label>
      <div className="sm:col-span-3"><button className={button} disabled={busy || balance >= 0}>{draft ? "Regenerate estimate" : "Generate estimate"}</button></div>
    </form>
    {balance >= 0 && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">An amount owed is needed to generate an estimate.</p>}
    {error && <p role="alert" className="mt-3 text-sm text-red-800 dark:text-red-300">{error}</p>}
    {draft && <>
      <p className="mt-4 text-sm text-slate-600 dark:text-slate-300">Estimate based on {money(draft.principal)} owed at {pesos(draft.annual_rate_bps)}% annually. Editing terms above requires regeneration.</p>
      {draft.principal !== -balance && <p className="mt-2 text-sm text-amber-800 dark:text-amber-300">The tracked balance has changed since this estimate was generated. Regenerate to use the current balance.</p>}
      <div className="mt-3 max-h-96 overflow-auto">
        <table className="w-full min-w-[36rem] text-left text-sm">
          <caption className="sr-only">Estimated installments; dates and payments can be edited</caption>
          <thead><tr><th scope="col">#</th><th scope="col">Due date</th><th scope="col">Payment</th><th scope="col">Interest</th><th scope="col">Principal</th><th scope="col">Remaining</th></tr></thead>
          <tbody>{draft.installments.map((item, index) => <tr key={index} className="border-t border-slate-200 dark:border-slate-700">
            <th scope="row" className="pr-2">{index + 1}</th>
            <td className="py-2 pr-2"><input aria-label={`Due date ${index + 1}`} className={input} type="date" value={item.due_date} disabled={busy} onChange={event => setDraft({ ...draft, installments: draft.installments.map((entry, i) => i === index ? { ...entry, due_date: event.target.value } : entry) })} /></td>
            <td className="py-2 pr-2"><input aria-label={`Payment ${index + 1} (${currency})`} className={input} inputMode="decimal" value={payments[index]} disabled={busy} onChange={event => setPayments(payments.map((value, i) => i === index ? event.target.value : value))} /></td>
            <td className="pr-2 tabular-nums">{rows ? money(rows[index].interest) : "—"}</td><td className="pr-2 tabular-nums">{rows ? money(rows[index].principal) : "—"}</td><td className="tabular-nums">{rows ? money(rows[index].remaining) : "—"}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {!rows && <p className="mt-2 text-sm text-red-800 dark:text-red-300">Check dates and amounts: payments must cover interest and cannot exceed the remaining balance.</p>}
      {rows && rows[rows.length - 1].remaining > 0 && <p className="mt-2 text-sm text-amber-800 dark:text-amber-300">The edited schedule leaves {money(rows[rows.length - 1].remaining)} unpaid.</p>}
      <button type="button" className={`${button} mt-3`} disabled={busy || !rows} onClick={save}>Save estimate</button>
    </>}
  </section>;
}
