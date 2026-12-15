export type Installment = { due_date: string; payment: number };
export type LoanSchedule = {
  account_id: string;
  principal: number;
  annual_rate_bps: number;
  term_months: number;
  first_due_date: string;
  installments: Installment[];
};
export type ScheduleRow = Installment & { interest: number; principal: number; remaining: number };

function monthlyInterest(balance: number, annualRateBps: number): number {
  return Number((BigInt(balance) * BigInt(annualRateBps) + BigInt(60000)) / BigInt(120000));
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  if (value.startsWith("0000-")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function dueDate(first: string, offset: number): string {
  const [year, month, day] = first.split("-").map(Number);
  const target = new Date(0);
  target.setUTCHours(0, 0, 0, 0);
  target.setUTCFullYear(year, month - 1 + offset, 1);
  if (target.getUTCFullYear() > 9999) throw new Error("The loan term extends beyond the supported date range.");
  const last = new Date(target);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const lastDay = last.getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

export function calculateLoanSchedule(principal: number, annualRateBps: number, installments: Installment[]): ScheduleRow[] {
  if (!Number.isSafeInteger(principal) || principal <= 0 || !Number.isInteger(annualRateBps) || annualRateBps < 0 || annualRateBps > 100000 || installments.length < 1 || installments.length > 600) {
    throw new Error("Enter valid loan terms.");
  }
  let remaining = principal;
  let previousDate = "";
  return installments.map(installment => {
    if (!validDate(installment.due_date) || installment.due_date <= previousDate) throw new Error("Installment dates must be valid and in ascending order.");
    if (!Number.isSafeInteger(installment.payment) || installment.payment < 0) throw new Error("Enter a valid installment amount.");
    previousDate = installment.due_date;
    const interest = monthlyInterest(remaining, annualRateBps);
    if (!Number.isSafeInteger(interest) || !Number.isSafeInteger(remaining + interest)) throw new Error("Loan amounts are too large to calculate safely.");
    if (installment.payment < interest || installment.payment > remaining + interest) throw new Error("Each payment must cover its interest and cannot exceed the remaining balance.");
    const paidPrincipal = installment.payment - interest;
    remaining -= paidPrincipal;
    return { ...installment, interest, principal: paidPrincipal, remaining };
  });
}

export function generateLoanSchedule(principal: number, annualRateBps: number, termMonths: number, firstDueDate: string): ScheduleRow[] {
  if (!Number.isSafeInteger(principal) || principal <= 0 || !Number.isInteger(annualRateBps) || annualRateBps < 0 || annualRateBps > 100000 || !Number.isInteger(termMonths) || termMonths < 1 || termMonths > 600 || !validDate(firstDueDate)) {
    throw new Error("Enter a positive balance, valid annual rate, term (1–600 months), and first due date.");
  }
  const rate = annualRateBps / 120000;
  const regular = Math.max(1, Math.round(rate === 0 ? principal / termMonths : principal * rate / (1 - Math.pow(1 + rate, -termMonths))));
  let remaining = principal;
  const installments = Array.from({ length: termMonths }, (_, index) => {
    const interest = monthlyInterest(remaining, annualRateBps);
    if (!Number.isSafeInteger(interest) || !Number.isSafeInteger(remaining + interest)) throw new Error("Loan amounts are too large to calculate safely.");
    const payment = index === termMonths - 1 ? remaining + interest : Math.min(remaining + interest, Math.max(regular, interest));
    remaining -= payment - interest;
    return { due_date: dueDate(firstDueDate, index), payment };
  });
  return calculateLoanSchedule(principal, annualRateBps, installments);
}
