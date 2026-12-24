import { accountBalance, type Account, type Transaction } from "./budget";
import { convertCurrencyAmount } from "./budget-format";

export type CashflowImpact = { account_id: string; amount: number };
export type CashflowItem = {
  date: string;
  scheduled_date: string;
  kind: "income" | "expense" | "transfer" | "adjustment" | "repayment";
  status: "confirmed" | "estimated" | "pending";
  amount: number;
  currency: string;
  account_id: string;
  description: string;
  source: "transaction" | "recurring" | "loan_schedule" | "scenario";
  impacts: CashflowImpact[];
  overdue?: boolean;
  unallocated?: boolean;
};

export const LIQUID_ACCOUNT_TYPES = new Set(["cash", "checking", "savings", "e_wallet"]);

function addDays(date: string, offset: number): string {
  return new Date(new Date(`${date}T00:00:00Z`).valueOf() + offset * 86400000).toISOString().slice(0, 10);
}

function defaultAmount(amount: number, account: Account | undefined, currency: string): number {
  return account
    ? convertCurrencyAmount(amount, account.currency_code ?? "PHP", currency, account.exchange_rate ?? 1)
    : amount;
}

export function projectCashflow(
  accounts: Account[],
  transactions: Transaction[],
  from: string,
  to: string,
  currency: string,
  items: CashflowItem[],
) {
  const liquidAccounts = accounts.filter(account => LIQUID_ACCOUNT_TYPES.has(account.type));
  const liquidIds = new Set(liquidAccounts.map(account => account.id));
  const balances = new Map(liquidAccounts.map(account => [
    account.id,
    accountBalance(account.id, transactions.filter(transaction => transaction.date <= from), accounts),
  ]));
  const startingBalances = Object.fromEntries(balances);
  const itemsByDate = new Map<string, CashflowItem[]>();
  for (const item of items) {
    if (item.date < from || item.date > to) continue;
    const dayItems = itemsByDate.get(item.date) ?? [];
    dayItems.push(item);
    itemsByDate.set(item.date, dayItems);
  }

  const accountTotals = () => Object.fromEntries(
    liquidAccounts.map(account => [account.id, balances.get(account.id) ?? 0]),
  );
  const totalBalance = () => liquidAccounts.reduce(
    (sum, account) => sum + defaultAmount(balances.get(account.id) ?? 0, account, currency),
    0,
  );
  const daily: Record<string, unknown>[] = [];
  const initialBalance = totalBalance();
  let lowest = { date: from, balance: initialBalance };
  let firstShortfall: { date: string; balance: number } | null =
    initialBalance < 0 ? { date: from, balance: initialBalance } : null;
  const accountShortfalls = new Map<string, string>();
  for (const account of liquidAccounts) {
    if ((balances.get(account.id) ?? 0) < 0) accountShortfalls.set(account.id, from);
  }

  for (let offset = 0, date = from; date <= to; offset += 1, date = addDays(from, offset + 1)) {
    const dayItems = (itemsByDate.get(date) ?? []).sort((a, b) =>
      a.source.localeCompare(b.source) || a.account_id.localeCompare(b.account_id) || a.description.localeCompare(b.description),
    );
    let inflow = 0;
    let outflow = 0;
    for (const item of dayItems) {
      for (const impact of item.impacts) {
        if (!liquidIds.has(impact.account_id)) continue;
        balances.set(impact.account_id, (balances.get(impact.account_id) ?? 0) + impact.amount);
        const account = liquidAccounts.find(value => value.id === impact.account_id);
        const amount = defaultAmount(Math.abs(impact.amount), account, currency);
        if (impact.amount >= 0) inflow += amount;
        else outflow += amount;
      }
    }
    const balance = totalBalance();
    if (balance < lowest.balance) lowest = { date, balance };
    if (!firstShortfall && balance < 0) firstShortfall = { date, balance };
    for (const account of liquidAccounts) {
      if (!accountShortfalls.has(account.id) && (balances.get(account.id) ?? 0) < 0) accountShortfalls.set(account.id, date);
    }
    daily.push({
      date,
      inflow,
      outflow,
      net: inflow - outflow,
      balance,
      account_balances: accountTotals(),
      items: dayItems.map(item => ({
        date: item.date,
        scheduled_date: item.scheduled_date,
        kind: item.kind,
        status: item.status,
        amount: item.amount,
        currency: item.currency,
        account_id: item.account_id,
        description: item.description,
        source: item.source,
        overdue: item.overdue ?? false,
        unallocated: item.unallocated ?? false,
      })),
    });
  }

  const highImpactItems = items.map(item => {
    const impact = item.impacts.reduce((sum, entry) => {
      const account = accounts.find(value => value.id === entry.account_id);
      return sum + defaultAmount(Math.abs(entry.amount), account, currency);
    }, 0);
    const account = accounts.find(value => value.id === item.account_id);
    return {
      date: item.date,
      scheduled_date: item.scheduled_date,
      kind: item.kind,
      status: item.status,
      amount: item.amount,
      currency: item.currency,
      default_currency_impact: impact || defaultAmount(item.amount, account, currency),
      account_id: item.account_id,
      description: item.description,
      source: item.source,
      overdue: item.overdue ?? false,
      unallocated: item.unallocated ?? false,
    };
  }).sort((a, b) => b.default_currency_impact - a.default_currency_impact || a.date.localeCompare(b.date)).slice(0, 5);

  return {
    period: { from, to, days: Math.floor((new Date(`${to}T00:00:00Z`).valueOf() - new Date(`${from}T00:00:00Z`).valueOf()) / 86400000) + 1 },
    currency,
    assumptions: [
      "Starting balances include recorded transactions dated on or before the forecast start date.",
      "Recurring items and loan installments are estimates unless marked pending or confirmed.",
      "Credit limits are excluded; card purchases do not reduce cash until a repayment is recorded or scheduled.",
      "Transfers change only the liquid accounts on either side and are not treated as income or expense.",
      "Foreign-currency balances use current account exchange rates and assume rates remain unchanged.",
      "Loan installments without an identifiable liquid repayment account are shown as unallocated and do not reduce projected balances.",
    ],
    starting_balances: startingBalances,
    starting_balance: totalBalance(),
    ending_balance: totalBalance(),
    lowest_projected_balance: lowest,
    first_projected_shortfall: firstShortfall,
    account_shortfalls: [...accountShortfalls].map(([account_id, date]) => ({ account_id, date })),
    high_impact_items: highImpactItems,
    daily,
  };
}
