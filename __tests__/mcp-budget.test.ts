/**
 * @jest-environment node
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { createBudgetMcpServer } from "../lib/mcp-budget";

const mockTools: Record<string, (args: never) => Promise<{ content: { text: string }[] }>> = {};
const mockToolConfigs: Record<string, { inputSchema: { safeParse: (value: unknown) => { success: boolean } }; annotations: Record<string, boolean> }> = {};
jest.mock("@modelcontextprotocol/server", () => ({
  McpServer: class {
    registerTool(name: string, config: typeof mockToolConfigs[string], handler: typeof mockTools[string]) {
      mockToolConfigs[name] = config;
      mockTools[name] = handler;
    }
  },
}));

const data: Record<string, unknown[]> = {
  budget_accounts: [{ id: "account", name: "Cash", type: "cash", currency_code: "PHP", exchange_rate: "1" }],
  budget_categories: [{ id: "category", name: "Food", group_id: "group", description: "", notes: "", target_amount: null, target_period: null, warning_threshold: 75 }],
  budget_category_groups: [{ id: "group", name: "Needs" }],
  budget_assignments: [{ category_id: "category", month: "2026-12-01", amount: 5000 }],
  budget_transactions: [
    { id: "1", account_id: "account", destination_account_id: null, category_id: null, date: "2026-12-01", amount: 10000, kind: "income" },
    { id: "2", account_id: "account", destination_account_id: null, category_id: "category", date: "2026-12-02", amount: 2000, kind: "expense" },
  ],
  budget_preferences: [{ default_currency: "PHP" }],
};

function clientWith(errorTable?: string): SupabaseClient {
  const from = (table: string) => {
    const query = {
      select: () => query,
      order: () => query,
      range: async (start: number, end: number) => ({
        data: errorTable === table ? null : (data[table] ?? []).slice(start, end + 1),
        error: errorTable === table ? { message: "failed" } : null,
      }),
    };
    return query;
  };
  return { from } as unknown as SupabaseClient;
}

describe("budget MCP tools", () => {
  it("uses the budget calculations for balances and monthly availability", async () => {
    createBudgetMcpServer(clientWith());
    const accounts = JSON.parse((await mockTools.list_accounts({} as never)).content[0].text);
    expect(accounts[0].balance).toBe(8000);
    const budget = JSON.parse((await mockTools.get_budget({ month: "2026-12" } as never)).content[0].text);
    expect(budget.ready_to_assign).toBe(5000);
    expect(budget.categories[0]).toEqual(expect.objectContaining({ assigned: 5000, spent: 2000, available: 3000 }));
  });

  it("uses recorded conversions in budget tools after a manual rate change", async () => {
    const original = {
      accounts: data.budget_accounts,
      transactions: data.budget_transactions,
      assignments: data.budget_assignments,
    };
    data.budget_accounts = [{ id: "usd", name: "Dollar account", type: "checking", currency_code: "USD", exchange_rate: "60" }];
    data.budget_transactions = [{
      id: "income", account_id: "usd", destination_account_id: null, category_id: null,
      date: "2026-12-01", amount: 10000, base_amount: 555000, exchange_rate_snapshot: "55.5",
      exchange_rate_date: "2026-11-01T00:00:00Z", conversion_source: "recorded", kind: "income",
    }];
    data.budget_assignments = [];
    try {
      createBudgetMcpServer(clientWith());
      const budget = JSON.parse((await mockTools.get_budget({ month: "2026-12" } as never)).content[0].text);
      expect(budget.ready_to_assign).toBe(555000);
      const summary = JSON.parse((await mockTools.get_financial_summary({
        month: "2026-12", as_of: "2026-12-02T12:00:00Z",
      } as never)).content[0].text);
      expect(summary).toMatchObject({
        income: 555000,
        balance: 600000,
        account_balances: [{ currency: "USD", balance: 10000, balance_in_default_currency: 600000 }],
      });
    } finally {
      data.budget_accounts = original.accounts;
      data.budget_transactions = original.transactions;
      data.budget_assignments = original.assignments;
    }
  });

  it("surfaces database errors rather than returning an incomplete balance", async () => {
    createBudgetMcpServer(clientWith("budget_transactions"));
    await expect(mockTools.list_accounts({} as never)).rejects.toThrow("Could not load budget_transactions.");
  });

  it("returns transfer-safe financial facts in the configured currency for monthly review", async () => {
    createBudgetMcpServer(clientWith());
    const result = JSON.parse((await mockTools.get_financial_summary({
      month: "2026-12", timezone: "Asia/Manila", as_of: "2026-12-02T12:00:00Z",
    } as never)).content[0].text);

    expect(result).toMatchObject({
      period: { from: "2026-12-01", to: "2026-12-31", timezone: "Asia/Manila", as_of: "2026-12-02T12:00:00.000Z" },
      currency: "PHP",
      income: 10000,
      expenses: 2000,
      cashflow: 8000,
      savings_rate: 80,
      balance: 8000,
      assigned: 5000,
      available: 3000,
      ready_to_assign: 5000,
      account_balances: [{ id: "account", balance: 8000, balance_in_default_currency: 8000 }],
      data_quality: {
        accounts: "available", categories: "available", transaction_history: "available",
        transactions_in_period: "available", default_currency: "available",
      },
    });
    expect(result.alerts).toEqual([]);
  });

  it("supports exact date ranges, timezone-local as-of dates, and validated read-only contracts", async () => {
    createBudgetMcpServer(clientWith());
    const result = JSON.parse((await mockTools.get_financial_summary({
      from: "2026-12-01", to: "2026-12-03", timezone: "America/Los_Angeles",
      as_of: "2026-12-02T07:30:00Z",
    } as never)).content[0].text);

    expect(result.period).toMatchObject({
      from: "2026-12-01", to: "2026-12-03", timezone: "America/Los_Angeles",
      as_of: "2026-12-02T07:30:00.000Z",
    });
    expect(result).toMatchObject({ income: 10000, expenses: 0 });
    expect(mockToolConfigs.get_financial_summary.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(mockToolConfigs.get_budget_alerts.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(mockToolConfigs.get_financial_summary.inputSchema.safeParse({ month: "2026-12" }).success).toBe(true);
    expect(mockToolConfigs.get_budget_alerts.inputSchema.safeParse({ from: "2026-12-01" }).success).toBe(false);
  });

  it("reports due bills, category overspending, and account-level cash shortages", async () => {
    const original = {
      categories: data.budget_categories,
      recurring: data.budget_recurring_series,
      assignments: data.budget_assignments,
    };
    data.budget_categories = [{
      id: "category", name: "Food", group_id: "group", description: "", notes: "",
      target_amount: null, target_period: null, warning_threshold: 75,
    }];
    data.budget_recurring_series = [{
      id: "rent", account_id: "account", category_id: "category", kind: "expense", description: "Rent",
      payee: "Landlord", amount: 9000, start_date: "2026-11-04", end_date: null,
      frequency: "monthly", active: 1,
    }];
    data.budget_assignments = [{ category_id: "category", month: "2026-12-01", amount: 1000 }];
    try {
      createBudgetMcpServer(clientWith());
      const result = JSON.parse((await mockTools.get_budget_alerts({
        month: "2026-12", as_of: "2026-12-02T12:00:00Z",
      } as never)).content[0].text);
      expect(result.alerts).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: "category_budget", severity: "critical", available: -1000 }),
        expect.objectContaining({ type: "due_bill", due_date: "2026-12-04", amount: 9000, currency: "PHP" }),
        expect.objectContaining({ type: "potential_cash_shortage", current_balance: 8000, shortfall: 1000 }),
      ]));
    } finally {
      data.budget_categories = original.categories;
      data.budget_recurring_series = original.recurring;
      data.budget_assignments = original.assignments;
    }
  });

  it("marks absent financial records as missing rather than treating their zeroes as complete facts", async () => {
    const original = {
      accounts: data.budget_accounts,
      categories: data.budget_categories,
      transactions: data.budget_transactions,
      preferences: data.budget_preferences,
    };
    data.budget_accounts = [];
    data.budget_categories = [];
    data.budget_transactions = [];
    data.budget_preferences = [];
    try {
      createBudgetMcpServer(clientWith());
      const result = JSON.parse((await mockTools.get_financial_summary({
        month: "2026-12", as_of: "2026-12-02T12:00:00Z",
      } as never)).content[0].text);
      expect(result).toMatchObject({
        income: 0, expenses: 0, savings_rate: null,
        data_quality: {
          accounts: "missing", categories: "missing", transaction_history: "missing",
          transactions_in_period: "no_activity", default_currency: "missing",
        },
      });
      expect(result.warnings).toEqual(expect.arrayContaining([
        expect.stringContaining("No transaction history"),
        expect.stringContaining("Default currency preference is missing"),
      ]));
    } finally {
      data.budget_accounts = original.accounts;
      data.budget_categories = original.categories;
      data.budget_transactions = original.transactions;
      data.budget_preferences = original.preferences;
    }
  });
});
