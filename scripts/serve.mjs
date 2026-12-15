import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { createCommerceHandler } from "./shop.mjs";
import { secure } from "./headers.mjs";

if (existsSync(".env.local")) loadEnvFile(".env.local");
// Production serves a prebuilt tree; development preserves build-on-start behavior.
if (process.env.NODE_ENV !== "production") await import("./build.mjs");
const handleCommerce = await createCommerceHandler();

const root = resolve("dist");
// Keep error handling available while a separate build replaces dist/.
const notFoundPage = await readFile(resolve(root, "404.html"));
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
};
const host = process.env.HOST || "127.0.0.1";
const explicitPort = process.env.PORT !== undefined;
let port = explicitPort ? Number(process.env.PORT) : 8765;
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("PORT must be an integer between 1 and 65535.");
  process.exit(1);
}
// Development pins the selected port after the first successful startup.
const lastPort = explicitPort ? port : Math.min(port + 20, 65535);

const server = createServer(async (request, response) => {
  secure(response);
  if (process.env.NODE_ENV !== "production")
    response.setHeader("Cache-Control", "no-store");
  try {
    if (await handleCommerce(request, response)) return;
    let file = resolve(
      root,
      "." +
        decodeURIComponent(new URL(request.url, "http://localhost").pathname),
    );
    if (file !== root && !file.startsWith(root + sep))
      throw new Error("Invalid path");
    if ((await stat(file)).isDirectory()) file = resolve(file, "index.html");
    const data = await readFile(file);
    response.writeHead(200, {
      "Content-Type": types[extname(file)] || "application/octet-stream",
    });
    response.end(data);
  } catch {
    response.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
    response.end(notFoundPage);
  }
});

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
