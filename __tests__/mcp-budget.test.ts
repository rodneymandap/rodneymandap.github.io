/**
 * @jest-environment node
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { createBudgetMcpServer } from "../lib/mcp-budget";

const mockTools: Record<string, (args: never) => Promise<{ content: { text: string }[] }>> = {};
jest.mock("@modelcontextprotocol/server", () => ({
  McpServer: class {
    registerTool(name: string, _config: unknown, handler: typeof mockTools[string]) {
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
});
