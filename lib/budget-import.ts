import type { Account, AccountType, Category, CategoryGroup, Transaction } from "./budget";
import type { Assignment, SavingsGoal } from "./budget";
import { CURRENCIES, type BudgetPreferences } from "./budget-format";
import type { LoanSchedule } from "./loan-schedule";
import type { RecurringOccurrence, RecurringSeries } from "./recurring";

export const BUDGET_BACKUP_FORMAT = "budget-tracker-backup";
export const BUDGET_BACKUP_VERSION = 1;
const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

export type BudgetBackup = {
  format: typeof BUDGET_BACKUP_FORMAT;
  version: typeof BUDGET_BACKUP_VERSION;
  exported_at: string;
  data: {
    accounts: Account[];
    category_groups: CategoryGroup[];
    categories: Category[];
    assignments: Assignment[];
    transactions: Transaction[];
    savings_goals: SavingsGoal[];
    recurring_series: RecurringSeries[];
    recurring_occurrences: RecurringOccurrence[];
    loan_schedules: LoanSchedule[];
    preferences: BudgetPreferences | null;
  };
};

export type ImportBackupOptions = {
  currency: string;
  locale: string;
  firstDayOfWeek: 0 | 1;
  accountTypes: Record<string, AccountType>;
  paymentCategoryAccounts?: Record<string, string>;
  now?: string;
};

export type BackupValidation = {
  valid: boolean;
  errors: string[];
  missingReferences: string[];
  possibleDuplicates: string[];
  counts: Record<string, number>;
};

export type CsvTable = { headers: string[]; rows: Record<string, string>[] };
export type ImportSource = "generic" | "ynab";
export type ImportField = "date" | "account" | "payee" | "amount" | "inflow" | "outflow" | "category" | "group" | "kind" | "destination" | "month" | "assigned" | "available" | "activity";
export type ImportRecord = {
  source_row: number;
  date: string;
  account: string;
  payee: string;
  amount: number;
  kind: "income" | "expense" | "transfer" | "adjustment";
  adjustment_direction: "increase" | "decrease" | null;
  category: string;
  group: string;
  destination: string;
  budget_effect: "none" | "credit_card_payment";
  fingerprint: string;
};
export type ImportAssignment = { group: string; category: string; month: string; amount: number; available: number | null; activity: number | null };
export type ImportWarning = { row: number; message: string };
export type ImportPreview = {
  source: ImportSource;
  records: ImportRecord[];
  assignments: ImportAssignment[];
  categories: { group: string; name: string }[];
  duplicateIndices: number[];
  errors: ImportWarning[];
  warnings: ImportWarning[];
  omitted: string[];
};
export type CsvMapping = Partial<Record<ImportField, string>>;

const sections = [
  "accounts", "category_groups", "categories", "assignments", "transactions",
  "savings_goals", "recurring_series", "recurring_occurrences", "loan_schedules",
] as const;

export function createBudgetBackup(data: BudgetBackup["data"], exportedAt = new Date().toISOString()): BudgetBackup {
  const withoutOwner = <T extends object>(rows: T[]) => rows.map(row => {
    const { user_id: _userId, ...record } = row as T & { user_id?: string };
    return record as T;
  });
  return {
    format: BUDGET_BACKUP_FORMAT,
    version: BUDGET_BACKUP_VERSION,
    exported_at: exportedAt,
    data: {
      ...data,
      accounts: withoutOwner(data.accounts),
      category_groups: withoutOwner(data.category_groups),
      categories: withoutOwner(data.categories),
      assignments: withoutOwner(data.assignments),
      transactions: withoutOwner(data.transactions),
      savings_goals: withoutOwner(data.savings_goals),
      recurring_series: withoutOwner(data.recurring_series),
      recurring_occurrences: withoutOwner(data.recurring_occurrences),
      loan_schedules: withoutOwner(data.loan_schedules),
    },
  };
}

function formatMinorAmount(amount: number, currency: string): string {
  const digits = new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  return (amount / (10 ** digits)).toFixed(digits);
}

export function assignmentsToCsv(assignments: Assignment[], categories: Category[], groups: CategoryGroup[], transactions: Transaction[], currency = "PHP"): string {
  const categoryNames = new Map(categories.map(category => [category.id, category.name]));
  const groupNames = new Map(groups.map(group => [group.id, group.name]));
  const cells = (values: (string | number)[]) => values.map((value, index) => {
    const text = String(value);
    const safe = index < 3 && typeof value === "string" && /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  }).join(",");
  const header = ["Month", "Category Group", "Category", "Budgeted", "Activity", "Available"];
  const running = new Map<string, number>();
  const rows = [...assignments].sort((a, b) => a.month.localeCompare(b.month) || a.category_id.localeCompare(b.category_id)).map(assignment => {
    const category = categories.find(item => item.id === assignment.category_id);
    const activity = transactions.reduce((total, transaction) => transaction.kind === "expense"
      && transaction.category_id === assignment.category_id && transaction.date.slice(0, 7) === assignment.month.slice(0, 7)
      ? total + transaction.amount : total, 0);
    const available = (running.get(assignment.category_id) ?? 0) + assignment.amount - activity;
    running.set(assignment.category_id, available);
    return [
      assignment.month, category ? groupNames.get(category.group_id) ?? "" : "",
      categoryNames.get(assignment.category_id) ?? "", formatMinorAmount(assignment.amount, currency),
      formatMinorAmount(-activity, currency), formatMinorAmount(available, currency),
    ];
  });
  return [header, ...rows].map(cells).join("\r\n");
}

export function buildImportBackup(preview: ImportPreview, options: ImportBackupOptions): BudgetBackup {
  const now = options.now ?? new Date().toISOString();
  const unique = (values: string[]) => [...new Map(values.filter(Boolean).map(value => [value.toLocaleLowerCase(), value.trim()])).values()];
  const sourceAccountNames = preview.records.flatMap(record => [record.account, record.destination]).filter(Boolean);
  const distinctAccountNames = new Map<string, string>();
  for (const name of sourceAccountNames) {
    const key = name.trim().toLocaleLowerCase();
    const existing = distinctAccountNames.get(key);
    if (existing && existing !== name.trim()) throw new Error(`Account names “${existing}” and “${name}” conflict after case-insensitive mapping.`);
    distinctAccountNames.set(key, name.trim());
  }
  const accountNames = unique(sourceAccountNames);
  const accountIds = new Map(accountNames.map(name => [name.toLocaleLowerCase(), `import:account:${name.toLocaleLowerCase()}`]));
  const accounts = accountNames.map((name, index) => ({
    id: accountIds.get(name.toLocaleLowerCase())!,
    name,
    type: options.accountTypes[name] ?? "checking",
    currency_code: options.currency,
    exchange_rate: 1,
    exchange_rate_updated_at: "1970-01-01T00:00:00.000Z",
    statement_balance: null,
    statement_minimum_due: null,
    statement_date: null,
    statement_due_date: null,
    credit_limit: null,
    icon: "wallet" as const,
    color: "emerald" as const,
    sort_order: index,
  }));
  const categoryPairs = unique([
    ...preview.categories.map(item => `${item.group || "Imported CSV"}\u0000${item.name}`),
    ...preview.records.filter(record => record.kind === "expense" && record.category)
      .map(record => `${record.group || "Imported CSV"}\u0000${record.category}`),
  ]).map(pair => {
    const [group, name] = pair.split("\u0000");
    return { group, name };
  });
  const categoryNames = new Set<string>();
  for (const category of categoryPairs) {
    const key = category.name.toLocaleLowerCase();
    if (categoryNames.has(key)) throw new Error(`Category “${category.name}” is mapped more than once; choose one destination category name.`);
    categoryNames.add(key);
  }
  const assignmentKeys = new Set<string>();
  for (const assignment of preview.assignments) {
    const key = `${assignment.month}|${assignment.category.toLocaleLowerCase()}`;
    if (assignmentKeys.has(key)) throw new Error(`Several assignments map to ${assignment.category} in ${assignment.month.slice(0, 7)}; correct the category mapping.`);
    assignmentKeys.add(key);
  }
  const hasCreditCards = accounts.some(account => account.type === "credit_card");
  const creditGroup = "Credit Card Payments";
  for (const account of accounts.filter(item => item.type === "credit_card")) {
    if (!categoryPairs.some(item => item.group.toLocaleLowerCase() === creditGroup.toLocaleLowerCase()
      && item.name.toLocaleLowerCase() === account.name.toLocaleLowerCase())) {
      categoryPairs.push({ group: creditGroup, name: account.name });
    }
  }
  const groupNames = unique([
    ...categoryPairs.map(item => item.group),
    ...(hasCreditCards ? [creditGroup] : []),
  ]);
  const systemGroup = hasCreditCards ? groupNames.find(name => name.toLocaleLowerCase() === creditGroup.toLocaleLowerCase()) : undefined;
  const groups = groupNames.map((name, index) => ({
    id: `import:group:${name.toLocaleLowerCase()}`,
    name,
    sort_order: index,
    system_key: systemGroup && name === systemGroup ? "credit_card_payments" : null,
  }));
  const groupIds = new Map(groups.map(group => [group.name.toLocaleLowerCase(), group.id]));
  const categoryIds = new Map(categoryPairs.map(item => [
    `${item.group.toLocaleLowerCase()}\u0000${item.name.toLocaleLowerCase()}`,
    `import:category:${item.group.toLocaleLowerCase()}:${item.name.toLocaleLowerCase()}`,
  ]));
  const categories = categoryPairs.map((item, index) => {
    const categoryKey = `${item.group.toLocaleLowerCase()}\u0000${item.name.toLocaleLowerCase()}`;
    const mappedPaymentAccount = options.paymentCategoryAccounts?.[categoryKey];
    const paymentAccount = item.group.toLocaleLowerCase() === creditGroup.toLocaleLowerCase()
      ? accountNames.find(name => options.accountTypes[name] === "credit_card"
        && (mappedPaymentAccount
          ? name.toLocaleLowerCase() === mappedPaymentAccount.toLocaleLowerCase()
          : name.toLocaleLowerCase() === item.name.toLocaleLowerCase()))
      : undefined;
    if (item.group.toLocaleLowerCase() === creditGroup.toLocaleLowerCase() && !paymentAccount) {
      throw new Error(`Map the YNAB payment category “${item.name}” to a credit card account before importing.`);
    }
    return {
      id: categoryIds.get(`${item.group.toLocaleLowerCase()}\u0000${item.name.toLocaleLowerCase()}`)!,
      name: item.name,
      icon: "tag" as const,
      color: "blue" as const,
      group_id: groupIds.get(item.group.toLocaleLowerCase())!,
      description: "",
      notes: "",
      target_amount: null,
      target_period: null,
      warning_threshold: 75,
      sort_order: index,
      credit_card_account_id: paymentAccount ? accountIds.get(paymentAccount.toLocaleLowerCase())! : null,
    };
  });
  const transactionRows = preview.records.map((record, index) => {
    const reverseCardPayment = record.kind === "transfer"
      && options.accountTypes[record.account] === "credit_card"
      && options.accountTypes[record.destination] !== "credit_card";
    const sourceName = reverseCardPayment ? record.destination : record.account;
    const destinationName = reverseCardPayment ? record.account : record.destination;
    const accountId = accountIds.get(sourceName.toLocaleLowerCase());
    const destinationId = destinationName ? accountIds.get(destinationName.toLocaleLowerCase()) ?? null : null;
    const categoryId = record.kind !== "adjustment" && record.category
      ? categoryIds.get(`${(record.group || "Imported CSV").toLocaleLowerCase()}\u0000${record.category.toLocaleLowerCase()}`) ?? null
      : null;
    const payment = record.kind === "transfer" && destinationId
      && options.accountTypes[destinationName] === "credit_card";
    const description = record.payee || (record.kind === "income" ? "Imported income" : record.kind === "transfer" ? "Imported transfer" : "Imported expense");
    return {
      id: `import:transaction:${record.source_row}:${index}`,
      account_id: accountId!,
      destination_account_id: destinationId,
      category_id: categoryId,
      date: record.date,
      description: description.slice(0, 200),
      payee: record.payee || null,
      amount: Math.abs(record.amount),
      kind: record.kind,
      adjustment_direction: record.kind === "adjustment" ? record.adjustment_direction : null,
      budget_effect: payment ? "credit_card_payment" : record.budget_effect,
      base_amount: Math.abs(record.amount),
      exchange_rate_snapshot: "1",
      exchange_rate_date: `${record.date}T00:00:00.000Z`,
      conversion_source: "recorded" as const,
      destination_amount: record.kind === "transfer" ? record.amount : null,
      destination_base_amount: record.kind === "transfer" ? record.amount : null,
      destination_exchange_rate_snapshot: record.kind === "transfer" ? "1" : null,
      destination_exchange_rate_date: record.kind === "transfer" ? `${record.date}T00:00:00.000Z` : null,
      recurring_series_id: null,
      recurring_scheduled_date: null,
      protected_reason: null,
      credit_card_reserve_eligible: record.kind === "expense" && options.accountTypes[record.account] === "credit_card",
    };
  });
  const assignments = preview.assignments.flatMap(assignment => {
    const categoryId = categoryIds.get(`${assignment.group.toLocaleLowerCase()}\u0000${assignment.category.toLocaleLowerCase()}`);
    return categoryId ? [{ category_id: categoryId, month: assignment.month, amount: assignment.amount }] : [];
  });
  const backup = createBudgetBackup({
    accounts,
    category_groups: groups,
    categories,
    assignments,
    transactions: transactionRows,
    savings_goals: [],
    recurring_series: [],
    recurring_occurrences: [],
    loan_schedules: [],
    preferences: { default_currency: options.currency, locale: options.locale, first_day_of_week: options.firstDayOfWeek },
  }, now);
  return backup;
}

export function validateBudgetBackup(value: unknown): BackupValidation {
  const errors: string[] = [];
  const missingReferences: string[] = [];
  const possibleDuplicates: string[] = [];
  const counts: Record<string, number> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { valid: false, errors: ["The file must contain a JSON object."], missingReferences, possibleDuplicates, counts };
  }
  const backup = value as Partial<BudgetBackup>;
  if (backup.format !== BUDGET_BACKUP_FORMAT) errors.push("This is not a Budget Tracker backup.");
  if (backup.version !== BUDGET_BACKUP_VERSION) errors.push(`Unsupported backup version: ${String(backup.version)}.`);
  if (!backup.data || typeof backup.data !== "object" || Array.isArray(backup.data)) {
    errors.push("The backup data section is missing.");
    return { valid: false, errors, missingReferences, possibleDuplicates, counts };
  }
  const data = backup.data as unknown as Record<string, unknown>;
  for (const section of sections) {
    if (!Array.isArray(data[section])) errors.push(`The ${section} section must be an array.`);
    else {
      counts[section] = (data[section] as unknown[]).length;
      (data[section] as unknown[]).forEach((record, index) => {
        if (!record || typeof record !== "object" || Array.isArray(record)) errors.push(`${section}[${index}] must be an object.`);
      });
    }
  }
  if (data.preferences !== null && (!data.preferences || typeof data.preferences !== "object" || Array.isArray(data.preferences))) {
    errors.push("The preferences section must be an object or null.");
  }
  if (errors.length) return { valid: false, errors, missingReferences, possibleDuplicates, counts };

  const accounts = data.accounts as Record<string, unknown>[];
  const groups = data.category_groups as Record<string, unknown>[];
  const categories = data.categories as Record<string, unknown>[];
  const accountIds = uniqueIds(accounts, "accounts", errors);
  const groupIds = uniqueIds(groups, "category_groups", errors);
  const categoryIds = uniqueIds(categories, "categories", errors);
  const recurringIds = uniqueIds(data.recurring_series as Record<string, unknown>[], "recurring_series", errors);
  const transactions = data.transactions as Record<string, unknown>[];
  uniqueIds(transactions, "transactions", errors);
  const duplicateNames = (rows: Record<string, unknown>[], section: string, key: (row: Record<string, unknown>) => string) => {
    const seen = new Set<string>();
    rows.forEach((row, index) => {
      const value = key(row).trim().toLocaleLowerCase();
      if (!value) return;
      if (seen.has(value)) errors.push(`${section}[${index}] duplicates a name already in this section.`);
      seen.add(value);
    });
  };
  duplicateNames(data.accounts as Record<string, unknown>[], "accounts", row => String(row.name ?? ""));
  duplicateNames(groups, "category_groups", row => String(row.name ?? ""));
  duplicateNames(categories, "categories", row => String(row.name ?? ""));
  const seenAssignments = new Set<string>();
  (data.assignments as Record<string, unknown>[]).forEach((item, index) => {
    const key = `${String(item.category_id)}|${String(item.month)}`;
    if (seenAssignments.has(key)) errors.push(`assignments[${index}] conflicts with another category/month assignment.`);
    seenAssignments.add(key);
  });
  const seenTransactions = new Set<string>();
  transactions.forEach((item, index) => {
    const key = [
      item.date, item.account_id, item.destination_account_id, item.category_id,
      item.amount, item.kind, String(item.payee ?? "").trim().toLocaleLowerCase(),
    ].join("|");
    if (seenTransactions.has(key)) possibleDuplicates.push(`transactions[${index}] may be an identical transaction.`);
    seenTransactions.add(key);
  });

  const requiredText = (rows: Record<string, unknown>[], section: string, fields: string[]) => rows.forEach((row, index) => {
    for (const field of fields) if (typeof row[field] !== "string" || !String(row[field]).trim()) {
      errors.push(`${section}[${index}].${field} must be a non-empty string.`);
    }
  });
  const safeInteger = (rows: Record<string, unknown>[], section: string, fields: string[]) => rows.forEach((row, index) => {
    for (const field of fields) if (!Number.isSafeInteger(Number(row[field]))) {
      errors.push(`${section}[${index}].${field} must be a safe integer amount.`);
    }
  });
  const positiveInteger = (rows: Record<string, unknown>[], section: string, fields: string[]) => rows.forEach((row, index) => {
    for (const field of fields) if (!Number.isSafeInteger(Number(row[field])) || Number(row[field]) <= 0) {
      errors.push(`${section}[${index}].${field} must be a positive safe integer.`);
    }
  });
  const validDateField = (rows: Record<string, unknown>[], section: string, fields: string[]) => rows.forEach((row, index) => {
    for (const field of fields) if (typeof row[field] !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(String(row[field]))
      || !validDate(Number(String(row[field]).slice(0, 4)), Number(String(row[field]).slice(5, 7)), Number(String(row[field]).slice(8, 10)))) {
      errors.push(`${section}[${index}].${field} must be a valid YYYY-MM-DD date.`);
    }
  });
  requiredText(data.accounts as Record<string, unknown>[], "accounts", ["name", "type", "currency_code"]);
  requiredText(groups, "category_groups", ["name"]);
  requiredText(categories, "categories", ["name", "group_id"]);
  requiredText(data.assignments as Record<string, unknown>[], "assignments", ["category_id", "month"]);
  requiredText(transactions, "transactions", ["account_id", "date", "description", "kind"]);
  requiredText(data.savings_goals as Record<string, unknown>[], "savings_goals", ["name"]);
  requiredText(data.recurring_series as Record<string, unknown>[], "recurring_series", ["account_id", "kind", "description", "payee", "start_date", "frequency"]);
  requiredText(data.recurring_occurrences as Record<string, unknown>[], "recurring_occurrences", ["series_id", "scheduled_date", "status"]);
  requiredText(data.loan_schedules as Record<string, unknown>[], "loan_schedules", ["account_id", "first_due_date"]);
  safeInteger(data.assignments as Record<string, unknown>[], "assignments", ["amount"]);
  safeInteger(transactions, "transactions", ["amount"]);
  safeInteger(data.savings_goals as Record<string, unknown>[], "savings_goals", ["target_amount"]);
  safeInteger(data.recurring_series as Record<string, unknown>[], "recurring_series", ["amount"]);
  safeInteger(data.recurring_occurrences as Record<string, unknown>[], "recurring_occurrences", ["amount"]);
  safeInteger(data.loan_schedules as Record<string, unknown>[], "loan_schedules", ["principal", "annual_rate_bps", "term_months"]);
  positiveInteger(transactions, "transactions", ["amount"]);
  positiveInteger(data.savings_goals as Record<string, unknown>[], "savings_goals", ["target_amount"]);
  positiveInteger(data.recurring_series as Record<string, unknown>[], "recurring_series", ["amount"]);
  positiveInteger(data.loan_schedules as Record<string, unknown>[], "loan_schedules", ["principal", "term_months"]);
  validDateField(data.assignments as Record<string, unknown>[], "assignments", ["month"]);
  validDateField(transactions, "transactions", ["date"]);
  validDateField(data.recurring_series as Record<string, unknown>[], "recurring_series", ["start_date"]);
  validDateField(data.recurring_occurrences as Record<string, unknown>[], "recurring_occurrences", ["scheduled_date"]);
  validDateField(data.loan_schedules as Record<string, unknown>[], "loan_schedules", ["first_due_date"]);
  (data.assignments as Record<string, unknown>[]).forEach((item, index) => {
    if (typeof item.month === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.month) && item.month.slice(-2) !== "01") {
      errors.push(`assignments[${index}].month must be the first day of the month.`);
    }
  });
  const accountTypes = new Set(["cash", "checking", "savings", "e_wallet", "credit_card", "loan", "other"]);
  (data.accounts as Record<string, unknown>[]).forEach((account, index) => {
    if (!accountTypes.has(String(account.type))) errors.push(`accounts[${index}].type is unsupported.`);
    if (typeof account.currency_code === "string" && !CURRENCIES.some(item => item.code === account.currency_code)) {
      errors.push(`accounts[${index}].currency_code is unsupported.`);
    }
    if (!Number.isFinite(Number(account.exchange_rate)) || Number(account.exchange_rate) <= 0) {
      errors.push(`accounts[${index}].exchange_rate must be positive.`);
    }
  });
  categories.forEach((category, index) => {
    if (category.target_amount !== null && category.target_amount !== undefined
      && (!Number.isSafeInteger(Number(category.target_amount)) || Number(category.target_amount) <= 0)) {
      errors.push(`categories[${index}].target_amount must be a positive safe integer or null.`);
    }
    if (category.target_period !== null && category.target_period !== undefined
      && !["weekly", "monthly", "one-time"].includes(String(category.target_period))) {
      errors.push(`categories[${index}].target_period is unsupported.`);
    }
  });
  transactions.forEach((transaction, index) => {
    const kind = transaction.kind;
    if (!["income", "expense", "transfer", "adjustment"].includes(String(kind))) errors.push(`transactions[${index}].kind is unsupported.`);
    if (kind === "expense" && !transaction.category_id) errors.push(`transactions[${index}] is missing its expense category.`);
    if (kind === "transfer" && (!transaction.destination_account_id || transaction.category_id)) {
      errors.push(`transactions[${index}] must have a destination and no category for a transfer.`);
    }
    if (kind === "adjustment" && !["increase", "decrease"].includes(String(transaction.adjustment_direction))) {
      errors.push(`transactions[${index}].adjustment_direction is invalid.`);
    }
  });
  (data.loan_schedules as Record<string, unknown>[]).forEach((schedule, index) => {
    if (Number(schedule.annual_rate_bps) < 0 || Number(schedule.annual_rate_bps) > 100000
      || Number(schedule.term_months) > 600 || !Array.isArray(schedule.installments)
      || schedule.installments.length !== Number(schedule.term_months)) {
      errors.push(`loan_schedules[${index}] has invalid terms or installments.`);
    }
  });
  if (data.preferences && typeof data.preferences === "object" && !Array.isArray(data.preferences)) {
    const prefs = data.preferences as Record<string, unknown>;
    if (typeof prefs.default_currency !== "string" || !CURRENCIES.some(item => item.code === prefs.default_currency)) errors.push("preferences.default_currency is unsupported.");
    if (typeof prefs.locale !== "string" || !/^[a-z]{2,3}-[A-Z]{2}$/.test(prefs.locale)) errors.push("preferences.locale is invalid.");
    if (prefs.first_day_of_week !== 0 && prefs.first_day_of_week !== 1) errors.push("preferences.first_day_of_week must be 0 or 1.");
  }
  categories.forEach((category, index) => {
    if (!groupIds.has(String(category.group_id))) missingReferences.push(`categories[${index}].group_id`);
    const cardId = category.credit_card_account_id;
    if (cardId && !accountIds.has(String(cardId))) missingReferences.push(`categories[${index}].credit_card_account_id`);
  });
  (data.assignments as Record<string, unknown>[]).forEach((item, index) => {
    if (!categoryIds.has(String(item.category_id))) missingReferences.push(`assignments[${index}].category_id`);
  });
  (data.transactions as Record<string, unknown>[]).forEach((item, index) => {
    if (!accountIds.has(String(item.account_id))) missingReferences.push(`transactions[${index}].account_id`);
    if (item.destination_account_id && !accountIds.has(String(item.destination_account_id))) missingReferences.push(`transactions[${index}].destination_account_id`);
    if (item.category_id && !categoryIds.has(String(item.category_id))) missingReferences.push(`transactions[${index}].category_id`);
    if (item.recurring_series_id && !recurringIds.has(String(item.recurring_series_id))) missingReferences.push(`transactions[${index}].recurring_series_id`);
  });
  (data.recurring_series as Record<string, unknown>[]).forEach((item, index) => {
    if (!accountIds.has(String(item.account_id))) missingReferences.push(`recurring_series[${index}].account_id`);
    if (item.category_id && !categoryIds.has(String(item.category_id))) missingReferences.push(`recurring_series[${index}].category_id`);
  });
  (data.recurring_occurrences as Record<string, unknown>[]).forEach((item, index) => {
    if (!recurringIds.has(String(item.series_id))) missingReferences.push(`recurring_occurrences[${index}].series_id`);
  });
  (data.loan_schedules as Record<string, unknown>[]).forEach((item, index) => {
    if (!accountIds.has(String(item.account_id))) missingReferences.push(`loan_schedules[${index}].account_id`);
  });
  (data.savings_goals as Record<string, unknown>[]).forEach((item, index) => {
    if (item.account_id && !accountIds.has(String(item.account_id))) missingReferences.push(`savings_goals[${index}].account_id`);
    if (item.category_id && !categoryIds.has(String(item.category_id))) missingReferences.push(`savings_goals[${index}].category_id`);
  });
  if (missingReferences.length) errors.push(`${missingReferences.length} record reference(s) point to missing records.`);
  return { valid: errors.length === 0, errors, missingReferences, possibleDuplicates, counts };
}

function uniqueIds(rows: Record<string, unknown>[], section: string, errors: string[]): Set<string> {
  const ids = new Set<string>();
  rows.forEach((row, index) => {
    if (typeof row.id !== "string" || !row.id.trim()) errors.push(`${section}[${index}] is missing its ID.`);
    else if (ids.has(row.id)) errors.push(`${section} contains duplicate ID ${row.id}.`);
    else ids.add(row.id);
  });
  return ids;
}

export function parseDelimitedText(text: string, delimiter?: "," | "\t" | ";"): CsvTable {
  if (utf8Length(text) > MAX_IMPORT_BYTES) throw new Error("The selected file exceeds the 20 MB import limit.");
  const separator = delimiter ?? detectDelimiter(text);
  const matrix: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { cell += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell.length === 0) quoted = true;
    else if (char === separator) { row.push(cell); cell = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell);
      if (row.some(value => value.trim())) matrix.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (quoted) throw new Error("The CSV/TSV file contains an unterminated quoted field.");
  row.push(cell);
  if (row.some(value => value.trim())) matrix.push(row);
  if (!matrix.length) throw new Error("The selected file is empty.");
  const headers = matrix[0].map((header, index) => (index === 0 ? header.replace(/^\uFEFF/, "") : header).trim());
  if (!headers.some(Boolean) || new Set(headers.map(normalizeHeader)).size !== headers.length) {
    throw new Error("The file must have unique, non-empty column headers.");
  }
  const rows = matrix.slice(1).map((values, rowIndex) => {
    if (values.length > headers.length) throw new Error(`Row ${rowIndex + 2} has more columns than the header.`);
    return Object.fromEntries(headers.map((header, index) => [header, (values[index] ?? "").trim()]));
  });
  return { headers, rows };
}

function utf8Length(value: string): number {
  let bytes = 0;
  for (const character of value) {
    const codePoint = character.codePointAt(0)!;
    bytes += codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;
    if (bytes > MAX_IMPORT_BYTES) return bytes;
  }
  return bytes;
}

function detectDelimiter(text: string): "," | "\t" | ";" {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const counts = ([",", "\t", ";"] as const).map(delimiter => {
    let quoted = false;
    let count = 0;
    for (let index = 0; index < firstLine.length; index += 1) {
      if (firstLine[index] === '"') quoted = !quoted;
      else if (!quoted && firstLine[index] === delimiter) count += 1;
    }
    return { delimiter, count };
  });
  return counts.sort((a, b) => b.count - a.count)[0].delimiter;
}

export function normalizeHeader(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
}

export function parseMoney(value: string, locale = "en-US", currency = "USD"): number | null {
  if (!value.trim()) return null;
  const digits = new Intl.NumberFormat(locale, { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  const parts = new Intl.NumberFormat(locale, { useGrouping: true }).formatToParts(12345.6);
  const group = parts.find(part => part.type === "group")?.value ?? ",";
  const decimal = parts.find(part => part.type === "decimal")?.value ?? ".";
  const negative = /^\s*-/.test(value) || /^\s*\(.*\)\s*$/.test(value);
  let normalized = value.trim().replace(/[()]/g, "").replace(/[^\d.,'’\s\u00a0\u202f]/g, "");
  normalized = normalized.split(group).join("").replace(/[’']/g, "");
  if (decimal !== ".") normalized = normalized.replace(decimal, ".");
  normalized = normalized.replace(/[\s\u00a0\u202f]/g, "");
  const amount = Number(normalized);
  if (!Number.isFinite(amount)) return null;
  const scaled = Math.round(Math.abs(amount) * (10 ** digits));
  if (!Number.isSafeInteger(scaled)) return null;
  return negative ? -scaled : scaled;
}

export function parseImportDate(value: string, locale = "en-US"): string | null {
  const input = value.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(input);
  if (iso) return validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const numeric = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/.exec(input);
  if (!numeric) return null;
  const order = new Intl.DateTimeFormat(locale).formatToParts(new Date(2001, 10, 22))
    .filter(part => ["day", "month", "year"].includes(part.type)).map(part => part.type);
  const parts: Record<string, number> = {
    [order[0]]: Number(numeric[1]),
    [order[1]]: Number(numeric[2]),
    [order[2]]: Number(numeric[3]),
  };
  const year = parts.year < 100 ? parts.year + (parts.year >= 70 ? 1900 : 2000) : parts.year;
  return validDate(year, parts.month, parts.day);
}

function validDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year.toString().padStart(4, "0")}-${month.toString().padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
}

export function mapGenericCsv(table: CsvTable, mapping: Partial<Record<ImportField, string>>, locale: string, currency: string): ImportPreview {
  const records: ImportRecord[] = [];
  const errors: ImportWarning[] = [];
  const assignments: ImportAssignment[] = [];
  const categories = new Map<string, { group: string; name: string }>();
  const warnings: ImportWarning[] = [];
  const budgetOnly = Boolean(mapping.month && mapping.assigned && mapping.category && !mapping.date && !mapping.account);
  if (budgetOnly) {
    const seen = new Set<string>();
    table.rows.forEach((row, index) => {
      const rowNumber = index + 2;
      const month = parseImportMonth(row[mapping.month!] ?? "", locale);
      const categoryValue = (row[mapping.category!] ?? "").trim();
      const path = categoryValue.split(/\s*(?:\/|:)\s*/).filter(Boolean);
      const group = mapping.group ? (row[mapping.group] ?? "").trim() : path.length > 1 ? path[0] : "";
      const category = !mapping.group && path.length > 1 ? path.slice(1).join(" : ") : categoryValue;
      const amount = parseMoney(row[mapping.assigned!] ?? "", locale, currency);
      const invalid = !month ? "Choose a valid budget month."
        : !category ? "Map a category for this assignment."
        : amount === null ? "Map a valid assigned amount." : "";
      if (invalid) { errors.push({ row: rowNumber, message: invalid }); return; }
      const assignmentKey = `${month}|${group.toLocaleLowerCase()}|${category.toLocaleLowerCase()}`;
      if (seen.has(assignmentKey)) { errors.push({ row: rowNumber, message: "This category has more than one assignment for the month." }); return; }
      seen.add(assignmentKey);
      for (const field of ["available", "activity"] as const) {
        if (mapping[field] && (row[mapping[field]!] ?? "").trim()
          && parseMoney(row[mapping[field]!] ?? "", locale, currency) === null) {
          warnings.push({ row: rowNumber, message: `The comparison-only ${field} amount is invalid and will not be used.` });
        }
      }
      categories.set(`${group.toLocaleLowerCase()}|${category.toLocaleLowerCase()}`, { group, name: category });
      assignments.push({
        month, group, category, amount: amount!, available: mapping.available ? parseMoney(row[mapping.available] ?? "", locale, currency) : null,
        activity: mapping.activity ? parseMoney(row[mapping.activity] ?? "", locale, currency) : null,
      });
    });
    return {
      source: "generic", records, assignments, categories: [...categories.values()], duplicateIndices: [],
      errors, warnings, omitted: ["This CSV does not contain target amounts, account balances, or transaction history."],
    };
  }
  table.rows.forEach((row, index) => {
    const rowNumber = index + 2;
    const value = (field: ImportField) => mapping[field] ? row[mapping[field]!] ?? "" : "";
    const date = parseImportDate(value("date"), locale);
    const account = value("account").trim();
    const directAmount = parseMoney(value("amount"), locale, currency);
    const inflow = parseMoney(value("inflow"), locale, currency);
    const outflow = parseMoney(value("outflow"), locale, currency);
    const categoryValue = value("category").trim();
    const categoryParts = categoryValue.split(/\s*(?:\/|:)\s*/).filter(Boolean);
    const sourceGroup = value("group").trim();
    const group = sourceGroup || (categoryParts.length > 1 ? categoryParts[0] : "");
    const category = !sourceGroup && categoryParts.length > 1 ? categoryParts.slice(1).join(" : ") : categoryValue;
    const amount = directAmount ?? (inflow && inflow !== 0 ? Math.abs(inflow) : outflow && outflow !== 0 ? -Math.abs(outflow) : null);
    const rawKind = value("kind").toLowerCase();
    const kind = rawKind.includes("adjustment") || rawKind.includes("opening balance") || rawKind.includes("starting balance")
      ? "adjustment"
      : rawKind.includes("income") || rawKind.includes("inflow") || (!directAmount && inflow !== null && inflow !== 0)
        ? "income" : rawKind.includes("transfer") ? "transfer" : "expense";
    const adjustmentDirection = kind === "adjustment" ? amount !== null && amount < 0 ? "decrease" : "increase" : null;
    const invalidReason = !date ? "Choose a valid transaction date."
      : !account ? "Map an account for this row."
      : amount === null || amount === 0 ? "Map a non-zero amount."
      : kind === "expense" && !category ? "Map a category for this expense."
      : kind === "transfer" && !value("destination").trim() ? "Map a destination account for this transfer."
      : null;
    if (invalidReason) {
      errors.push({ row: rowNumber, message: invalidReason });
      return;
    }

    records.push({
      source_row: rowNumber, date, account, payee: value("payee").trim(), amount: kind === "adjustment" ? amount : Math.abs(amount), kind,
      adjustment_direction: adjustmentDirection,
      category: kind === "adjustment" ? "" : category, group: kind === "adjustment" ? "" : group, destination: value("destination").trim(),
      budget_effect: "none",
      fingerprint: [date, account, value("payee").trim().toLocaleLowerCase(), amount, kind, adjustmentDirection, value("category").trim().toLocaleLowerCase()].join("|"),
    });
  });
  const preview: ImportPreview = { source: "generic", records, assignments, categories: [], duplicateIndices: [], errors, warnings, omitted: [] };
  pairTransfers(preview);
  return preview;
}

export function suggestCsvMapping(headers: string[]): CsvMapping {
  const aliases: Record<ImportField, string[]> = {
    date: ["date", "transactiondate", "posteddate"],
    account: ["account", "accountname", "sourceaccount"],
    payee: ["payee", "description", "merchant", "memo"],
    amount: ["amount", "transactionamount", "value"],
    inflow: ["inflow", "credit", "deposit"],
    outflow: ["outflow", "debit", "withdrawal"],
    category: ["category", "categorygroupcategory"],
    group: ["group", "categorygroup"],
    kind: ["kind", "type", "transactiontype"],
    destination: ["destination", "destinationaccount", "transferaccount"],
    month: ["month", "budgetmonth", "period"],
    assigned: ["budgeted", "assigned", "assignedamount"],
    available: ["available", "availableamount"],
    activity: ["activity", "spending", "spent"],
  };
  return Object.fromEntries(Object.entries(aliases).flatMap(([field, names]) => {
    const header = headers.find(item => names.includes(normalizeHeader(item)));
    return header ? [[field, header]] : [];
  })) as CsvMapping;
}

export function transactionsToCsv(transactions: Transaction[], accounts: Account[], categories: Category[]): string {
  const accountNames = new Map(accounts.map(account => [account.id, account.name]));
  const categoryNames = new Map(categories.map(category => [category.id, category.name]));
  const cell = (value: string | number, numeric = false) => {
    const text = String(value);
    const safe = !numeric && typeof value === "string" && /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const header = ["Date", "Account", "Payee", "Category", "Kind", "Amount", "Currency", "Destination account"];
  const rows = transactions.map(transaction => [
    transaction.date,
    accountNames.get(transaction.account_id) ?? "",
    transaction.payee ?? transaction.description,
    categoryNames.get(transaction.category_id ?? "") ?? "",
    transaction.kind,
    formatMinorAmount(transaction.kind === "expense"
      || (transaction.kind === "adjustment" && transaction.adjustment_direction === "decrease")
      ? -transaction.amount : transaction.amount,
    accounts.find(account => account.id === transaction.account_id)?.currency_code ?? "PHP"),
    accounts.find(account => account.id === transaction.account_id)?.currency_code ?? "PHP",
    accountNames.get(transaction.destination_account_id ?? "") ?? "",
  ]);
  return [header, ...rows].map((row, rowIndex) => row.map((value, index) =>
    cell(value, rowIndex > 0 && index === 5)).join(",")).join("\r\n");
}

function findHeader(headers: string[], ...names: string[]): string | undefined {
  const accepted = new Set(names.map(normalizeHeader));
  return headers.find(header => accepted.has(normalizeHeader(header)));
}

export function mapYnabCsv(register: CsvTable, plan: CsvTable | null, locale: string, currency: string): ImportPreview {
  const accountColumn = findHeader(register.headers, "Account");
  const dateColumn = findHeader(register.headers, "Date");
  const payeeColumn = findHeader(register.headers, "Payee");
  const outflowColumn = findHeader(register.headers, "Outflow");
  const inflowColumn = findHeader(register.headers, "Inflow");
  const categoryColumn = findHeader(register.headers, "Category", "Category Group/Category");
  if (!accountColumn || !dateColumn || !payeeColumn || (!outflowColumn && !inflowColumn)) {
    return { source: "ynab", records: [], assignments: [], categories: [], duplicateIndices: [], errors: [{ row: 1, message: "This does not look like a YNAB transaction register export. Map the file as generic CSV instead." }], warnings: [], omitted: [] };
  }
  const preview: ImportPreview = { source: "ynab", records: [], assignments: [], categories: [], duplicateIndices: [], errors: [], warnings: [], omitted: [] };
  register.rows.forEach((row, index) => {
    const sourceRow = index + 2;
    const date = parseImportDate(row[dateColumn] ?? "", locale);
    const account = (row[accountColumn] ?? "").trim();
    const outflow = outflowColumn ? parseMoney(row[outflowColumn] ?? "", locale, currency) : null;
    const inflow = inflowColumn ? parseMoney(row[inflowColumn] ?? "", locale, currency) : null;
    const category = categoryColumn ? (row[categoryColumn] ?? "").trim() : "";
    const payee = (row[payeeColumn] ?? "").trim();
    const amount = outflow ? Math.abs(outflow) : inflow ? Math.abs(inflow) : 0;
    if (!date || !account || !amount) {
      preview.errors.push({ row: sourceRow, message: !date ? "Invalid register date." : !account ? "Missing account name." : "Row has no inflow or outflow amount." });
      return;
    }
    const transferMatch = /^transfer\s*:\s*(.+)$/i.exec(category);
    const openingBalance = /^(?:starting|opening) balance$/i.test(payee) || /^(?:starting|opening) balance$/i.test(category);
    const kind = openingBalance ? "adjustment" : transferMatch ? "transfer" : inflow && inflow > 0 ? "income" : "expense";
    const categoryParts = category.split(/\s*(?:\/|:)\s*/).filter(Boolean);
    preview.records.push({
      source_row: sourceRow, date, account, payee, amount, kind,
      category: kind === "expense" ? categoryParts.at(-1) ?? "" : "",
      group: kind === "expense" && categoryParts.length > 1 ? categoryParts[0] : "",
      destination: transferMatch?.[1].trim() ?? "",
      adjustment_direction: kind === "adjustment" ? inflow && inflow > 0 ? "increase" : "decrease" : null,
      budget_effect: /credit card|card payment|^payment\s*:/i.test(category) ? "credit_card_payment" : "none",
      fingerprint: [date, account, payee.toLocaleLowerCase(), amount, kind, category.toLocaleLowerCase()].join("|"),
    });
  });
  pairTransfers(preview);
  if (!plan) preview.warnings.push({ row: 0, message: "Plan export was not supplied. Categories, assignments, and card-payment associations cannot be restored." });
  else parseYnabPlan(plan, locale, currency, preview);
  preview.omitted.push("YNAB exports do not include category targets or notes; set these up manually after import.");
  preview.omitted.push("Recurring rules and loan schedules are not included by this migration adapter and need manual setup.");
  return preview;
}

function parseYnabPlan(plan: CsvTable, locale: string, currency: string, preview: ImportPreview): void {
  const monthColumn = findHeader(plan.headers, "Month");
  const combinedCategoryColumn = findHeader(plan.headers, "Category Group/Category", "Group/Category");
  const categoryGroupColumn = findHeader(plan.headers, "Category Group", "Group");
  const categoryNameColumn = findHeader(plan.headers, "Category");
  const assignedColumn = findHeader(plan.headers, "Budgeted", "Assigned");
  const activityColumn = findHeader(plan.headers, "Activity");
  const availableColumn = findHeader(plan.headers, "Available");
  if (!monthColumn || (!combinedCategoryColumn && (!categoryGroupColumn || !categoryNameColumn)) || !assignedColumn) {
    preview.warnings.push({ row: 1, message: "The plan export is missing Month, Category, or Budgeted columns; monthly assignments were not imported." });
    return;
  }
  const categories = new Map<string, { group: string; name: string }>();
  const seenAssignments = new Set<string>();
  plan.rows.forEach((row, index) => {
    const path = combinedCategoryColumn
      ? (row[combinedCategoryColumn] ?? "").trim()
      : `${(row[categoryGroupColumn!] ?? "").trim()}:${(row[categoryNameColumn!] ?? "").trim()}`;
    const pieces = path.split(/\s*(?:\/|:)\s*/).filter(Boolean);
    if (pieces.length < 2) return;
    const group = pieces[0].trim();
    const name = pieces.slice(1).join(" : ").trim();
    if (!group || !name) return;
    categories.set(`${group.toLocaleLowerCase()}|${name.toLocaleLowerCase()}`, { group, name });
    const month = parseImportMonth(row[monthColumn] ?? "", locale);
    const amount = parseMoney(row[assignedColumn] ?? "", locale, currency);
    if (!month || amount === null) {
      preview.errors.push({ row: index + 2, message: !month ? "Invalid month in plan export." : "Missing or invalid assigned amount in plan export." });
      return;
    }
    const assignmentKey = `${month}|${group.toLocaleLowerCase()}|${name.toLocaleLowerCase()}`;
    if (seenAssignments.has(assignmentKey)) {
      preview.errors.push({ row: index + 2, message: "This category has more than one assignment for the month." });
      return;
    }
    seenAssignments.add(assignmentKey);
    for (const [field, column] of [["available", availableColumn], ["activity", activityColumn]] as const) {
      if (column && (row[column] ?? "").trim() && parseMoney(row[column] ?? "", locale, currency) === null) {
        preview.warnings.push({ row: index + 2, message: `The comparison-only ${field} amount is invalid and will not be used.` });
      }
    }
    const available = availableColumn ? parseMoney(row[availableColumn] ?? "", locale, currency) : null;
    const activity = activityColumn ? parseMoney(row[activityColumn] ?? "", locale, currency) : null;
    preview.assignments.push({ group, category: name, month, amount, available, activity });
  });
  preview.categories = [...categories.values()];
}

function parseImportMonth(value: string, locale: string): string | null {
  const input = value.trim();
  const yearAndMonth = /^(\d{4})-(\d{1,2})$/.exec(input);
  if (yearAndMonth) {
    const month = Number(yearAndMonth[2]);
    return month >= 1 && month <= 12 ? `${yearAndMonth[1]}-${String(month).padStart(2, "0")}-01` : null;
  }
  const date = parseImportDate(input, locale);
  if (date) return `${date.slice(0, 7)}-01`;
  const monthYear = /^([A-Za-z]+)\s+(\d{4})$/.exec(input);
  if (monthYear) {
    const candidates = Array.from({ length: 12 }, (_, index) => {
      const date = new Date(Date.UTC(2024, index, 1));
      return [new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }).format(date),
        new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(date)];
    });
    const month = candidates.findIndex(names => names.some(name => name.toLocaleLowerCase().replace(/\.$/, "") === monthYear[1].toLocaleLowerCase().replace(/\.$/, "")));
    if (month >= 0) return `${monthYear[2]}-${String(month + 1).padStart(2, "0")}-01`;
  }
  return null;
}

function pairTransfers(preview: ImportPreview): void {
  const transfers = preview.records.filter(record => record.kind === "transfer");
  const removed = new Set<ImportRecord>();
  for (const transfer of transfers) {
    if (removed.has(transfer)) continue;
    const matches = transfers.filter(item => item !== transfer && !removed.has(item)
      && item.date === transfer.date && item.amount === transfer.amount
      && item.account.toLocaleLowerCase() === transfer.destination.toLocaleLowerCase()
      && item.destination.toLocaleLowerCase() === transfer.account.toLocaleLowerCase());
    if (matches.length === 1) removed.add(matches[0]);
    else if (matches.length > 1) {
      removed.add(transfer);
      matches.forEach(item => removed.add(item));
      preview.errors.push({ row: transfer.source_row, message: "This transfer has multiple matching register sides and was excluded; review the source rows and import a corrected register." });
    }
    else preview.warnings.push({ row: transfer.source_row, message: transfer.destination
      ? "This transfer has no matching register side; review the destination and amount."
      : "This transfer does not identify a destination account; map it before importing." });
  }
  preview.records = preview.records.filter(record => !removed.has(record));
  preview.duplicateIndices = repeatedRecordIndices(preview.records);
}

export function repeatedRecordIndices(records: ImportRecord[]): number[] {
  const seen = new Set<string>();
  const duplicates: number[] = [];
  records.forEach((record, index) => {
    if (seen.has(record.fingerprint)) duplicates.push(index);
    else seen.add(record.fingerprint);
  });
  return duplicates;
}

export function findImportDuplicates(records: ImportRecord[], existing: Transaction[], accounts: Account[], categories: Category[]): Set<number> {
  const accountNames = new Map(accounts.map(account => [account.id, account.name.toLocaleLowerCase()]));
  const categoryNames = new Map(categories.map(category => [category.id, category.name.toLocaleLowerCase()]));
  const existingKeys = new Set(existing.map(transaction => [
    transaction.date, accountNames.get(transaction.account_id) ?? "", (transaction.payee ?? "").toLocaleLowerCase(),
    transaction.amount, transaction.kind, categoryNames.get(transaction.category_id ?? "") ?? "",
  ].join("|")));
  return new Set(records.flatMap((record, index) => existingKeys.has([
    record.date, record.account.toLocaleLowerCase(), record.payee.toLocaleLowerCase(),
    record.amount, record.kind, record.category.toLocaleLowerCase(),
  ].join("|")) ? [index] : []));
}
