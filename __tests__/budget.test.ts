import { accountBalance, categoryAvailable, parseAmount, parseBalance, readyToAssign, Transaction } from "../lib/budget";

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
