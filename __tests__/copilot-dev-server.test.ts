import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("starts the portfolio dev server and stops it when the run disconnects", async () => {
  const directory = mkdtempSync(join(tmpdir(), "portfolio-dev-server-"));
  const next = join(directory, "node_modules/next/dist/bin");
  mkdirSync(next, { recursive: true });
  writeFileSync(join(next, "next"), `
    const fs = require("fs");
    fs.writeFileSync("calls", process.argv.slice(2).join(" "));
    process.on("SIGTERM", () => process.exit(0));
    console.log("server ready");
    setInterval(() => {}, 1000);
  `);
  const runner = spawn(process.execPath, [join(process.cwd(), "scripts/copilot-dev-server.mjs")], {
    cwd: directory,
    stdio: ["pipe", "pipe", "pipe"],
  });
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
    expect(readFileSync(join(directory, "calls"), "utf8")).toBe("dev -H 0.0.0.0 -p 3001");
    const exited = new Promise<number | null>(resolve => runner.once("exit", resolve));
    runner.stdin.end();
    expect(await exited).toBe(0);
  } finally {
    runner.kill();
    rmSync(directory, { recursive: true, force: true });
  }
}, 10000);
