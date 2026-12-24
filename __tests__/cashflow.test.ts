import { projectCashflow } from "../lib/cashflow";

describe("cashflow projections", () => {
  it("reports an existing liquid-account shortfall from the forecast start date", () => {
    const result = projectCashflow(
      [{ id: "cash", name: "Cash", type: "cash", currency_code: "PHP", exchange_rate: 1 }],
      [{
        id: "expense",
        account_id: "cash",
        destination_account_id: null,
        category_id: null,
        date: "2026-12-23",
        description: "Bill",
        payee: null,
        amount: 1000,
        kind: "expense",
      }],
      "2026-12-24",
      "2026-12-25",
      "PHP",
      [],
    );

    expect(result).toMatchObject({
      starting_balance: -1000,
      first_projected_shortfall: { date: "2026-12-24", balance: -1000 },
      account_shortfalls: [{ account_id: "cash", date: "2026-12-24" }],
      lowest_projected_balance: { date: "2026-12-24", balance: -1000 },
    });
  });
});
