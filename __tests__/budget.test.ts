import { accountBalance, categoryAvailable, dashboardSummary, monthlyCashflow, parseAmount, parseBalance, readyToAssign, Transaction } from "../lib/budget";

const transactions: Transaction[] = [
  { id: "1", kind: "income", account_id: "a", destination_account_id: null, category_id: null, date: "2026-01-01", amount: 100000, description: "Pay" },
  { id: "2", kind: "expense", account_id: "a", destination_account_id: null, category_id: "food", date: "2026-01-10", amount: 30000, description: "Food" },
  { id: "3", kind: "transfer", account_id: "a", destination_account_id: "b", category_id: null, date: "2026-01-15", amount: 20000, description: "Transfer" },
  { id: "4", kind: "expense", account_id: "b", destination_account_id: null, category_id: "food", date: "2026-02-01", amount: 10000, description: "Food" },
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

test("over-assigning makes ready to assign negative", () => {
  expect(readyToAssign("2026-01", [{ category_id: "food", month: "2026-01-01", amount: 110000 }], transactions)).toBe(-10000);
});

test("summarizes monthly cashflow without counting transfers and keeps total balance independent of month", () => {
  const accounts = [{ id: "a", name: "Bank" }, { id: "b", name: "Reserve" }];
  const january = dashboardSummary(accounts, transactions, "2026-01");
  expect(january).toMatchObject({ balance: 60000, income: 100000, expenses: 30000, cashflow: 70000 });
  expect([...january.expensesByCategory]).toEqual([["food", 30000]]);

  const february = dashboardSummary(accounts, transactions, "2026-02");
  expect(february).toMatchObject({ balance: 60000, income: 0, expenses: 10000, cashflow: -10000 });
  expect([...february.expensesByCategory]).toEqual([["food", 10000]]);
  expect(dashboardSummary([], [], "2026-03")).toMatchObject({ balance: 0, income: 0, expenses: 0, cashflow: 0 });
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
