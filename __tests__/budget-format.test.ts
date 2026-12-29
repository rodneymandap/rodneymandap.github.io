import {
  currentWeekRange, DEFAULT_BUDGET_PREFERENCES, convertCurrencyAmount, formatCurrency, formatCurrencyInput, formatDate, formatExchangeRate,
  parseCurrencyAmount, parseCurrencyBalance, parseCurrencyExpression, parseExchangeRate,
} from "../lib/budget-format";

test("keeps the existing PHP and en-PH defaults", () => {
  expect(DEFAULT_BUDGET_PREFERENCES).toEqual({
    default_currency: "PHP",
    locale: "en-PH",
    first_day_of_week: 1,
  });
  expect(formatCurrency(123456)).toBe("₱1,234.56");
});

test("formats and parses minor units for currencies with different precision", () => {
  expect(formatCurrency(123, "JPY", "ja-JP")).toContain("123");
  expect(parseCurrencyAmount("123", "JPY")).toBe(123);
  expect(parseCurrencyAmount("123.0", "JPY")).toBeNull();
  expect(parseCurrencyAmount("123", "IDR")).toBe(123);
  expect(parseCurrencyAmount("123", "HUF")).toBe(123);
  expect(parseCurrencyAmount("123.0", "HUF")).toBeNull();
  expect(parseCurrencyAmount("1.234", "KWD")).toBe(1234);
  expect(parseCurrencyBalance("-1.25", "USD")).toBe(-125);
  expect(parseCurrencyAmount("1.234,56", "EUR", "de-DE")).toBe(123456);
  expect(parseCurrencyAmount("1.234,5", "EUR", "de-DE")).toBe(123450);
  expect(parseCurrencyAmount("1.15", "USD")).toBe(115);
  expect(parseCurrencyAmount("0,29", "EUR", "de-DE")).toBe(29);
  expect(parseCurrencyAmount("90071992547409.91", "USD")).toBe(Number.MAX_SAFE_INTEGER);
  expect(parseCurrencyAmount("90071992547409.92", "USD")).toBeNull();
  expect(parseCurrencyAmount("12.34,56", "EUR", "de-DE")).toBeNull();
  expect(formatCurrencyInput(123456, "EUR", "de-DE")).toBe("1234,56");
});

test("evaluates assignment arithmetic with currency precision and safe bounds", () => {
  expect(parseCurrencyExpression("10 + 2 * 3", "PHP")).toBe(1600);
  expect(parseCurrencyExpression("-10 / 3", "PHP")).toBe(-333);
  expect(parseCurrencyExpression("1 / 8", "PHP")).toBe(13);
  expect(parseCurrencyExpression("1,25 + 2,50", "EUR", "de-DE")).toBe(375);
  expect(parseCurrencyExpression("1,15 - 0,29", "EUR", "de-DE")).toBe(86);
  expect(parseCurrencyExpression("10 / 4", "JPY")).toBe(3);
  for (const value of ["", "2 / 0", "1 +", "2e3", "1 ++", "90071992547409.91 + 1"]) {
    expect(parseCurrencyExpression(value, "PHP")).toBeNull();
  }
});

test("converts amounts using default-currency units per account-currency unit", () => {
  expect(convertCurrencyAmount(10000, "USD", "USD", 55.5)).toBe(10000);
  expect(convertCurrencyAmount(10000, "USD", "PHP", 55.5)).toBe(555000);
  expect(convertCurrencyAmount(100, "USD", "JPY", 150)).toBe(150);
  expect(convertCurrencyAmount(10000, "USD", "KWD", 0.307)).toBe(30700);
  expect(parseExchangeRate("55.5000000000")).toBe(55.5);
  expect(parseExchangeRate("55,5", "de-DE")).toBe(55.5);
  expect(formatExchangeRate(55.5, "de-DE")).toBe("55,5");
  for (const invalid of ["0", "-1", "1e2", "1.12345678901", ""]) expect(parseExchangeRate(invalid)).toBeNull();
});

test("formats stored ISO dates in the configured locale", () => {
  expect(formatDate("2026-03-04", "en-US")).toBe("Mar 4, 2026");
  expect(formatDate("2026-03-04", "de-DE")).toBe("4. März 2026");
});

test("uses the configured first day when selecting the current week", () => {
  const date = new Date(2026, 2, 4);
  expect(currentWeekRange(date, 0)).toEqual({ from: "2026-03-01", to: "2026-03-07" });
  expect(currentWeekRange(date, 1)).toEqual({ from: "2026-03-02", to: "2026-03-08" });
});
