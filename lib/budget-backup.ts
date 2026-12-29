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
  assignments: ["category_id"],
  recurring_series: ["id"],
  recurring_occurrences: ["series_id", "scheduled_date"],
  loan_schedules: ["account_id"],
  savings_goals: ["id"],
};

const stringFields: Partial<Record<BackupCollection, string[]>> = {
  accounts: ["id", "name", "type", "currency_code", "exchange_rate_updated_at", "icon", "color"],
  category_groups: ["id", "name", "system_key"],
  categories: ["id", "name", "icon", "color", "group_id", "description", "notes", "target_period", "credit_card_account_id"],
  transactions: ["id", "account_id", "destination_account_id", "category_id", "date", "description", "payee", "kind", "adjustment_direction", "budget_effect", "exchange_rate_date", "conversion_source", "destination_exchange_rate_date", "recurring_series_id", "recurring_scheduled_date", "protected_reason"],
  assignments: ["category_id", "month"],
  preferences: ["default_currency", "locale"],
  recurring_series: ["id", "account_id", "category_id", "kind", "description", "payee", "start_date", "end_date", "frequency"],
  recurring_occurrences: ["series_id", "scheduled_date", "status", "description"],
  loan_schedules: ["account_id", "first_due_date"],
  savings_goals: ["id", "name", "deadline", "category_id", "account_id", "archived_at", "created_at"],
};

const nullableFields: Partial<Record<BackupCollection, string[]>> = {
  accounts: ["statement_balance", "statement_minimum_due", "statement_date", "statement_due_date", "credit_limit"],
  category_groups: ["system_key"],
  categories: ["target_amount", "target_period", "credit_card_account_id"],
  transactions: ["destination_account_id", "category_id", "payee", "adjustment_direction", "destination_amount", "destination_base_amount", "destination_exchange_rate_snapshot", "destination_exchange_rate_date", "recurring_series_id", "recurring_scheduled_date", "protected_reason"],
  recurring_series: ["category_id", "end_date"],
  recurring_occurrences: ["amount", "description"],
  savings_goals: ["category_id", "account_id", "archived_at"],
};

const integerFields: Partial<Record<BackupCollection, string[]>> = {
  accounts: ["statement_balance", "statement_minimum_due", "credit_limit"],
  category_groups: ["sort_order"],
  categories: ["target_amount", "warning_threshold", "sort_order"],
  transactions: ["amount", "base_amount", "destination_amount", "destination_base_amount"],
  assignments: ["amount"],
  preferences: ["first_day_of_week"],
  recurring_series: ["amount", "active"],
  recurring_occurrences: ["amount"],
  loan_schedules: ["principal", "annual_rate_bps", "term_months"],
  savings_goals: ["target_amount"],
};

const decimalFields: Partial<Record<BackupCollection, string[]>> = {
  accounts: ["exchange_rate"],
  transactions: ["exchange_rate_snapshot", "destination_exchange_rate_snapshot"],
};

const timestampFields: Partial<Record<BackupCollection, string[]>> = {
  accounts: ["exchange_rate_updated_at"],
  transactions: ["exchange_rate_date", "destination_exchange_rate_date"],
  savings_goals: ["archived_at", "created_at"],
};

const dateFields: Partial<Record<BackupCollection, string[]>> = {
  accounts: ["statement_date", "statement_due_date"],
  transactions: ["date", "recurring_scheduled_date"],
  assignments: ["month"],
  recurring_series: ["start_date", "end_date"],
  recurring_occurrences: ["scheduled_date"],
  loan_schedules: ["first_due_date"],
  savings_goals: ["deadline"],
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
    || typeof value.exported_at !== "string" || Number.isNaN(Date.parse(value.exported_at))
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
      for (const key of stringFields[collection] ?? []) {
        if (normalized[key] === null && nullableFields[collection]?.includes(key)) continue;
        if (typeof normalized[key] !== "string") errors.push(`${collection}[${index + 1}] has an invalid ${key}.`);
      }
      for (const key of integerFields[collection] ?? []) {
        const amount = normalized[key];
        if (amount === null && nullableFields[collection]?.includes(key)) continue;
        if ((typeof amount !== "number" && (typeof amount !== "string" || !/^-?\d+$/.test(amount)))
          || !Number.isSafeInteger(Number(amount))) errors.push(`${collection}[${index + 1}] has an invalid ${key}.`);
      }
      for (const key of decimalFields[collection] ?? []) {
        const amount = normalized[key];
        if (amount === null && nullableFields[collection]?.includes(key)) continue;
        if ((typeof amount !== "number" && typeof amount !== "string")
          || !/^\d+(?:\.\d{1,10})?$/.test(String(amount)) || !Number.isFinite(Number(amount))) {
          errors.push(`${collection}[${index + 1}] has an invalid ${key}.`);
        }
      }
      for (const key of timestampFields[collection] ?? []) {
        const date = normalized[key];
        if (date === null && nullableFields[collection]?.includes(key)) continue;
        if (typeof date !== "string" || Number.isNaN(Date.parse(date))) errors.push(`${collection}[${index + 1}] has an invalid ${key}.`);
      }
      for (const key of dateFields[collection] ?? []) {
        const date = normalized[key];
        if (date === null && nullableFields[collection]?.includes(key)) continue;
        if (!validDate(date)) errors.push(`${collection}[${index + 1}] has an invalid ${key}.`);
      }
      if (collection === "loan_schedules") {
        if (!Array.isArray(normalized.installments)) errors.push(`loan_schedules[${index + 1}] has invalid installments.`);
        else normalized.installments.forEach((installment, installmentIndex) => {
          if (!isObject(installment) || !validDate(installment.due_date)
            || !Number.isSafeInteger(Number(installment.payment))) {
            errors.push(`loan_schedules[${index + 1}] has an invalid installment ${installmentIndex + 1}.`);
          }
        });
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
  for (const collection of ["category_groups", "categories"] as const) {
    const names = new Set<string>();
    for (const record of data[collection]) {
      if (typeof record.name !== "string") continue;
      if (names.has(record.name)) duplicates.push(`${collection}: duplicate name ${record.name}`);
      names.add(record.name);
    }
  }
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
