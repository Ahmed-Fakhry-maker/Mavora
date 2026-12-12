import { cp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import "./build.mjs";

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
  if (entry.endsWith(".mjs") && !/^(build|dev|serve|start|capture|review-|check-|import-|expand-|validate-)/.test(entry))
    await cp(`scripts/${entry}`, `${functionRoot}/scripts/${entry}`);
}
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
    { handle: "filesystem" },
    { src: "/(.*)", dest: "/storefront" },
  ],
}));
console.log("Built Vercel storefront function and static assets.");
