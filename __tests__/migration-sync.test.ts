import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(process.cwd(), "scripts/sync-migrations.ts");
let directory: string;

function run(...args: string[]) {
  return spawnSync(process.execPath, ["--experimental-strip-types", script, ...args], {
    cwd: directory,
    encoding: "utf8",
  });
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "budget-migration-"));
  mkdirSync(join(directory, "drizzle/meta"), { recursive: true });
  writeFileSync(join(directory, "drizzle/meta/_journal.json"), JSON.stringify({
    entries: [{ idx: 0, tag: "0000_initial", when: 1735689600000 }],
  }));
  writeFileSync(join(directory, "drizzle/0000_initial.sql"), "SELECT 1;\n");
});

afterEach(() => rmSync(directory, { recursive: true, force: true }));

test("exports an exact copy and checks it", () => {
  expect(run().status).toBe(0);
  expect(readFileSync(join(directory, "supabase/migrations/20250101000000_0000_initial.sql"), "utf8")).toBe("SELECT 1;\n");
  expect(run("--check").status).toBe(0);
});

test("check fails when an export is missing", () => {
  const result = run("--check");
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("Missing");
});

test("refuses to overwrite a changed migration", () => {
  expect(run().status).toBe(0);
  writeFileSync(join(directory, "drizzle/0000_initial.sql"), "SELECT 2;\n");
  const result = run();
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("differs");
  expect(readFileSync(join(directory, "supabase/migrations/20250101000000_0000_initial.sql"), "utf8")).toBe("SELECT 1;\n");
});

test("rejects untracked Supabase migrations", () => {
  expect(run().status).toBe(0);
  writeFileSync(join(directory, "supabase/migrations/20250102000000_unknown.sql"), "SELECT 2;\n");
  const result = run("--check");
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("not tracked");
});

test("adds PHP currency defaults without rewriting existing account or transaction amounts", () => {
  const migration = readFileSync(join(process.cwd(), "drizzle/0010_budget_currency_locale.sql"), "utf8");
  expect(migration).toContain(`"currency_code" text DEFAULT 'PHP' NOT NULL`);
  expect(migration).toContain(`"exchange_rate" numeric(20, 10) DEFAULT '1' NOT NULL`);
  expect(migration).toContain(`"default_currency" text DEFAULT 'PHP' NOT NULL`);
  expect(migration).toContain(`"currency_code" in ('PHP', 'USD', 'EUR'`);
  expect(migration).toContain(`"default_currency" in ('PHP', 'USD', 'EUR'`);
  expect(migration).toContain("budget_preferences_currency_immutable");
  expect(migration).toContain("budget_accounts_currency_immutable");
  expect(migration).not.toMatch(/UPDATE\s+public\.budget_(accounts|transactions|assignments|savings_goals)/i);
});

test("backfills explicitly estimated conversions and snapshots future transaction rates", () => {
  const migration = readFileSync(join(process.cwd(), "drizzle/0017_historical_exchange_rates.sql"), "utf8");
  expect(migration).toContain("conversion_source = 'legacy_estimate'");
  expect(migration).toContain("exchange_rate_date = account.exchange_rate_updated_at");
  expect(migration).toContain("CREATE TRIGGER budget_transaction_conversion_snapshot");
  expect(migration).toContain("destination_amount\" between 0");
  expect(migration).not.toContain("GREATEST(1");
  expect(migration).toContain("NEW.destination_amount := destination_value::bigint");
  expect(migration).toContain("budget_transactions_destination_amount_check");
  expect(migration).toContain("NEW.kind IS NOT DISTINCT FROM OLD.kind");
  expect(migration).toContain("destination_account_id, kind ON public.budget_transactions");
  expect(migration).toContain("budget_account_exchange_rate_date");
});

test("backfills destination-side transfer conversions and refreshes them on transaction edits", () => {
  const migration = readFileSync(join(process.cwd(), "drizzle/0018_sharp_galactus.sql"), "utf8");
  expect(migration).toContain('"destination_base_amount" bigint');
  expect(migration).toContain('"destination_exchange_rate_snapshot" numeric(20, 10)');
  expect(migration).toContain("destination_exchange_rate_date = destination.exchange_rate_updated_at");
  expect(migration).toContain("CREATE OR REPLACE FUNCTION public.snapshot_budget_transaction_conversion()");
  expect(migration).toContain("NEW.destination_base_amount := destination_base_value::bigint");
  expect(migration).toContain("NEW.destination_exchange_rate_date := target_rate_date");
});

test("links one payment category to each card without reserving or replaying historical purchases", () => {
  const migration = readFileSync(join(process.cwd(), "drizzle/0023_credit_card_payment_categories.sql"), "utf8");
  expect(migration).toContain("ADD COLUMN credit_card_account_id uuid");
  expect(migration).toContain("budget_categories_user_id_credit_card_account_id_key");
  expect(migration).toContain("credit_card_reserve_eligible boolean NOT NULL DEFAULT false");
  expect(migration).toContain("ensure_credit_card_payment_category(card.user_id, card.id)");
  expect(migration).toContain("ON CONFLICT (user_id, credit_card_account_id)");
  expect(migration).toContain("budget_account_credit_card_payment_category");
  expect(migration).toContain("budget_transaction_credit_card_semantics");
  expect(migration).toContain("Credit card payment categories cannot be deleted");
  expect(migration).not.toMatch(/UPDATE\s+public\.budget_transactions/i);
  expect(migration).not.toMatch(/INSERT\s+INTO\s+public\.budget_assignments/i);
});

test("allows only cash-to-card transfers to use the card-payment budget effect", () => {
  const migration = readFileSync(join(process.cwd(), "drizzle/0024_validate_credit_card_payment_transfer.sql"), "utf8");
  expect(migration).toContain("NEW.budget_effect = 'credit_card_payment'");
  expect(migration).toContain("source_type IN ('cash', 'checking', 'savings', 'e_wallet')");
  expect(migration).toContain("destination_type = 'credit_card'");
});
