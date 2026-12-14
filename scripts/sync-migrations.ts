import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Migration = { idx: number; tag: string; when: number };
type Journal = { entries: Migration[] };

const check = process.argv.includes("--check");
const sourceDir = "drizzle";
const targetDir = "supabase/migrations";
const journal: Journal = JSON.parse(readFileSync(join(sourceDir, "meta/_journal.json"), "utf8"));
const seen = new Set<string>();
const exportsToWrite: { target: string; content: string }[] = [];
const expectedFiles = new Set<string>();
let previousTimestamp = "";

for (const [index, migration] of journal.entries.entries()) {
  if (migration.idx !== index || !/^\d{4}_[a-z0-9_]+$/.test(migration.tag) || !Number.isSafeInteger(migration.when)) {
    throw new Error(`Invalid Drizzle migration journal entry at index ${index}.`);
  }
  const timestamp = new Date(migration.when).toISOString().replace(/[-:T.Z]/g, "").slice(0, 14);
  if (seen.has(timestamp)) throw new Error(`Duplicate migration timestamp: ${timestamp}.`);
  if (timestamp <= previousTimestamp) throw new Error(`Migration timestamp is out of order: ${timestamp}.`);
  seen.add(timestamp);
  previousTimestamp = timestamp;
  const source = join(sourceDir, `${migration.tag}.sql`);
  const filename = `${timestamp}_${migration.tag}.sql`;
  expectedFiles.add(filename);
  const target = join(targetDir, filename);
  const content = readFileSync(source, "utf8");
  if (existsSync(target)) {
    if (readFileSync(target, "utf8") !== content) {
      throw new Error(`${target} differs from ${source}. Do not edit an exported migration; create a new one.`);
    }
  } else if (check) {
    throw new Error(`Missing ${target}. Run yarn db:export and commit the result.`);
  } else {
    exportsToWrite.push({ target, content });
  }
}

for (const file of readdirSync(sourceDir).filter(name => name.endsWith(".sql"))) {
  if (!journal.entries.some(migration => `${migration.tag}.sql` === file)) {
    throw new Error(`${file} is not recorded in the Drizzle journal.`);
  }
}

if (existsSync(targetDir)) {
  for (const file of readdirSync(targetDir).filter(name => name.endsWith(".sql"))) {
    if (!expectedFiles.has(file)) throw new Error(`${file} is not tracked by the Drizzle journal.`);
  }
}

for (const { target, content } of exportsToWrite) {
  mkdirSync(targetDir, { recursive: true });
  writeFileSync(target, content, { flag: "wx" });
  console.log(`Exported ${target}`);
}
