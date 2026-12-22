import { spawn } from "node:child_process";
import { once } from "node:events";
import { startCluster } from "./helpers/postgres.mjs";

// Run the storage tests against real PostgreSQL (see helpers/postgres.mjs).
const files = process.argv.slice(2);
const cluster = await startCluster();
try {
  // One file at a time: creating and dropping many databases at once can stall the
  // whole server on a slow disk, which then looks like a storage outage.
  const child = spawn(process.execPath, ["--test", "--test-concurrency=1", ...(files.length ? files : [
    "tests/storage-contract.test.mjs", "tests/session-safety.test.mjs",
    "tests/cart-interactions.test.mjs", "tests/limits.test.mjs", "tests/account-check.test.mjs", "tests/account-email.test.mjs", "tests/firebase-auth.test.mjs", "tests/moderation.test.mjs", "tests/postgres/*.test.mjs",
  ])], { stdio: "inherit", env: { ...process.env, TEST_DATABASE_URL: cluster.url } });
  [process.exitCode] = await once(child, "exit");
} finally {
  await cluster.stop();
}
