import nextEnv from "@next/env";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

nextEnv.loadEnvConfig(process.cwd());
const connection = process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!connection)
  throw new Error("Set DATABASE_URL or POSTGRES_URL for the budget migration.");
if (process.env.VERCEL_ENV === "production") {
  const project = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(
    "."
  )[0];
  const target = new URL(connection);
  if (
    target.hostname !== `db.${project}.supabase.co` &&
    target.username !== `postgres.${project}`
  ) {
    throw new Error(
      "The migration connection must match the site's Supabase project."
    );
  }
}
const client = postgres(connection, { max: 1, prepare: false });
try {
  await migrate(drizzle(client), {
    migrationsFolder: "drizzle/budget",
    migrationsTable: "budget_migrations",
  });
  const [security] = await client`
    select count(*) = 4 and bool_and(relrowsecurity) as protected
    from pg_class where relnamespace = 'public'::regnamespace
    and relname in ('budget_accounts','budget_categories','budget_transactions','budget_allocations')
  `;
  if (!security.protected)
    throw new Error("The budget tables need row-level security.");
  await client.begin(async (tx) => {
    await tx`set local role authenticated`;
    await tx`select set_config('request.jwt.claim.sub',gen_random_uuid()::text,true)`;
    const [row] =
      await tx`select public.budget_snapshot(current_date) as snapshot`;
    if (row.snapshot.ready !== 0 || row.snapshot.accounts.length)
      throw new Error("Budget isolation check failed.");
  });
  console.log(
    "Drizzle budget migration and authenticated snapshot checks passed."
  );
} finally {
  await client.end();
}
