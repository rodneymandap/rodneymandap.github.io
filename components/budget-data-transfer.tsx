import { ChangeEvent, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  accountBalance, Account, AccountType, Assignment, Category, CategoryGroup, creditCardPaymentMetrics,
  SavingsGoal, Transaction, ACCOUNT_TYPES,
} from "../lib/budget";
import {
  assignmentsToCsv, BUDGET_BACKUP_FORMAT, BUDGET_BACKUP_VERSION, buildImportBackup, BudgetBackup,
  createBudgetBackup, CsvMapping, CsvTable, ImportField, ImportPreview, mapGenericCsv, mapYnabCsv,
  parseDelimitedText, repeatedRecordIndices, suggestCsvMapping, transactionsToCsv, validateBudgetBackup,
} from "../lib/budget-import";
import { BudgetPreferences, CURRENCIES, formatCurrency, LOCALES } from "../lib/budget-format";
import { LoanSchedule } from "../lib/loan-schedule";
import { RecurringOccurrence, RecurringSeries } from "../lib/recurring";

type SourceChoice = "detect" | "native" | "ynab" | "generic";
type ResolvedSource = "native" | "ynab" | "csv";
type AccountMapping = { name: string; type: AccountType };
type CategoryMapping = { group: string; name: string };

type Props = {
  client: SupabaseClient;
  userId: string;
  preferences: BudgetPreferences;
  accounts: Account[];
  categories: Category[];
  groups: CategoryGroup[];
  assignments: Assignment[];
  transactions: Transaction[];
  goals: SavingsGoal[];
  recurringSeries: RecurringSeries[];
  recurringOccurrences: RecurringOccurrence[];
  loanSchedules: LoanSchedule[];
  budgetEmpty: boolean;
  onImported: () => Promise<void>;
};

const fieldOptions: { field: ImportField; label: string }[] = [
  { field: "date", label: "Date" }, { field: "account", label: "Account" },
  { field: "payee", label: "Payee / description" }, { field: "amount", label: "Amount" },
  { field: "inflow", label: "Inflow / credit" }, { field: "outflow", label: "Outflow / debit" },
  { field: "category", label: "Category" }, { field: "group", label: "Category group" },
  { field: "kind", label: "Transaction type" }, { field: "destination", label: "Transfer destination" },
  { field: "month", label: "Budget month" }, { field: "assigned", label: "Assigned amount" },
  { field: "activity", label: "Activity / spending" }, { field: "available", label: "Available amount" },
];
const nativeSections = [
  ["accounts", "Accounts"], ["category_groups", "Category groups"], ["categories", "Categories"],
  ["assignments", "Monthly assignments"], ["transactions", "Transactions"],
  ["savings_goals", "Savings goals"], ["recurring_series", "Recurring bills"],
  ["recurring_occurrences", "Recurring history"], ["loan_schedules", "Loan schedules"],
] as const;
const nativeFields: Record<(typeof nativeSections)[number][0], string> = {
  accounts: "id,name,type,currency_code,exchange_rate,exchange_rate_updated_at,statement_balance,statement_minimum_due,statement_date,statement_due_date,credit_limit,icon,color",
  category_groups: "id,name,sort_order,system_key",
  categories: "id,name,icon,color,group_id,description,notes,target_amount,target_period,warning_threshold,sort_order,credit_card_account_id",
  assignments: "category_id,month,amount",
  transactions: "id,account_id,destination_account_id,category_id,date,description,payee,amount,kind,adjustment_direction,budget_effect,base_amount,exchange_rate_snapshot,exchange_rate_date,conversion_source,destination_amount,destination_base_amount,destination_exchange_rate_snapshot,destination_exchange_rate_date,recurring_series_id,recurring_scheduled_date,protected_reason,credit_card_reserve_eligible",
  savings_goals: "id,name,target_amount,deadline,category_id,account_id,archived_at,created_at",
  recurring_series: "id,account_id,category_id,kind,description,payee,amount,start_date,end_date,frequency,active",
  recurring_occurrences: "series_id,scheduled_date,status,amount,description",
  loan_schedules: "account_id,principal,annual_rate_bps,term_months,first_due_date,installments",
};
const boxClass = "rounded-lg border border-slate-300 bg-white p-4 text-slate-900 dark:border-[#283a60] dark:bg-[#111a2e] dark:text-[#edf3ff]";
const fieldClass = "budget-field min-h-11 w-full rounded-md border px-3 py-2";
const actionClass = "inline-flex min-h-11 items-center justify-center rounded-md border border-[#5e87d8] bg-[#4f73ba] px-4 py-2 text-sm font-semibold text-white hover:bg-[#6488d1] disabled:cursor-not-allowed disabled:opacity-50";
const subtleClass = "inline-flex min-h-11 items-center justify-center rounded-md border border-slate-400 px-3 py-2 text-sm font-semibold dark:border-slate-600";

async function readTable<T>(client: SupabaseClient, table: string, fields: string, order: string): Promise<T[]> {
  const result: T[] = [];
  while (true) {
    let query = client.from(table).select(fields).order(order);
    if (table === "budget_assignments") query = query.order("category_id");
    if (table === "budget_recurring_occurrences") query = query.order("series_id");
    if (table === "budget_categories" || table === "budget_category_groups") query = query.order("id");
    const response = await query.range(result.length, result.length + 999);
    if (response.error) throw new Error(response.error.message);
    const page = response.data as T[] | null;
    if (!page) throw new Error(`Could not export ${table}.`);
    result.push(...page);
    if (page.length < 1000) return result;
  }
}

function hasColumn(table: CsvTable, name: string): boolean {
  const key = name.toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
  return table.headers.some(header => header.toLocaleLowerCase().replace(/[^a-z0-9]/g, "") === key);
}

function accountNames(preview: ImportPreview): string[] {
  return [...new Set(preview.records.flatMap(record => [record.account, record.destination])
    .filter(Boolean).map(name => name.trim()))];
}

function categoryRows(preview: ImportPreview): { key: string; group: string; name: string }[] {
  const values = [
    ...preview.categories,
    ...preview.records.filter(record => record.kind === "expense" && record.category)
      .map(record => ({ group: record.group, name: record.category })),
  ];
  return [...new Map(values.map(item => {
    const group = item.group || "Imported CSV";
    const key = `${group.toLocaleLowerCase()}\u0000${item.name.toLocaleLowerCase()}`;
    return [key, { key, group, name: item.name }] as const;
  })).values()];
}

function escapeDownloadName(value: string): string {
  return value.replace(/[^a-z0-9-]/gi, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "budget";
}

async function fingerprint(value: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error("This browser cannot create an idempotency key. Use a modern browser with Web Crypto enabled.");
  const bytes = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

function download(filename: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function monthOf(value: string): string {
  return value.slice(0, 7);
}

export default function BudgetDataTransfer(props: Props) {
  const [source, setSource] = useState<SourceChoice>("detect");
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [nativeBackup, setNativeBackup] = useState<BudgetBackup | null>(null);
  const [nativeCheck, setNativeCheck] = useState<ReturnType<typeof validateBudgetBackup> | null>(null);
  const [ynabPlanValid, setYnabPlanValid] = useState(false);
  const [genericTable, setGenericTable] = useState<CsvTable | null>(null);
  const [mapping, setMapping] = useState<CsvMapping>({});
  const [accountMapping, setAccountMapping] = useState<Record<string, AccountMapping>>({});
  const [categoryMapping, setCategoryMapping] = useState<Record<string, CategoryMapping>>({});
  const [paymentCategoryAccounts, setPaymentCategoryAccounts] = useState<Record<string, string>>({});
  const [currency, setCurrency] = useState(props.preferences.default_currency);
  const [importLocale, setImportLocale] = useState(props.preferences.locale);
  const [acknowledged, setAcknowledged] = useState(false);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [includedDuplicates, setIncludedDuplicates] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fileFingerprint, setFileFingerprint] = useState("");

  const mappedPreview = useMemo(() => {
    if (!preview) return null;
    const mapCategory = (group: string, name: string) => {
      const fallbackGroup = group || "Imported CSV";
      const mapped = categoryMapping[`${fallbackGroup.toLocaleLowerCase()}\u0000${name.toLocaleLowerCase()}`];
      return mapped ?? { group: fallbackGroup, name };
    };
    return {
      ...preview,
      records: preview.records.map(record => {
        const mappedCategory = record.category ? mapCategory(record.group, record.category) : { group: "", name: "" };
        return {
          ...record,
          account: accountMapping[record.account]?.name ?? record.account,
          destination: accountMapping[record.destination]?.name ?? record.destination,
          category: mappedCategory.name,
          group: mappedCategory.group,
        };
      }),
      categories: categoryRows(preview).map(item => mapCategory(item.group, item.name)),
      assignments: preview.assignments.map(item => ({ ...item, ...mapCategory(item.group, item.category), category: mapCategory(item.group, item.category).name })),
    };
  }, [preview, accountMapping, categoryMapping]);

  const mappedAccountTypes = useMemo(() => Object.fromEntries(Object.entries(accountMapping).map(([original, value]) => [
    value.name, value.type,
  ])), [accountMapping]);

  const prepared = useMemo(() => {
    if (!mappedPreview) return { backup: null as BudgetBackup | null, error: "" };
    try {
      const kept = skipDuplicates
        ? { ...mappedPreview, records: mappedPreview.records.filter((_, index) =>
          !mappedPreview.duplicateIndices.includes(index) || includedDuplicates.includes(index)) }
        : mappedPreview;
      return {
        backup: buildImportBackup(kept, {
          currency,
          locale: importLocale,
          firstDayOfWeek: props.preferences.first_day_of_week,
          accountTypes: mappedAccountTypes,
          paymentCategoryAccounts: Object.fromEntries(Object.entries(paymentCategoryAccounts).map(([key, account]) => {
            const mapped = categoryMapping[key] ?? categoryRows(preview!).find(item => item.key === key);
            return [mapped ? `${mapped.group.toLocaleLowerCase()}\u0000${mapped.name.toLocaleLowerCase()}` : key,
              accountMapping[account]?.name ?? account];
          })),
          now: "1970-01-01T00:00:00.000Z",
        }),
        error: "",
      };
    } catch (failure) {
      return { backup: null, error: failure instanceof Error ? failure.message : "Could not prepare this import." };
    }
  }, [mappedPreview, preview, skipDuplicates, includedDuplicates, currency, importLocale, props.preferences.first_day_of_week, mappedAccountTypes, paymentCategoryAccounts, categoryMapping, accountMapping]);

  const nonEmpty = !props.budgetEmpty;
  const validNative = Boolean(nativeBackup && nativeCheck?.valid);
  const validCsv = Boolean(prepared.backup && mappedPreview && (mappedPreview.records.length || mappedPreview.assignments.length) && !prepared.error);
  const hasUnmappedTransfer = Boolean(mappedPreview?.records.some(record => record.kind === "transfer" && !record.destination));
  const ready = !busy && !nonEmpty && acknowledged && (nativeBackup ? validNative
    : validCsv && (mappedPreview?.source !== "ynab" || files.length >= 2 && ynabPlanValid) && !hasUnmappedTransfer);

  async function exportNative(): Promise<void> {
    setBusy(true); setError(""); setNotice("");
    try {
      const tables = await Promise.all(nativeSections.map(async ([table, label]) => {
        const order = table === "accounts" || table === "category_groups" || table === "categories"
          || table === "transactions" || table === "recurring_series" ? "id"
          : table === "assignments" ? "month" : table === "recurring_occurrences" ? "scheduled_date"
            : table === "savings_goals" ? "deadline" : "account_id";
        return [table, await readTable(props.client, `budget_${table}`, nativeFields[table], order)] as const;
      }));
      const data = Object.fromEntries(tables) as unknown as BudgetBackup["data"];
      const preferences = await readTable<BudgetPreferences>(props.client, "budget_preferences", "default_currency,locale,first_day_of_week", "user_id");
      const backup = createBudgetBackup({ ...data, preferences: preferences[0] ?? props.preferences });
      download(`budget-tracker-backup-v${BUDGET_BACKUP_VERSION}-${escapeDownloadName(new Date().toISOString().slice(0, 10))}.json`,
        JSON.stringify(backup, null, 2), "application/json");
      setNotice("Backup downloaded. It contains sensitive financial information; store it securely.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not export the budget.");
    } finally { setBusy(false); }
  }

  function exportTransactions(): void {
    download("budget-transactions.csv", transactionsToCsv(props.transactions, props.accounts, props.categories), "text/csv;charset=utf-8");
  }

  function exportBudget(): void {
    download("budget-monthly-assignments.csv",
      assignmentsToCsv(props.assignments, props.categories, props.groups, props.transactions, props.preferences.default_currency),
      "text/csv;charset=utf-8");
  }

  function resetImport(): void {
    setFiles([]); setPreview(null); setNativeBackup(null); setNativeCheck(null);
    setGenericTable(null); setMapping({}); setAccountMapping({}); setCategoryMapping({}); setPaymentCategoryAccounts({});
    setYnabPlanValid(false); setIncludedDuplicates([]);
    setAcknowledged(false); setFileFingerprint(""); setError(""); setNotice("");
  }

  async function onFilesChanged(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    setFiles(Array.from(event.target.files ?? []));
    setPreview(null); setNativeBackup(null); setNativeCheck(null); setGenericTable(null);
    setAccountMapping({}); setCategoryMapping({}); setPaymentCategoryAccounts({}); setAcknowledged(false); setYnabPlanValid(false);
    setIncludedDuplicates([]); setError(""); setNotice("");
    event.target.value = "";
  }

  function rememberAccounts(next: ImportPreview): void {
    setAccountMapping(Object.fromEntries(accountNames(next).map(name => [
      name,
      { name, type: /credit|card|visa|mastercard/i.test(name) ? "credit_card" as const : "checking" as const },
    ])));
  }

  async function previewFiles(): Promise<void> {
    setBusy(true); setError(""); setNotice(""); setAcknowledged(false);
    try {
      if (!files.length) throw new Error("Choose a backup or CSV/TSV file first.");
      if (files.some(file => file.size > 20 * 1024 * 1024) || files.reduce((size, file) => size + file.size, 0) > 20 * 1024 * 1024) {
        throw new Error("The selected import exceeds the 20 MB limit.");
      }
      const contents = await Promise.all(files.map(file => file.text()));
      const contentHash = await fingerprint(`${source}\u0000${contents.slice().sort().join("\u0000")}`);
      setFileFingerprint(contentHash);
      const nativeFiles = contents.filter(text => text.trimStart().startsWith("{"));
      const rawNative = nativeFiles[0];
      const choice = source === "detect" ? rawNative ? "native" : undefined : source;
      if (choice === "native") {
        if (files.length !== 1 || nativeFiles.length !== 1) throw new Error("Choose exactly one native JSON backup file.");
        const raw = rawNative;
        if (!raw) throw new Error("Choose a JSON Budget Tracker backup file.");
        const value: unknown = JSON.parse(raw);
        const validation = validateBudgetBackup(value);
        setNativeCheck(validation);
        setNativeBackup(validation.valid ? value as BudgetBackup : null);
        setPreview(null); setGenericTable(null); setYnabPlanValid(false);
        if (!validation.valid) setError(validation.errors.join(" "));
        return;
      }
      if (rawNative) throw new Error("Choose one native JSON backup at a time.");
      const tables = contents.map(text => parseDelimitedText(text));
      const hasRegister = tables.some(table => hasColumn(table, "Account") && hasColumn(table, "Date") && hasColumn(table, "Payee"));
      const resolved = choice ?? (hasRegister ? "ynab" : "generic");
      let next: ImportPreview;
      if (resolved === "ynab") {
        if (tables.length !== 2) throw new Error("Choose exactly two YNAB files: one plan export and one transaction register.");
        const register = tables.find(table => hasColumn(table, "Account") && hasColumn(table, "Date") && hasColumn(table, "Payee"));
        if (!register) throw new Error("Could not identify a YNAB register. Choose Generic CSV/TSV and map its columns.");
        const plan = tables.find(table => table !== register);
        const planValid = Boolean(plan && hasColumn(plan, "Month")
          && (hasColumn(plan, "Category") || hasColumn(plan, "Category Group/Category"))
          && (hasColumn(plan, "Budgeted") || hasColumn(plan, "Assigned")));
        setYnabPlanValid(planValid);
        next = mapYnabCsv(register, plan ?? null, importLocale, currency);
        setGenericTable(null);
      } else {
        if (tables.length !== 1) throw new Error("Choose one generic CSV/TSV file at a time.");
        setYnabPlanValid(false);
        const table = tables[0];
        setGenericTable(table);
        const suggested = suggestCsvMapping(table.headers);
        setMapping(suggested);
        next = mapGenericCsv(table, suggested, importLocale, currency);
      }
      next.duplicateIndices = repeatedRecordIndices(next.records);
      setIncludedDuplicates([]);
      setPreview(next); setNativeBackup(null); setNativeCheck(null);
      rememberAccounts(next);
      if (source === "ynab" && tables.length !== 2) setError("YNAB migration requires exactly one plan export and one transaction register export.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not read the selected file.");
      setPreview(null); setNativeBackup(null); setNativeCheck(null);
    } finally { setBusy(false); }
  }

  function updateGenericPreview(): void {
    if (!genericTable) return;
    const next = mapGenericCsv(genericTable, mapping, importLocale, currency);
    next.duplicateIndices = repeatedRecordIndices(next.records);
    setPreview(next); rememberAccounts(next); setIncludedDuplicates([]); setAcknowledged(false); setError("");
  }

  async function applyImport(): Promise<void> {
    setBusy(true); setError(""); setNotice("");
    try {
      if (nonEmpty) throw new Error("Restore is available only for an empty budget. Existing data was not changed.");
      if (!acknowledged) throw new Error("Confirm that you reviewed the preview before importing.");
      let payload: BudgetBackup;
      let resolved: ResolvedSource;
      if (source === "native" || nativeBackup) {
        if (!nativeBackup || !nativeCheck?.valid) throw new Error("Fix the backup validation errors before importing.");
        payload = nativeBackup;
        resolved = "native";
      } else {
        if (!prepared.backup || !mappedPreview) throw new Error(prepared.error || "Preview and validate the import first.");
        if (mappedPreview.source === "ynab" && (files.length < 2 || !ynabPlanValid)) throw new Error("Choose both valid YNAB plan and register export files.");
        if (hasUnmappedTransfer) throw new Error("Map a destination account for every transfer before importing.");
        if (mappedPreview.errors.length && !acknowledged) throw new Error("Review invalid rows before importing.");
        payload = prepared.backup;
        resolved = mappedPreview.source === "ynab" ? "ynab" : "csv";
      }
      const importPayload = { ...payload, source: resolved };
      const fingerprintInput = `${fileFingerprint}\u0000${resolved}\u0000${currency}\u0000${importLocale}\u0000${JSON.stringify(mapping)}\u0000${JSON.stringify(accountMapping)}\u0000${JSON.stringify(categoryMapping)}\u0000${JSON.stringify(paymentCategoryAccounts)}\u0000${skipDuplicates}\u0000${includedDuplicates.join(",")}`;
      const idempotencyKey = await fingerprint(fingerprintInput);
      const result = await props.client.rpc("restore_budget_backup", {
        p_backup: importPayload,
        p_idempotency_key: idempotencyKey,
      });
      if (result.error) throw new Error(result.error.message);
      const details = result.data as { already_imported?: boolean; records?: number } | null;
      await props.onImported();
      const successMessage = details?.already_imported
        ? "This exact import was already applied; no records were duplicated."
        : `Import complete. ${details?.records ?? "Budget"} records restored. Invalid rows were not imported.`;
      resetImport();
      setNotice(successMessage);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The import failed. No partial changes were applied.");
    } finally { setBusy(false); }
  }

  const sourceAccounts = preview ? accountNames(preview) : [];
  const sourceCategories = preview ? categoryRows(preview) : [];
  const balanceAccounts = prepared.backup?.data.accounts ?? [];
  const balanceTransactions = prepared.backup?.data.transactions ?? [];
  const accountRows = balanceAccounts.map(account => ({
    ...account,
    balance: accountBalance(account.id, balanceTransactions, balanceAccounts),
  }));
  const month = mappedPreview
    ? [...mappedPreview.records.map(record => record.date.slice(0, 7)),
      ...mappedPreview.assignments.map(assignment => assignment.month.slice(0, 7))].sort().at(-1)
      ?? new Date().toISOString().slice(0, 7)
    : new Date().toISOString().slice(0, 7);
  const cardMetrics = prepared.backup
    ? creditCardPaymentMetrics(month, prepared.backup.data.accounts, prepared.backup.data.categories,
      prepared.backup.data.assignments, prepared.backup.data.transactions, currency)
    : [];
  const skipInvalidAcknowledgement = Boolean(mappedPreview?.errors.length);

  return <section className="space-y-5" aria-labelledby="import-export-title">
    <div>
      <h3 id="import-export-title" className="text-lg font-semibold">Import &amp; Export</h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        Download a full versioned backup or CSV files for analysis. Restore only into an empty budget.
      </p>
    </div>
    <div className={`${boxClass} max-w-3xl space-y-4`}>
      <div>
        <h4 className="font-semibold">Export</h4>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Full JSON backups preserve account, category, assignment, transaction, transfer, reserve, FX, goal, recurring, loan, and preference data. CSV files are for analysis and migration, not lossless restore.</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={actionClass} disabled={busy} onClick={() => void exportNative()}>Download full JSON backup</button>
        <button type="button" className={subtleClass} disabled={busy} onClick={exportTransactions}>Download transaction CSV</button>
        <button type="button" className={subtleClass} disabled={busy} onClick={exportBudget}>Download monthly budget CSV</button>
      </div>
      <p className="text-sm font-medium text-amber-800 dark:text-amber-200">Backup files contain sensitive financial information. Store them securely and do not share them publicly.</p>
    </div>
    <div className={`${boxClass} max-w-3xl space-y-4`}>
      <div>
        <h4 className="font-semibold">Import or restore</h4>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Files are read in this browser and are not retained by this app after the preview is cleared. No budget changes occur until you confirm.</p>
      </div>
      <label className="block max-w-md text-sm font-medium">
        Source format
        <select className={`${fieldClass} mt-1`} value={source} disabled={busy} onChange={event => {
          setSource(event.target.value as SourceChoice); resetImport();
        }}>
          <option value="detect">Detect from selected files</option>
          <option value="native">Budget Tracker JSON backup</option>
          <option value="ynab">YNAB plan + transaction exports</option>
          <option value="generic">Generic CSV/TSV with column mapping</option>
        </select>
      </label>
      <label className="block max-w-xl text-sm font-medium">
        Backup or data files
        <input className={`${fieldClass} mt-1`} type="file" multiple accept=".json,.csv,.tsv,.txt,application/json,text/csv,text/tab-separated-values" disabled={busy} onChange={event => void onFilesChanged(event)} />
      </label>
      {files.length > 0 && <ul className="max-w-xl space-y-1 text-xs text-slate-600 dark:text-slate-300" aria-label="Selected files">
        {files.map((file, index) => <li key={`${file.name}-${index}`} className="break-all">{file.name} · {Math.ceil(file.size / 1024)} KB</li>)}
      </ul>}
      <p className="text-xs text-slate-600 dark:text-slate-300">Maximum 20 MB total. YNAB imports need both the plan and register exports. CSV/TSV supports locale-specific dates and amounts.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block min-w-52 text-sm font-medium">
          Import currency
          <select className={`${fieldClass} mt-1`} value={currency} disabled={busy} onChange={event => { setCurrency(event.target.value); setAcknowledged(false); }}>
            {CURRENCIES.map(item => <option key={item.code} value={item.code}>{item.code} — {item.name}</option>)}
          </select>
        </label>
        <label className="block min-w-52 text-sm font-medium">
          Date and number format
          <select className={`${fieldClass} mt-1`} value={importLocale} disabled={busy} onChange={event => {
            setImportLocale(event.target.value); setAcknowledged(false);
          }}>
            {LOCALES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <button type="button" className={actionClass} disabled={busy || !files.length} onClick={() => void previewFiles()}>{busy ? "Reading…" : "Validate and preview"}</button>
      </div>
      {nonEmpty && <p className="rounded-md border border-amber-500 p-3 text-sm text-amber-900 dark:text-amber-200">This budget already contains data. Import and restore are blocked; no data will be overwritten or merged.</p>}
      {error && <p role="alert" className="rounded-md border border-red-400 p-3 text-sm text-red-800 dark:text-red-200">{error}</p>}
      {notice && <p role="status" className="rounded-md border border-emerald-400 p-3 text-sm text-emerald-800 dark:text-emerald-200">{notice}</p>}

      {genericTable && preview?.source === "generic" && <section className="space-y-3 rounded-md border border-slate-300 p-3 dark:border-slate-600" aria-label="CSV column mapping">
        <h5 className="font-semibold">Map CSV columns</h5>
        <p className="text-sm text-slate-600 dark:text-slate-300">Map only fields present in your file. Missing required values are reported instead of guessed.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {fieldOptions.map(item => <label key={item.field} className="text-sm">
            {item.label}
            <select className={`${fieldClass} mt-1`} value={mapping[item.field] ?? ""} onChange={event => {
              setMapping({ ...mapping, [item.field]: event.target.value || undefined }); setAcknowledged(false);
            }}>
              <option value="">Not mapped</option>
              {genericTable.headers.map(header => <option key={header} value={header}>{header}</option>)}
            </select>
          </label>)}
        </div>
        <button type="button" className={subtleClass} onClick={updateGenericPreview}>Update mapped preview</button>
      </section>}

      {nativeCheck && <section className="space-y-3 rounded-md border border-slate-300 p-3 dark:border-slate-600" aria-label="Backup validation preview">
        <h5 className="font-semibold">Native backup preview · version {nativeBackup?.version ?? "unsupported"}</h5>
        {nativeBackup && <dl className="grid gap-2 text-sm sm:grid-cols-2">{nativeSections.map(([key, label]) =>
          <div key={key} className="flex justify-between gap-3"><dt>{label}</dt><dd className="font-semibold">{nativeCheck.counts[key] ?? 0}</dd></div>)}</dl>}
        {nativeBackup && <div className="space-y-1">
          <p className="font-semibold">Currency: {nativeBackup.data.preferences?.default_currency ?? "PHP"}</p>
          {nativeBackup.data.accounts.map(account => <p key={account.id} className="text-sm">
            {account.name}: {account.type === "credit_card" || account.type === "loan"
              ? `${formatCurrency(Math.abs(accountBalance(account.id, nativeBackup.data.transactions, nativeBackup.data.accounts)), account.currency_code ?? "PHP", importLocale)} ${accountBalance(account.id, nativeBackup.data.transactions, nativeBackup.data.accounts) > 0 ? "credit" : "owed"}`
              : formatCurrency(accountBalance(account.id, nativeBackup.data.transactions, nativeBackup.data.accounts), account.currency_code ?? "PHP", importLocale)}
          </p>)}
        </div>}
        {nativeCheck.errors.map((message, index) => <p key={index} className="text-sm text-red-700 dark:text-red-300">{message}</p>)}
        {nativeCheck.missingReferences.length > 0 && <p className="text-sm text-red-700 dark:text-red-300">Missing references: {nativeCheck.missingReferences.slice(0, 10).join(", ")}</p>}
        {nativeCheck.possibleDuplicates.map((message, index) => <p key={index} className="text-sm text-amber-800 dark:text-amber-200">{message}</p>)}
        {nativeBackup && <><label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} />
          <span>I reviewed the backup preview and authorize restoring it into my empty budget.</span>
        </label><button type="button" className={actionClass} disabled={!ready} onClick={() => void applyImport()}>
          {busy ? "Restoring…" : "Confirm full backup restore"}
        </button></>}
      </section>}

      {mappedPreview && <section className="space-y-4 rounded-md border border-slate-300 p-3 dark:border-slate-600" aria-label="Import preview">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h5 className="font-semibold">{mappedPreview.source === "ynab" ? "YNAB migration preview" : "CSV import preview"}</h5>
            <p className="text-sm">{mappedPreview.records.length} transactions · {mappedPreview.assignments.length} monthly assignments · {mappedPreview.errors.length} invalid rows</p></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={skipDuplicates} onChange={event => {
            setSkipDuplicates(event.target.checked); setIncludedDuplicates([]); setAcknowledged(false);
          }} />Skip possible duplicates by default</label>
        </div>
        {!props.budgetEmpty && <p className="text-sm text-red-700 dark:text-red-300">A populated budget cannot be merged in this release.</p>}
        {mappedPreview.warnings.map((warning, index) => <p key={index} className="rounded-md bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">{warning.row ? `Row ${warning.row}: ` : ""}{warning.message}</p>)}
        {mappedPreview.omitted.map((item, index) => <p key={index} className="text-sm text-slate-600 dark:text-slate-300">Not included: {item}</p>)}
        {mappedPreview.errors.map((item, index) => <p key={index} className="text-sm text-red-700 dark:text-red-300">Row {item.row}: {item.message}</p>)}
        {prepared.error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{prepared.error}</p>}

        <fieldset className="space-y-3">
          <legend className="font-semibold">Review account mappings</legend>
          {sourceAccounts.map(name => <div key={name} className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm">Account name from file: {name}
              <input className={`${fieldClass} mt-1`} value={accountMapping[name]?.name ?? name} onChange={event => {
                setAccountMapping({ ...accountMapping, [name]: { ...(accountMapping[name] ?? { name, type: "checking" }), name: event.target.value } });
                setAcknowledged(false);
              }} />
            </label>
            <label className="text-sm">Account type
              <select className={`${fieldClass} mt-1`} value={accountMapping[name]?.type ?? "checking"} onChange={event => {
                setAccountMapping({ ...accountMapping, [name]: { ...(accountMapping[name] ?? { name, type: "checking" }), type: event.target.value as AccountType } });
                setAcknowledged(false);
              }}>
                {ACCOUNT_TYPES.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}
              </select>
            </label>
          </div>)}
        </fieldset>
        {sourceCategories.length > 0 && <fieldset className="space-y-3">
          <legend className="font-semibold">Review category and group mappings</legend>
          {sourceCategories.map(item => <div key={item.key} className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm">Category group · {item.group}
              <input className={`${fieldClass} mt-1`} value={categoryMapping[item.key]?.group ?? item.group} onChange={event => {
                setCategoryMapping({ ...categoryMapping, [item.key]: { ...(categoryMapping[item.key] ?? item), group: event.target.value } });
                setAcknowledged(false);
              }} />
            </label>
            <label className="text-sm">Category · {item.name}
              <input className={`${fieldClass} mt-1`} value={categoryMapping[item.key]?.name ?? item.name} onChange={event => {
                setCategoryMapping({ ...categoryMapping, [item.key]: { ...(categoryMapping[item.key] ?? item), name: event.target.value } });
                setAcknowledged(false);
              }} />
            </label>
            {item.group.toLocaleLowerCase() === "credit card payments" && <label className="text-sm">
              Linked credit-card account
              <select className={`${fieldClass} mt-1`} value={paymentCategoryAccounts[item.key] ?? ""}
                onChange={event => {
                  setPaymentCategoryAccounts({ ...paymentCategoryAccounts, [item.key]: event.target.value });
                  setAcknowledged(false);
                }}>
                <option value="">Match category and account names</option>
                {sourceAccounts.filter(name => accountMapping[name]?.type === "credit_card").map(name =>
                  <option key={name} value={name}>{accountMapping[name]?.name ?? name}</option>)}
              </select>
            </label>}
          </div>)}
        </fieldset>}

        {mappedPreview.duplicateIndices.length > 0 && <div className="space-y-2">
          <p className="font-semibold">{mappedPreview.duplicateIndices.length} possible repeated row(s) are skipped unless selected.</p>
          {mappedPreview.duplicateIndices.map(index => <label key={index} className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={!skipDuplicates || includedDuplicates.includes(index)} onChange={event => {
              setIncludedDuplicates(current => event.target.checked
                ? [...new Set([...current, index])]
                : current.filter(item => item !== index));
              if (!event.target.checked && !skipDuplicates) setSkipDuplicates(true);
              setAcknowledged(false);
            }} />
            <span>Include possible duplicate row {mappedPreview.records[index].source_row}: {mappedPreview.records[index].date} · {mappedPreview.records[index].payee} · {formatCurrency(mappedPreview.records[index].amount, currency, importLocale)}</span>
          </label>)}
        </div>}
        {prepared.backup && <div className="space-y-2">
          <h6 className="font-semibold">Calculated balances and reconciliation</h6>
          <p className="text-xs text-slate-600 dark:text-slate-300">The plan’s Available and Activity values are shown for comparison only. Only assignments and transaction history are imported; available balances are recalculated to avoid double-counting.</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {accountRows.map(account => <li key={account.id} className="rounded border border-slate-200 p-2 text-sm dark:border-slate-700">
              <span className="font-medium">{account.name}</span>: {account.type === "credit_card" || account.type === "loan"
                ? `${formatCurrency(Math.abs(account.balance), currency, importLocale)} ${account.balance > 0 ? "credit" : "owed"}`
                : formatCurrency(account.balance, currency, importLocale)}
            </li>)}
          </ul>
          {cardMetrics.map(metric => <p key={metric.account_id} className="text-sm">
            {prepared.backup?.data.accounts.find(account => account.id === metric.account_id)?.name ?? "Credit card"}:
            {" "}reserve {formatCurrency(metric.reserved, currency, importLocale)} · owed {formatCurrency(metric.owed, currency, importLocale)}
            {metric.unfunded ? ` · unfunded ${formatCurrency(metric.unfunded, currency, importLocale)}` : ""}
            {metric.overpayment ? ` · overpayment ${formatCurrency(metric.overpayment, currency, importLocale)}` : ""}
          </p>)}
          {mappedPreview.assignments.slice(0, 20).map((item, index) => <p key={`${item.month}-${item.group}-${item.category}-${index}`} className="text-sm">
            {item.month.slice(0, 7)} · {item.group} / {item.category}: assigned {formatCurrency(item.amount, currency, importLocale)}
            {item.activity !== null ? ` · source activity ${formatCurrency(item.activity, currency, importLocale)}` : ""}
            {item.available !== null ? ` · source available ${formatCurrency(item.available, currency, importLocale)}` : ""}
            {prepared.backup && (() => {
              const category = prepared.backup.data.categories.find(value =>
                value.name.toLocaleLowerCase() === item.category.toLocaleLowerCase()
                && prepared.backup!.data.category_groups.find(group => group.id === value.group_id)?.name.toLocaleLowerCase() === item.group.toLocaleLowerCase());
              if (!category) return "";
              const end = `${item.month.slice(0, 7)}-31`;
              const assigned = prepared.backup!.data.assignments
                .filter(value => value.category_id === category.id && value.month <= end)
                .reduce((total, value) => total + value.amount, 0);
              const spent = prepared.backup!.data.transactions
                .filter(value => value.category_id === category.id && value.kind === "expense" && value.date <= end)
                .reduce((total, value) => total + Number(value.base_amount ?? value.amount), 0);
              const calculated = category.credit_card_account_id
                ? cardMetrics.find(metric => metric.category_id === category.id)?.reserved ?? assigned
                : assigned - spent;
              const difference = item.available !== null && item.available !== calculated
                ? ` · difference ${formatCurrency(item.available - calculated, currency, importLocale)}` : "";
              return ` · calculated available ${formatCurrency(calculated, currency, importLocale)}${difference}`;
            })()}
          </p>)}
        </div>}
        {skipInvalidAcknowledgement && <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} />
          <span>I reviewed the invalid rows; they will not be imported.</span>
        </label>}
        {!skipInvalidAcknowledgement && <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} />
          <span>I reviewed the mappings and preview, and authorize this import into my empty budget.</span>
        </label>}
        <div className="flex flex-wrap gap-3">
          <button type="button" className={actionClass} disabled={!ready} onClick={() => void applyImport()}>
            {busy ? "Importing…" : `Confirm import ${skipDuplicates ? Math.max(0, mappedPreview.records.length - mappedPreview.duplicateIndices.length + includedDuplicates.length) : mappedPreview.records.length} transaction(s)`}
          </button>
          <button type="button" className={subtleClass} disabled={busy} onClick={resetImport}>Cancel and clear preview</button>
        </div>
      </section>}
      <p className="text-xs text-slate-600 dark:text-slate-300">Supported native backups are version {BUDGET_BACKUP_VERSION} of {BUDGET_BACKUP_FORMAT}. Importing into a non-empty budget is blocked. Imports are atomic and repeated identical batches are idempotent.</p>
    </div>
  </section>;
}
