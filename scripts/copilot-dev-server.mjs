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
  try {
    console.log("Starting the portfolio development server...");
    await run(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-H", "0.0.0.0", "-p", "3001"]);
  } catch (error) {
    if (!stopping) {
      console.error(`Could not start the portfolio dev server: ${error instanceof Error ? error.message : "unknown error"}`);
      process.exitCode = 1;
    }
  } finally {
    process.stdin.pause();
  }
}

void main();
