import { layout } from "../src/templates/components.mjs";
import { catalog } from "../src/templates/pages.mjs";
import { readState } from "../src/scripts/search.js";

export function createCatalogSearchHandler(products) {
  return async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    const route = url.pathname.replace(/\/$/, "");
    const category = ({ "/search": "all", "/sample-search": "all", "/sample-laptops": "laptops", "/browse/mobile-phones": "mobile-phones", "/mobile-phones": "mobile-phones" })[route];
    if (!category) return false;
    const collection = products.filter(product => category === "all" || product.category === category);
    const allowed = ["GET", "HEAD"].includes(request.method);
    const state = readState(url.search);
    const valid = Object.values(state).every(value => value.length <= 200);
    const status = !allowed ? 405 : !valid ? 400 : 200;
    response.writeHead(status, {
      "Content-Type": "text/html; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      ...(status === 405 ? { Allow: "GET, HEAD" } : {}),
    });
    response.end(request.method === "HEAD" ? "" : layout({
      title: category === "all" ? "Search all devices" : category === "laptops" ? "Browse laptops" : "Browse mobile phones",
      active: category === "all" ? "browse" : category,
      browseSection: category === "laptops" ? "sample" : undefined,
      description: "Find sample laptops and phones by the beginning of their name or brand.",
      content: status === 200 ? catalog(collection, category, `${route}/`, state)
        : '<section class="wrap empty-state"><h1>Check your search.</h1><p>Use the search form with a name of up to 200 characters.</p><a class="button" href="/search/">Search devices</a></section>',
    }));
    return true;
  };
}
