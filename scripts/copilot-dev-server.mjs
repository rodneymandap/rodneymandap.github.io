import { spawn } from "node:child_process";

let child;
let stopping = false;

function stop() {
  stopping = true;
  child?.kill("SIGTERM");
}

process.stdin.on("end", stop);
process.stdin.resume();
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

function run(command, args, { capture = false, env = process.env } = {}) {
  return new Promise((resolve, reject) => {
    if (stopping) { resolve(""); return; }
    child = spawn(command, args, { env, stdio: ["ignore", capture ? "pipe" : "inherit", capture ? "pipe" : "inherit"] });
    let output = "";
    if (capture) child.stdout.on("data", data => { output += data; });
    if (capture) child.stderr.resume();
    child.on("error", reject);
    child.on("close", code => {
      child = undefined;
      if (stopping || code === 0) resolve(output);
      else reject(new Error(`exited with code ${code ?? "unknown"}`));
    });
  });
}

async function main() {
  const supabase = "node_modules/supabase/dist/supabase.js";
  console.log("Starting local Supabase and applying pending migrations...");
  let step = "starting Supabase";
  try {
    await run(process.execPath, [supabase, "start", "--exclude", "realtime,storage-api,imgproxy,edge-runtime,logflare,vector,supavisor"], { capture: true });
    step = "applying migrations";
    await run(process.execPath, [supabase, "migration", "up", "--local"], { capture: true });
    step = "setting up the local budget user";
    await run(process.execPath, ["scripts/setup-local-budget.mjs", "--no-env"]);
    if (stopping) return;
    step = "reading local Supabase status";
    const rawStatus = await run(process.execPath, [supabase, "status", "-o", "json"], { capture: true });
    let status;
    let api;
    try {
      status = JSON.parse(rawStatus);
      api = new URL(status.API_URL);
    } catch {
      throw new Error("local Supabase returned invalid status");
    }
    if (api.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(api.hostname) || api.port !== "54321" || typeof status.ANON_KEY !== "string" || !status.ANON_KEY) {
      throw new Error("local Supabase returned an invalid API URL or public key");
    }
    if (stopping) return;
    console.log("Local Supabase is ready. Starting the development server...");
    step = "starting the development server";
    await run(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-H", "0.0.0.0", "-p", "3001"], {
      env: {
        ...process.env,
        COPILOT_LOCAL_BUDGET: "1",
        NEXT_PUBLIC_COPILOT_LOCAL_BUDGET: "1",
        NEXT_PUBLIC_SUPABASE_URL: "http://localhost:3001/__local_supabase",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: status.ANON_KEY,
      },
    });
  } catch (error) {
    if (!stopping) {
      console.error(`Could not prepare the local budget environment while ${step}: ${error instanceof Error ? error.message : "unknown error"}. Check Docker and the local Supabase setup in the devcontainer.`);
      process.exitCode = 1;
    }
  } finally {
    process.stdin.pause();
  }
}

void main();
