import { convertCurrencyAmount } from "./budget-format";

export type AccountType = "cash" | "checking" | "savings" | "e_wallet" | "credit_card" | "loan" | "other";
export type BudgetColor = "blue" | "emerald" | "amber" | "violet" | "rose" | "cyan" | "orange";
export type BudgetIcon = "tag" | "home" | "cart" | "car" | "heart" | "leaf" | "star" | "wallet" | "bank";
export type Account = { id: string; name: string; type: AccountType; icon?: BudgetIcon; color?: BudgetColor; currency_code?: string; exchange_rate?: number; exchange_rate_updated_at?: string };
export const BUDGET_COLORS: { value: BudgetColor; label: string }[] = [
  { value: "blue", label: "Blue" }, { value: "emerald", label: "Green" }, { value: "amber", label: "Gold" },
  { value: "violet", label: "Violet" }, { value: "rose", label: "Rose" }, { value: "cyan", label: "Cyan" },
  { value: "orange", label: "Orange" },
];
export const BUDGET_ICONS: { value: BudgetIcon; label: string; emoji: string }[] = [
  { value: "tag", label: "Tag", emoji: "🏷️" }, { value: "home", label: "Home", emoji: "🏠" },
  { value: "cart", label: "Shopping", emoji: "🛒" }, { value: "car", label: "Transport", emoji: "🚗" },
  { value: "heart", label: "Health", emoji: "❤️" }, { value: "leaf", label: "Nature", emoji: "🌿" },
  { value: "star", label: "Favorite", emoji: "⭐" }, { value: "wallet", label: "Wallet", emoji: "👛" },
  { value: "bank", label: "Bank", emoji: "🏦" },
];
export const ACCOUNT_TYPES: { value: AccountType; label: string }[] = [
  { value: "cash", label: "Cash" }, { value: "checking", label: "Checking account" },
  { value: "savings", label: "Savings account" }, { value: "e_wallet", label: "E-wallet" },
  { value: "credit_card", label: "Credit card" }, { value: "loan", label: "Loan" }, { value: "other", label: "Other" },
];
export const isLiability = (type: AccountType) => type === "loan" || type === "credit_card";
export type CategoryGroup = { id: string; name: string; sort_order?: number; system_key?: string | null };
export type TargetPeriod = "weekly" | "monthly" | "one-time";
export type Category = {
  id: string;
  name: string;
  icon?: BudgetIcon;
  color?: BudgetColor;
  group_id: string;
  description: string;
  notes: string;
  target_amount: number | null;
  target_period: TargetPeriod | null;
  warning_threshold?: number;
  sort_order?: number;
  credit_card_account_id?: string | null;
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
  budget_effect?: "none" | "loan_disbursement" | "loan_repayment" | "credit_card_payment";
  credit_card_reserve_eligible?: boolean;
  base_amount?: number | null;
  exchange_rate_snapshot?: number | string | null;
  exchange_rate_date?: string | null;
  conversion_source?: "recorded" | "legacy_estimate";
  destination_amount?: number | null;
  destination_base_amount?: number | null;
  destination_exchange_rate_snapshot?: number | string | null;
  destination_exchange_rate_date?: string | null;
  recurring_series_id?: string | null;
  recurring_scheduled_date?: string | null;
  protected_reason?: "opening_balance" | "reconciliation" | null;
};
export type Assignment = { category_id: string; month: string; amount: number };
export type SavingsGoal = {
  id: string;
  name: string;
  target_amount: number;
  deadline: string;
  category_id: string | null;
  account_id: string | null;
  archived_at: string | null;
  created_at: string;
};
export type GoalMetrics = {
  currentAmount: number;
  progress: number;
  monthlyContribution: number;
  monthlyPace: number;
  projectedCompletion: string | null;
  status: "Complete" | "On track" | "Behind";
};

export const DEFAULT_CATEGORIES = [
  "Housing", "Utilities", "Groceries", "Transportation", "Health",
  "Debt payments", "Savings", "Entertainment", "Other",
];

export const STARTER_CATEGORY_TEMPLATE = [
  { group: "Needs", categories: ["Housing", "Utilities", "Groceries", "Transportation", "Health", "Debt payments"] },
  { group: "Wants", categories: ["Entertainment", "Other"] },
  { group: "Savings", categories: ["Savings"] },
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

function defaultAmount(amount: number, account: Account, defaultCurrency: string): number {
  return convertCurrencyAmount(amount, account.currency_code ?? "PHP", defaultCurrency, account.exchange_rate ?? 1);
}

function transactionDefaultAmount(transaction: Transaction, accounts: Account[] | undefined, defaultCurrency: string): number {
  if (transaction.base_amount !== null && transaction.base_amount !== undefined) return transaction.base_amount;
  const account = accounts?.find(item => item.id === transaction.account_id);
  return account ? defaultAmount(transaction.amount, account, defaultCurrency) : transaction.amount;
}

function transactionDestinationDefaultAmount(transaction: Transaction, accounts: Account[] | undefined, defaultCurrency: string): number {
  if (transaction.destination_base_amount !== null && transaction.destination_base_amount !== undefined) return transaction.destination_base_amount;
  const account = accounts?.find(item => item.id === transaction.destination_account_id);
  return account && transaction.destination_amount !== null && transaction.destination_amount !== undefined
    ? defaultAmount(transaction.destination_amount, account, defaultCurrency)
    : transactionDefaultAmount(transaction, accounts, defaultCurrency);
}

function transferAmount(amount: number, source: Account, destination: Account): number {
  return convertCurrencyAmount(amount, source.currency_code ?? "PHP", destination.currency_code ?? "PHP", (source.exchange_rate ?? 1) / (destination.exchange_rate ?? 1));
}

export function accountBalance(id: string, transactions: Transaction[], accounts?: Account[]): number {
  const account = accounts?.find(item => item.id === id);
  return transactions.reduce((sum, tx) => {
    if (tx.kind === "adjustment" && tx.account_id === id) return sum + (tx.adjustment_direction === "increase" ? tx.amount : -tx.amount);
    if (tx.kind === "income" && tx.account_id === id) return sum + tx.amount;
    if (tx.kind !== "income" && tx.account_id === id) return sum - tx.amount;
    if (tx.kind === "transfer" && tx.destination_account_id === id) {
      if (tx.destination_amount !== null && tx.destination_amount !== undefined) return sum + tx.destination_amount;
      const source = accounts?.find(item => item.id === tx.account_id);
      return sum + (account && source ? transferAmount(tx.amount, source, account) : tx.amount);
    }
    return sum;
  }, 0);
}

export function dashboardSummary(accounts: Account[], transactions: Transaction[], month: string, defaultCurrency = "PHP") {
  const expensesByCategory = new Map<string, number>();
  let income = 0;
  let expenses = 0;
  for (const transaction of transactions) {
    if (!transaction.date.startsWith(`${month}-`)) continue;
    const amount = transactionDefaultAmount(transaction, accounts, defaultCurrency);
    if (transaction.kind === "income") income += amount;
    if (transaction.kind === "expense") {
      expenses += amount;
      if (transaction.category_id) {
        expensesByCategory.set(transaction.category_id, (expensesByCategory.get(transaction.category_id) ?? 0) + amount);
      }
    }
  }
  const balances = accounts.map(account => defaultAmount(accountBalance(account.id, transactions, accounts), account, defaultCurrency));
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

export function monthlyCashflow(transactions: Transaction[], endMonth: string, accounts?: Account[], defaultCurrency = "PHP"): { month: string; income: number; expenses: number; cashflow: number }[] {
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
    const amount = transactionDefaultAmount(transaction, accounts, defaultCurrency);
    if (transaction.kind === "income") month.income += amount;
    else month.expenses += amount;
    month.cashflow = month.income - month.expenses;
  }
  return months;
}

export function monthlyNetWorth(accounts: Account[], transactions: Transaction[], endMonth: string, defaultCurrency = "PHP"): { month: string; balance: number }[] {
  const accountIds = new Set(accounts.map(account => account.id));
  const relevant = transactions.filter(transaction => accountIds.has(transaction.account_id) || (transaction.destination_account_id && accountIds.has(transaction.destination_account_id)));
  const firstMonth = relevant.reduce<string | null>((first, transaction) => {
    const month = transaction.date.slice(0, 7);
    return first === null || month < first ? month : first;
  }, null);
  if (!firstMonth) return [];
  return monthlyCashflow([], endMonth)
    .filter(({ month }) => month >= firstMonth)
    .map(({ month }) => {
      const asOf = `${month}-31`;
      const balance = relevant.reduce((sum, transaction) => {
        if (transaction.date > asOf) return sum;
        const amount = transactionDefaultAmount(transaction, accounts, defaultCurrency);
        if (transaction.kind === "adjustment") {
          return transaction.account_id && accountIds.has(transaction.account_id)
            ? sum + (transaction.adjustment_direction === "increase" ? amount : -amount) : sum;
        }
        if (transaction.kind === "income" && accountIds.has(transaction.account_id)) return sum + amount;
        if (transaction.kind === "expense" && accountIds.has(transaction.account_id)) return sum - amount;
        if (transaction.kind === "transfer") {
          return sum + (accountIds.has(transaction.destination_account_id ?? "")
            ? transactionDestinationDefaultAmount(transaction, accounts, defaultCurrency) : 0)
            - (accountIds.has(transaction.account_id) ? amount : 0);
        }
        return sum;
      }, 0);
      return { month, balance };
    });
}

export type BudgetReportData = {
  months: string[];
  categoryTrend: { month: string; [category: string]: string | number }[];
  categoryTotals: { id: string; name: string; amount: number }[];
  topPayees: { payee: string; amount: number }[];
  cashflow: { month: string; income: number; expenses: number; cashflow: number }[];
  netWorthByType: { month: string; [accountType: string]: string | number }[];
  accountTypes: AccountType[];
};

function monthsBetween(startMonth: string, endMonth: string): string[] {
  const months: string[] = [];
  let [year, month] = startMonth.split("-").map(Number);
  const [endYear, endMonthNumber] = endMonth.split("-").map(Number);
  while (year < endYear || (year === endYear && month <= endMonthNumber)) {
    months.push(`${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month > 12) {
      year += 1;
      month = 1;
    }
  }
  return months;
}

function endOfMonth(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, monthNumber, 0);
  return date.toISOString().slice(0, 10);
}

export function budgetReportData(
  accounts: Account[],
  categories: Category[],
  transactions: Transaction[],
  startDate: string,
  endDate: string,
  defaultCurrency = "PHP",
): BudgetReportData {
  const startMonth = startDate.slice(0, 7);
  const endMonth = endDate.slice(0, 7);
  const months = monthsBetween(startMonth, endMonth);
  const reportTransactions = transactions.filter(transaction =>
    transaction.date >= startDate && transaction.date <= endDate
      && (transaction.kind === "income" || transaction.kind === "expense"),
  );
  const amountInDefaultCurrency = (transaction: Transaction) => {
    return transactionDefaultAmount(transaction, accounts, defaultCurrency);
  };
  const categoryTrend = months.map(month => {
    const row: { month: string; [category: string]: string | number } = { month };
    for (const category of categories) row[`category_${category.id}`] = 0;
    return row;
  });
  const categoryNames = new Map(categories.map(category => [category.id, category.name]));
  const cashflow = months.map(month => ({ month, income: 0, expenses: 0, cashflow: 0 }));
  const monthIndexes = new Map(months.map((month, index) => [month, index]));
  const categoryTotals = new Map<string, number>();
  const payeeTotals = new Map<string, number>();

  for (const transaction of reportTransactions) {
    const index = monthIndexes.get(transaction.date.slice(0, 7));
    if (index === undefined) continue;
    const amount = amountInDefaultCurrency(transaction);
    if (transaction.kind === "income") cashflow[index].income += amount;
    else {
      cashflow[index].expenses += amount;
      if (transaction.category_id) {
        const key = `category_${transaction.category_id}`;
        if (!(key in categoryTrend[index])) {
          categoryNames.set(transaction.category_id, "Uncategorized");
          for (const row of categoryTrend) row[key] = 0;
        }
        categoryTrend[index][key] = Number(categoryTrend[index][key]) + amount;
        categoryTotals.set(transaction.category_id, (categoryTotals.get(transaction.category_id) ?? 0) + amount);
      }
      const payee = transaction.payee?.trim() || transaction.description.trim() || "Unspecified";
      payeeTotals.set(payee, (payeeTotals.get(payee) ?? 0) + amount);
    }
  }
  for (const month of cashflow) month.cashflow = month.income - month.expenses;

  const accountTypes = [...new Set(accounts.map(account => account.type))];
  const netWorthByType = months.map(month => {
    const monthEndDate = endOfMonth(month);
    const asOf = monthEndDate > endDate ? endDate : monthEndDate;
    const transactionsAsOf = transactions.filter(transaction => transaction.date <= asOf);
    const row: { month: string; [accountType: string]: string | number } = { month };
    for (const type of accountTypes) row[type] = 0;
    for (const transaction of transactionsAsOf) {
      const amount = amountInDefaultCurrency(transaction);
      const source = accounts.find(account => account.id === transaction.account_id);
      const destination = accounts.find(account => account.id === transaction.destination_account_id);
      if (transaction.kind === "adjustment" && source) {
        row[source.type] = Number(row[source.type]) + (transaction.adjustment_direction === "increase" ? amount : -amount);
      } else if (transaction.kind === "income" && source) {
        row[source.type] = Number(row[source.type]) + amount;
      } else if (transaction.kind === "expense" && source) {
        row[source.type] = Number(row[source.type]) - amount;
      } else if (transaction.kind === "transfer") {
        if (source) row[source.type] = Number(row[source.type]) - amount;
        if (destination) row[destination.type] = Number(row[destination.type])
          + transactionDestinationDefaultAmount(transaction, accounts, defaultCurrency);
      }
    }
    return row;
  });

  return {
    months,
    categoryTrend,
    categoryTotals: [...categoryTotals].map(([id, amount]) => ({
      id,
      name: categoryNames.get(id) ?? "Uncategorized",
      amount,
    })).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name)),
    topPayees: [...payeeTotals].map(([payee, amount]) => ({ payee, amount }))
      .sort((a, b) => b.amount - a.amount || a.payee.localeCompare(b.payee)),
    cashflow,
    netWorthByType,
    accountTypes,
  };
}

export function spendingInsights(categories: Category[], current: Map<string, number>, previous: Map<string, number>): string[] {
  return categories.flatMap(category => {
    const amount = current.get(category.id) ?? 0;
    const before = previous.get(category.id) ?? 0;
    if (amount <= 0 || before <= 0 || amount === before) return [];
    const change = Math.round(Math.abs(amount - before) / before * 100);
    return change === 0 ? [] : [`${category.name} is ${change}% ${amount > before ? "higher" : "lower"} than last month.`];
  });
}

export type CreditCardPaymentMetrics = {
  account_id: string;
  category_id: string;
  reserved: number;
  owed: number;
  unfunded: number;
  overpayment: number;
};

export function creditCardPaymentMetrics(
  month: string,
  accounts: Account[],
  categories: Category[],
  assignments: Assignment[],
  transactions: Transaction[],
  defaultCurrency = "PHP",
): CreditCardPaymentMetrics[] {
  const end = `${month}-31`;
  const accountById = new Map(accounts.map(account => [account.id, account]));
  const categoryByAccount = new Map(categories
    .filter(category => category.credit_card_account_id)
    .map(category => [category.credit_card_account_id!, category]));
  const availableByCategory = new Map<string, number>();
  const assignedByMonth = new Map<string, Assignment[]>();
  for (const assignment of assignments) {
    if (assignment.month > end) continue;
    const monthAssignments = assignedByMonth.get(assignment.month.slice(0, 7)) ?? [];
    monthAssignments.push(assignment);
    assignedByMonth.set(assignment.month.slice(0, 7), monthAssignments);
  }
  const expensesByMonth = new Map<string, Transaction[]>();
  for (const transaction of transactions) {
    if (transaction.date > end || !(
      transaction.kind === "expense" || transaction.budget_effect === "loan_repayment"
    ) || !transaction.category_id) continue;
    const transactionMonth = transaction.date.slice(0, 7);
    const monthTransactions = expensesByMonth.get(transactionMonth) ?? [];
    monthTransactions.push(transaction);
    expensesByMonth.set(transactionMonth, monthTransactions);
  }

  const relevantMonths = [...new Set([...assignedByMonth.keys(), ...expensesByMonth.keys()])].sort();
  const reservedByAccount = new Map<string, number>();
  for (const transactionMonth of relevantMonths) {
    for (const assignment of assignedByMonth.get(transactionMonth) ?? []) {
      availableByCategory.set(assignment.category_id,
        (availableByCategory.get(assignment.category_id) ?? 0) + assignment.amount);
    }
    const monthTransactions = (expensesByMonth.get(transactionMonth) ?? [])
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    for (const transaction of monthTransactions) {
      const amount = transactionDefaultAmount(transaction, accounts, defaultCurrency);
      const account = accountById.get(transaction.account_id);
      const categoryId = transaction.category_id!;
      if (transaction.kind === "expense" && account?.type === "credit_card"
        && transaction.credit_card_reserve_eligible && categoryByAccount.has(account.id)) {
        const covered = Math.min(amount, Math.max(0, availableByCategory.get(categoryId) ?? 0));
        reservedByAccount.set(account.id, (reservedByAccount.get(account.id) ?? 0) + covered);
      }
      availableByCategory.set(categoryId, (availableByCategory.get(categoryId) ?? 0) - amount);
    }
  }

  return [...categoryByAccount].flatMap(([accountId, category]) => {
    const account = accountById.get(accountId);
    if (!account || account.type !== "credit_card") return [];
    const transactionsAsOf = transactions.filter(transaction => transaction.date <= end);
    const assigned = assignments.filter(item => item.category_id === category.id && item.month <= end)
      .reduce((sum, item) => sum + item.amount, 0);
    const payments = transactions.filter(transaction =>
      transaction.kind === "transfer" && transaction.budget_effect === "credit_card_payment"
        && transaction.destination_account_id === accountId && transaction.date <= end,
    ).reduce((sum, transaction) =>
      sum + transactionDefaultAmount(transaction, accounts, defaultCurrency), 0);
    const reserved = assigned + (reservedByAccount.get(accountId) ?? 0) - payments;
    const owed = Math.max(0, defaultAmount(-accountBalance(accountId, transactionsAsOf, accounts), account, defaultCurrency));
    return [{
      account_id: accountId,
      category_id: category.id,
      reserved,
      owed,
      unfunded: Math.max(0, owed - Math.max(0, reserved)),
      overpayment: Math.max(0, -reserved),
    }];
  });
}

export function categoryAvailable(
  id: string,
  month: string,
  assignments: Assignment[],
  transactions: Transaction[],
  accounts?: Account[],
  defaultCurrency = "PHP",
  categories: Category[] = [],
): number {
  const end = `${month}-31`;
  const assigned = assignments.filter(a => a.category_id === id && a.month <= end).reduce((s, a) => s + a.amount, 0);
  const spent = transactions.filter(t => (t.kind === "expense" || t.budget_effect === "loan_repayment") && t.category_id === id && t.date <= end)
    .reduce((sum, transaction) => {
      return sum + transactionDefaultAmount(transaction, accounts, defaultCurrency);
    }, 0);
  const category = categories.find(item => item.id === id);
  if (category?.credit_card_account_id && accounts) {
    const metrics = creditCardPaymentMetrics(month, accounts, categories, assignments, transactions, defaultCurrency)
      .find(item => item.category_id === id);
    return metrics?.reserved ?? assigned;
  }
  return assigned - spent;
}

export function categorySpendingStatus(
  category: Category,
  month: string,
  assignments: Assignment[],
  transactions: Transaction[],
  accounts: Account[],
  defaultCurrency = "PHP",
  categories: Category[] = [],
) {
  const allCategories = categories.some(item => item.id === category.id) ? categories : [...categories, category];
  const available = categoryAvailable(category.id, month, assignments, transactions, accounts, defaultCurrency, allCategories);
  const spent = transactions.filter(t => (t.kind === "expense" || t.budget_effect === "loan_repayment") && t.category_id === category.id && t.date.slice(0, 7) === month)
    .reduce((sum, transaction) => {
      return sum + transactionDefaultAmount(transaction, accounts, defaultCurrency);
    }, 0);
  const budget = Math.max(0, available + spent) || category.target_amount || 0;
  const percent = budget > 0 ? spent / budget * 100 : 0;
  const state = available < 0 || percent > 100 ? "overspent" : percent >= (category.warning_threshold ?? 75) ? "warning" : "ok";
  return { available, spent, budget, percent, state };
}

export function readyToAssign(month: string, assignments: Assignment[], transactions: Transaction[], accounts?: Account[], defaultCurrency = "PHP"): number {
  const end = `${month}-31`;
  const income = transactions.filter(t => (t.kind === "income" || t.budget_effect === "loan_disbursement") && t.date <= end)
    .reduce((sum, transaction) => {
      return sum + transactionDefaultAmount(transaction, accounts, defaultCurrency);
    }, 0);
  const assigned = assignments.filter(a => a.month <= end).reduce((s, a) => s + a.amount, 0);
  return income - assigned;
}

export function savingsGoalMetrics(
  goal: SavingsGoal,
  assignments: Assignment[],
  transactions: Transaction[],
  today: string,
  accounts?: Account[],
  defaultCurrency = "PHP",
): GoalMetrics {
  const month = today.slice(0, 7);
  const currentAmount = Math.max(0, goal.category_id
    ? categoryAvailable(goal.category_id, month, assignments, transactions, accounts, defaultCurrency)
    : goal.account_id ? (() => {
      const account = accounts?.find(item => item.id === goal.account_id);
      const balance = accountBalance(goal.account_id!, transactions, accounts);
      return account ? defaultAmount(balance, account, defaultCurrency) : balance;
    })() : 0);
  const progress = Math.min(100, Math.round(currentAmount / goal.target_amount * 100));
  const [year, monthNumber] = month.split("-").map(Number);
  const deadlineMonth = goal.deadline.slice(0, 7);
  const monthsRemaining = goal.deadline < today ? 0
    : Math.max(1, (Number(deadlineMonth.slice(0, 4)) - year) * 12 + Number(deadlineMonth.slice(5, 7)) - monthNumber + 1);
  const remaining = Math.max(0, goal.target_amount - currentAmount);
  const monthlyContribution = monthsRemaining ? Math.ceil(remaining / monthsRemaining) : 0;
  let netContribution = 0;
  for (let offset = 0; offset < 3; offset += 1) {
    const date = new Date(Date.UTC(year, monthNumber - 1 - offset, 1));
    const contributionMonth = date.toISOString().slice(0, 7);
    if (goal.category_id) {
      netContribution += assignments
        .filter(assignment => assignment.category_id === goal.category_id && assignment.month.slice(0, 7) === contributionMonth)
        .reduce((sum, assignment) => sum + assignment.amount, 0);
      netContribution -= transactions
        .filter(transaction => transaction.category_id === goal.category_id
          && transaction.date.slice(0, 7) === contributionMonth
          && (transaction.kind === "expense" || transaction.budget_effect === "loan_repayment"))
        .reduce((sum, transaction) => {
          return sum + transactionDefaultAmount(transaction, accounts, defaultCurrency);
        }, 0);
    } else if (goal.account_id) {
      netContribution += transactions
        .filter(transaction => transaction.date.slice(0, 7) === contributionMonth && transaction.kind !== "adjustment")
        .reduce((sum, transaction) => {
          if (transaction.account_id === goal.account_id) {
            const amount = transactionDefaultAmount(transaction, accounts, defaultCurrency);
            return sum + (transaction.kind === "income" ? amount : -amount);
          }
          if (transaction.kind === "transfer" && transaction.destination_account_id === goal.account_id) {
            return sum + transactionDestinationDefaultAmount(transaction, accounts, defaultCurrency);
          }
          return sum;
        }, 0);
    }
  }
  const monthlyPace = Math.max(0, Math.floor(netContribution / 3));
  const projectedCompletion = currentAmount >= goal.target_amount ? month
    : monthlyPace > 0 ? new Date(Date.UTC(year, monthNumber - 1 + Math.ceil(remaining / monthlyPace), 1)).toISOString().slice(0, 7)
      : null;
  const status = currentAmount >= goal.target_amount ? "Complete"
    : monthsRemaining > 0 && monthlyPace >= monthlyContribution ? "On track" : "Behind";
  return { currentAmount, progress, monthlyContribution, monthlyPace, projectedCompletion, status };
}
