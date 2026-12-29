export type BackupRecord = Record<string, unknown>;

export const BACKUP_COLLECTIONS = [
  "accounts",
  "category_groups",
  "categories",
  "transactions",
  "assignments",
  "preferences",
  "recurring_series",
  "recurring_occurrences",
  "loan_schedules",
  "savings_goals",
] as const;

export type BackupCollection = typeof BACKUP_COLLECTIONS[number];
export type BudgetBackup = {
  format: "budget-tracker-backup";
  schema_version: 1;
  exported_at: string;
  data: Record<BackupCollection, BackupRecord[]>;
};

const fields: Record<BackupCollection, string[]> = {
  accounts: ["id", "name", "type", "currency_code", "exchange_rate", "exchange_rate_updated_at", "statement_balance", "statement_minimum_due", "statement_date", "statement_due_date", "credit_limit", "icon", "color"],
  category_groups: ["id", "name", "sort_order", "system_key"],
  categories: ["id", "name", "icon", "color", "group_id", "description", "notes", "target_amount", "target_period", "warning_threshold", "sort_order", "credit_card_account_id"],
  transactions: ["id", "account_id", "destination_account_id", "category_id", "date", "description", "payee", "amount", "kind", "adjustment_direction", "budget_effect", "base_amount", "exchange_rate_snapshot", "exchange_rate_date", "conversion_source", "destination_amount", "destination_base_amount", "destination_exchange_rate_snapshot", "destination_exchange_rate_date", "recurring_series_id", "recurring_scheduled_date", "protected_reason", "credit_card_reserve_eligible"],
  assignments: ["category_id", "month", "amount"],
  preferences: ["default_currency", "locale", "first_day_of_week"],
  recurring_series: ["id", "account_id", "category_id", "kind", "description", "payee", "amount", "start_date", "end_date", "frequency", "active"],
  recurring_occurrences: ["series_id", "scheduled_date", "status", "amount", "description"],
  loan_schedules: ["account_id", "principal", "annual_rate_bps", "term_months", "first_due_date", "installments"],
  savings_goals: ["id", "name", "target_amount", "deadline", "category_id", "account_id", "archived_at", "created_at"],
};

const requiredIds: Partial<Record<BackupCollection, string[]>> = {
  accounts: ["id"],
  category_groups: ["id"],
  categories: ["id"],
  transactions: ["id"],
  assignments: ["category_id", "month"],
  recurring_series: ["id"],
  recurring_occurrences: ["series_id", "scheduled_date"],
  loan_schedules: ["account_id"],
  savings_goals: ["id"],
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export type BudgetBackupPreview = {
  backup: BudgetBackup | null;
  errors: string[];
  duplicates: string[];
  missingReferences: string[];
  counts: Record<BackupCollection, number>;
  accounts: { id: string; name: string; currency: string; balance: number | null }[];
};

function validDate(value: unknown): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function validateBudgetBackup(value: unknown): BudgetBackupPreview {
  const errors: string[] = [];
  const duplicates: string[] = [];
  const missingReferences: string[] = [];
  const emptyData = Object.fromEntries(BACKUP_COLLECTIONS.map(name => [name, []])) as Record<BackupCollection, BackupRecord[]>;
  const counts = Object.fromEntries(BACKUP_COLLECTIONS.map(name => [name, 0])) as Record<BackupCollection, number>;
  if (!isObject(value) || value.format !== "budget-tracker-backup" || value.schema_version !== 1
    || !isObject(value.data)) {
    return { backup: null, errors: ["Unsupported or malformed Budget Tracker backup; expected schema version 1."], duplicates, missingReferences, counts, accounts: [] };
  }

  const data = emptyData;
  for (const collection of BACKUP_COLLECTIONS) {
    const records = value.data[collection];
    if (!Array.isArray(records)) {
      errors.push(`Missing or invalid ${collection} collection.`);
      continue;
    }
    counts[collection] = records.length;
    data[collection] = records.flatMap((record, index) => {
      if (!isObject(record)) {
        errors.push(`${collection}[${index + 1}] must be an object.`);
        return [];
      }
      const allowed = new Set(fields[collection]);
      for (const key of Object.keys(record)) {
        if (key !== "user_id" && !allowed.has(key)) errors.push(`${collection}[${index + 1}] contains unsupported field "${key}".`);
      }
      const normalized = Object.fromEntries(fields[collection]
        .filter(key => Object.hasOwn(record, key))
        .map(key => [key, record[key]]));
      for (const key of fields[collection]) {
        if (!Object.hasOwn(normalized, key)) errors.push(`${collection}[${index + 1}] is missing ${key}.`);
      }
      for (const key of requiredIds[collection] ?? []) {
        if (typeof normalized[key] !== "string" || !uuidPattern.test(normalized[key] as string)) {
          errors.push(`${collection}[${index + 1}] has an invalid ${key}.`);
        }
      }
      return [normalized];
    });
  }

  const idSets = new Map<BackupCollection, Set<string>>();
  for (const collection of ["accounts", "category_groups", "categories", "transactions", "recurring_series", "savings_goals"] as const) {
    const ids = new Set<string>();
    for (const record of data[collection]) {
      const id = record.id;
      if (typeof id !== "string") continue;
      if (ids.has(id)) duplicates.push(`${collection}: duplicate id ${id}`);
      ids.add(id);
    }
    idSets.set(collection, ids);
  }

  const accountIds = idSets.get("accounts")!;
  const groupIds = idSets.get("category_groups")!;
  const categoryIds = idSets.get("categories")!;
  const seriesIds = idSets.get("recurring_series")!;
  const checkReference = (collection: string, record: BackupRecord, field: string, ids: Set<string>, allowNull = false) => {
    const id = record[field];
    if (id === null && allowNull) return;
    if (typeof id !== "string" || !ids.has(id)) missingReferences.push(`${collection}.${field} refers to missing record ${String(id)}.`);
  };
  for (const record of data.categories) {
    checkReference("categories", record, "group_id", groupIds);
    checkReference("categories", record, "credit_card_account_id", accountIds, true);
  }
  for (const record of data.transactions) {
    checkReference("transactions", record, "account_id", accountIds);
    checkReference("transactions", record, "destination_account_id", accountIds, true);
    checkReference("transactions", record, "category_id", categoryIds, true);
    checkReference("transactions", record, "recurring_series_id", seriesIds, true);
    if (!validDate(record.date)) errors.push("A transaction has an invalid date.");
  }
  for (const record of data.assignments) checkReference("assignments", record, "category_id", categoryIds);
  for (const record of data.recurring_series) {
    checkReference("recurring_series", record, "account_id", accountIds);
    checkReference("recurring_series", record, "category_id", categoryIds, true);
  }
  for (const record of data.recurring_occurrences) checkReference("recurring_occurrences", record, "series_id", seriesIds);
  for (const record of data.loan_schedules) checkReference("loan_schedules", record, "account_id", accountIds);
  for (const record of data.savings_goals) {
    checkReference("savings_goals", record, "category_id", categoryIds, true);
    checkReference("savings_goals", record, "account_id", accountIds, true);
    if ((record.category_id === null) === (record.account_id === null)) errors.push("A savings goal must reference exactly one category or account.");
  }

  for (const [collection, records] of Object.entries(data) as [BackupCollection, BackupRecord[]][]) {
    if (collection === "preferences" && records.length > 1) errors.push("A backup can contain at most one preferences record.");
    const compoundKeys = new Set<string>();
    for (const record of records) {
      if (collection === "assignments" || collection === "recurring_occurrences") {
        const key = collection === "assignments" ? `${record.category_id}:${record.month}` : `${record.series_id}:${record.scheduled_date}`;
        if (compoundKeys.has(key)) duplicates.push(`${collection}: duplicate key ${key}`);
        compoundKeys.add(key);
      }
      if (collection === "assignments" && !validDate(record.month)) errors.push("An assignment has an invalid month.");
      if (collection === "recurring_occurrences" && !validDate(record.scheduled_date)) errors.push("A recurring occurrence has an invalid date.");
    }
  }

  const uniqueErrors = [...new Set(errors)];
  const uniqueDuplicates = [...new Set(duplicates)];
  const uniqueMissing = [...new Set(missingReferences)];
  const backup = {
    format: "budget-tracker-backup" as const,
    schema_version: 1 as const,
    exported_at: typeof value.exported_at === "string" ? value.exported_at : "",
    data,
  };
  const accountRows = data.accounts.map(record => {
    const id = String(record.id ?? "");
    let balance = 0;
    for (const transaction of data.transactions) {
      const amount = Number(transaction.amount);
      if (!Number.isSafeInteger(amount)) {
        balance = Number.NaN;
        break;
      }
      if (transaction.account_id === id) balance += transaction.kind === "income" ? amount
        : transaction.kind === "adjustment" ? transaction.adjustment_direction === "increase" ? amount : -amount
          : -amount;
      if (transaction.kind === "transfer" && transaction.destination_account_id === id) {
        const destinationAmount = transaction.destination_amount;
        balance += destinationAmount === null ? amount : Number(destinationAmount);
      }
    }
    return {
      id,
      name: String(record.name ?? "Unnamed account"),
      currency: String(record.currency_code ?? ""),
      balance: Number.isSafeInteger(balance) ? balance : null,
    };
  });
  return {
    backup: uniqueErrors.length || uniqueDuplicates.length || uniqueMissing.length ? null : backup,
    errors: uniqueErrors,
    duplicates: uniqueDuplicates,
    missingReferences: uniqueMissing,
    counts,
    accounts: accountRows,
  };
}
