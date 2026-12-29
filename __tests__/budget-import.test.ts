import { accountBalance, categoryAvailable, creditCardPaymentMetrics } from "../lib/budget";
import {
  assignmentsToCsv,
  buildImportBackup,
  createBudgetBackup,
  mapGenericCsv,
  mapYnabCsv,
  parseDelimitedText,
  parseImportDate,
  parseMoney,
  repeatedRecordIndices,
  suggestCsvMapping,
  validateBudgetBackup,
} from "../lib/budget-import";

describe("budget import helpers", () => {
  it("parses escaped CSV fields, tabs, and line breaks", () => {
    expect(parseDelimitedText('Date,Payee,Memo\r\n2026-01-02,"Shop, Inc.","line 1\nline 2"').rows).toEqual([
      { Date: "2026-01-02", Payee: "Shop, Inc.", Memo: "line 1\nline 2" },
    ]);
    expect(parseDelimitedText("Date\tAmount\n2026-01-02\t1,25").rows[0].Amount).toBe("1,25");
  });

  it("uses locale-aware dates and preserves money in minor units", () => {
    expect(parseImportDate("31/12/2026", "en-GB")).toBe("2026-12-31");
    expect(parseImportDate("12/31/2026", "en-US")).toBe("2026-12-31");
    expect(parseMoney("1.234,56 €", "de-DE", "EUR")).toBe(123456);
    expect(parseMoney("(€12.34)", "en-US", "EUR")).toBe(-1234);
    expect(parseImportDate("31/02/2026", "en-GB")).toBeNull();
  });

  it("suggests mappings and reports invalid generic rows without inventing values", () => {
    const table = parseDelimitedText("Transaction Date,Account Name,Payee,Amount,Category\n2026-05-10,Checking,Cafe,12.00,Food\nno-date,,Shop,,");
    const mapping = suggestCsvMapping(table.headers);
    const preview = mapGenericCsv(table, mapping, "en-US", "USD");
    expect(mapping).toMatchObject({ date: "Transaction Date", account: "Account Name", amount: "Amount" });
    expect(preview.records[0]).toMatchObject({ date: "2026-05-10", account: "Checking", amount: 1200, kind: "expense" });
    expect(preview.errors).toHaveLength(1);
    expect(preview.records[0].category).toBe("Food");
  });

  it("normalizes YNAB register inflows and reports missing plan omissions", () => {
    const register = parseDelimitedText("Account,Date,Payee,Category Group/Category,Outflow,Inflow\nChecking,2026-06-01,Paycheck,Income:Paychecks,,2500.00\nChecking,2026-06-02,Market,Food:Groceries,25.00,\nChecking,2026-06-03,Transfer: Card,Transfer: Card,500.00,\nCard,2026-06-03,Transfer: Checking,Transfer: Checking,,500.00");
    const plan = parseDelimitedText("Month,Category Group/Category,Budgeted,Activity,Available\n2026-05,Food:Groceries,1200.00,-800.00,400.00");
    const preview = mapYnabCsv(register, plan, "en-US", "USD");
    expect(preview.records.map(record => [record.kind, record.amount])).toEqual([["income", 250000], ["expense", 2500], ["transfer", 50000]]);
    expect(preview.records).toHaveLength(3);
    expect(preview.records[2]).toMatchObject({ kind: "transfer", account: "Checking", destination: "Card" });
    expect(preview.assignments).toEqual([{ group: "Food", category: "Groceries", month: "2026-05-01", amount: 120000, available: 40000, activity: -80000 }]);
    expect(preview.omitted[0]).toMatch(/targets or notes/);
  });

  it("restores a funded card purchase and linked payment without double-counting transfer spending", () => {
    const preview = {
      source: "ynab" as const,
      records: [
        { source_row: 2, date: "2026-01-01", account: "Checking", payee: "Opening", amount: 500000, kind: "income" as const, category: "", group: "", destination: "", budget_effect: "none" as const, fingerprint: "opening" },
        { source_row: 3, date: "2026-01-02", account: "Card", payee: "Groceries", amount: 80000, kind: "expense" as const, category: "Groceries", group: "Food", destination: "", budget_effect: "none" as const, fingerprint: "purchase" },
        { source_row: 4, date: "2026-01-03", account: "Checking", payee: "Payment", amount: 50000, kind: "transfer" as const, category: "", group: "", destination: "Card", budget_effect: "none" as const, fingerprint: "payment" },
      ],
      assignments: [
        { group: "Food", category: "Groceries", month: "2026-01-01", amount: 120000, available: 40000, activity: -80000 },
      ],
      categories: [{ group: "Food", name: "Groceries" }],
      duplicateIndices: [],
      errors: [],
      warnings: [],
      omitted: [],
    };
    const backup = buildImportBackup(preview, {
      currency: "PHP", locale: "en-PH", firstDayOfWeek: 1,
      accountTypes: { Checking: "checking", Card: "credit_card" },
      now: "2026-01-31T00:00:00.000Z",
    });
    const account = backup.data.accounts.find(item => item.name === "Checking")!;
    const card = backup.data.accounts.find(item => item.name === "Card")!;
    const category = backup.data.categories[0];
    expect(backup.data.transactions).toHaveLength(3);
    expect(backup.data.transactions.filter(item => item.kind === "transfer")).toHaveLength(1);
    expect(backup.data.transactions.find(item => item.kind === "transfer")).toMatchObject({ budget_effect: "credit_card_payment", destination_account_id: card.id });
    expect(accountBalance(account.id, backup.data.transactions, backup.data.accounts)).toBe(450000);
    expect(accountBalance(card.id, backup.data.transactions, backup.data.accounts)).toBe(-30000);
    expect(categoryAvailable(category.id, "2026-01", backup.data.assignments, backup.data.transactions)).toBe(40000);
    expect(creditCardPaymentMetrics("2026-01", backup.data.accounts, backup.data.categories, backup.data.assignments, backup.data.transactions, "PHP")[0]).toMatchObject({ owed: 30000, reserved: 30000 });
  });

  it("marks possible repeated rows for review and exports monthly budget activity", () => {
    const preview = mapGenericCsv(
      parseDelimitedText("Date,Account,Payee,Amount,Category\n2026-05-10,Checking,Cafe,12.00,Food\n2026-05-10,Checking,Cafe,12.00,Food"),
      { date: "Date", account: "Account", payee: "Payee", amount: "Amount", category: "Category" },
      "en-US", "USD",
    );
    expect(repeatedRecordIndices(preview.records)).toEqual([1]);
    expect(assignmentsToCsv(
      [{ category_id: "food", month: "2026-05-01", amount: 1200 }],
      [{ id: "food", name: "Food", group_id: "group", description: "", notes: "", target_amount: null, target_period: null }],
      [{ id: "group", name: "Needs" }],
      [{ id: "purchase", account_id: "cash", destination_account_id: null, category_id: "food", date: "2026-05-10", description: "Market", payee: "Market", amount: 300, kind: "expense" }],
    )).toContain('"2026-05-01","Needs","Food","12.00","-3.00","9.00"');
  });

  it("rejects unsupported or internally inconsistent native backups", () => {
    const backup = createBudgetBackup({
      accounts: [], category_groups: [], categories: [], assignments: [], transactions: [],
      savings_goals: [], recurring_series: [], recurring_occurrences: [], loan_schedules: [], preferences: null,
    });
    expect(validateBudgetBackup(backup).valid).toBe(true);
    expect(validateBudgetBackup({ ...backup, version: 2 }).errors[0]).toMatch(/Unsupported backup version/);
    expect(validateBudgetBackup({
      ...backup,
      data: { ...backup.data, categories: [{ id: "category", group_id: "missing" }] as never[] },
    })).toMatchObject({ valid: false, missingReferences: ["categories[0].group_id"] });
  });
});
