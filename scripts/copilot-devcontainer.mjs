import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { posix } from "node:path";

const require = createRequire(import.meta.url);
const cli = require.resolve("@devcontainers/cli/devcontainer.js");
const start = spawn(process.execPath, [cli, "up", "--workspace-folder", process.cwd()], {
  stdio: ["ignore", "pipe", "inherit"],
});
let output = "";
start.stdout.setEncoding("utf8");
start.stdout.on("data", chunk => { output += chunk; });
const status = await new Promise((resolve, reject) => {
  start.on("error", reject);
  start.on("close", resolve);
});
if (status !== 0) {
  console.error("Could not start the devcontainer. Check the output above.");
  process.exit(status || 1);
}

let container;
try {
  container = JSON.parse(output.trim());
} catch {
  console.error("The devcontainer CLI returned an invalid startup response.");
  process.exit(1);
}
if (!container || typeof container !== "object" || container.outcome !== "success" || !/^[a-f0-9]{12,64}$/.test(container.containerId)
  || typeof container.remoteUser !== "string" || typeof container.remoteWorkspaceFolder !== "string") {
  console.error("The devcontainer CLI did not return a usable container.");
  process.exit(1);
}

const port = spawnSync("docker", ["port", container.containerId, "3001/tcp"], { encoding: "utf8" });
const inspect = spawnSync("docker", ["inspect", "--format", "{{json .Mounts}}", container.containerId], { encoding: "utf8" });
if (port.error || inspect.error || port.status !== 0 || inspect.status !== 0) {
  console.error("Could not inspect the devcontainer's port and mounts. Check Docker and try again.");
  process.exit(1);
}
let mounts;
try {
  mounts = JSON.parse(inspect.stdout);
} catch {
  console.error("Docker returned an invalid devcontainer mount list.");
  process.exit(1);
}
const hasVolumes = Array.isArray(mounts) && ["node_modules", ".next"].every(name =>
  mounts.some(mount => mount.Type === "volume" && mount.Destination === posix.join(container.remoteWorkspaceFolder, name)));
if (!port.stdout.split("\n").includes("127.0.0.1:3001") || !hasVolumes) {
  console.error("The existing devcontainer has outdated port or volume settings. Rebuild it before running from the Copilot app.");
  process.exit(1);
}

const server = spawn("docker", [
  "exec", "-i", "--user", container.remoteUser, "--workdir", container.remoteWorkspaceFolder,
  container.containerId, "node", "scripts/copilot-dev-server.mjs",
], { stdio: ["pipe", "inherit", "inherit"] });
function stop() {
  server.stdin.end();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
server.on("error", error => {
  console.error(`Could not run the devcontainer server: ${error.message}`);
  process.exitCode = 1;
});
server.on("close", code => {
  process.exitCode = code ?? 1;
});
