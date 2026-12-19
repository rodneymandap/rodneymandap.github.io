import { RecurringSeries, upcomingBillsTotal, upcomingOccurrences } from "../lib/recurring";

const series: RecurringSeries = {
  id: "rent", account_id: "bank", category_id: "housing", kind: "expense", description: "Rent",
  payee: "Landlord", amount: 10000, start_date: "2024-01-31", end_date: null, frequency: "monthly", active: 1,
};

test("keeps month-end and leap-year schedules anchored to the original day", () => {
  expect(upcomingOccurrences([series], [], "2024-02-01").map(item => item.date)).toEqual(["2024-02-29"]);
  expect(upcomingOccurrences([series], [{ series_id: "rent", scheduled_date: "2024-02-29", status: "confirmed", amount: null, description: null }], "2024-03-01", 31).map(item => item.date)).toEqual(["2024-03-31"]);
  expect(upcomingOccurrences([{ ...series, start_date: "2024-02-29", frequency: "yearly" }], [], "2025-02-01").map(item => item.date)).toEqual(["2025-02-28"]);
});

test("applies end dates, skips, edits, and excludes income from converted bill totals", () => {
  const items = upcomingOccurrences([
    { ...series, start_date: "2024-01-01", end_date: "2024-02-01" },
    { ...series, id: "salary", kind: "income", category_id: null, start_date: "2024-01-01" },
  ], [{ series_id: "rent", scheduled_date: "2024-02-01", status: "pending", amount: 2500, description: "Updated" }], "2024-02-01", 29);
  expect(items.map(item => item.description)).toEqual(["Updated", "Rent"]);
  expect(upcomingBillsTotal(items, [{ id: "bank", name: "Bank", type: "checking", currency_code: "USD", exchange_rate: 2 }], "PHP")).toBe(5000);
  expect(upcomingOccurrences([series], [{ series_id: "rent", scheduled_date: "2024-02-29", status: "skipped", amount: null, description: null }], "2024-02-01")).toEqual([]);
});

test("shows the earliest unresolved overdue occurrence and upcoming weekly items", () => {
  const weekly = { ...series, start_date: "2026-01-01", frequency: "weekly" as const, end_date: "2026-02-05" };
  const items = upcomingOccurrences([weekly], [
    { series_id: "rent", scheduled_date: "2026-01-08", status: "confirmed", amount: null, description: null },
    { series_id: "rent", scheduled_date: "2026-01-15", status: "skipped", amount: null, description: null },
  ], "2026-01-30");
  expect(items.map(item => item.date)).toEqual(["2026-01-22", "2026-02-05"]);
  expect(upcomingOccurrences([{ ...weekly, active: 0 }], [], "2026-01-30")).toEqual([]);
});
