import { Account } from "./budget";
import { convertCurrencyAmount } from "./budget-format";

export type RecurringSeries = {
  id: string;
  account_id: string;
  category_id: string | null;
  kind: "income" | "expense";
  description: string;
  payee: string;
  amount: number;
  start_date: string;
  end_date: string | null;
  frequency: "weekly" | "monthly" | "yearly";
  active: number;
};

export type RecurringOccurrence = {
  series_id: string;
  scheduled_date: string;
  status: "skipped" | "confirmed" | "pending";
  amount: number | null;
  description: string | null;
};

export type UpcomingOccurrence = {
  series: RecurringSeries;
  scheduledDate: string;
  date: string;
  amount: number;
  description: string;
};

const day = 86400000;
const parseDate = (value: string) => new Date(`${value}T00:00:00Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);

function scheduledDate(series: RecurringSeries, index: number): string {
  const start = parseDate(series.start_date);
  if (series.frequency === "weekly") return iso(new Date(start.getTime() + index * 7 * day));
  const months = series.frequency === "monthly" ? index : index * 12;
  const first = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(start.getUTCDate(), lastDay));
  return iso(first);
}

export function upcomingOccurrences(series: RecurringSeries[], occurrences: RecurringOccurrence[], from: string, days = 30): UpcomingOccurrence[] {
  const end = iso(new Date(parseDate(from).getTime() + (days - 1) * day));
  const overrides = new Map(occurrences.map(item => [`${item.series_id}:${item.scheduled_date}`, item]));
  return series.flatMap(rule => {
    if (!rule.active || rule.start_date > end) return [];
    const start = parseDate(rule.start_date);
    const first = parseDate(from);
    const monthDifference = (first.getUTCFullYear() - start.getUTCFullYear()) * 12 + first.getUTCMonth() - start.getUTCMonth();
    const estimate = rule.frequency === "weekly"
      ? Math.floor((first.getTime() - start.getTime()) / (7 * day))
      : Math.floor(monthDifference / (rule.frequency === "yearly" ? 12 : 1));
    const result: UpcomingOccurrence[] = [];
    for (let index = 1; index <= estimate; index += 1) {
      const scheduled = scheduledDate(rule, index);
      if (scheduled >= from || (rule.end_date && scheduled > rule.end_date)) break;
      const override = overrides.get(`${rule.id}:${scheduled}`);
      if (!override || override.status === "pending") {
        result.push({ series: rule, scheduledDate: scheduled, date: scheduled, amount: override?.amount ?? rule.amount, description: override?.description ?? rule.description });
        break;
      }
    }
    for (let index = Math.max(1, estimate - 1); ; index += 1) {
      const scheduled = scheduledDate(rule, index);
      if (scheduled > end || (rule.end_date && scheduled > rule.end_date)) break;
      const override = overrides.get(`${rule.id}:${scheduled}`);
      if (override && override.status !== "pending") continue;
      if (scheduled >= from) result.push({
        series: rule, scheduledDate: scheduled, date: scheduled,
        amount: override?.amount ?? rule.amount, description: override?.description ?? rule.description,
      });
    }
    return result;
  }).sort((a, b) => a.date.localeCompare(b.date) || a.series.id.localeCompare(b.series.id));
}

export function upcomingBillsTotal(items: UpcomingOccurrence[], accounts: Account[], currency: string): number {
  return items.filter(item => item.series.kind === "expense").reduce((sum, item) => {
    const account = accounts.find(value => value.id === item.series.account_id);
    return sum + (account ? convertCurrencyAmount(item.amount, account.currency_code ?? "PHP", currency, account.exchange_rate ?? 1) : item.amount);
  }, 0);
}
