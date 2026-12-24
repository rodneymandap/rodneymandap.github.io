import { projectDebtPayoff } from "../lib/debt-payoff";

test("compares strategies and rolls paid-off minimums into the remaining debt", () => {
  const debts = [
    { id: "small", balance: 10000, annualRateBps: 0, minimum: 1000 },
    { id: "expensive", balance: 20000, annualRateBps: 12000, minimum: 1000 },
  ];
  const snowball = projectDebtPayoff(debts, 2000, "2026-01", "snowball");
  const avalanche = projectDebtPayoff(debts, 2000, "2026-01", "avalanche");
  expect(snowball.timeline[1]).toEqual({ month: "2026-02", balance: 28000 });
  expect(avalanche.totalInterest).toBeLessThan(snowball.totalInterest);
  expect(avalanche.debtFreeMonth).toBeTruthy();
  expect(avalanche.timeline.at(-1)?.balance).toBe(0);
});

test("handles zero interest, rounding, insufficient payments and invalid inputs", () => {
  expect(projectDebtPayoff([{ id: "a", balance: 100, annualRateBps: 0, minimum: 60 }], 0, "2026-12", "snowball").debtFreeMonth).toBe("2027-02");
  const stalled = projectDebtPayoff([{ id: "a", balance: 10000, annualRateBps: 1200, minimum: 100 }], 0, "2026-01", "snowball");
  expect(stalled.debtFreeMonth).toBeNull();
  expect(stalled.timeline).toHaveLength(601);
  expect(() => projectDebtPayoff([{ id: "a", balance: 100, annualRateBps: 0, minimum: 0 }], 0, "2026-01", "snowball")).toThrow();
});
