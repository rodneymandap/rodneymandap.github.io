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
  const migration = readFileSync(join(process.cwd(), "drizzle/0009_budget_currency_locale.sql"), "utf8");
  expect(migration).toContain(`"currency_code" text DEFAULT 'PHP' NOT NULL`);
  expect(migration).toContain(`"exchange_rate" numeric(20, 10) DEFAULT '1' NOT NULL`);
  expect(migration).toContain(`"default_currency" text DEFAULT 'PHP' NOT NULL`);
  expect(migration).toContain(`"currency_code" in ('PHP', 'USD', 'EUR'`);
  expect(migration).toContain(`"default_currency" in ('PHP', 'USD', 'EUR'`);
  expect(migration).toContain("budget_preferences_currency_immutable");
  expect(migration).toContain("budget_accounts_currency_immutable");
  expect(migration).not.toMatch(/UPDATE\s+public\.budget_(accounts|transactions|assignments|savings_goals)/i);
});
