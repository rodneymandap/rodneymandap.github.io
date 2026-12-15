export type AccountType = "cash" | "checking" | "savings" | "e_wallet" | "credit_card" | "loan" | "other";
export type Account = { id: string; name: string; type: AccountType };
export const ACCOUNT_TYPES: { value: AccountType; label: string }[] = [
  { value: "cash", label: "Cash" }, { value: "checking", label: "Checking account" },
  { value: "savings", label: "Savings account" }, { value: "e_wallet", label: "E-wallet" },
  { value: "credit_card", label: "Credit card" }, { value: "loan", label: "Loan" }, { value: "other", label: "Other" },
];
export const isLiability = (type: AccountType) => type === "loan" || type === "credit_card";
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
  payee: string | null;
  amount: number;
  kind: "income" | "expense" | "transfer" | "adjustment";
  adjustment_direction?: "increase" | "decrease" | null;
  budget_effect?: "none" | "loan_disbursement" | "loan_repayment";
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
    if (tx.kind === "adjustment" && tx.account_id === id) return sum + (tx.adjustment_direction === "increase" ? tx.amount : -tx.amount);
    if (tx.kind === "income" && tx.account_id === id) return sum + tx.amount;
    if (tx.kind !== "income" && tx.account_id === id) return sum - tx.amount;
    if (tx.kind === "transfer" && tx.destination_account_id === id) return sum + tx.amount;
    return sum;
  }, 0);
}

export function dashboardSummary(accounts: Account[], transactions: Transaction[], month: string) {
  const expensesByCategory = new Map<string, number>();
  let income = 0;
  let expenses = 0;
  for (const transaction of transactions) {
    if (!transaction.date.startsWith(`${month}-`)) continue;
    if (transaction.kind === "income") income += transaction.amount;
    if (transaction.kind === "expense") {
      expenses += transaction.amount;
      if (transaction.category_id) {
        expensesByCategory.set(transaction.category_id, (expensesByCategory.get(transaction.category_id) ?? 0) + transaction.amount);
      }
    }
  }
  const balances = accounts.map(account => accountBalance(account.id, transactions));
  return {
    balance: balances.reduce((sum, balance) => sum + balance, 0),
    assets: balances.reduce((sum, balance) => sum + Math.max(balance, 0), 0),
    liabilities: balances.reduce((sum, balance) => sum + Math.max(-balance, 0), 0),
    income,
    expenses,
    cashflow: income - expenses,
    expensesByCategory,
  };
}

export function monthlyCashflow(transactions: Transaction[], endMonth: string): { month: string; income: number; expenses: number; cashflow: number }[] {
  const end = new Date(`${endMonth}-01T00:00:00Z`);
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(end);
    date.setUTCMonth(date.getUTCMonth() - 5 + index);
    return { month: date.toISOString().slice(0, 7), income: 0, expenses: 0, cashflow: 0 };
  });
  const byMonth = new Map(months.map(month => [month.month, month]));
  for (const transaction of transactions) {
    const month = byMonth.get(transaction.date.slice(0, 7));
    if (!month || transaction.kind === "transfer" || transaction.kind === "adjustment") continue;
    if (transaction.kind === "income") month.income += transaction.amount;
    else month.expenses += transaction.amount;
    month.cashflow = month.income - month.expenses;
  }
  return months;
}

export function categoryAvailable(id: string, month: string, assignments: Assignment[], transactions: Transaction[]): number {
  const end = `${month}-31`;
  const assigned = assignments.filter(a => a.category_id === id && a.month <= end).reduce((s, a) => s + a.amount, 0);
  const spent = transactions.filter(t => (t.kind === "expense" || t.budget_effect === "loan_repayment") && t.category_id === id && t.date <= end).reduce((s, t) => s + t.amount, 0);
  return assigned - spent;
}

export function readyToAssign(month: string, assignments: Assignment[], transactions: Transaction[]): number {
  const end = `${month}-31`;
  const income = transactions.filter(t => (t.kind === "income" || t.budget_effect === "loan_disbursement") && t.date <= end).reduce((s, t) => s + t.amount, 0);
  const assigned = assignments.filter(a => a.month <= end).reduce((s, a) => s + a.amount, 0);
  return income - assigned;
}
