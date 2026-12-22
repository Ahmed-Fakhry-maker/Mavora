import { readFile, stat } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { secure } from "./headers.mjs";
import { noteError, traced } from "./log.mjs";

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
// Errors that mean "no such file", as opposed to a failure worth a 500.
const missing = new Set(["ENOENT", "ENOTDIR", "EISDIR", "ENAMETOOLONG", "EINVAL"]);
const notFound = () => Object.assign(new Error("Not found"), { code: "ENOENT" });

// Find a built file under `root`; anything outside it or undecodable does not exist.
async function find(root, url) {
  let path;
  try { path = decodeURIComponent(URL.parse(url, "http://localhost")?.pathname ?? ""); }
  catch { throw notFound(); }
  let file = resolve(root, "." + path);
  if (file !== root && !file.startsWith(root + sep)) throw notFound();
  if ((await stat(file)).isDirectory()) file = resolve(file, "index.html");
  return file;
}

// The local server: the shop first, then the built files in `root`.
export function siteHandler({ root, notFoundPage, handleCommerce, development = false }) {
  return (request, response) => traced(request, response, null, async (trace) => {
    secure(response);
    if (development) response.setHeader("Cache-Control", "no-store");
    try {
      if (await handleCommerce(request, response)) return;
      const file = await find(root, request.url);
      const data = await readFile(file);
      response.writeHead(200, {
        "Content-Type": types[extname(file)] || "application/octet-stream",
      });
      response.end(data);
    } catch (error) {
      if (response.headersSent) return response.destroy();
      if (missing.has(error?.code)) {
        response.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
        response.end(notFoundPage);
        return;
      }
      noteError(error);
      response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
      response.end(`The page could not be shown. Reference: ${trace.id}`);
    }
  });
}
