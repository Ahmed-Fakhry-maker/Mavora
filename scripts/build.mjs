import { writeFile, mkdir, cp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { layout } from "../src/templates/components.mjs";
import { shell } from "../src/templates/commerce-ui.mjs";
import { infoPage } from "../src/templates/pages.mjs";

const out = resolve("dist");
// Fixed generated directory, never derived from content or user input.
await rm(out, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
await mkdir(out, { recursive: true });
// Publish only assets used by the API storefront.
await cp("public/fonts", `${out}/fonts`, { recursive: true });
await cp("public/favicon.svg", `${out}/favicon.svg`);
await mkdir(`${out}/images`, { recursive: true });
await cp("public/images/catalog", `${out}/images/catalog`, { recursive: true });
await cp("public/images/window", `${out}/images/window`, { recursive: true });
await cp("public/images/shop-unavailable.svg", `${out}/images/shop-unavailable.svg`);
await cp("src/styles", `${out}/styles`, { recursive: true });
await mkdir(`${out}/scripts`, { recursive: true });
for (const script of ["app.js", "theme-init.js", "commerce-api.js", "discovery.js", "cart-interactions.js"])
  await cp(`src/scripts/${script}`, `${out}/scripts/${script}`);
async function page(route, options) {
  const target = route.endsWith(".html")
    ? `${out}/${route}`
    : `${out}/${route}/index.html`;
  await mkdir(resolve(target, ".."), { recursive: true });
  await writeFile(target, layout(options));
}
await page("", {
  title: "A good find for every day",
  description:
    "Explore fashion, electronics, home and more with Mavora.",
  content: shell("The collection needs a server", "Run the Node-hosted Mavora application to explore current products and categories from ReactBD.", '<p>This static copy cannot retrieve the live catalog. Start Mavora with npm run dev or npm start on your host.</p>', { accountsEnabled: false }),
  pageClass: "commerce",
});
await page("shop", {
  title: "Shop products",
  description: "Browse the current Mavora product collection by category, brand and price.",
  content: shell("The collection needs a server", "The live product collection is available on the Node-hosted Mavora application.", '<p>Run Mavora with its Node server to retrieve current categories, products and prices.</p>', { accountsEnabled: false }),
  active: "shop",
  pageClass: "commerce",
});
for (const type of ["about", "contact", "privacy"])
  await page(type, infoPage(type));
for (const route of ["account", "account/sign-in", "account/register", "account/forgot-password", "account/verify-reset", "account/reset-password", "account/addresses", "account/orders", "wishlist", "cart", "checkout", "checkout/return"])
  await page(route, {
    title: "Mavora shop requires the Mavora server",
    description: "Run Mavora with its Node server to use the shop.",
    content: shell("The shop needs a server", "This static copy cannot connect shop accounts or process purchases. Use the Node-hosted Mavora application for the shop.", '<a class="button" href="/shop/">Browse products</a>', { accountsEnabled: false }),
    active: "shop",
    pageClass: "commerce",
  });
await page("404.html", {
  title: "Page not found",
  description:
    "This page could not be found. Return to the Mavora product collection.",
  content:
    '<section class="wrap empty-state"><h1>This page took a different path.</h1><p>Find your way back to the collection.</p><a class="button" href="/shop/">Shop products →</a></section>',
});
console.log("Built Mavora: API storefront and support pages.");
