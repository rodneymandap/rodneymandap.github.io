import { calculateLoanSchedule, generateLoanSchedule } from "../lib/loan-schedule";

test("generates a zero-interest monthly schedule with rounding and month-end dates", () => {
  expect(generateLoanSchedule(10000, 0, 3, "2026-01-31")).toEqual([
    { due_date: "2026-01-31", payment: 3333, interest: 0, principal: 3333, remaining: 6667 },
    { due_date: "2026-02-28", payment: 3333, interest: 0, principal: 3333, remaining: 3334 },
    { due_date: "2026-03-31", payment: 3334, interest: 0, principal: 3334, remaining: 0 },
  ]);
});

test("calculates fixed-rate installments and recomputes edited payments", () => {
  const generated = generateLoanSchedule(120000, 1200, 12, "2026-01-15");
  expect(generated[0]).toMatchObject({ interest: 1200, payment: 10662, principal: 9462, remaining: 110538 });
  expect(generated[11].remaining).toBe(0);
  const edited = generated.map(({ due_date, payment }) => ({ due_date, payment }));
  edited[0].payment -= 100;
  edited[11].payment = 0;
  expect(() => calculateLoanSchedule(120000, 1200, edited)).toThrow("cover its interest");
  edited[11].payment = generated[11].payment;
  expect(calculateLoanSchedule(120000, 1200, edited)[11].remaining).toBeGreaterThan(0);
});

test("rejects invalid terms, dates and payments", () => {
  for (const [principal, rate, months, date] of [[0, 0, 12, "2026-01-01"], [100, 1, 0, "2026-01-01"], [100, 1, 12, "2026-02-30"], [100, 1, 12, "9999-12-01"]] as const) {
    expect(() => generateLoanSchedule(principal, rate, months, date)).toThrow();
  }
  expect(() => calculateLoanSchedule(100, 0, [{ due_date: "2026-01-01", payment: 101 }])).toThrow();
  expect(() => calculateLoanSchedule(100, 0, [{ due_date: "2026-01-01", payment: 1 }, { due_date: "2026-01-01", payment: 1 }])).toThrow();
});
