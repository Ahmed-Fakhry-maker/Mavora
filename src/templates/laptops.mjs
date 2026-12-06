import { escapeHTML as e, icon } from "./components.mjs";
import { laptopCardImage } from "./laptop-images.mjs";

export function laptopURL({ query = "", page = 0, id = "" } = {}) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (page) params.set("page", page);
  if (id) params.set("id", id);
  return `/laptops/${params.size ? `?${params}` : ""}`;
}

export function laptopSpecifications(device) {
  return `<div class="laptop-record-heading"><h2>${e(device.name)}</h2><p>${e(device.brand)}${device.version ? ` · Configuration ${e(device.version)}` : " · Configuration code not provided"}</p></div>
    <div class="device-spec-groups">${device.groups.map((group) => `<section class="device-spec-group"><h3>${e(group.title)}</h3><dl>${group.rows.map(([label, value]) => `<div><dt>${e(label)}</dt><dd>${e(value)}</dd></div>`).join("")}</dl></section>`).join("")}</div>
    <p class="device-source-note">Full record retrieved from TechSpecs · ${e(device.id)}. “Not provided” means the API supplied an empty value. Prices, if supplied, are launch prices.</p>`;
}

export function laptopPage({
  query = "",
  page = 0,
  results = null,
  selectedId = "",
  device = null,
  error = "",
  detailError = "",
  staticHost = false,
} = {}) {
  const devices = results?.devices || [];
  const activeId = selectedId || devices[0]?.id || "";
  return `<section class="wrap catalog-page live-devices laptop-workspace" data-live-devices data-laptop-workspace>
    <div class="page-heading"><div><h1>Laptops, in one place.</h1><p>Choose a laptop tab. Read its complete specification record below.</p></div><a class="text-link" href="/sample-laptops/">Sample collection ${icon("arrow")}</a></div>
    <form class="device-search-form laptop-search-form" method="get" action="/laptops/" role="search">
      <div><label for="laptop-query">Find a laptop</label><input id="laptop-query" type="search" name="q" value="${e(query)}" maxlength="200" placeholder="Search a brand, model or configuration"></div>
      <button class="button" type="submit" ${staticHost ? "disabled" : ""}>${icon("search")} Search laptops</button><a class="text-link" href="/laptops/">Browse all laptops</a>
    </form>
    ${staticHost ? '<p class="device-feedback" role="status">Live laptop data needs the Mavora Node server. Start it with npm run dev.</p>' : ""}
    ${error ? `<div class="device-feedback" role="alert"><h2>Laptop data is unavailable.</h2><p>${e(error)}</p><a class="text-link" href="${e(laptopURL({ query, page }))}">Retry laptop retrieval ${icon("arrow")}</a></div>` : ""}
    ${
      results
        ? `<div class="results-bar"><p>${results.prefixFiltered ? `${devices.length} names starting with “${e(query.trim())}” on this page · ${results.total.toLocaleString("en")} provider matches` : `${results.total.toLocaleString("en")} available configurations`} · Page ${page + 1} of ${results.totalPages}</p><span>TechSpecs API</span></div>
      ${
        devices.length
          ? `<div class="laptop-bulk-actions"><button class="button button-small" type="button" data-load-all hidden>Retrieve all specifications on this page</button><button class="text-button" type="button" data-stop-loading hidden>Stop retrieval</button><p data-laptop-progress role="status" aria-live="polite">${device ? "1" : "0"} of ${devices.length} specification records retrieved.</p></div>
      <p class="laptop-tab-hint">${devices.length} laptop tabs. Scroll across to see more configurations.</p>
      <nav class="laptop-tabs" aria-label="Laptop configurations">${devices.map((item) => `<a id="laptop-tab-${item.id}" class="laptop-tab" data-laptop-tab="${item.id}" href="${e(laptopURL({ query, page, id: item.id }))}" ${item.id === activeId ? 'aria-current="true"' : ""}>${laptopCardImage(item)}<span class="laptop-tab-content"><span class="laptop-tab-brand">${e(item.brand || "Laptop")}</span><span class="laptop-tab-name">${e(item.name)}</span><small>${e(item.version || `Record ${item.id.slice(-6)}`)}</small><span class="laptop-tab-action">View specifications ${icon("arrow")}</span></span></a>`).join("")}</nav>
      <div class="laptop-panels">${devices
        .map(
          (
            item,
          ) => `<section class="laptop-panel" id="laptop-panel-${item.id}" data-laptop-panel="${item.id}" data-state="${device?.id === item.id ? "loaded" : "idle"}" ${item.id !== activeId ? "hidden" : ""}>
        ${device?.id === item.id ? laptopSpecifications(device) : `<div class="laptop-record-heading"><h2>${e(item.name)}</h2><p>${item.version ? `Configuration ${e(item.version)}` : "Configuration code not provided"}</p><p ${detailError && item.id === activeId ? 'role="alert"' : ""}>${e(detailError && item.id === activeId ? detailError : "Open this laptop tab to retrieve all specifications from TechSpecs.")}</p><a class="text-link" href="${e(laptopURL({ query, page, id: item.id }))}">Retrieve specifications ${icon("arrow")}</a></div>`}
      </section>`,
        )
        .join("")}</div>`
          : `<div class="empty-state"><h2>No matching laptops${results.hasNext || page > 0 ? " on this page" : ""}.</h2><p>${results.hasNext ? "Continue to the next result page, or try another beginning of a name or brand." : "Try another beginning of a name or brand, or browse all available configurations."}</p><a class="button" href="/laptops/">Browse all laptops</a></div>`
      }
      <nav class="device-pagination" aria-label="Laptop result pages">${page > 0 ? `<a class="text-link" href="${e(laptopURL({ query, page: page - 1 }))}">Previous page</a>` : ""}${results.hasNext ? `<a class="text-link" href="${e(laptopURL({ query, page: page + 1 }))}">Next page ${icon("arrow")}</a>` : ""}</nav>`
        : ""
    }
    <p class="device-source-note">Browse every result page made available by your API account. Each tab retrieves its full record; “Retrieve all” loads the current page in sequence and stops if the provider’s request limit is reached. Records stay in this page only. Photos are model references from the sample collection; cards marked “Illustrative image” show a reference laptop, not the exact model. Images and current retailer offers are not included in this account’s response.</p>
  </section>`;
}
