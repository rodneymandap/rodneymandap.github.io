import { accountBalance, budgetReportData, categoryAvailable, categorySpendingStatus, creditCardPaymentMetrics, dashboardSummary, monthlyCashflow, monthlyNetWorth, parseAmount, parseBalance, readyToAssign, savingsGoalMetrics, spendingInsights, Transaction } from "../lib/budget";

const transactions: Transaction[] = [
  { id: "1", kind: "income", account_id: "a", destination_account_id: null, category_id: null, date: "2026-01-01", amount: 100000, description: "Pay", payee: null },
  { id: "2", kind: "expense", account_id: "a", destination_account_id: null, category_id: "food", date: "2026-01-10", amount: 30000, description: "Food", payee: null },
  { id: "3", kind: "transfer", account_id: "a", destination_account_id: "b", category_id: null, date: "2026-01-15", amount: 20000, description: "Transfer", payee: null },
  { id: "4", kind: "expense", account_id: "b", destination_account_id: null, category_id: "food", date: "2026-02-01", amount: 10000, description: "Food", payee: null },
];
const assignments = [
  { category_id: "food", month: "2026-01-01", amount: 20000 },
  { category_id: "food", month: "2026-02-01", amount: 15000 },
];

test("parses pesos exactly and rejects invalid amounts", () => {
  expect(parseAmount("100.01")).toBe(10001);
  expect(parseAmount("0")).toBe(0);
  for (const invalid of ["-1", "1.001", "1e2", "", "1,000"]) expect(parseAmount(invalid)).toBeNull();
});

test("parses signed account balances without accepting invalid precision", () => {
  expect(parseBalance("-10.25")).toBe(-1025);
  expect(parseBalance("-0")).toBe(0);
  for (const invalid of ["-", "-1.001", "--1", "1e2", ""]) expect(parseBalance(invalid)).toBeNull();
});

test("transfers affect both account balances without creating income", () => {
  expect(accountBalance("a", transactions)).toBe(50000);
  expect(accountBalance("b", transactions)).toBe(10000);
  expect(readyToAssign("2026-01", assignments, transactions)).toBe(80000);
});

test("category overspending carries into the next month", () => {
  expect(categoryAvailable("food", "2026-01", assignments, transactions)).toBe(-10000);
  expect(categoryAvailable("food", "2026-02", assignments, transactions)).toBe(-5000);
  expect(readyToAssign("2026-02", assignments, transactions)).toBe(65000);
});

test("funded card purchases reserve their covered amount and payments reduce the reserve without new spending", () => {
  const accounts = [
    { id: "cash", name: "Checking", type: "checking" as const },
    { id: "card", name: "Card", type: "credit_card" as const },
  ];
  const categories = [
    { id: "food", name: "Groceries", group_id: "needs", description: "", notes: "", target_amount: null, target_period: null },
    { id: "card-payment", name: "Card payment", group_id: "cards", description: "", notes: "", target_amount: null, target_period: null, credit_card_account_id: "card" },
  ];
  const assigned = [
    { category_id: "food", month: "2026-01-01", amount: 200000 },
  ];
  const ledger: Transaction[] = [
    { ...transactions[0], id: "income", account_id: "cash", amount: 200000 },
    { ...transactions[1], id: "purchase", account_id: "card", category_id: "food", amount: 150000, credit_card_reserve_eligible: true },
    { ...transactions[2], id: "payment", account_id: "cash", destination_account_id: "card", amount: 100000, kind: "transfer", budget_effect: "credit_card_payment", date: "2026-01-20" },
  ];

  expect(categoryAvailable("food", "2026-01", assigned, ledger, accounts, "PHP", categories)).toBe(50000);
  expect(categoryAvailable("card-payment", "2026-01", assigned, ledger, accounts, "PHP", categories)).toBe(50000);
  expect(creditCardPaymentMetrics("2026-01", accounts, categories, assigned, ledger)).toEqual([{
    account_id: "card", category_id: "card-payment", reserved: 50000, owed: 50000, unfunded: 0, overpayment: 0,
  }]);
  expect(readyToAssign("2026-01", assigned, ledger)).toBe(0);
});

test("partial card funding reports the uncovered debt and legacy purchases do not create reserves", () => {
  const accounts = [{ id: "card", name: "Card", type: "credit_card" as const }];
  const categories = [
    { id: "food", name: "Groceries", group_id: "needs", description: "", notes: "", target_amount: null, target_period: null },
    { id: "card-payment", name: "Card payment", group_id: "cards", description: "", notes: "", target_amount: null, target_period: null, credit_card_account_id: "card" },
  ];
  const assignments = [
    { category_id: "food", month: "2026-01-01", amount: 50000 },
    { category_id: "card-payment", month: "2026-01-01", amount: 25000 },
  ];
  const purchase: Transaction = {
    ...transactions[1], id: "purchase", account_id: "card", category_id: "food", amount: 100000,
  };
  const opening: Transaction = {
    ...transactions[1], id: "opening", account_id: "card", kind: "adjustment", category_id: null,
    adjustment_direction: "decrease", amount: 200000, protected_reason: "opening_balance", date: "2025-12-01",
  };

  expect(creditCardPaymentMetrics("2026-01", accounts, categories, assignments, [opening, purchase])).toEqual([{
    account_id: "card", category_id: "card-payment", reserved: 25000, owed: 300000, unfunded: 275000, overpayment: 0,
  }]);
  expect(creditCardPaymentMetrics("2026-01", accounts, categories, assignments, [opening, { ...purchase, credit_card_reserve_eligible: true }])).toEqual([{
    account_id: "card", category_id: "card-payment", reserved: 75000, owed: 300000, unfunded: 225000, overpayment: 0,
  }]);
});

test("uses historical base-currency snapshots for reserves and treats card credits as zero owed", () => {
  const accounts = [
    { id: "cash", name: "Checking", type: "checking" as const, currency_code: "PHP", exchange_rate: 1 },
    { id: "card", name: "Dollar Card", type: "credit_card" as const, currency_code: "USD", exchange_rate: 60 },
  ];
  const categories = [
    { id: "food", name: "Food", group_id: "needs", description: "", notes: "", target_amount: null, target_period: null },
    { id: "payment", name: "Card payment", group_id: "cards", description: "", notes: "", target_amount: null, target_period: null, credit_card_account_id: "card" },
  ];
  const purchase: Transaction = {
    ...transactions[1], id: "fx-purchase", account_id: "card", category_id: "food", amount: 1000,
    base_amount: 55000, credit_card_reserve_eligible: true,
  };
  const assignment = [{ category_id: "food", month: "2026-01-01", amount: 60000 }];
  expect(creditCardPaymentMetrics("2026-01", accounts, categories, assignment, [purchase])).toEqual([{
    account_id: "card", category_id: "payment", reserved: 55000, owed: 60000, unfunded: 5000, overpayment: 0,
  }]);

  const credit = {
    ...purchase, id: "credit", kind: "adjustment" as const, category_id: null,
    adjustment_direction: "increase" as const, amount: 500, base_amount: 30000,
  };
  expect(creditCardPaymentMetrics("2026-01", accounts, categories, assignment, [credit])).toEqual([{
    account_id: "card", category_id: "payment", reserved: 0, owed: 0, unfunded: 0, overpayment: 0,
  }]);
});

test("classifies spending at warning and overspending boundaries, including carryover", () => {
  const category = { id: "food", name: "Food", group_id: "g", description: "", notes: "", target_amount: null, target_period: null };
  const assigned = [{ category_id: "food", month: "2025-12-01", amount: 10000 }];
  const expense = { ...transactions[1], date: "2026-01-10" };
  const status = (amount: number, threshold = 75) => categorySpendingStatus({ ...category, warning_threshold: threshold }, "2026-01", assigned, [{ ...expense, amount }], []);
  expect(status(7499).state).toBe("ok");
  expect(status(7500).state).toBe("warning");
  expect(status(10000).state).toBe("warning");
  expect(status(10001).state).toBe("overspent");
  expect(status(8000, 90).state).toBe("ok");
  expect(status(9000, 90).state).toBe("warning");
  expect(categorySpendingStatus(category, "2026-01", [], [expense], []).state).toBe("overspent");
  expect(categorySpendingStatus(category, "2026-02", [], [expense], []).state).toBe("overspent");
});

test("over-assigning makes ready to assign negative", () => {
  expect(readyToAssign("2026-01", [{ category_id: "food", month: "2026-01-01", amount: 110000 }], transactions)).toBe(-10000);
});

test("summarizes monthly cashflow without counting transfers and keeps total balance independent of month", () => {
  const accounts = [{ id: "a", name: "Bank", type: "other" as const }, { id: "b", name: "Reserve", type: "other" as const }];
  const january = dashboardSummary(accounts, transactions, "2026-01");
  expect(january).toMatchObject({ balance: 60000, income: 100000, expenses: 30000, cashflow: 70000 });
  expect([...january.expensesByCategory]).toEqual([["food", 30000]]);

  const february = dashboardSummary(accounts, transactions, "2026-02");
  expect(february).toMatchObject({ balance: 60000, income: 0, expenses: 10000, cashflow: -10000 });
  expect([...february.expensesByCategory]).toEqual([["food", 10000]]);
  expect(dashboardSummary([], [], "2026-03")).toMatchObject({ balance: 0, income: 0, expenses: 0, cashflow: 0 });
});

test("converts account balances and budget activity into the default currency", () => {
  const accounts = [
    { id: "usd", name: "Dollar account", type: "checking" as const, currency_code: "USD", exchange_rate: 55.5 },
    { id: "php", name: "Peso account", type: "cash" as const, currency_code: "PHP", exchange_rate: 1 },
  ];
  const ledger: Transaction[] = [
    { ...transactions[0], id: "usd-income", account_id: "usd", amount: 10000 },
    { ...transactions[2], id: "transfer", account_id: "usd", destination_account_id: "php", amount: 5000 },
    { ...transactions[3], id: "usd-expense", account_id: "usd", date: "2026-01-03", amount: 5000 },
    { ...transactions[3], id: "php-expense", account_id: "php", date: "2026-01-04", amount: 10000 },
  ];
  expect(accountBalance("php", ledger, accounts)).toBe(267500);
  expect(dashboardSummary(accounts, ledger, "2026-01", "PHP")).toMatchObject({
    balance: 267500, assets: 267500, income: 555000, expenses: 287500, cashflow: 267500,
  });
  expect(monthlyNetWorth(accounts, ledger, "2026-02", "PHP")).toEqual([
    { month: "2026-01", balance: 267500 },
    { month: "2026-02", balance: 267500 },
  ]);
  expect(categoryAvailable("food", "2026-01", assignments, ledger, accounts, "PHP")).toBe(-267500);
});

test("keeps historical reports, category availability, and transfer balances stable after a rate change", () => {
  const accounts = [
    { id: "usd", name: "Dollar account", type: "checking" as const, currency_code: "USD", exchange_rate: 55.5 },
    { id: "php", name: "Peso account", type: "cash" as const, currency_code: "PHP", exchange_rate: 1 },
  ];
  const ledger: Transaction[] = [
    { ...transactions[0], id: "income", account_id: "usd", amount: 10000, base_amount: 555000, exchange_rate_snapshot: 55.5, conversion_source: "recorded" },
    { ...transactions[1], id: "expense", account_id: "usd", amount: 2000, base_amount: 111000, exchange_rate_snapshot: 55.5, conversion_source: "recorded" },
    { ...transactions[2], id: "transfer", account_id: "usd", destination_account_id: "php", amount: 5000, base_amount: 277500, destination_amount: 277500, destination_base_amount: 277500, destination_exchange_rate_snapshot: 1, exchange_rate_snapshot: 55.5, conversion_source: "recorded" },
  ];
  const before = budgetReportData(accounts, [], ledger, "2026-01-01", "2026-01-31");
  const changedRates = accounts.map(account => account.id === "usd" ? { ...account, exchange_rate: 60 } : account);
  const after = budgetReportData(changedRates, [], ledger, "2026-01-01", "2026-01-31");
  expect(after.cashflow).toEqual(before.cashflow);
  expect(after.netWorthByType).toEqual(before.netWorthByType);
  expect(after.cashflow).toEqual([{ month: "2026-01", income: 555000, expenses: 111000, cashflow: 444000 }]);
  expect(categoryAvailable("food", "2026-01", assignments, ledger, changedRates, "PHP")).toBe(-91000);
  expect(readyToAssign("2026-01", [], ledger, changedRates, "PHP")).toBe(555000);
  expect(accountBalance("php", ledger, changedRates)).toBe(277500);
  expect(monthlyNetWorth(changedRates, ledger, "2026-01", "PHP").at(-1)?.balance).toBe(444000);
  expect(dashboardSummary(changedRates, ledger, "2026-01", "PHP").balance).toBe(457500);
});

test("historical net worth and account-goal pace use the destination transfer conversion", () => {
  const accounts = [
    { id: "usd", name: "Dollar account", type: "checking" as const, currency_code: "USD", exchange_rate: 55.5 },
    { id: "jpy", name: "Yen account", type: "savings" as const, currency_code: "JPY", exchange_rate: 0.37 },
  ];
  const transfer: Transaction = {
    ...transactions[2],
    id: "cross-currency-transfer",
    account_id: "usd",
    destination_account_id: "jpy",
    amount: 101,
    date: "2026-01-10",
    base_amount: 5606,
    destination_amount: 152,
    destination_base_amount: 5624,
    exchange_rate_snapshot: 55.5,
    destination_exchange_rate_snapshot: 0.37,
    conversion_source: "recorded",
  };
  const changedRates = accounts.map(account => ({
    ...account,
    exchange_rate: account.id === "usd" ? 80 : 0.5,
  }));
  const report = budgetReportData(accounts, [], [transfer], "2026-01-01", "2026-01-31");
  expect(report.netWorthByType).toEqual([{ month: "2026-01", checking: -5606, savings: 5624 }]);
  expect(budgetReportData(changedRates, [], [transfer], "2026-01-01", "2026-01-31").netWorthByType).toEqual(report.netWorthByType);
  expect(monthlyNetWorth(changedRates, [transfer], "2026-01", "PHP").at(-1)?.balance).toBe(18);
  expect(savingsGoalMetrics({
    id: "emergency", name: "Emergency fund", target_amount: 100000, deadline: "2026-12-31",
    category_id: null, account_id: "jpy", archived_at: null, created_at: "2025-01-01T00:00:00Z",
  }, [], [transfer], "2026-01-15", accounts, "PHP").monthlyPace).toBe(1874);
});

test("groups six cashflow months across years, fills gaps, and excludes transfers and out-of-range transactions", () => {
  const series = monthlyCashflow([
    ...transactions,
    { ...transactions[0], date: "2025-08-31" },
    { ...transactions[0], date: "2025-09-01", amount: 50000 },
    { ...transactions[0], date: "2026-03-01" },
  ], "2026-02");
  expect(series).toEqual([
    { month: "2025-09", income: 50000, expenses: 0, cashflow: 50000 },
    { month: "2025-10", income: 0, expenses: 0, cashflow: 0 },
    { month: "2025-11", income: 0, expenses: 0, cashflow: 0 },
    { month: "2025-12", income: 0, expenses: 0, cashflow: 0 },
    { month: "2026-01", income: 100000, expenses: 30000, cashflow: 70000 },
    { month: "2026-02", income: 0, expenses: 10000, cashflow: -10000 },
  ]);
  expect(monthlyCashflow([], "2024-03").map(month => month.month)).toEqual([
    "2023-10", "2023-11", "2023-12", "2024-01", "2024-02", "2024-03",
  ]);
});

test("reconstructs month-end net worth with transfers, liabilities, adjustments and future transactions", () => {
  const accounts = [{ id: "a", name: "Bank", type: "checking" as const }, { id: "b", name: "Loan", type: "loan" as const }];
  const ledger: Transaction[] = [
    ...transactions,
    { ...transactions[0], id: "debt", account_id: "b", kind: "adjustment", adjustment_direction: "decrease", amount: 40000, date: "2025-12-01" },
    { ...transactions[0], id: "future", date: "2026-03-01", amount: 999999 },
  ];
  expect(monthlyNetWorth(accounts, ledger, "2026-02")).toEqual([
    { month: "2025-12", balance: -40000 },
    { month: "2026-01", balance: 30000 },
    { month: "2026-02", balance: 20000 },
  ]);
  expect(monthlyNetWorth(accounts, ledger, "2025-11")).toEqual([]);
  expect(monthlyNetWorth([], ledger, "2026-02")).toEqual([]);
});

test("builds date-bounded report series while excluding transfers from spending and cashflow", () => {
  const accounts = [
    { id: "bank", name: "Bank", type: "checking" as const },
    { id: "reserve", name: "Reserve", type: "savings" as const },
  ];
  const categories = [{ id: "food", name: "Food", group_id: "needs", description: "", notes: "", target_amount: null, target_period: null }];
  const ledger: Transaction[] = [
    { ...transactions[0], id: "salary", account_id: "bank", date: "2026-01-01", amount: 10000 },
    { ...transactions[2], id: "transfer", account_id: "bank", destination_account_id: "reserve", date: "2026-01-16", amount: 3000 },
    { ...transactions[1], id: "market", account_id: "bank", date: "2026-01-20", amount: 2000, payee: "Market" },
    { ...transactions[1], id: "coffee", account_id: "bank", date: "2026-02-10", amount: 1000, payee: "Coffee" },
    { ...transactions[1], id: "after", account_id: "bank", date: "2026-02-11", amount: 5000, payee: "After range" },
  ];
  const report = budgetReportData(accounts, categories, ledger, "2026-01-15", "2026-02-10");

  expect(report.months).toEqual(["2026-01", "2026-02"]);
  expect(report.cashflow).toEqual([
    { month: "2026-01", income: 0, expenses: 2000, cashflow: -2000 },
    { month: "2026-02", income: 0, expenses: 1000, cashflow: -1000 },
  ]);
  expect(report.categoryTrend).toEqual([
    { month: "2026-01", category_food: 2000 },
    { month: "2026-02", category_food: 1000 },
  ]);
  expect(report.topPayees).toEqual([{ payee: "Market", amount: 2000 }, { payee: "Coffee", amount: 1000 }]);
  expect(report.netWorthByType).toEqual([
    { month: "2026-01", checking: 5000, savings: 3000 },
    { month: "2026-02", checking: 4000, savings: 3000 },
  ]);
});

test("only reports category insights with a meaningful baseline in both months", () => {
  const categories = ["food", "travel", "new"].map(id => ({ id, name: id, group_id: "g", description: "", notes: "", target_amount: null, target_period: null }));
  expect(spendingInsights(categories, new Map([["food", 132], ["travel", 50], ["new", 10]]), new Map([["food", 100], ["travel", 100]]))).toEqual([
    "food is 32% higher than last month.", "travel is 50% lower than last month.",
  ]);
  expect(spendingInsights(categories, new Map(), new Map([["food", 100]]))).toEqual([]);
});

test("tracks liabilities, loan funding, repayments and adjustments without changing cashflow", () => {
  const accounts = [
    { id: "bank", name: "Bank", type: "checking" as const },
    { id: "loan", name: "Loan", type: "loan" as const },
  ];
  const base = transactions[0];
  const ledger: Transaction[] = [
    { ...base, id: "opening", account_id: "loan", kind: "adjustment", adjustment_direction: "decrease", amount: 100000 },
    { ...base, id: "funding", account_id: "loan", destination_account_id: "bank", kind: "transfer", budget_effect: "loan_disbursement", amount: 50000 },
    { ...base, id: "payment", account_id: "bank", destination_account_id: "loan", kind: "transfer", budget_effect: "loan_repayment", category_id: "food", amount: 10000 },
    { ...base, id: "charge", account_id: "loan", kind: "expense", category_id: "food", amount: 1000 },
  ];
  expect(accountBalance("loan", ledger)).toBe(-141000);
  expect(accountBalance("bank", ledger)).toBe(40000);
  expect(dashboardSummary(accounts, ledger, "2026-01")).toMatchObject({ assets: 40000, liabilities: 141000, balance: -101000, income: 0, expenses: 1000 });
  expect(readyToAssign("2026-01", assignments, ledger)).toBe(30000);
  expect(categoryAvailable("food", "2026-01", assignments, ledger)).toBe(9000);
  expect(monthlyCashflow(ledger, "2026-01")[5]).toMatchObject({ income: 0, expenses: 1000 });
  const reclassified = [{ ...accounts[0], type: "loan" as const }, { ...accounts[1], type: "other" as const }];
  expect(dashboardSummary(reclassified, ledger, "2026-01")).toEqual(dashboardSummary(accounts, ledger, "2026-01"));
  expect(readyToAssign("2026-01", assignments, ledger)).toBe(30000);
});

test("derives goal progress, monthly contribution, pace, status, and projected completion from a category", () => {
  const goal = {
    id: "vacation", name: "Vacation", target_amount: 120000, deadline: "2026-03-31",
    category_id: "travel", account_id: null, archived_at: null, created_at: "2025-01-01T00:00:00Z",
  };
  const goalAssignments = ["2025-11", "2025-12", "2026-01"].map(month => ({
    category_id: "travel", month: `${month}-01`, amount: 20000,
  }));
  expect(savingsGoalMetrics(goal, goalAssignments, [], "2026-01-15")).toEqual({
    currentAmount: 60000,
    progress: 50,
    monthlyContribution: 20000,
    monthlyPace: 20000,
    projectedCompletion: "2026-04",
    status: "On track",
  });
});

test("derives account goal progress from balances and reports completed and overdue goals", () => {
  const goal = {
    id: "emergency", name: "Emergency fund", target_amount: 50000, deadline: "2025-12-31",
    category_id: null, account_id: "savings", archived_at: null, created_at: "2025-01-01T00:00:00Z",
  };
  const ledger: Transaction[] = [
    { ...transactions[0], id: "deposit", account_id: "savings", amount: 60000 },
    { ...transactions[0], id: "opening", account_id: "savings", kind: "adjustment", adjustment_direction: "increase", amount: 5000 },
  ];
  expect(savingsGoalMetrics(goal, [], ledger, "2026-01-15")).toMatchObject({
    currentAmount: 65000, progress: 100, monthlyContribution: 0, projectedCompletion: "2026-01", status: "Complete",
  });
  expect(savingsGoalMetrics({ ...goal, target_amount: 100000 }, [], ledger, "2026-01-15")).toMatchObject({
    currentAmount: 65000, progress: 65, monthlyContribution: 0, status: "Behind",
  });
});
