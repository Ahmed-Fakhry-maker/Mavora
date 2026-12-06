import { escapeHTML as e, icon } from "./components.mjs";

export function deviceURL({
  query = "",
  category = "Laptops",
  page = 0,
  id = "",
} = {}) {
  const params = new URLSearchParams({ category });
  if (query) params.set("q", query);
  if (page) params.set("page", page);
  if (id) params.set("id", id);
  return `/devices/?${params}`;
}

export function deviceSearchPage({
  query = "",
  category = "Laptops",
  page = 0,
  results = null,
  error = "",
  staticHost = false,
} = {}) {
  const devices = results?.devices || [];
  return `<section class="wrap catalog-page live-devices" data-live-devices>
    <div class="page-heading"><div><h1>Find the exact device.</h1><p>Search real laptop and phone records. Open a configuration to read its specifications.</p></div><a class="text-link" href="/laptops/">Open laptop tabs ${icon("arrow")}</a></div>
    <form class="device-search-form" method="get" action="/devices/" role="search">
      <div><label for="device-query">Device name</label><input id="device-query" type="search" name="q" value="${e(query)}" placeholder="Try MacBook Air or iPhone 14" required maxlength="200"></div>
      <div><label for="device-category">Device type</label><select id="device-category" name="category"><option value="Laptops" ${category === "Laptops" ? "selected" : ""}>Laptops</option><option value="Smartphones" ${category === "Smartphones" ? "selected" : ""}>Mobile phones</option></select></div>
      <button class="button" type="submit" ${staticHost ? "disabled" : ""}>Search devices ${icon("search")}</button>
    </form>
    ${staticHost ? '<p class="device-feedback" role="status">Live search needs the Mavora Node server. Start it with npm run dev; static hosting alone cannot connect to TechSpecs.</p>' : ""}
    ${error ? `<div class="device-feedback" role="alert"><h2>Device search is unavailable.</h2><p>${e(error)}</p><p>Your search is still above. Try again when the connection is available, or browse the sample collection.</p></div>` : ""}
    ${
      results
        ? `<div class="results-bar"><p role="status">${results.prefixFiltered ? `${devices.length} names starting with “${e(query.trim())}” on this page · ${results.total.toLocaleString("en")} provider matches` : `${results.total.toLocaleString("en")} matching configurations`} · Page ${page + 1}</p><span>Source: TechSpecs API</span></div>
      ${devices.length ? `<ol class="device-results">${devices.map((device) => `<li><div><span class="product-brand">${e(device.brand)}</span><h2><a href="${e(deviceURL({ query, category, page, id: device.id }))}">${e(device.name)}</a></h2><p>${device.version ? `Configuration ${e(device.version)}` : "Configuration code not provided"}${device.releaseDate ? ` · Released ${e(device.releaseDate)}` : ""}</p></div><a class="text-link" href="${e(deviceURL({ query, category, page, id: device.id }))}">View specifications ${icon("arrow")}</a></li>`).join("")}</ol>` : '<div class="empty-state"><h2>No matching devices.</h2><p>Try the brand and model name, or change the device type.</p></div>'}
      <nav class="device-pagination" aria-label="Search pages">${page > 0 ? `<a class="text-link" href="${e(deviceURL({ query, category, page: page - 1 }))}">Previous page</a>` : ""}${results.hasNext ? `<a class="text-link" href="${e(deviceURL({ query, category, page: page + 1 }))}">Next page ${icon("arrow")}</a>` : ""}</nav>`
        : !error && !staticHost
          ? '<div class="device-intro"><h2>A model name is a starting point.</h2><p>The same device can have different processors, memory and regional versions. Search by name, then choose the configuration you need.</p></div>'
          : ""
    }
    <p class="device-source-note">Specifications are retrieved from TechSpecs when you search or open a device. Images are not included in this account’s response. Retailer prices and availability are not supplied here.</p>
  </section>`;
}

export function deviceDetailsPage(device, search) {
  return `<article class="wrap catalog-page live-devices" data-live-devices>
    <a class="text-link" href="${e(deviceURL(search))}">Back to device search ${icon("arrow")}</a>
    <div class="device-detail-heading"><h1>${e(device.name)}</h1><p class="lead">${e(device.brand)} · ${e(device.category)}${device.version ? ` · ${e(device.version)}` : ""}</p><p>Specifications retrieved from TechSpecs. Check the configuration code against the device you plan to buy.</p></div>
    <div class="device-spec-groups">${device.groups.map((group) => `<section class="device-spec-group"><h2>${e(group.title)}</h2><dl>${group.rows.map(([label, value]) => `<div><dt>${e(label)}</dt><dd>${e(value)}</dd></div>`).join("")}</dl></section>`).join("") || "<p>No specifications were supplied for this configuration.</p>"}</div>
    <p class="device-source-note">Source: TechSpecs API · Product ID ${e(device.id)}. Missing fields are omitted. Any supplied price is a launch price, not a current retailer offer.</p>
  </article>`;
}
