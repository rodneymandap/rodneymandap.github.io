import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "copilot-dev-server-"));
  const supabase = join(directory, "node_modules/supabase/dist");
  const next = join(directory, "node_modules/next/dist/bin");
  mkdirSync(supabase, { recursive: true });
  mkdirSync(next, { recursive: true });
  mkdirSync(join(directory, "scripts"));
  writeFileSync(join(supabase, "supabase.js"), `
    const fs = require('fs');
    const args = process.argv.slice(2);
    fs.appendFileSync(process.env.TEST_LOG, args.join(' ') + '\\n');
    if (args[0] === 'migration' && process.env.FAIL_MIGRATION) process.exit(1);
    if (args[0] === 'status' && process.env.BAD_STATUS) console.log('service-role-secret malformed');
    else if (args[0] === 'status') console.log(JSON.stringify({ API_URL: 'http://127.0.0.1:54321', ANON_KEY: 'public-test-key' }));
    else console.log('service-role-secret');
  `);
  writeFileSync(join(directory, "scripts/setup-local-budget.mjs"), `
    import { appendFileSync } from 'node:fs';
    appendFileSync(process.env.TEST_LOG, 'setup ' + process.argv.slice(2).join(' ') + '\\n');
  `);
  writeFileSync(join(next, "next"), `
    const fs = require('fs');
    fs.appendFileSync(process.env.TEST_LOG, 'next ' + process.env.NEXT_PUBLIC_SUPABASE_URL + ' ' + process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY + ' ' + process.env.COPILOT_LOCAL_BUDGET + ' ' + process.env.NEXT_PUBLIC_COPILOT_LOCAL_BUDGET + '\\n');
    console.log('server ready');
    process.on('SIGTERM', () => process.exit(0));
    setInterval(() => {}, 1000);
  `);
  return directory;
}

function start(directory: string, extraEnv: Record<string, string> = {}) {
  return spawn(process.execPath, [join(process.cwd(), "scripts/copilot-dev-server.mjs")], {
    cwd: directory,
    env: { ...process.env, ...extraEnv, TEST_LOG: join(directory, "calls") },
    stdio: ["pipe", "pipe", "pipe"],
  });
}

test("starts the local budget before Next and stops it when the run disconnects", async () => {
  const directory = fixture();
  const runner = start(directory);
  let output = "";
  try {
    await new Promise<void>((resolve, reject) => {
      runner.stdout.on("data", data => {
        output += data.toString();
        if (output.includes("server ready")) resolve();
      });
      runner.once("error", reject);
      runner.once("exit", code => reject(new Error(`Server exited before starting: ${code}`)));
    });
    const calls = readFileSync(join(directory, "calls"), "utf8").trim().split("\n");
    expect(calls).toEqual([
      "start --exclude realtime,storage-api,imgproxy,edge-runtime,logflare,vector,supavisor",
      "migration up --local",
      "setup --no-env",
      "status -o json",
      "next http://localhost:3001/__local_supabase public-test-key 1 1",
    ]);
    expect(output).not.toContain("service-role-secret");
    const exited = new Promise<number | null>(resolve => runner.once("exit", resolve));
    runner.stdin.end();
    expect(await exited).toBe(0);
  } finally {
    runner.kill();
    rmSync(directory, { recursive: true, force: true });
  }
}, 10000);

test("does not start Next when the local database setup fails", async () => {
  const directory = fixture();
  const runner = start(directory, { FAIL_MIGRATION: "1" });
  let stderr = "";
  runner.stderr.on("data", data => { stderr += data.toString(); });
  try {
    const code = await new Promise<number | null>(resolve => runner.once("exit", resolve));
    expect(code).toBe(1);
    expect(stderr).toContain("while applying migrations");
    expect(stderr).not.toContain("service-role-secret");
    expect(readFileSync(join(directory, "calls"), "utf8")).not.toContain("next ");
  } finally {
    runner.kill();
    rmSync(directory, { recursive: true, force: true });
  }
}, 10000);

test("does not expose malformed Supabase status output", async () => {
  const directory = fixture();
  const runner = start(directory, { BAD_STATUS: "1" });
  let stderr = "";
  runner.stderr.on("data", data => { stderr += data.toString(); });
  try {
    const code = await new Promise<number | null>(resolve => runner.once("exit", resolve));
    expect(code).toBe(1);
    expect(stderr).toContain("invalid status");
    expect(stderr).not.toContain("service-role-secret");
    expect(readFileSync(join(directory, "calls"), "utf8")).not.toContain("next ");
  } finally {
    runner.kill();
    rmSync(directory, { recursive: true, force: true });
  }
}, 10000);

test("only enables the local Supabase proxy for the development workflow", async () => {
  const config = require("../next.config");
  const originalEnv = process.env;
  const discoveryRewrite = {
    source: "/.well-known/oauth-protected-resource/api/mcp",
    destination: "/api/mcp/oauth-protected-resource",
  };
  try {
    process.env = { ...originalEnv, NODE_ENV: "development", COPILOT_LOCAL_BUDGET: "1" };
    expect(await config.rewrites()).toEqual([
      discoveryRewrite,
      { source: "/__local_supabase/auth/v1/:path*", destination: "http://127.0.0.1:54321/auth/v1/:path*" },
      { source: "/__local_supabase/rest/v1/:path*", destination: "http://127.0.0.1:54321/rest/v1/:path*" },
    ]);
    process.env = { ...originalEnv, NODE_ENV: "production", COPILOT_LOCAL_BUDGET: "1" };
    expect(await config.rewrites()).toEqual([discoveryRewrite]);
    process.env = { ...originalEnv, NODE_ENV: "development", COPILOT_LOCAL_BUDGET: "0" };
    expect(await config.rewrites()).toEqual([discoveryRewrite]);
  } finally {
    process.env = originalEnv;
  }
});
