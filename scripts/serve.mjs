import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { createCommerceHandler } from "./shop.mjs";
import { siteHandler } from "./static-site.mjs";

if (existsSync(".env.local")) loadEnvFile(".env.local");
// Production serves a prebuilt tree; development preserves build-on-start behavior.
if (process.env.NODE_ENV !== "production") await import("./build.mjs");
const handleCommerce = await createCommerceHandler();

const root = resolve("dist");
// Keep error handling available while a separate build replaces dist/.
const notFoundPage = await readFile(resolve(root, "404.html"));
const host = process.env.HOST || "127.0.0.1";
const explicitPort = process.env.PORT !== undefined;
let port = explicitPort ? Number(process.env.PORT) : 8765;
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("PORT must be an integer between 1 and 65535.");
  process.exit(1);
}
// Development pins the selected port after the first successful startup.
const lastPort = explicitPort ? port : Math.min(port + 20, 65535);

const server = createServer(siteHandler({
  root, notFoundPage, handleCommerce, development: process.env.NODE_ENV !== "production",
}));

server.on("error", (error) => {
  if (error.code === "EADDRINUSE" && port < lastPort) {
    console.log(`Port ${port} is in use; trying ${port + 1}.`);
    port += 1;
    server.listen(port, host);
    return;
  }
  if (error.code === "EADDRINUSE") {
    console.error(
      `Could not start Mavora: port ${port} is in use. Set PORT to an available port.`,
    );
  } else {
    console.error(`Could not start Mavora: ${error.message}`);
  }
  process.exitCode = 1;
});
server.on("listening", () => {
  const port = server.address().port;
  if (process.env.MAVORA_DEV_SERVER === "true" && process.send)
    process.send({ type: "listening", port });
  console.log(`Mavora is running at http://${host}:${port}`);
});
server.listen(port, host);
