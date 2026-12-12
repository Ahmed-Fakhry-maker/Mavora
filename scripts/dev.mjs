import { watch } from "node:fs";
import { spawn } from "node:child_process";

// Reload cached ESM templates and handlers in a fresh server process.
// serve.mjs also rebuilds static files on every development startup.
let child;
let timer;
let restarting = false;
let stopping = false;
let selectedPort;
const watchers = [];

function start() {
  child = spawn(process.execPath, ["scripts/serve.mjs"], {
    stdio: ["inherit", "inherit", "inherit", "ipc"],
    env: {
      ...process.env,
      NODE_ENV: "development",
      MAVORA_DEV_SERVER: "true",
      ...(selectedPort === undefined ? {} : { PORT: String(selectedPort) }),
    },
  });
  child.on("message", (message) => {
    if (message?.type === "listening") selectedPort = message.port;
  });
  child.on("error", (error) => {
    console.error(`Could not start Mavora: ${error.message}`);
    stop();
    process.exitCode = 1;
  });
  child.on("exit", (code) => {
    child = undefined;
    if (restarting && !stopping) {
      restarting = false;
      start();
    } else if (!stopping) {
      stop();
      process.exitCode = code || 1;
    }
  });
}

function restart() {
  if (stopping) return;
  console.log("Source changed; rebuilding and restarting Mavora.");
  if (child) {
    restarting = true;
    child.kill();
  } else {
    start();
  }
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(restart, 200);
}

for (const directory of ["scripts", "src", "public"]) {
  watchers.push(watch(directory, { recursive: true }, schedule));
}
// Watching the directory also detects creating or replacing .env.local.
watchers.push(
  watch(".", (_, filename) => {
    if (filename?.toString() === ".env.local") schedule();
  }),
);

for (const watcher of watchers) {
  watcher.on("error", (error) => {
    console.error(`Mavora file watcher failed: ${error.message}`);
    stop();
    process.exitCode = 1;
  });
}

function stop() {
  stopping = true;
  clearTimeout(timer);
  for (const watcher of watchers) watcher.close();
  child?.kill();
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
// A supervising process can close IPC to stop the watcher and its server cleanly.
if (process.connected) process.on("disconnect", stop);
start();
