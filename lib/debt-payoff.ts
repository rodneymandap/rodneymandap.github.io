export type PayoffDebt = { id: string; balance: number; annualRateBps: number; minimum: number };
export type PayoffStrategy = "snowball" | "avalanche";
export type PayoffProjection = {
  debtFreeMonth: string | null;
  totalInterest: number;
  timeline: { month: string; balance: number }[];
};

export function projectDebtPayoff(debts: PayoffDebt[], extra: number, startMonth: string, strategy: PayoffStrategy): PayoffProjection {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(startMonth) || !Number.isSafeInteger(extra) || extra < 0 ||
    debts.some(debt => !Number.isSafeInteger(debt.balance) || debt.balance <= 0 ||
      !Number.isSafeInteger(debt.minimum) || debt.minimum <= 0 ||
      !Number.isInteger(debt.annualRateBps) || debt.annualRateBps < 0 || debt.annualRateBps > 100000)) {
    throw new Error("Enter valid balances, annual rates, and minimum payments.");
  }
  const budget = debts.reduce((sum, debt) => sum + debt.minimum, extra);
  let total = debts.reduce((sum, debt) => sum + debt.balance, 0);
  if (!Number.isSafeInteger(budget) || !Number.isSafeInteger(total)) throw new Error("Amounts are too large to calculate safely.");
  const remaining = debts.map(debt => ({ ...debt }));
  const timeline = [{ month: startMonth, balance: total }];
  let totalInterest = 0;
  const [year, month] = startMonth.split("-").map(Number);

  for (let offset = 1; offset <= 600 && total > 0; offset++) {
    const date = new Date(Date.UTC(year, month - 1 + offset, 1));
    if (date.getUTCFullYear() > 9999) break;
    for (const debt of remaining) {
      if (debt.balance === 0) continue;
      const interest = Number((BigInt(debt.balance) * BigInt(debt.annualRateBps) + BigInt(60000)) / BigInt(120000));
      debt.balance += interest;
      totalInterest += interest;
      if (!Number.isSafeInteger(debt.balance) || !Number.isSafeInteger(totalInterest)) throw new Error("Amounts are too large to calculate safely.");
    }
    let available = budget;
    for (const debt of remaining) {
      const payment = Math.min(debt.balance, debt.minimum);
      debt.balance -= payment;
      available -= payment;
    }
    const ordered = [...remaining].sort((a, b) => strategy === "snowball"
      ? a.balance - b.balance || b.annualRateBps - a.annualRateBps
      : b.annualRateBps - a.annualRateBps || a.balance - b.balance);
    for (const debt of ordered) {
      const payment = Math.min(debt.balance, available);
      debt.balance -= payment;
      available -= payment;
    }
    total = remaining.reduce((sum, debt) => sum + debt.balance, 0);
    if (!Number.isSafeInteger(total)) throw new Error("Amounts are too large to calculate safely.");
    timeline.push({ month: date.toISOString().slice(0, 7), balance: total });
  }
  return { debtFreeMonth: total === 0 && debts.length > 0 ? timeline[timeline.length - 1].month : null, totalInterest, timeline };
}
