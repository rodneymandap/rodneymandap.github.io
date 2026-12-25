import { useMemo, useState } from "react";
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { Account, AccountType, ACCOUNT_TYPES, BudgetReportData, Category, Transaction, budgetReportData } from "../lib/budget";

const button = "inline-flex min-h-11 items-center justify-center rounded-md border border-[#5e87d8] bg-[#4f73ba] px-3 py-2 text-sm font-semibold text-white hover:bg-[#6488d1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#75a7ff]";
const input = "budget-field w-full";
const panel = "budget-panel min-w-0 rounded-md border border-[#283a60] bg-[#111a2e] p-5";
const chartColors = ["#1d4ed8", "#047857", "#b45309", "#7e22ce", "#be123c", "#0e7490", "#c2410c", "#4f46e5", "#15803d", "#a21caf"]
  .map((color, index) => `var(--budget-report-color-${index}, ${color})`);
const chartAxis = { axisLine: false, tickLine: false, tick: { fill: "#64748b", fontSize: 12 } };
const chartGrid = { stroke: "#cbd5e1", strokeOpacity: 0.65 };
const tooltipStyle = {
  borderRadius: 12,
  border: "1px solid #cbd5e1",
  boxShadow: "0 10px 24px rgba(15, 23, 42, 0.12)",
  fontSize: 12,
};
const accountTypeLabel = (type: AccountType) => ACCOUNT_TYPES.find(item => item.value === type)?.label ?? "Other";
const monthLabel = (month: string, locale: string) => new Intl.DateTimeFormat(locale, {
  month: "short", year: "numeric", timeZone: "UTC",
}).format(new Date(`${month}-01T00:00:00Z`));
const dateLabel = (date: string, locale: string) => new Intl.DateTimeFormat(locale, {
  dateStyle: "medium", timeZone: "UTC",
}).format(new Date(`${date}T00:00:00Z`));
const monthEnd = (month: string) => {
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0);
  return date.toISOString().slice(0, 10);
};
const offsetMonth = (month: string, offset: number) => {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
};
const emptyMessage = "No report data for this date range.";

function ChartTable({ data, caption, headers, locale, cells }: {
  data: BudgetReportData["categoryTrend"];
  caption: string;
  headers: string[];
  locale: string;
  cells: (row: BudgetReportData["categoryTrend"][number]) => (string | number)[];
}) {
  return <details className="mt-4 text-sm"><summary className="min-h-11 cursor-pointer py-3 font-semibold text-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-blue-300">View data table</summary><div className="overflow-x-auto"><table className="w-full text-left"><caption className="text-left font-semibold">{caption}</caption><thead><tr>{headers.map(header => <th className="p-2" key={header} scope="col">{header}</th>)}</tr></thead>
    <tbody>{data.map(row => <tr key={row.month}><th scope="row">{monthLabel(row.month, locale)}</th>{cells(row).map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}</tbody>
  </table></div></details>;
}

export default function BudgetReports({ accounts, categories, transactions, currency, locale, money, compactMoney, redesign = false }: {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  currency: string;
  locale: string;
  money: (amount: number) => string;
  compactMoney: (amount: number) => string;
  redesign?: boolean;
}) {
  const currentMonth = new Date().toISOString().slice(0, 7);
  const [range, setRange] = useState<"3" | "6" | "12" | "ytd" | "custom">("12");
  const [endMonth, setEndMonth] = useState(currentMonth);
  const [customStart, setCustomStart] = useState(`${offsetMonth(currentMonth, -11)}-01`);
  const [customEnd, setCustomEnd] = useState(monthEnd(currentMonth));
  const startDate = range === "custom" ? customStart
    : range === "ytd" ? `${endMonth.slice(0, 4)}-01-01`
      : `${offsetMonth(endMonth, 1 - Number(range))}-01`;
  const endDate = range === "custom" ? customEnd : monthEnd(endMonth);
  const validRange = /^\d{4}-\d{2}-\d{2}$/.test(startDate) && /^\d{4}-\d{2}-\d{2}$/.test(endDate) && startDate <= endDate;
  const report = useMemo(() => validRange
    ? budgetReportData(accounts, categories, transactions, startDate, endDate, currency)
    : null, [accounts, categories, transactions, startDate, endDate, currency, validRange]);
  const expenseCategories = report?.categoryTotals ?? [];
  const topPayees = report?.topPayees.slice(0, 10) ?? [];
  const netWorthTypes = report?.accountTypes ?? [];
  const netWorthHeaders = ["Month", ...netWorthTypes.map(accountTypeLabel)];

  return <section className="budget-reports-print space-y-5" aria-labelledby="reports-title">
    <style jsx global>{`
      @media print {
        body * { visibility: hidden !important; }
        .budget-reports-print, .budget-reports-print * { visibility: visible !important; }
        .budget-reports-print { position: absolute; inset: 0; width: 100%; padding: 1rem; color: #111827; background: white; }
        .budget-reports-no-print { display: none !important; }
        .budget-reports-print figure { break-inside: avoid; }
      }
      .budget-reports-print .recharts-default-tooltip {
        background: #ffffff !important;
        color: #0f172a !important;
      }
      .dark .budget-reports-print .recharts-default-tooltip {
        background: #1e293b !important;
        border-color: #475569 !important;
        color: #f1f5f9 !important;
      }
      .budget-reports-print .recharts-legend-item-text { color: #475569; }
      .dark .budget-reports-print .recharts-legend-item-text { color: #cbd5e1; }
    `}</style>
    <div className="budget-reports-no-print budget-reports-header flex flex-wrap items-end justify-between gap-4">
      <div><h2 id="reports-title" className={`${redesign ? "sr-only md:not-sr-only " : ""}text-2xl font-semibold tracking-tight`}>Reports</h2>
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer py-3 font-medium text-[#b8d5ff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#75a7ff]">How reports are calculated</summary>
          <p className="max-w-3xl text-[#aab9d1]">Spending, cashflow, and historical net worth use each transaction side’s recorded conversion; changing today’s manual rates does not restate them. Existing entries without known historical rates use an estimate based on rates available when snapshots were added, not actual historical rates. Current account balances use today’s rates. Transfers are excluded from spending and cashflow reports.</p>
        </details>
      </div>
      <button type="button" className={button} onClick={() => window.print()}>Print or save report as PDF</button>
    </div>
    <div className={`${panel} budget-reports-no-print budget-reports-filters flex flex-wrap items-end gap-3`}>
      <label className="grid min-w-48 flex-1 gap-1.5 text-sm font-medium">Date range
        <select className={input} value={range} onChange={event => setRange(event.target.value as typeof range)}>
          <option value="3">Last 3 months</option><option value="6">Last 6 months</option><option value="12">Last 12 months</option><option value="ytd">Year to date</option><option value="custom">Custom range</option>
        </select>
      </label>
      {range !== "custom" && <label className="grid min-w-48 flex-1 gap-1.5 text-sm font-medium">Ending month
        <input aria-label="Ending month" className={input} type="month" value={endMonth} onChange={event => setEndMonth(event.target.value)} />
      </label>}
      {range === "custom" && <>
        <label className="grid min-w-48 flex-1 gap-1.5 text-sm font-medium">Start date
          <input className={input} type="date" value={customStart} onChange={event => setCustomStart(event.target.value)} />
        </label>
        <label className="grid min-w-48 flex-1 gap-1.5 text-sm font-medium">End date
          <input className={input} type="date" value={customEnd} onChange={event => setCustomEnd(event.target.value)} />
        </label>
      </>}
    </div>
    {!validRange ? <p role="alert" className="text-sm text-red-800 dark:text-red-300">Choose a valid start date that is on or before the end date.</p> : <>
      <p className="text-sm text-slate-600 dark:text-slate-300">{dateLabel(startDate, locale)} – {dateLabel(endDate, locale)}</p>
      <div className="grid gap-5 xl:grid-cols-2">
        <section className={panel} aria-labelledby="category-trend-title">
          <h3 id="category-trend-title" className="text-lg font-semibold">Spending by category over time</h3>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Expenses grouped by category for each month.</p>
          <figure aria-label="Spending by category over time" className="mt-4">
            {expenseCategories.length === 0 ? <p className="py-8 text-sm text-slate-600 dark:text-slate-300">{emptyMessage}</p> : <ResponsiveContainer width="100%" height={280} minWidth={0}>
              <BarChart data={report!.categoryTrend} margin={{ top: 8, right: 12, bottom: 8, left: 0 }} barCategoryGap="24%" accessibilityLayer>
                <CartesianGrid vertical={false} {...chartGrid} />
                <XAxis dataKey="month" tickFormatter={value => monthLabel(value, locale)} {...chartAxis} dy={8} />
                <YAxis width={64} tickFormatter={compactMoney} {...chartAxis} />
                <Tooltip labelFormatter={value => monthLabel(String(value), locale)} formatter={(value: number, name: string) => [money(value), categories.find(category => `category_${category.id}` === name)?.name ?? name]} contentStyle={tooltipStyle} cursor={{ fill: "rgba(148, 163, 184, 0.12)" }} />
                <Legend formatter={value => categories.find(category => `category_${category.id}` === value)?.name ?? value} iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 12 }} />
                {expenseCategories.map((category, index) => <Bar key={category.id} dataKey={`category_${category.id}`} name={`category_${category.id}`} stackId="spending" fill={chartColors[index % chartColors.length]} radius={[3, 3, 0, 0]} maxBarSize={48} />)}
              </BarChart>
            </ResponsiveContainer>}
            <ChartTable data={report!.categoryTrend} caption="Monthly spending by category" headers={["Month", ...expenseCategories.map(category => category.name)]} locale={locale}
              cells={row => expenseCategories.map(category => money(Number(row[`category_${category.id}`] ?? 0)))} />
          </figure>
        </section>
        <section className={panel} aria-labelledby="top-payees-title">
          <h3 id="top-payees-title" className="text-lg font-semibold">Top payees</h3>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Highest total expenses in this range.</p>
          <figure aria-label="Top payees by expense" className="mt-4">
            {topPayees.length === 0 ? <p className="py-8 text-sm text-slate-600 dark:text-slate-300">{emptyMessage}</p> : <ResponsiveContainer width="100%" height={Math.max(240, topPayees.length * 38)} minWidth={0}>
              <BarChart data={topPayees} layout="vertical" margin={{ top: 8, right: 16, bottom: 8, left: 12 }} barCategoryGap="24%" accessibilityLayer>
                <CartesianGrid horizontal={false} {...chartGrid} />
                <XAxis type="number" tickFormatter={compactMoney} {...chartAxis} dy={8} />
                <YAxis type="category" dataKey="payee" width={112} {...chartAxis} tick={{ fill: "#64748b", fontSize: 12 }} />
                <Tooltip formatter={(value: number) => [money(value), "Expenses"]} contentStyle={tooltipStyle} cursor={{ fill: "rgba(148, 163, 184, 0.12)" }} />
                <Bar dataKey="amount" name="Expenses" fill={chartColors[0]} radius={[0, 4, 4, 0]} maxBarSize={20} />
              </BarChart>
            </ResponsiveContainer>}
            <details className="mt-4 text-sm"><summary className="min-h-11 cursor-pointer py-3 font-semibold text-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-blue-300">View data table</summary><div className="overflow-x-auto"><table className="w-full text-left"><caption className="text-left font-semibold">Top payees by expense</caption><thead><tr><th scope="col">Payee</th><th scope="col">Expenses</th></tr></thead>
              <tbody>{topPayees.map(item => <tr key={item.payee}><th scope="row">{item.payee}</th><td>{money(item.amount)}</td></tr>)}</tbody></table></div></details>
          </figure>
        </section>
        <section className={panel} aria-labelledby="income-expense-title">
          <h3 id="income-expense-title" className="text-lg font-semibold">Income vs. expenses</h3>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Monthly income, expenses, and net cashflow.</p>
          <figure aria-label="Income versus expenses" className="mt-4">
            {report!.cashflow.every(month => month.income === 0 && month.expenses === 0) ? <p className="py-8 text-sm text-slate-600 dark:text-slate-300">{emptyMessage}</p> : <ResponsiveContainer width="100%" height={280} minWidth={0}>
              <BarChart data={report!.cashflow} margin={{ top: 8, right: 12, bottom: 8, left: 0 }} barCategoryGap="24%" barGap={4} accessibilityLayer>
                <CartesianGrid vertical={false} {...chartGrid} />
                <XAxis dataKey="month" tickFormatter={value => monthLabel(value, locale)} {...chartAxis} dy={8} />
                <YAxis width={64} tickFormatter={compactMoney} {...chartAxis} />
                <Tooltip labelFormatter={value => monthLabel(String(value), locale)} formatter={(value: number) => money(value)} contentStyle={tooltipStyle} cursor={{ fill: "rgba(148, 163, 184, 0.12)" }} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 12 }} />
                <Bar dataKey="income" name="Income" fill={chartColors[1]} radius={[3, 3, 0, 0]} maxBarSize={32} />
                <Bar dataKey="expenses" name="Expenses" fill={chartColors[4]} radius={[3, 3, 0, 0]} maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>}
            <details className="mt-4 text-sm"><summary className="min-h-11 cursor-pointer py-3 font-semibold text-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-blue-300">View data table</summary><div className="overflow-x-auto"><table className="w-full text-left"><caption className="text-left font-semibold">Monthly income, expenses, and cashflow</caption><thead><tr><th scope="col">Month</th><th scope="col">Income</th><th scope="col">Expenses</th><th scope="col">Cashflow</th></tr></thead>
              <tbody>{report!.cashflow.map(item => <tr key={item.month}><th scope="row">{monthLabel(item.month, locale)}</th><td>{money(item.income)}</td><td>{money(item.expenses)}</td><td>{money(item.cashflow)}</td></tr>)}</tbody></table></div></details>
          </figure>
        </section>
        <section className={panel} aria-labelledby="net-worth-report-title">
          <h3 id="net-worth-report-title" className="text-lg font-semibold">Net worth by account type</h3>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Month-end net worth in {currency}, using recorded transaction-date conversions rather than today’s account rates; liability balances retain their negative sign.</p>
          <figure aria-label="Net worth history by account type" className="mt-4">
            {netWorthTypes.length === 0 ? <p className="py-8 text-sm text-slate-600 dark:text-slate-300">Add accounts to see net worth history.</p> : <ResponsiveContainer width="100%" height={280} minWidth={0}>
              <LineChart data={report!.netWorthByType} margin={{ top: 8, right: 12, bottom: 8, left: 0 }} accessibilityLayer>
                <CartesianGrid vertical={false} {...chartGrid} />
                <XAxis dataKey="month" tickFormatter={value => monthLabel(value, locale)} {...chartAxis} dy={8} />
                <YAxis width={64} tickFormatter={compactMoney} {...chartAxis} />
                <Tooltip labelFormatter={value => monthLabel(String(value), locale)} formatter={(value: number, name: string) => [money(value), accountTypeLabel(name as AccountType)]} contentStyle={tooltipStyle} cursor={{ stroke: "#94a3b8", strokeDasharray: "4 4" }} />
                <Legend formatter={value => accountTypeLabel(value as AccountType)} iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 12 }} />
                {netWorthTypes.map((type, index) => <Line key={type} type="monotone" dataKey={type} name={type} stroke={chartColors[index % chartColors.length]} strokeWidth={2.5} dot={{ r: 3, strokeWidth: 1.5, fill: "#ffffff" }} activeDot={{ r: 5, strokeWidth: 2 }} isAnimationActive />)}
              </LineChart>
            </ResponsiveContainer>}
            <ChartTable data={report!.netWorthByType} caption="Month-end net worth by account type" headers={netWorthHeaders} locale={locale}
              cells={row => netWorthTypes.map(type => money(Number(row[type] ?? 0)))} />
          </figure>
        </section>
      </div>
    </>}
  </section>;
}
