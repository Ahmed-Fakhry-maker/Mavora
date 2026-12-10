import { readFile, writeFile, mkdir, cp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { validateProducts } from "./validate-data.mjs";
import { layout } from "../src/templates/components.mjs";
import { shell } from "../src/templates/commerce-ui.mjs";
import { deviceSearchPage } from "../src/templates/live-devices.mjs";
import { laptopPage } from "../src/templates/laptops.mjs";
import {
  catalog,
  productPage,
  comparePage,
  guides,
  guideHub,
  guidePage,
  infoPage,
} from "../src/templates/pages.mjs";

const products = validateProducts(
  JSON.parse(await readFile("src/data/products.json", "utf8")),
);
const references = JSON.parse(await readFile("src/data/model-references.json", "utf8"));
for (const product of products) product.modelSource = references[product.id] || product.source;
const laptops = products.filter(product => product.category === "laptops");
const phones = products.filter(product => product.category === "mobile-phones");
const out = resolve("dist");
// Fixed generated directory, never derived from content or user input.
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp("public", out, { recursive: true });
await cp("src/styles", `${out}/styles`, { recursive: true });
await cp("src/scripts", `${out}/scripts`, { recursive: true });
await mkdir(`${out}/data`, { recursive: true });
await writeFile(`${out}/data/products.json`, JSON.stringify(products));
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
  content: shell("The collection needs a server", "Run the Node-hosted Mavora application to explore current products and categories from Route.", '<p>This static copy cannot retrieve the live catalog. Start Mavora with npm run dev or npm start on your host.</p>', { accountsEnabled: false }),
  pageClass: "commerce",
});
await page("browse", {
  title: "Browse products",
  description: "Browse the current Mavora product collection by category, brand and price.",
  content: shell("The collection needs a server", "The live product collection is available on the Node-hosted Mavora application.", '<p>Run Mavora with its Node server to retrieve current categories, products and prices.</p>', { accountsEnabled: false }),
  active: "shop",
  pageClass: "commerce",
});
await page("browse/mobile-phones", {
  title: "Browse mobile phones",
  description: "Browse mobile phones, find specifications and compare your shortlist.",
  content: catalog(phones, "mobile-phones", "/browse/mobile-phones/"),
  active: "mobile-phones",
  image: phones[0].images[0].src,
});
await page("search", {
  title: "Search all devices",
  active: "browse",
  description: "Find every sample laptop and phone whose name or brand starts with your search.",
  content: catalog(products, "all", "/search/"),
});
await page("sample-search", {
  title: "Search the device guide archive",
  active: "browse",
  description: "Search the archived demonstration laptops and phones.",
  content: catalog(products, "all", "/sample-search/"),
});
await page("browse/mobile-phones/compare", {
  title: "Compare mobile phones",
  description: "Compare your mobile phone shortlist and its available model information.",
  content: comparePage
    .replaceAll('/laptops/', '/browse/mobile-phones/')
    .replaceAll('Browse laptops', 'Browse mobile phones')
    .replaceAll('laptop catalog', 'phone catalog'),
  active: "compare",
  browseCategory: "mobile-phones",
});
await page("laptops", {
  title: "Laptop configurations and full specifications",
  description: "Browse real laptop configurations in tabs and read their complete TechSpecs records.",
  content: laptopPage({ staticHost: true }),
  active: "laptops",
  pageClass: "live-device-page",
});
await page("sample-laptops", {
  title: "Browse laptops",
  description:
    "Search and filter the Mavora demonstration laptop collection. Build a shortlist of up to three laptops.",
  content: catalog(laptops, "laptops", "/sample-laptops/"),
  active: "laptops",
  browseSection: "sample",
});
await page("mobile-phones", {
  title: "Browse mobile phones",
  description: "Browse 100 mobile phone models, 12 per page, with model descriptions and demonstration prices. Filter by brand and compare your shortlist.",
  content: catalog(phones, "mobile-phones"),
  active: "mobile-phones",
  image: phones[0].images[0].src,
});
for (const product of products)
  await page(`${product.category}/${product.slug}`, {
    title: `${product.brand} ${product.name}`,
    description: `Take a closer look at the ${product.brand} ${product.name}. Read the available demonstration information and add it to a comparison.`,
    content: productPage(product),
    active: product.category,
    browseSection: product.category === "mobile-phones" ? "collection" : "sample",
    image: product.images[product.coverIndex || 0].src,
  });
await page("compare", {
  title: "Compare devices",
  description:
    "Keep up to three laptops or mobile phones side by side in your Mavora shortlist. Compare available product information.",
  content: comparePage,
  active: "compare",
});
await page("devices", {
  title: "Find real device specifications",
  description: "Search real laptop and phone specifications with TechSpecs.",
  content: deviceSearchPage({ staticHost: true }),
  active: "devices",
  pageClass: "live-device-page",
});
await page("guides", {
  title: "Laptop buying guides",
  description:
    "Practical guides to choosing a laptop, understanding specifications and building a useful shortlist.",
  content: guideHub,
  active: "guides",
});
for (const guide of guides)
  await page(`guides/${guide.slug}`, {
    title: guide.title,
    description: guide.intro,
    content: guidePage(guide),
    active: "guides",
  });
for (const type of ["about", "contact", "privacy"])
  await page(type, infoPage(type));
for (const route of ["shop", "account", "account/sign-in", "account/register", "account/forgot-password", "account/verify-reset", "account/reset-password", "account/addresses", "account/orders", "wishlist", "cart", "checkout", "checkout/return"])
  await page(route, {
    title: "Route shop requires the Mavora server",
    description: "Run Mavora with its Node server to use the Route shop.",
    content: shell("The shop needs a server", "This static copy cannot connect shop accounts or process purchases. Use the Node-hosted Mavora application for the Route shop.", '<a class="button" href="/sample-laptops/">Browse sample devices</a>', { accountsEnabled: false }),
    active: "shop",
    pageClass: "commerce",
  });
await page("404.html", {
  title: "Page not found",
  description:
    "This page could not be found. Return to the Mavora product collection.",
  content:
    '<section class="wrap empty-state"><h1>This page took a different path.</h1><p>Find your way back to the collection.</p><a class="button" href="/browse/">Browse products →</a></section>',
});
await page("19- DynamicPage.html", {
  title: "Browse laptops",
  description: "The original laptop catalog, rebranded as Mavora.",
  content: catalog(laptops),
  active: "laptops",
  browseSection: "sample",
});
console.log(
  `Built Mavora: ${laptops.length} laptops, ${phones.length} mobile phones, ${guides.length} guides, catalogs, comparison and support pages.`,
);
