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
  budget_loan_schedules: [],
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
  it("separates card statements, ledger payments and unreconciled installment estimates", async () => {
    const original = { accounts: data.budget_accounts, transactions: data.budget_transactions, schedules: data.budget_loan_schedules };
    data.budget_accounts = [
      { id: "bank", name: "Bank", type: "checking", currency_code: "USD", exchange_rate: "1" },
      { id: "card", name: "Card", type: "credit_card", currency_code: "USD", exchange_rate: "1", statement_balance: 10000, statement_minimum_due: 1000, statement_date: "2026-11-30", statement_due_date: "2026-12-20", credit_limit: 50000 },
      { id: "loan", name: "Loan", type: "loan", currency_code: "USD", exchange_rate: "1" },
      { id: "missing", name: "New card", type: "credit_card", currency_code: "USD", exchange_rate: "1" },
    ];
    data.budget_transactions = [
      { id: "purchase", account_id: "card", kind: "expense", date: "2026-12-01", amount: 12000 },
      { id: "payment", account_id: "bank", destination_account_id: "card", destination_amount: 3000, kind: "transfer", date: "2026-12-10", amount: 3000 },
      { id: "refund", account_id: "card", kind: "income", date: "2026-12-11", amount: 500 },
      { id: "future", account_id: "bank", destination_account_id: "card", destination_amount: 1000, kind: "transfer", date: "2026-12-31", amount: 1000 },
      { id: "partial", account_id: "bank", destination_account_id: "loan", destination_amount: 2000, kind: "transfer", date: "2026-12-10", amount: 2000 },
    ];
    data.budget_loan_schedules = [{
      account_id: "loan", principal: 10000, annual_rate_bps: 0, term_months: 2, first_due_date: "2026-12-24",
      installments: [{ due_date: "2026-12-24", payment: 5000 }, { due_date: "2027-01-24", payment: 5000 }],
    }];
    try {
      createBudgetMcpServer(clientWith());
      const get = async (as_of: string) => JSON.parse((await mockTools.get_liabilities({ as_of } as never)).content[0].text);
      const result = await get("2026-12-24T12:00:00Z");
      expect(mockToolConfigs.get_liabilities.annotations).toMatchObject({ readOnlyHint: true });
      expect(result.liabilities).toHaveLength(3);
      expect(result.liabilities[0]).toMatchObject({
        account_id: "card", currency: "USD", current_balance: -8500, outstanding_balance: 8500,
        statement: { balance: 10000, minimum_due: 1000, credit_limit: 50000, stale: true, missing_fields: [] },
        recorded_payments: [{ transaction_id: "payment", amount: 3000 }],
      });
      expect(result.liabilities[1]).toMatchObject({
        recorded_payments: [{ transaction_id: "partial", amount: 2000 }],
        schedule: { status: "estimated_not_reconciled", remaining_scheduled_terms: 2, maturity_date: "2027-01-24", monthly_obligation_freed_after_maturity: 5000 },
      });
      expect(result.liabilities[2].statement.missing_fields).toEqual(["statement_balance", "statement_minimum_due", "statement_date", "statement_due_date", "credit_limit"]);
      const matured = await get("2027-01-25T12:00:00Z");
      expect(matured.liabilities[1].schedule).toMatchObject({ installments: [], remaining_scheduled_terms: 0, maturity_date: "2027-01-24", monthly_obligation_freed_after_maturity: null });
      const beforeStatement = await get("2026-11-01T00:00:00Z");
      expect(beforeStatement.liabilities[0].statement).toMatchObject({ balance: null, minimum_due: null });
    } finally {
      data.budget_accounts = original.accounts;
      data.budget_transactions = original.transactions;
      data.budget_loan_schedules = original.schedules;
    }
  });

  it("uses the budget calculations for balances and monthly availability", async () => {
    createBudgetMcpServer(clientWith());
    const accounts = JSON.parse((await mockTools.list_accounts({} as never)).content[0].text);
    expect(accounts[0].balance).toBe(8000);
    const budget = JSON.parse((await mockTools.get_budget({ month: "2026-12" } as never)).content[0].text);
    expect(budget.ready_to_assign).toBe(5000);
    expect(budget.categories[0]).toEqual(expect.objectContaining({ assigned: 5000, spent: 2000, available: 3000 }));
  });

  it("returns card reserves and distinct unfunded-debt alerts from shared budget calculations", async () => {
    const original = {
      accounts: data.budget_accounts,
      categories: data.budget_categories,
      assignments: data.budget_assignments,
      transactions: data.budget_transactions,
    };
    data.budget_accounts = [
      { id: "bank", name: "Bank", type: "checking", currency_code: "PHP", exchange_rate: "1" },
      { id: "card", name: "Travel Card", type: "credit_card", currency_code: "PHP", exchange_rate: "1" },
    ];
    data.budget_categories = [
      { id: "food", name: "Groceries", group_id: "needs", description: "", notes: "", target_amount: null, target_period: null, warning_threshold: 75 },
      { id: "payment", name: "Travel Card internal", group_id: "cards", description: "", notes: "", target_amount: null, target_period: null, warning_threshold: 75, credit_card_account_id: "card" },
    ];
    data.budget_assignments = [{ category_id: "food", month: "2026-12-01", amount: 50000 }];
    data.budget_transactions = [
      { id: "income", account_id: "bank", kind: "income", date: "2026-12-01", amount: 100000 },
      { id: "purchase", account_id: "card", category_id: "food", kind: "expense", date: "2026-12-02", amount: 100000, credit_card_reserve_eligible: true },
    ];
    try {
      createBudgetMcpServer(clientWith());
      const budget = JSON.parse((await mockTools.get_budget({ month: "2026-12" } as never)).content[0].text);
      expect(budget.credit_card_payments).toEqual([expect.objectContaining({
        account_id: "card", category_id: "payment", reserved: 50000, owed: 100000, unfunded: 50000,
      })]);
      expect(budget.categories.find((category: { id: string }) => category.id === "payment")).toEqual(expect.objectContaining({
        name: "Travel Card Payment", reserved: 50000, owed: 100000, unfunded: 50000, available: 50000,
      }));
      const alerts = JSON.parse((await mockTools.get_budget_alerts({ month: "2026-12", as_of: "2026-12-31T12:00:00Z" } as never)).content[0].text);
      expect(alerts.alerts).toContainEqual(expect.objectContaining({
        type: "credit_card_reserve_shortfall", account: "Travel Card", unfunded_remainder: 50000,
      }));
      expect(alerts.alerts).not.toContainEqual(expect.objectContaining({ type: "potential_cash_shortage" }));
    } finally {
      data.budget_accounts = original.accounts;
      data.budget_categories = original.categories;
      data.budget_assignments = original.assignments;
      data.budget_transactions = original.transactions;
    }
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

  it("uses preview confirmation and idempotency contracts for transaction writes", async () => {
    const rpcCalls: Array<{ name: string; args: unknown }> = [];
    const writeClient = {
      rpc: async (name: string, args: unknown) => {
        rpcCalls.push({ name, args });
        if (name === "preview_budget_mcp_create_transaction") {
          return { data: { ok: true, confirmation_required: true, confirmation_token: "00000000-0000-4000-8000-000000000001" }, error: null };
        }
        if (name === "preview_budget_mcp_update_transaction") {
          return { data: { ok: true, confirmation_required: true, confirmation_token: "00000000-0000-4000-8000-000000000005" }, error: null };
        }
        return { data: { ok: true, result: { transaction_id: "00000000-0000-4000-8000-000000000002" }, idempotent_replay: false }, error: null };
      },
    } as unknown as SupabaseClient;
    createBudgetMcpServer(writeClient);
    const payload = {
      account_id: "00000000-0000-4000-8000-000000000003",
      category_id: "00000000-0000-4000-8000-000000000004",
      date: "2026-12-24",
      description: "Groceries",
      amount: 1500,
      kind: "expense",
    };
    expect(mockToolConfigs.preview_create_transaction.annotations).toMatchObject({ readOnlyHint: true });
    expect(mockToolConfigs.confirm_create_transaction.annotations).toMatchObject({ readOnlyHint: false });
    expect(mockToolConfigs.preview_update_transaction.annotations).toMatchObject({ readOnlyHint: true });
    expect(mockToolConfigs.confirm_update_transaction.annotations).toMatchObject({ readOnlyHint: false });
    expect(mockToolConfigs.preview_create_transaction.inputSchema.safeParse(payload).success).toBe(true);
    expect(mockToolConfigs.preview_create_transaction.inputSchema.safeParse({ ...payload, kind: "income", category_id: payload.category_id }).success).toBe(false);

    await mockTools.preview_create_transaction(payload as never);
    await mockTools.confirm_create_transaction({
      confirmation_token: "00000000-0000-4000-8000-000000000001",
      idempotency_key: "create-grocery-001",
      payload,
    } as never);
    const updatePayload = {
      transaction_id: "00000000-0000-4000-8000-000000000002",
      account_id: "00000000-0000-4000-8000-000000000003",
      currency: "USD",
      category_id: "00000000-0000-4000-8000-000000000004",
      date: "2026-12-24",
      description: "Groceries",
      payee: "Example",
      amount: 1700,
      kind: "expense",
    };
    expect(mockToolConfigs.preview_update_transaction.inputSchema.safeParse(updatePayload).success).toBe(true);
    await mockTools.preview_update_transaction(updatePayload as never);
    await mockTools.confirm_update_transaction({
      confirmation_token: "00000000-0000-4000-8000-000000000005",
      idempotency_key: "update-grocery-001",
      payload: updatePayload,
    } as never);
    expect(rpcCalls).toEqual([
      { name: "preview_budget_mcp_create_transaction", args: { p_payload: payload } },
      {
        name: "execute_budget_mcp_create_transaction",
        args: {
          p_confirmation_token: "00000000-0000-4000-8000-000000000001",
          p_idempotency_key: "create-grocery-001",
          p_payload: payload,
        },
      },
      { name: "preview_budget_mcp_update_transaction", args: { p_payload: updatePayload } },
      {
        name: "execute_budget_mcp_update_transaction",
        args: {
          p_confirmation_token: "00000000-0000-4000-8000-000000000005",
          p_idempotency_key: "update-grocery-001",
          p_payload: updatePayload,
        },
      },
    ]);
  });

  it("returns actionable authorization errors when transaction write grants are missing or revoked", async () => {
    const writeClient = {
      rpc: async (name: string) => ({
        data: {
          ok: false,
          error: {
            code: "authentication",
            message: name.startsWith("preview_")
              ? "This OAuth client is not authorized for the resource."
              : "The write grant is missing or revoked.",
          },
        },
        error: null,
      }),
    } as unknown as SupabaseClient;
    createBudgetMcpServer(writeClient);
    const payload = {
      account_id: "00000000-0000-4000-8000-000000000003",
      date: "2026-12-24",
      amount: 1500,
      kind: "income",
    };
    const preview = JSON.parse((await mockTools.preview_create_transaction(payload as never)).content[0].text);
    expect(preview).toEqual({
      ok: false,
      error: {
        code: "authorization",
        message: "Ask the budget owner to enable transaction creation for this app in Budget connections, then reconnect.",
      },
    });
    const confirmation = JSON.parse((await mockTools.confirm_create_transaction({
      confirmation_token: "00000000-0000-4000-8000-000000000001",
      idempotency_key: "create-grocery-002",
      payload,
    } as never)).content[0].text);
    expect(confirmation.error).toEqual(preview.error);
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

  it("normalizes bill statuses, totals by native currency, optional income, and liability schedules", async () => {
    const original = {
      accounts: data.budget_accounts,
      categories: data.budget_categories,
      recurring: data.budget_recurring_series,
      occurrences: data.budget_recurring_occurrences,
      transactions: data.budget_transactions,
      schedules: data.budget_loan_schedules,
    };
    data.budget_accounts = [
      {
        id: "bank",
        name: "Bank",
        type: "checking",
        currency_code: "PHP",
        exchange_rate: "1",
      },
      {
        id: "loan",
        name: "Loan",
        type: "loan",
        currency_code: "PHP",
        exchange_rate: "1",
      },
      {
        id: "dollar",
        name: "Dollar account",
        type: "checking",
        currency_code: "USD",
        exchange_rate: "60",
      },
    ];
    data.budget_categories = [
      {
        id: "housing",
        name: "Housing",
        group_id: "group",
        description: "",
        notes: "",
        target_amount: null,
        target_period: null,
        warning_threshold: 75,
      },
    ];
    data.budget_recurring_series = [
      {
        id: "rent",
        account_id: "bank",
        category_id: "housing",
        kind: "expense",
        description: "Rent",
        payee: "Landlord",
        amount: 10000,
        start_date: "2026-01-01",
        end_date: null,
        frequency: "weekly",
        active: 1,
      },
      {
        id: "salary",
        account_id: "dollar",
        category_id: null,
        kind: "income",
        description: "Salary",
        payee: "Employer",
        amount: 300000,
        start_date: "2025-12-31",
        end_date: null,
        frequency: "monthly",
        active: 1,
      },
    ];
    data.budget_recurring_occurrences = [
      {
        series_id: "rent",
        scheduled_date: "2026-01-08",
        status: "confirmed",
        amount: null,
        description: null,
      },
      {
        series_id: "rent",
        scheduled_date: "2026-01-15",
        status: "skipped",
        amount: null,
        description: null,
      },
      {
        series_id: "rent",
        scheduled_date: "2026-01-22",
        status: "pending",
        amount: 12000,
        description: "Adjusted rent",
      },
    ];
    data.budget_transactions = [
      {
        id: "recorded-rent",
        account_id: "bank",
        destination_account_id: null,
        category_id: "housing",
        date: "2026-01-08",
        amount: 11000,
        kind: "expense",
        description: "Paid rent",
        payee: "Landlord",
        recurring_series_id: "rent",
        recurring_scheduled_date: "2026-01-08",
      },
      {
        id: "recorded-loan",
        account_id: "bank",
        destination_account_id: "loan",
        category_id: null,
        date: "2026-01-22",
        amount: 4000,
        destination_amount: 5000,
        kind: "transfer",
        budget_effect: "loan_repayment",
        description: "Loan payment",
        payee: null,
      },
    ];
    data.budget_loan_schedules = [
      {
        account_id: "loan",
        principal: 11000,
        annual_rate_bps: 0,
        term_months: 2,
        first_due_date: "2026-01-22",
        installments: [
          { due_date: "2026-01-22", payment: 5000 },
          { due_date: "2026-01-29", payment: 6000 },
        ],
      },
    ];
    try {
      createBudgetMcpServer(clientWith());
      const args = {
        from: "2026-01-08",
        to: "2026-01-31",
        as_of: "2026-01-20T12:00:00Z",
      };
      const result = JSON.parse(
        (await mockTools.get_upcoming_bills(args as never)).content[0].text
      );
      expect(result.period).toMatchObject({
        from: args.from,
        to: args.to,
        as_of_date: "2026-01-20",
      });
      expect(result.bills.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            due_date: "2026-01-08",
            status: "recorded",
            amount: 11000,
          }),
          expect.objectContaining({
            due_date: "2026-01-15",
            status: "skipped",
          }),
          expect.objectContaining({
            due_date: "2026-01-22",
            status: "pending",
            amount: 12000,
          }),
          expect.objectContaining({
            due_date: "2026-01-29",
            status: "estimated",
            amount: 10000,
          }),
          expect.objectContaining({
            due_date: "2026-01-22",
            type: "liability_schedule",
            status: "recorded",
            amount: 5000,
          }),
          expect.objectContaining({
            due_date: "2026-01-29",
            type: "liability_schedule",
            status: "estimated",
            amount: 6000,
          }),
        ])
      );
      expect(result.bills.totals).toMatchObject({
        due_count: 3,
        by_currency: [{ currency: "PHP", amount: 28000 }],
        by_period_currency: [
          { period: "2026-01", currency: "PHP", amount: 28000 },
        ],
        by_account: expect.arrayContaining([
          {
            account_id: "bank",
            account: "Bank",
            currency: "PHP",
            amount: 22000,
          },
          {
            account_id: "loan",
            account: "Loan",
            currency: "PHP",
            amount: 6000,
          },
        ]),
        by_category: expect.arrayContaining([
          {
            category_id: "housing",
            category: "Housing",
            currency: "PHP",
            amount: 22000,
          },
          { category_id: null, category: null, currency: "PHP", amount: 6000 },
        ]),
      });
      expect(result.income).toMatchObject({ included: false, items: [] });

      const withIncome = JSON.parse(
        (
          await mockTools.get_upcoming_bills({
            ...args,
            include_income: true,
          } as never)
        ).content[0].text
      );
      expect(withIncome.income.items).toEqual([
        expect.objectContaining({
          due_date: "2026-01-31",
          amount: 300000,
          currency: "USD",
          status: "estimated",
        }),
      ]);
      expect(withIncome.income.totals.by_currency).toEqual([
        { currency: "USD", amount: 300000 },
      ]);
      expect(mockToolConfigs.get_upcoming_bills.annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false,
      });
      expect(
        mockToolConfigs.get_upcoming_bills.inputSchema.safeParse({
          from: "2026-01-01",
        }).success
      ).toBe(false);
    } finally {
      data.budget_accounts = original.accounts;
      data.budget_categories = original.categories;
      data.budget_recurring_series = original.recurring;
      data.budget_recurring_occurrences = original.occurrences;
      data.budget_transactions = original.transactions;
      data.budget_loan_schedules = original.schedules;
    }
  });

  it("returns only the earliest unresolved overdue recurring occurrence per series", async () => {
    const original = {
      recurring: data.budget_recurring_series,
      occurrences: data.budget_recurring_occurrences,
    };
    data.budget_recurring_series = [
      {
        id: "weekly",
        account_id: "account",
        category_id: "category",
        kind: "expense",
        description: "Bill",
        payee: "Payee",
        amount: 1000,
        start_date: "2026-01-01",
        end_date: null,
        frequency: "weekly",
        active: 1,
      },
    ];
    data.budget_recurring_occurrences = [];
    try {
      createBudgetMcpServer(clientWith());
      const result = JSON.parse(
        (
          await mockTools.get_upcoming_bills({
            from: "2026-01-20",
            to: "2026-02-10",
            as_of: "2026-01-20T12:00:00Z",
          } as never)
        ).content[0].text
      );
      expect(
        result.bills.items
          .filter((item: { due_date: string }) => item.due_date < "2026-01-20")
          .map((item: { due_date: string }) => item.due_date)
      ).toEqual(["2026-01-08"]);
      expect(result.overdue_policy).toContain(
        "earliest unresolved overdue occurrence per recurring series"
      );
    } finally {
      data.budget_recurring_series = original.recurring;
      data.budget_recurring_occurrences = original.occurrences;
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

  it("projects liquid cashflow and compares hypothetical changes without counting recorded occurrences twice", async () => {
    const original = {
      accounts: data.budget_accounts,
      recurring: data.budget_recurring_series,
      occurrences: data.budget_recurring_occurrences,
      transactions: data.budget_transactions,
      schedules: data.budget_loan_schedules,
      preferences: data.budget_preferences,
    };
    const bank = "00000000-0000-4000-8000-000000000001";
    const dollar = "00000000-0000-4000-8000-000000000002";
    const loan = "00000000-0000-4000-8000-000000000003";
    const card = "00000000-0000-4000-8000-000000000004";
    data.budget_accounts = [
      { id: bank, name: "Bank", type: "checking", currency_code: "PHP", exchange_rate: 1 },
      { id: dollar, name: "Dollar savings", type: "savings", currency_code: "USD", exchange_rate: 60 },
      { id: loan, name: "Loan", type: "loan", currency_code: "PHP", exchange_rate: 1 },
      { id: card, name: "Card", type: "credit_card", currency_code: "PHP", exchange_rate: 1 },
    ];
    data.budget_recurring_series = [
      {
        id: "rent", account_id: bank, category_id: null, kind: "expense", description: "Rent",
        payee: "Landlord", amount: 3000, start_date: "2026-01-01", end_date: null,
        frequency: "weekly", active: 1,
      },
      {
        id: "salary", account_id: bank, category_id: null, kind: "income", description: "Salary",
        payee: "Employer", amount: 5000, start_date: "2026-01-01", end_date: null,
        frequency: "monthly", active: 1,
      },
    ];
    data.budget_recurring_occurrences = [
      { series_id: "rent", scheduled_date: "2026-01-08", status: "pending", amount: 3500, description: "Overdue rent" },
      { series_id: "rent", scheduled_date: "2026-01-15", status: "skipped", amount: null, description: null },
      { series_id: "rent", scheduled_date: "2026-01-22", status: "pending", amount: 3000, description: null },
    ];
    data.budget_transactions = [
      {
        id: "opening", account_id: bank, destination_account_id: null, category_id: null,
        date: "2026-01-01", amount: 20000, kind: "income",
      },
      {
        id: "loan-payment", account_id: bank, destination_account_id: loan, category_id: null,
        date: "2026-01-10", amount: 2000, destination_amount: 2000, kind: "transfer", budget_effect: "loan_repayment",
      },
      {
        id: "recorded-rent", account_id: bank, destination_account_id: null, category_id: null,
        date: "2026-01-22", amount: 2500, kind: "expense", recurring_series_id: "rent", recurring_scheduled_date: "2026-01-22",
      },
      {
        id: "transfer", account_id: bank, destination_account_id: dollar, category_id: null,
        date: "2026-01-22", amount: 1000, destination_amount: 17, kind: "transfer",
      },
      {
        id: "card-purchase", account_id: card, destination_account_id: null, category_id: null,
        date: "2026-01-23", amount: 10000, kind: "expense",
      },
    ];
    data.budget_loan_schedules = [{
      account_id: loan, principal: 4000, annual_rate_bps: 0, term_months: 1,
      first_due_date: "2026-01-25", installments: [{ due_date: "2026-01-25", payment: 4000 }],
    }];
    data.budget_preferences = [{ default_currency: "PHP" }];

    try {
      createBudgetMcpServer(clientWith());
      const forecastArgs = { days: 30, timezone: "UTC", as_of: "2026-01-20T00:00:00Z" };
      expect(mockToolConfigs.get_cashflow_forecast.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
      expect(mockToolConfigs.simulate_cashflow.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
      expect(mockToolConfigs.get_cashflow_forecast.inputSchema.safeParse({ days: 90 }).success).toBe(true);
      expect(mockToolConfigs.get_cashflow_forecast.inputSchema.safeParse({ days: 367 }).success).toBe(false);

      const forecast = JSON.parse((await mockTools.get_cashflow_forecast(forecastArgs as never)).content[0].text);
      expect(forecast.period).toMatchObject({ from: "2026-01-20", to: "2026-02-18", days: 30 });
      expect(forecast.starting_balances).toEqual({ [bank]: 18000, [dollar]: 0 });
      expect(forecast.items).toEqual(expect.arrayContaining([
        expect.objectContaining({ source: "recurring", scheduled_date: "2026-01-08", date: "2026-01-20", overdue: true, amount: 3500 }),
        expect.objectContaining({ source: "transaction", scheduled_date: "2026-01-22", amount: 2500 }),
        expect.objectContaining({ source: "loan_schedule", date: "2026-01-25", amount: 4000 }),
        expect.objectContaining({ source: "recurring", scheduled_date: "2026-01-29", status: "estimated" }),
        expect.objectContaining({ source: "recurring", scheduled_date: "2026-02-01", kind: "income" }),
      ]));
      expect(forecast.items.filter((item: { source: string; scheduled_date: string }) =>
        item.source === "recurring" && item.scheduled_date === "2026-01-22",
      )).toHaveLength(0);
      expect(forecast.daily.find((day: { date: string }) => day.date === "2026-01-22").account_balances)
        .toEqual({ [bank]: 11000, [dollar]: 17 });
      expect(forecast.assumptions).toEqual(expect.arrayContaining([
        expect.stringContaining("Credit limits are excluded"),
        expect.stringContaining("current account exchange rates"),
      ]));

      const simulated = JSON.parse((await mockTools.simulate_cashflow({
        ...forecastArgs,
        changes: [{
          date: "2026-02-01", kind: "income", account_id: bank, amount: 4000, description: "Bonus",
        }],
      } as never)).content[0].text);
      expect(simulated.impact.ending_balance_change).toBe(4000);
      expect(simulated.impact.daily_balance_changes.find((day: { date: string }) => day.date === "2026-02-01"))
        .toEqual({ date: "2026-02-01", balance_change: 4000 });
    } finally {
      data.budget_accounts = original.accounts;
      data.budget_recurring_series = original.recurring;
      data.budget_recurring_occurrences = original.occurrences;
      data.budget_transactions = original.transactions;
      data.budget_loan_schedules = original.schedules;
      data.budget_preferences = original.preferences;
    }
  });
});
