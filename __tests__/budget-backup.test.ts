import { validateBudgetBackup } from "../lib/budget-backup";

const cash = "00000000-0000-4000-8000-000000000001";
const card = "00000000-0000-4000-8000-000000000002";
const group = "00000000-0000-4000-8000-000000000003";
const groceries = "00000000-0000-4000-8000-000000000004";
const payment = "00000000-0000-4000-8000-000000000005";

function backup() {
  return {
    format: "budget-tracker-backup",
    schema_version: 1,
    exported_at: "2026-12-29T00:00:00.000Z",
    data: {
      accounts: [
        { id: cash, name: "Checking", type: "checking", currency_code: "PHP", exchange_rate: "1", exchange_rate_updated_at: "2026-12-01T00:00:00.000Z", statement_balance: null, statement_minimum_due: null, statement_date: null, statement_due_date: null, credit_limit: null, icon: "wallet", color: "emerald", user_id: "not-exported" },
        { id: card, name: "Card", type: "credit_card", currency_code: "PHP", exchange_rate: "1", exchange_rate_updated_at: "2026-12-01T00:00:00.000Z", statement_balance: null, statement_minimum_due: null, statement_date: null, statement_due_date: null, credit_limit: null, icon: "wallet", color: "emerald" },
      ],
      category_groups: [{ id: group, name: "General", sort_order: 0, system_key: null }],
      categories: [
        { id: groceries, name: "Groceries", icon: "cart", color: "blue", group_id: group, description: "", notes: "", target_amount: null, target_period: null, warning_threshold: 75, sort_order: 0, credit_card_account_id: null },
        { id: payment, name: "Card payment", icon: "tag", color: "blue", group_id: group, description: "", notes: "", target_amount: null, target_period: null, warning_threshold: 75, sort_order: 1, credit_card_account_id: card },
      ],
      transactions: [
        { id: "00000000-0000-4000-8000-000000000006", account_id: cash, destination_account_id: null, category_id: null, date: "2026-12-01", description: "Opening", payee: null, amount: 500000, kind: "adjustment", adjustment_direction: "increase", budget_effect: "none", base_amount: 500000, exchange_rate_snapshot: "1", exchange_rate_date: "2026-12-01T00:00:00.000Z", conversion_source: "recorded", destination_amount: null, destination_base_amount: null, destination_exchange_rate_snapshot: null, destination_exchange_rate_date: null, recurring_series_id: null, recurring_scheduled_date: null, protected_reason: "opening_balance", credit_card_reserve_eligible: false },
        { id: "00000000-0000-4000-8000-000000000007", account_id: card, destination_account_id: null, category_id: groceries, date: "2026-12-10", description: "Purchase", payee: "Store", amount: 80000, kind: "expense", adjustment_direction: null, budget_effect: "none", base_amount: 80000, exchange_rate_snapshot: "1", exchange_rate_date: "2026-12-10T00:00:00.000Z", conversion_source: "recorded", destination_amount: null, destination_base_amount: null, destination_exchange_rate_snapshot: null, destination_exchange_rate_date: null, recurring_series_id: null, recurring_scheduled_date: null, protected_reason: null, credit_card_reserve_eligible: true },
        { id: "00000000-0000-4000-8000-000000000008", account_id: cash, destination_account_id: card, category_id: null, date: "2026-12-20", description: "Payment", payee: null, amount: 50000, kind: "transfer", adjustment_direction: null, budget_effect: "credit_card_payment", base_amount: 50000, exchange_rate_snapshot: "1", exchange_rate_date: "2026-12-20T00:00:00.000Z", conversion_source: "recorded", destination_amount: 50000, destination_base_amount: 50000, destination_exchange_rate_snapshot: "1", destination_exchange_rate_date: "2026-12-20T00:00:00.000Z", recurring_series_id: null, recurring_scheduled_date: null, protected_reason: null, credit_card_reserve_eligible: false },
      ],
      assignments: [{ category_id: groceries, month: "2026-12-01", amount: 120000 }, { category_id: payment, month: "2026-12-01", amount: 30000 }],
      preferences: [{ default_currency: "PHP", locale: "en-PH", first_day_of_week: 1 }],
      recurring_series: [],
      recurring_occurrences: [],
      loan_schedules: [],
      savings_goals: [],
    },
  };
}

test("previews a complete backup and excludes owner identifiers", () => {
  const preview = validateBudgetBackup(backup());

  expect(preview.errors).toEqual([]);
  expect(preview.duplicates).toEqual([]);
  expect(preview.missingReferences).toEqual([]);
  expect(preview.accounts.map(({ name, balance }) => ({ name, balance }))).toEqual([
    { name: "Checking", balance: 450000 },
    { name: "Card", balance: -30000 },
  ]);
  expect(preview.backup?.data.accounts[0]).not.toHaveProperty("user_id");
});

test("rejects unsupported schema versions, duplicate IDs and missing account references", () => {
  const unsupported = validateBudgetBackup({ ...backup(), schema_version: 2 });
  expect(unsupported.backup).toBeNull();
  expect(unsupported.errors[0]).toContain("schema version 1");

  const repeated = backup();
  repeated.data.accounts.push({ ...repeated.data.accounts[0] });
  const duplicatePreview = validateBudgetBackup(repeated);
  expect(duplicatePreview.backup).toBeNull();
  expect(duplicatePreview.duplicates[0]).toContain("accounts: duplicate id");

  const broken = backup();
  broken.data.transactions[2].destination_account_id = "00000000-0000-4000-8000-000000000099";
  const missingReferencePreview = validateBudgetBackup(broken);
  expect(missingReferencePreview.backup).toBeNull();
  expect(missingReferencePreview.missingReferences[0]).toContain("destination_account_id");

  const malformedRecord = backup();
  Object.assign(malformedRecord.data.transactions[0], { amount: "1e2" });
  const invalidRecordPreview = validateBudgetBackup(malformedRecord);
  expect(invalidRecordPreview.backup).toBeNull();
  expect(invalidRecordPreview.errors).toContain("transactions[1] has an invalid amount.");
});
