export type BudgetPreferences = {
  default_currency: string;
  locale: string;
  first_day_of_week: 0 | 1;
};

export const DEFAULT_BUDGET_PREFERENCES: BudgetPreferences = {
  default_currency: "PHP",
  locale: "en-PH",
  first_day_of_week: 1,
};

export const CURRENCIES = [
  { code: "PHP", name: "Philippine peso" },
  { code: "USD", name: "US dollar" },
  { code: "EUR", name: "Euro" },
  { code: "GBP", name: "British pound" },
  { code: "JPY", name: "Japanese yen" },
  { code: "CAD", name: "Canadian dollar" },
  { code: "AUD", name: "Australian dollar" },
  { code: "SGD", name: "Singapore dollar" },
  { code: "CNY", name: "Chinese yuan" },
  { code: "INR", name: "Indian rupee" },
  { code: "CHF", name: "Swiss franc" },
  { code: "NZD", name: "New Zealand dollar" },
  { code: "HKD", name: "Hong Kong dollar" },
  { code: "KRW", name: "South Korean won" },
  { code: "THB", name: "Thai baht" },
  { code: "IDR", name: "Indonesian rupiah" },
  { code: "MYR", name: "Malaysian ringgit" },
  { code: "VND", name: "Vietnamese dong" },
  { code: "TWD", name: "New Taiwan dollar" },
  { code: "AED", name: "UAE dirham" },
  { code: "SAR", name: "Saudi riyal" },
  { code: "BHD", name: "Bahraini dinar" },
  { code: "KWD", name: "Kuwaiti dinar" },
  { code: "BRL", name: "Brazilian real" },
  { code: "MXN", name: "Mexican peso" },
  { code: "ZAR", name: "South African rand" },
  { code: "SEK", name: "Swedish krona" },
  { code: "NOK", name: "Norwegian krone" },
  { code: "DKK", name: "Danish krone" },
  { code: "PLN", name: "Polish złoty" },
  { code: "CZK", name: "Czech koruna" },
  { code: "HUF", name: "Hungarian forint" },
  { code: "TRY", name: "Turkish lira" },
  { code: "ILS", name: "Israeli new shekel" },
] as const;

export const LOCALES = [
  { value: "en-PH", label: "English (Philippines)" },
  { value: "en-US", label: "English (United States)" },
  { value: "en-GB", label: "English (United Kingdom)" },
  { value: "de-DE", label: "German (Germany)" },
  { value: "fr-FR", label: "French (France)" },
  { value: "ja-JP", label: "Japanese (Japan)" },
] as const;

export function currencyDigits(currency: string): number {
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
}

export function formatCurrency(amount: number, currency = "PHP", locale = "en-PH"): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(amount / 10 ** currencyDigits(currency));
}

export function formatCompactCurrency(amount: number, currency = "PHP", locale = "en-PH"): string {
  return new Intl.NumberFormat(locale, {
    style: "currency", currency, notation: "compact", maximumFractionDigits: 1,
  }).format(amount / 10 ** currencyDigits(currency));
}

export function formatDate(date: string, locale = "en-PH", options: Intl.DateTimeFormatOptions = {}): string {
  const parsed = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  return new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC", ...options }).format(parsed);
}

export function currentWeekRange(date: Date, firstDayOfWeek: 0 | 1): { from: string; to: string } {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  start.setDate(start.getDate() - (start.getDay() - firstDayOfWeek + 7) % 7);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const dateValue = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  return { from: dateValue(start), to: dateValue(end) };
}

function parseLocalizedDecimal(value: string, locale: string, digits: number): number | null {
  const parts = new Intl.NumberFormat(locale).formatToParts(1234567.8);
  const decimal = parts.find(part => part.type === "decimal")?.value ?? ".";
  const group = parts.find(part => part.type === "group")?.value;
  const values = value.trim().split(decimal);
  if (values.length > 2 || (digits === 0 && values.length > 1)) return null;
  const [whole, fraction = ""] = values;
  const plainWhole = group ? whole.split(group).join("") : whole;
  if (!/^\d+$/.test(plainWhole) || (group && whole.includes(group)
    && new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(Number(plainWhole)) !== whole)) return null;
  if (values.length === 2 && (!/^\d+$/.test(fraction) || fraction.length > digits)) return null;
  const normalized = values.length === 2 ? `${plainWhole}.${fraction}` : plainWhole;
  return Number.isSafeInteger(Number(normalized) * 10 ** digits)
    ? Number(plainWhole) * 10 ** digits + Number(fraction.padEnd(digits, "0"))
    : null;
}

export function parseCurrencyAmount(value: string, currency: string, locale = "en-PH"): number | null {
  const digits = currencyDigits(currency);
  return parseLocalizedDecimal(value, locale, digits);
}

export function parseCurrencyBalance(value: string, currency: string, locale = "en-PH"): number | null {
  const trimmed = value.trim();
  const negative = trimmed.startsWith("-");
  const amount = parseCurrencyAmount(negative ? trimmed.slice(1) : trimmed, currency, locale);
  return amount === null ? null : negative && amount !== 0 ? -amount : amount;
}

export function parseCurrencyExpression(value: string, currency: string, locale = "en-PH"): number | null {
  if (value.length > 120) return null;
  const tokens = value.match(/[+\-*/×÷]|[^+\-*/×÷]+/g)?.map(token => token.trim()).filter(Boolean) ?? [];
  if (!tokens.length || tokens.length > 31) return null;
  const zero = BigInt(0);
  const one = BigInt(1);
  const scale = BigInt(10 ** currencyDigits(currency));
  type Fraction = { numerator: bigint; denominator: bigint };
  let position = 0;
  const number = (): Fraction | null => {
    let sign = one;
    if (tokens[position] === "+" || tokens[position] === "-") {
      if (tokens[position] === "-") sign = -one;
      position++;
    }
    const token = tokens[position++];
    if (!token || /^[+\-*/×÷]$/.test(token)) return null;
    const amount = parseCurrencyAmount(token, currency, locale);
    return amount === null ? null : { numerator: sign * BigInt(amount), denominator: one };
  };
  const term = (): Fraction | null => {
    let result = number();
    while (result && ["*", "/", "×", "÷"].includes(tokens[position])) {
      const operator = tokens[position++];
      const next = number();
      if (!next || ((operator === "/" || operator === "÷") && next.numerator === zero)) return null;
      result = operator === "*" || operator === "×"
        ? { numerator: result.numerator * next.numerator, denominator: result.denominator * next.denominator * scale }
        : { numerator: result.numerator * next.denominator * scale, denominator: result.denominator * next.numerator };
    }
    return result;
  };
  let result = term();
  while (result && (tokens[position] === "+" || tokens[position] === "-")) {
    const operator = tokens[position++];
    const next = term();
    if (!next) return null;
    result = {
      numerator: result.numerator * next.denominator + (operator === "+" ? one : -one) * next.numerator * result.denominator,
      denominator: result.denominator * next.denominator,
    };
  }
  if (!result || position !== tokens.length || result.denominator === zero) return null;
  let { numerator, denominator } = result;
  if (denominator < zero) { numerator = -numerator; denominator = -denominator; }
  const sign = numerator < zero ? -one : one;
  const absolute = numerator < zero ? -numerator : numerator;
  const rounded = sign * ((absolute * BigInt(2) + denominator) / (denominator * BigInt(2)));
  const amount = Number(rounded);
  return Number.isSafeInteger(amount) ? amount : null;
}

export function convertCurrencyAmount(amount: number, fromCurrency: string, toCurrency: string, rate: number): number {
  if (fromCurrency === toCurrency) return amount;
  return Math.round(amount / 10 ** currencyDigits(fromCurrency) * rate * 10 ** currencyDigits(toCurrency));
}

export function formatCurrencyInput(amount: number, currency: string, locale = "en-PH"): string {
  const digits = currencyDigits(currency);
  return new Intl.NumberFormat(locale, {
    useGrouping: false, minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(amount / 10 ** digits);
}

export function formatExchangeRate(rate: number, locale = "en-PH"): string {
  return new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 10 }).format(rate);
}

export function parseExchangeRate(value: string, locale = "en-PH"): number | null {
  const parsed = parseLocalizedDecimal(value, locale, 10);
  const rate = parsed === null ? null : parsed / 10 ** 10;
  return rate !== null && Number.isFinite(rate) && rate > 0 && rate <= 10000000000 ? rate : null;
}
