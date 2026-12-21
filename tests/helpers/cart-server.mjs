import { createServer } from "node:http";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { resolve, sep, extname } from "node:path";
import raw from "../../src/data/reactbd.json" with { type: "json" };
import { normalizeCatalog } from "../../scripts/reactbd.mjs";
import { createCommerceHandler } from "../../scripts/shop.mjs";
import { createTestStore } from "./stores.mjs";

// Each test server has its own snapshot and memory store. No provider requests,
// development server, build output or configured shopper data are touched.
export async function startCartServer({ firebaseAuth = null, moderators = [] } = {}) {
  const catalog = normalizeCatalog(structuredClone(raw));
  const { store, dump, ageChecks, close: closeStore } = await createTestStore({ auth: firebaseAuth });
  const handler = await createCommerceHandler({
    firebaseAuth,
    catalog: { read: () => catalog }, store,
    config: { enabled: true, currency: "USD", moderators },
  });
  const types = { ".js": "text/javascript", ".css": "text/css", ".ttf": "font/ttf", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml" };
  const server = createServer(async (request, response) => {
    if (await handler(request, response)) return;
    const path = new URL(request.url, "http://localhost").pathname;
    const root = resolve(/^\/(scripts|styles)\//.test(path) ? "src" : "public");
    const file = resolve(root, "." + decodeURIComponent(path));
    try {
      if (!file.startsWith(root + sep)) throw new Error("Invalid asset");
      const data = await readFile(file);
      response.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream" });
      response.end(data);
    } catch {
      response.writeHead(404);
      response.end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin, catalog, store, dump, ageChecks,
    async close() { server.closeAllConnections(); server.close(); await closeStore(); },
    async shopper() {
      const response = await fetch(origin + "/api/commerce/session");
      const cookie = response.headers.get("set-cookie").split(";")[0];
      const { csrf } = await response.json();
      return {
        cookie, csrf,
        get: path => fetch(origin + path, { headers: { cookie } }),
        post: (action, body = {}, native = false) => fetch(origin + "/api/commerce/" + action, {
          method: "POST", redirect: "manual",
          headers: { origin, cookie, accept: native ? "text/html" : "application/json", "content-type": native ? "application/x-www-form-urlencoded" : "application/json" },
          body: native ? new URLSearchParams({ _csrf: csrf, ...body }) : JSON.stringify({ _csrf: csrf, ...body }),
        }),
      };
    },
  };
}
