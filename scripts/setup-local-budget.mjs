import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const cli = join(process.cwd(), "node_modules", ".bin", process.platform === "win32" ? "supabase.cmd" : "supabase");
const credentialsPath = ".budget-local-credentials";
const envPath = ".env.development.local";
const email = "budget-local@example.test";
const credentials = { email, password: "local-budget-only" };
const configureEnv = !process.argv.slice(2).includes("--no-env");

function run(...args) {
  try {
    return execFileSync(cli, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch {
    throw new Error(`Local Supabase command failed (${args.slice(0, 2).join(" ")}). Check that the services and migrations are healthy.`);
  }
}

async function main() {
  const rawStatus = run("status", "-o", "json");
  let status;
  let apiUrl;
  try {
    status = JSON.parse(rawStatus);
    apiUrl = new URL(status.API_URL);
  } catch {
    throw new Error("Local Supabase returned invalid status.");
  }
  if (apiUrl.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(apiUrl.hostname) || apiUrl.port !== "54321") {
    throw new Error("Refusing to configure a non-local Supabase API.");
  }
  if (!status.ANON_KEY || !status.SERVICE_ROLE_KEY) throw new Error("Supabase status did not include the local API keys.");

  const currentEnv = configureEnv && existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
  const values = {
    NEXT_PUBLIC_SUPABASE_URL: apiUrl.origin,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: status.ANON_KEY,
  };
  for (const [name, value] of Object.entries(values)) {
    const match = currentEnv.match(new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=\\s*(.*)\\s*$`, "m"));
    if (match && match[1].trim().replace(/^["']|["']$/g, "") !== value) {
      throw new Error(`${envPath} already has a different ${name}; update it manually before continuing.`);
    }
  }

  let previousCredentials;
  if (existsSync(credentialsPath)) {
    try {
      previousCredentials = JSON.parse(readFileSync(credentialsPath, "utf8"));
    } catch {
      throw new Error(`Invalid ${credentialsPath}; inspect it before continuing.`);
    }
    if (previousCredentials.email !== email || typeof previousCredentials.password !== "string" || !previousCredentials.password) {
      throw new Error(`Invalid ${credentialsPath}; inspect it before continuing.`);
    }
  }

  const headers = { apikey: status.SERVICE_ROLE_KEY, Authorization: `Bearer ${status.SERVICE_ROLE_KEY}`, "Content-Type": "application/json" };
  const authenticate = (login) => fetch(`${apiUrl.origin}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: status.ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(login),
  });
  let signIn = await authenticate(credentials);
  if (!signIn.ok) {
    if (signIn.status !== 400) throw new Error(`Local sign-in failed (HTTP ${signIn.status}).`);
    const previousSignIn = previousCredentials && await authenticate(previousCredentials);
    if (previousSignIn && !previousSignIn.ok && previousSignIn.status !== 400) {
      throw new Error(`Previous local sign-in failed (HTTP ${previousSignIn.status}).`);
    }
    if (previousSignIn?.ok) {
      const { user } = await previousSignIn.json();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id)) {
        throw new Error("Local Supabase returned an invalid user ID.");
      }
      const response = await fetch(`${apiUrl.origin}/auth/v1/admin/users/${user.id}`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ password: credentials.password }),
      });
      if (!response.ok) throw new Error(`Unable to update the existing local user (HTTP ${response.status}).`);
    } else {
      const response = await fetch(`${apiUrl.origin}/auth/v1/admin/users`, {
        method: "POST",
        headers,
        body: JSON.stringify({ ...credentials, email_confirm: true }),
      });
      if (!response.ok) throw new Error(`Unable to create the local user (HTTP ${response.status}); check local Auth and ${credentialsPath}.`);
    }
    signIn = await authenticate(credentials);
  }
  if (!signIn.ok) throw new Error("Unable to sign in as the local user after creation.");
  const { user } = await signIn.json();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id)) {
    throw new Error("Local Supabase returned an invalid user ID.");
  }
  run("db", "query", "--local", `insert into public.budget_owners (user_id) values ('${user.id}') on conflict do nothing`);

  const missing = configureEnv ? Object.entries(values).filter(([name]) => !new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=`, "m").test(currentEnv)) : [];
  if (missing.length) {
    const prefix = currentEnv && !currentEnv.endsWith("\n") ? "\n" : "";
    writeFileSync(envPath, currentEnv + prefix + missing.map(([name, value]) => `${name}=${value}\n`).join(""), { mode: 0o600 });
  }
  if (previousCredentials) writeFileSync(credentialsPath, JSON.stringify(credentials, null, 2) + "\n", { mode: 0o600 });
  console.log(`Local budget ready. Use the development credentials in README.md.${configureEnv ? ` Restart the Next.js dev server to load ${envPath}.` : ""}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Local budget setup failed.");
  process.exitCode = 1;
});
