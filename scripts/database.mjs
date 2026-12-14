import { CommerceError } from "./commerce-models.mjs";

export const storageUnavailable = () => new CommerceError(
  "Carts and accounts are temporarily unavailable. Nothing was changed. You can still browse products.",
  503, "storage_unavailable");

// PostgreSQL connection settings shared by the shop and the maintenance commands.
export function connectionOptions(url) {
  const parsed = URL.parse(url || "");
  if (!parsed || !["postgres:", "postgresql:"].includes(parsed.protocol) || !parsed.hostname || parsed.pathname.length < 2)
    throw new Error("DATABASE_URL must look like postgresql://user:password@host/database.");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (!local && parsed.searchParams.get("sslmode") === "disable")
    throw new Error("DATABASE_URL must not disable TLS for a remote database.");
  return {
    host: parsed.hostname.replace(/^\[|\]$/g, ""),
    port: Number(parsed.port || 5432),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: decodeURIComponent(parsed.pathname.slice(1)),
    // Always verify the server's certificate outside this machine.
    ssl: local ? false : { rejectUnauthorized: true },
    connectionTimeoutMillis: 3000,
  };
}
