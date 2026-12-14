export type Account = { id: string; name: string };
export type CategoryGroup = { id: string; name: string };
export type TargetPeriod = "weekly" | "monthly" | "one-time";
export type Category = {
  id: string;
  name: string;
  group_id: string;
  description: string;
  notes: string;
  target_amount: number | null;
  target_period: TargetPeriod | null;
};
export type Transaction = {
  id: string;
  account_id: string;
  destination_account_id: string | null;
  category_id: string | null;
  date: string;
  description: string;
  amount: number;
  kind: "income" | "expense" | "transfer";
};
export type Assignment = { category_id: string; month: string; amount: number };

export const DEFAULT_CATEGORIES = [
  "Housing", "Utilities", "Groceries", "Transportation", "Health",
  "Debt payments", "Savings", "Entertainment", "Other",
];

export function parseAmount(value: string): number | null {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(amount) ? amount : null;
}

export function parseBalance(value: string): number | null {
  const negative = value.startsWith("-");
  const amount = parseAmount(negative ? value.slice(1) : value);
  return amount === null ? null : negative && amount !== 0 ? -amount : amount;
}

export function accountBalance(id: string, transactions: Transaction[]): number {
  return transactions.reduce((sum, tx) => {
    if (tx.kind === "income" && tx.account_id === id) return sum + tx.amount;
    if (tx.kind !== "income" && tx.account_id === id) return sum - tx.amount;
    if (tx.kind === "transfer" && tx.destination_account_id === id) return sum + tx.amount;
    return sum;
  }, 0);
}

export function categoryAvailable(id: string, month: string, assignments: Assignment[], transactions: Transaction[]): number {
  const end = `${month}-31`;
  const assigned = assignments.filter(a => a.category_id === id && a.month <= end).reduce((s, a) => s + a.amount, 0);
  const spent = transactions.filter(t => t.kind === "expense" && t.category_id === id && t.date <= end).reduce((s, t) => s + t.amount, 0);
  return assigned - spent;
}

export function readyToAssign(month: string, assignments: Assignment[], transactions: Transaction[]): number {
  const end = `${month}-31`;
  const income = transactions.filter(t => t.kind === "income" && t.date <= end).reduce((s, t) => s + t.amount, 0);
  const assigned = assignments.filter(a => a.month <= end).reduce((s, a) => s + a.amount, 0);
  return income - assigned;
}
