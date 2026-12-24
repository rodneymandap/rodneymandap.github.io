import { useEffect, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Account, accountBalance, isLiability, parseAmount, Transaction } from "../lib/budget";
import { formatCurrency, formatCurrencyInput, parseCurrencyAmount } from "../lib/budget-format";
import { projectDebtPayoff } from "../lib/debt-payoff";
import { LoanSchedule } from "../lib/loan-schedule";

type Props = {
  userId: string;
  accounts: Account[];
  transactions: Transaction[];
  schedules: LoanSchedule[];
  currency: string;
  locale: string;
  startMonth: string;
};
type Terms = Record<string, { rate: string; minimum: string }>;
const input = "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";

export default function DebtPayoffPlanner({ userId, accounts, transactions, schedules, currency, locale, startMonth }: Props) {
  const [terms, setTerms] = useState<Terms>({});
  const [extra, setExtra] = useState("0");
  const [loaded, setLoaded] = useState(false);
  const key = `budget-debt-payoff-${userId}`;
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
      if (saved.terms && typeof saved.terms === "object" && !Array.isArray(saved.terms)) setTerms(saved.terms);
      if (typeof saved.extra === "string") setExtra(saved.extra);
    } catch { /* Storage is optional. */ }
    setLoaded(true);
  }, [key]);
  useEffect(() => {
    if (!loaded) return;
    try { localStorage.setItem(key, JSON.stringify({ terms, extra })); } catch { /* Storage is optional. */ }
  }, [key, loaded, terms, extra]);

  const money = (amount: number) => formatCurrency(amount, currency, locale);
  const liabilities = accounts.filter(account => isLiability(account.type))
    .map(account => ({ account, balance: -accountBalance(account.id, transactions, accounts) }))
    .filter(item => item.balance > 0);
  const mixedCurrency = liabilities.some(({ account }) => (account.currency_code ?? "PHP") !== currency);
  const values = liabilities.map(({ account, balance }) => {
    const saved = schedules.find(schedule => schedule.account_id === account.id);
    const rate = typeof terms[account.id]?.rate === "string" ? terms[account.id].rate : saved ? (saved.annual_rate_bps / 100).toFixed(2) : "";
    const minimum = typeof terms[account.id]?.minimum === "string" ? terms[account.id].minimum : saved?.installments[0] ? formatCurrencyInput(saved.installments[0].payment, account.currency_code ?? "PHP", locale) : "";
    return { account, balance, rate, minimum };
  });
  const extraAmount = parseCurrencyAmount(extra, currency, locale);
  const debts = values.map(value => ({
    id: value.account.id, balance: value.balance, annualRateBps: parseAmount(value.rate), minimum: parseCurrencyAmount(value.minimum, currency, locale),
  }));
  let snowball: ReturnType<typeof projectDebtPayoff> | null = null;
  let avalanche: ReturnType<typeof projectDebtPayoff> | null = null;
  let calculationError = "";
  if (loaded && debts.length > 0 && !mixedCurrency && extraAmount !== null && debts.every(debt => debt.annualRateBps !== null && debt.minimum !== null)) {
    try {
      const validDebts = debts.map(debt => ({ ...debt, annualRateBps: debt.annualRateBps!, minimum: debt.minimum! }));
      snowball = projectDebtPayoff(validDebts, extraAmount, startMonth, "snowball");
      avalanche = projectDebtPayoff(validDebts, extraAmount, startMonth, "avalanche");
    } catch (error) { calculationError = error instanceof Error ? error.message : "Could not calculate the projection."; }
  }
  const update = (id: string, rate: string, minimum: string) => setTerms(previous => ({ ...previous, [id]: { rate, minimum } }));
  const sliderMax = Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, liabilities.reduce((sum, item) => sum + item.balance, 0)));
  const timeline = snowball && avalanche ? Array.from({ length: Math.max(snowball.timeline.length, avalanche.timeline.length) }, (_, index) => ({
    month: (snowball!.timeline[index] ?? avalanche!.timeline[index]).month,
    snowball: snowball!.timeline[index]?.balance ?? 0,
    avalanche: avalanche!.timeline[index]?.balance ?? 0,
  })) : [];
  const monthLabel = (month: string) => new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

  return <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-800" aria-labelledby="debt-payoff-title">
    <h3 id="debt-payoff-title" className="text-lg font-semibold">Debt payoff planner</h3>
    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Debt-free date (avalanche): <strong>{avalanche?.debtFreeMonth ? monthLabel(avalanche.debtFreeMonth) : "Unavailable"}</strong></p>
    {liabilities.length === 0 ? <p className="mt-3 text-sm">No outstanding credit card or loan balances.</p> : <>
      <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">Enter each liability’s APR and monthly minimum. Saved loan estimates provide starting values. Planner inputs are saved only in this browser; they do not change your accounts or loan schedules.</p>
      {mixedCurrency && <p role="status" className="mt-3 text-sm text-amber-800 dark:text-amber-300">Payoff projections require all outstanding liabilities to use the default currency ({currency}); mixed currencies are not converted.</p>}
      <div className="mt-4 grid gap-3">{values.map(({ account, balance, rate, minimum }) => <div key={account.id} className="grid gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700 sm:grid-cols-3">
        <div><p className="font-semibold">{account.name}</p><p className="text-sm">{formatCurrency(balance, account.currency_code ?? "PHP", locale)} owed</p></div>
        <label className="grid gap-1 text-sm">APR (%) for {account.name}<input className={input} inputMode="decimal" value={rate} onChange={event => update(account.id, event.target.value, minimum)} /></label>
        <label className="grid gap-1 text-sm">Monthly minimum for {account.name} ({account.currency_code ?? "PHP"})<input className={input} inputMode="decimal" value={minimum} onChange={event => update(account.id, rate, event.target.value)} /></label>
      </div>)}</div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">Extra monthly payment ({currency})<input className={input} inputMode="decimal" value={extra} onChange={event => setExtra(event.target.value)} /></label>
        <label className="grid gap-1 text-sm">Adjust extra payment: {extraAmount === null ? "Invalid amount" : money(extraAmount)}<input type="range" min="0" max={sliderMax} step="1" value={Math.min(extraAmount ?? 0, sliderMax)} onChange={event => setExtra(formatCurrencyInput(Number(event.target.value), currency, locale))} /></label>
      </div>
      {calculationError && <p role="alert" className="mt-3 text-sm text-red-800 dark:text-red-300">{calculationError}</p>}
      {!mixedCurrency && !snowball && !calculationError && <p className="mt-3 text-sm">Enter a valid APR, positive minimum for every debt, and a valid extra payment to see a projection.</p>}
      {snowball && avalanche && <>
        <p className="mt-4 text-sm text-slate-600 dark:text-slate-300">Estimates start next month, assume fixed rates and payments, and exclude fees and new borrowing. Minimums roll over when debts are paid. Projections are limited to 600 months.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">{([["Snowball", snowball], ["Avalanche", avalanche]] as const).map(([label, projection]) => <div key={label} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><h4 className="font-semibold">{label}</h4><p>Debt-free: {projection.debtFreeMonth ? monthLabel(projection.debtFreeMonth) : "Not paid off within 600 months"}</p><p>Total interest{projection.debtFreeMonth ? "" : " over projection"}: {money(projection.totalInterest)}</p></div>)}</div>
        <h4 className="mt-5 font-semibold">Payoff timeline</h4>
        <div role="img" aria-label="Payoff timeline chart comparing remaining balances for snowball and avalanche" className="mt-3 h-64 min-w-0">
          <ResponsiveContainer width="100%" height="100%"><LineChart data={timeline}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="month" minTickGap={30} /><YAxis tickFormatter={value => money(Number(value))} width={90} /><Tooltip formatter={value => money(Number(value))} /><Line type="monotone" dataKey="snowball" name="Snowball" stroke="#1d4ed8" dot={false} /><Line type="monotone" dataKey="avalanche" name="Avalanche" stroke="#047857" dot={false} /></LineChart></ResponsiveContainer>
        </div>
        <p className="text-sm">Blue: Snowball · Green: Avalanche</p>
        <details className="mt-3 text-sm"><summary className="cursor-pointer font-semibold">View timeline data</summary><div className="max-h-64 overflow-auto"><table className="mt-2 w-full text-left"><caption className="sr-only">Monthly remaining debt balances</caption><thead><tr><th>Month</th><th>Snowball</th><th>Avalanche</th></tr></thead><tbody>{timeline.map(row => <tr key={row.month}><td>{monthLabel(row.month)}</td><td>{money(row.snowball)}</td><td>{money(row.avalanche)}</td></tr>)}</tbody></table></div></details>
      </>}
    </>}
  </section>;
}
