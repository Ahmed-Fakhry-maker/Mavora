import { randomBytes } from "node:crypto";
import { createMemoryStore } from "./memory-store.mjs";
import { storageUnavailable } from "./database.mjs";
import { createSessionStore } from "./session.mjs";
import { log } from "./log.mjs";

// Every operation fails like a database outage: products load, changes do not.
function unavailableStore() {
  const refuse = async () => { throw storageUnavailable(); };
  const operations = ["open", "createGuest", "change", "verify", "signIn", "signOut", "signOutEverywhere", "endAccount", "end", "claimCheck", "finishCheck", "reviews", "review", "moderate", "reviewQueue", "deleteShopper", "consume", "cleanup", "ping"];
  return {
    persistent: true, csrf: () => randomBytes(32).toString("hex"), close: async () => {},
    ...Object.fromEntries(operations.map((name) => [name, refuse])),
  };
}

// Choose storage from the environment. `shared` marks hosts that run several
// instances, where memory or a local file would silently lose shopping.
export async function openStore({ env = process.env, auth = null, shared = false, onPool } = {}) {
  if (shared && env.COMMERCE_SESSION_FILE)
    throw new Error("COMMERCE_SESSION_FILE cannot be used on Vercel: its files are not shared or kept. Remove it and set DATABASE_URL.");
  if (env.DATABASE_URL) {
    // Loaded only when needed, so memory mode has no database driver.
    const { createPostgresStore } = await import("./postgres-store.mjs");
    return createPostgresStore({ url: env.DATABASE_URL, auth, onPool });
  }
  if (shared) {
    log("error", "DATABASE_URL is missing. Carts and accounts are unavailable until it is set and the site is redeployed.");
    return unavailableStore();
  }
  return createMemoryStore({
    auth, sessions: await createSessionStore({ file: env.COMMERCE_SESSION_FILE, secret: env.COMMERCE_SESSION_SECRET }),
  });
}
