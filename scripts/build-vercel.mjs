import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { checkDeployment } from "./check-deployment.mjs";
import { securityHeaders } from "./headers.mjs";

try {
  await checkDeployment();
} catch (error) {
  console.error(`Build stopped, so the current site stays live. ${error.message}`);
  process.exit(1);
}
await import("./build.mjs");

// Emit Vercel's Build Output API rather than deploying the static fallback pages.
const output = resolve(".vercel/output");
await rm(output, { recursive: true, force: true });
const staticRoot = `${output}/static`;
const functionRoot = `${output}/functions/storefront.func`;
await mkdir(staticRoot, { recursive: true });
await mkdir(`${functionRoot}/scripts`, { recursive: true });
for (const asset of ["fonts", "images", "styles", "scripts", "favicon.svg"])
  await cp(`dist/${asset}`, `${staticRoot}/${asset}`, { recursive: true });

// Explicitly copy runtime sources only; never package local env files or stores.
for (const entry of await readdir("scripts")) {
  if (entry.endsWith(".mjs") && !/^(build|dev|serve|start|capture|review-|check-|import-|validate-|migrate|backup)/.test(entry))
    await cp(`scripts/${entry}`, `${functionRoot}/scripts/${entry}`);
}
// Copy the runtime dependencies, and theirs, at the versions in the lockfile.
const { packages } = JSON.parse(await readFile("package-lock.json", "utf8"));
const copied = new Set();
async function copyPackage(name, parent = "") {
  // Find the copy Node would load: nested first, then each enclosing folder.
  let folder = parent, path;
  for (;;) {
    path = `${folder ? folder + "/" : ""}node_modules/${name}`;
    if (packages[path] || !folder) break;
    folder = folder.slice(0, Math.max(0, folder.lastIndexOf("/node_modules/")));
  }
  if (copied.has(path)) return;
  if (!packages[path]) throw new Error(`Run npm ci: ${name} is missing from package-lock.json.`);
  copied.add(path);
  await cp(path, `${functionRoot}/${path}`, { recursive: true, filter: (source) => !/\.(map|md|d\.[cm]?ts)$/.test(source) });
  for (const dependency of Object.keys(packages[path].dependencies || {})) await copyPackage(dependency, path);
}
for (const name of Object.keys(packages[""].dependencies)) await copyPackage(name);
await cp("src/templates", `${functionRoot}/src/templates`, { recursive: true });
await mkdir(`${functionRoot}/src/data`, { recursive: true });
await cp("src/data/reactbd.json", `${functionRoot}/src/data/reactbd.json`);
// Catalog normalization checks these paths to select the cached product photos.
await cp("public/images/catalog", `${functionRoot}/public/images/catalog`, { recursive: true });
await mkdir(`${functionRoot}/dist`, { recursive: true });
await cp("dist/404.html", `${functionRoot}/dist/404.html`);
await writeFile(`${functionRoot}/.vc-config.json`, JSON.stringify({
  runtime: "nodejs24.x",
  handler: "scripts/vercel-handler.mjs",
  launcherType: "Nodejs",
  shouldAddHelpers: false,
}));
await writeFile(`${output}/config.json`, JSON.stringify({
  version: 3,
  routes: [
    // Static files never reach the function, which sets these headers itself.
    { src: "/(?:fonts|images|styles|scripts)/.*|/favicon\\.svg", headers: securityHeaders, continue: true },
    { handle: "filesystem" },
    { src: "/(.*)", dest: "/storefront" },
  ],
  // Once a day is the most the Hobby plan allows; expired records are ignored before then.
  crons: [{ path: "/api/maintenance/cleanup", schedule: "17 3 * * *" }],
}));
console.log("Built Vercel storefront function and static assets.");
