import {
  validSelection,
  readState,
  stateURL,
  paginateProducts,
  catalogStatus,
} from "./search.js";
import { paginationLinks } from "./pagination.js";
import { fetchUpdates, PRODUCTS_API_URL, PHONES_API_URL } from "./api.js";
import { initializeLaptopTabs } from "./laptop-tabs.js";
import { initializeSiteSearch } from "./site-search.js";

function openHelpAnswer(hash) {
  const answer = document.getElementById(hash.slice(1));
  if (answer?.matches("details.help-answer")) answer.open = true;
}
openHelpAnswer(location.hash);
window.addEventListener("hashchange", () => openHelpAnswer(location.hash));
for (const link of document.querySelectorAll('.information-nav a[href^="#"]')) {
  link.addEventListener("click", () => openHelpAnswer(link.hash));
}

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const escapeHTML = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ],
  );
const closeIcon =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>';
const checkIcon =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>';
const plusIcon =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const store = {
  read(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* Preferences remain usable for this session. */
    }
  },
};
let toastTimer;
function announce(message) {
  const toast = $(".toast");
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 4500);
}

const themeButton = $(".theme-toggle");
themeButton.hidden = false;
function themeLabel() {
  const dark = document.documentElement.dataset.theme === "dark";
  themeButton.setAttribute(
    "aria-label",
    `Switch to ${dark ? "light" : "dark"} theme`,
  );
  themeButton.setAttribute("aria-pressed", String(dark));
}
themeLabel();
themeButton.addEventListener("click", () => {
  const next =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem("mavora-theme", next);
  } catch {
    /* Theme still works without storage. */
  }
  themeLabel();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener(
  "change",
  (event) => {
    let saved;
    try {
      saved = localStorage.getItem("mavora-theme");
    } catch {
      /* Use system preference. */
    }
    if (!saved) {
      document.documentElement.dataset.theme = event.matches ? "dark" : "light";
      themeLabel();
    }
  },
);

$$(".gallery-thumbs").forEach((gallery) => {
  gallery.hidden = false;
  gallery.addEventListener("click", (event) => {
    const button = event.target.closest("[data-image]");
    if (!button) return;
    const image = $(".detail-image");
    image.src = button.dataset.image;
    image.alt = button.dataset.alt;
    gallery
      .querySelectorAll("button")
      .forEach((item) =>
        item.setAttribute("aria-pressed", String(item === button)),
      );
  });
});

async function initializeCatalog() {
  // Retail pages use Route records only; do not fetch or refresh the device archive.
  if (document.body.classList.contains("commerce") || (!document.querySelector(".browse-navigation") && !document.querySelector("[data-live-devices]"))) return;
  const laptopWorkspace = document.querySelector("[data-laptop-workspace]");
  if (laptopWorkspace) {
    initializeLaptopTabs(laptopWorkspace);
  }
  if (document.querySelector("[data-live-devices]")) {
    const form = document.querySelector(".device-search-form");
    const button = form?.querySelector('button[type="submit"]');
    const originalLabel = button?.textContent;
    const reset = () => { if (button && !button.dataset.static) { button.disabled = false; button.removeAttribute("aria-busy"); button.textContent = originalLabel; } };
    if (button?.disabled) button.dataset.static = "true";
    form?.addEventListener("submit", () => {
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      button.textContent = "Searching devices…";
    });
    window.addEventListener("pageshow", reset);
    if (!laptopWorkspace) return;
  }
  let products;
  try {
    const response = await fetch("/data/products.json");
    if (!response.ok) throw new Error("Saved collection unavailable");
    products = await response.json();
  } catch {
    const status = $("[data-api-status]");
    if (status)
      status.textContent =
        "Interactive tools are unavailable. Product pages remain available below.";
    return;
  }
  initializeSiteSearch(products);
  let selection = [];
  const onCompare = Boolean($("#comparison-content"));
  const saved = store.read("mavora-shortlist", []);
  function selectionFromURL() {
    const params = new URLSearchParams(location.search);
    return params.has("ids")
      ? validSelection(params.get("ids").split(","), products)
      : validSelection(Array.isArray(saved) ? saved : [], products);
  }
  selection = onCompare
    ? selectionFromURL()
    : validSelection(Array.isArray(saved) ? saved : [], products);
  const price = (product) =>
    new Intl.NumberFormat("en", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(product.priceAmount);
  const productPath = (product) => `/${product.category}/${product.slug}/`;
  const phoneBrowse = $("[data-browse-category]")?.dataset.browseCategory === "mobile-phones";
  const comparePath = phoneBrowse ? "/browse/mobile-phones/compare/" : "/compare/";
  const compareURL = () => comparePath + "?ids=" + selection.join(",");
  let differencesOnly = false;
  const comparison = $("#comparison-content");

  function renderComparison() {
    if (!comparison) return;
    if (!selection.length) {
      comparison.innerHTML = `<div class="empty-state"><h2>Your shortlist starts with a device.</h2><p>Choose Compare on any laptop or phone to add it here. You can select up to three.</p><a class="button" href="${phoneBrowse ? "/browse/mobile-phones/" : "/sample-laptops/"}">Browse ${phoneBrowse ? "mobile phones" : "laptops"} →</a></div>`;
      return;
    }
    const chosen = selection.map((id) =>
      products.find((product) => String(product.id) === id),
    );
    const rows = [
      ["Brand", chosen.map((product) => product.brand)],
      ["Demo price", chosen.map(price)],
      ["Currency", chosen.map(() => "Unconfirmed")],
      ["Model description", chosen.map((product) => product.description)],
      ...[...new Set(chosen.flatMap(product => Object.keys(product.specs)))].map((key) => [
        key,
        chosen.map((product) => product.specs[key] || "Not provided"),
      ]),
    ];
    const visibleRows = rows.filter(
      ([, values]) => !differencesOnly || new Set(values).size > 1,
    );
    comparison.innerHTML = `<div class="comparison-options"><label><input id="differences-only" type="checkbox" ${differencesOnly ? "checked" : ""}>Show differences only</label><button class="text-button" data-share>Copy comparison link</button></div><div class="comparison-table-wrap" tabindex="0" role="region" aria-label="Device comparison, scroll horizontally for all models"><table class="comparison-table"><caption class="sr-only">Comparison of ${chosen.map((product) => escapeHTML(product.name)).join(", ")}</caption><thead><tr><th scope="col">${selection.length} of 3 devices</th>${chosen.map((product) => `<th scope="col"><img src="${product.images[product.coverIndex || 0].src}" alt="${escapeHTML(product.name)}" width="300" height="180"><h2><a href="${productPath(product)}">${escapeHTML(product.name)}</a></h2><button class="text-button" data-remove="${product.id}" aria-label="Remove ${escapeHTML(product.name)} from comparison">Remove device</button></th>`).join("")}</tr></thead><tbody>${visibleRows.length ? visibleRows.map(([label, values]) => `<tr><th scope="row">${label}</th>${values.map((value) => `<td>${escapeHTML(value)}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${chosen.length + 1}">No differences to show. Add another device or turn off the differences filter.</td></tr>`}</tbody></table></div><p class="comparison-hint">Demo prices are illustrative and currency is unconfirmed. Exact configuration specifications are not verified. Confirm the exact model with its manufacturer. ${chosen.length > 1 ? "On a small screen, scroll the table to see every device." : "Add another device to compare differences."}</p>`;
    $("#differences-only").addEventListener("change", (event) => {
      differencesOnly = event.target.checked;
      renderComparison();
      $("#differences-only").focus();
    });
    $("[data-share]").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(
          new URL(compareURL(), location.origin).href,
        );
        announce("Comparison link copied.");
      } catch {
        announce(
          "Copy the address from your browser to share this comparison.",
        );
      }
    });
  }

  function renderSelection({ updateURL = false } = {}) {
    store.write("mavora-shortlist", selection);
    $$("[data-compare-count]").forEach((counter) => {
      counter.textContent = selection.length;
    });
    $$("[data-add]").forEach((button) => {
      const selected = selection.includes(button.dataset.add);
      const product = products.find(
        (product) => String(product.id) === button.dataset.add,
      );
      button.hidden = false;
      button.setAttribute("aria-pressed", String(selected));
      button.setAttribute(
        "aria-label",
        `${selected ? "Remove" : "Add"} ${product.name} ${selected ? "from" : "to"} comparison`,
      );
      button.innerHTML = `${selected ? checkIcon : plusIcon}<span>${button.classList.contains("compare-add") ? (selected ? "Added" : "Compare") : selected ? "Remove from comparison" : "Add to comparison"}</span>`;
    });
    const bar = $(".shortlist-bar");
    bar.hidden = !selection.length || onCompare;
    document.body.classList.toggle("has-shortlist", !bar.hidden);
    $(".shortlist-items").innerHTML = selection
      .map((id) => {
        const product = products.find((product) => String(product.id) === id);
        return `<div class="shortlist-item"><img src="${product.images[product.coverIndex || 0].src}" width="50" height="40" alt=""><span>${escapeHTML(product.name)}</span><button data-remove="${id}" aria-label="Remove ${escapeHTML(product.name)} from comparison">${closeIcon}</button></div>`;
      })
      .join("");
    $("[data-compare-link]").href = compareURL();
    if (onCompare && updateURL) history.pushState(null, "", compareURL());
    renderComparison();
  }
  document.addEventListener("click", (event) => {
    const add = event.target.closest("[data-add]");
    const remove = event.target.closest("[data-remove]");
    const clear = event.target.closest("[data-clear-shortlist]");
    if (!add && !remove && !clear) return;
    const id = add?.dataset.add || remove?.dataset.remove;
    if (clear) selection = [];
    else if (remove || selection.includes(id))
      selection = selection.filter((value) => value !== id);
    else if (selection.length >= 3) {
      announce("Your shortlist holds 3 devices. Remove one to add another.");
      return;
    } else selection.push(id);
    const removedName = products.find(
      (product) => String(product.id) === id,
    )?.name;
    renderSelection({ updateURL: true });
    announce(
      clear
        ? "Shortlist cleared."
        : `${removedName} ${selection.includes(id) ? "added to" : "removed from"} comparison.`,
    );
    if (remove && onCompare)
      ($("[data-remove]") || $(".page-heading .text-link")).focus();
  });
  renderSelection();

  const form = $(".catalog-toolbar");
  const catalogProducts = form ? products.filter(product => form.dataset.category === "all" || product.category === form.dataset.category) : [];
  let state = readState(location.search);
  function reflectState() {
    if (!form) return;
    for (const key of ["q", "brand", "budget", "sort"])
      form.elements[key].value = state[key];
  }
  function renderCatalog() {
    if (!form) return;
    const result = paginateProducts(catalogProducts, state);
    const { matches, items } = result;
    state.page = result.page > 1 ? String(result.page) : "";
    const ids = new Set(items.map((product) => String(product.id)));
    const grid = $("#laptop-list");
    const cards = [...grid.children];
    cards.forEach((card) => {
      card.hidden = !ids.has(card.dataset.productId);
    });
    items.forEach((product) => {
      grid.append(
        cards.find((card) => card.dataset.productId === String(product.id)),
      );
    });
    $("#catalog-status").textContent =
      catalogStatus(result, form.dataset.noun);
    const pagination = $(".catalog-pagination");
    pagination.innerHTML = paginationLinks(result, state, location.pathname);
    pagination.hidden = result.totalPages <= 1;
    $("#catalog-empty").hidden = matches.length > 0;
    grid.hidden = matches.length === 0;
    $(".reset-filters").hidden = !["q", "brand", "budget", "sort"].some(key => state[key]);
  }
  if (form) {
    $$("[data-reset]").forEach(button => { button.hidden = false; });
    reflectState();
    renderCatalog();
    function setFilters() {
      state = Object.fromEntries(new FormData(form));
      const url = stateURL(state, location.pathname);
      if (url !== location.pathname + location.search)
        history.pushState(null, "", url);
      renderCatalog();
    }
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      setFilters();
    });
    $("#keyboard").addEventListener("input", setFilters);
    form.addEventListener("change", setFilters);
    $(".catalog-pagination").addEventListener("click", event => {
      const link = event.target.closest("[data-catalog-page]");
      if (!link || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      state.page = link.dataset.catalogPage;
      history.pushState(null, "", stateURL(state, location.pathname));
      renderCatalog();
      const status = $("#catalog-status");
      status.focus({ preventScroll: true });
      status.scrollIntoView({ block: "start" });
    });
    $$(".reset-filters,[data-reset]").forEach((button) =>
      button.addEventListener("click", () => {
        state = { q: "", brand: "", budget: "", sort: "" };
        reflectState();
        history.pushState(null, "", location.pathname);
        renderCatalog();
        $("#keyboard").focus();
      }),
    );
  }
  window.addEventListener("popstate", () => {
    if (form) {
      state = readState(location.search);
      reflectState();
      renderCatalog();
    }
    if (onCompare) {
      selection = selectionFromURL();
      renderSelection();
    }
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== "mavora-shortlist") return;
    const ids = store.read("mavora-shortlist", []);
    if (!onCompare || !new URLSearchParams(location.search).has("ids")) {
      selection = validSelection(Array.isArray(ids) ? ids : [], products);
      renderSelection();
    }
  });

  if (!form && !onCompare && !$$("[data-price-id]").length) return;
  const apiStatus = $("[data-api-status]");
  const retry = $("[data-refresh]");
  let loading = false;
  async function refresh() {
    if (loading) return;
    loading = true;
    if (retry) retry.hidden = true;
    if (apiStatus) apiStatus.textContent = "Checking the latest demo prices…";
    try {
      const isPhonePage = form?.dataset.category === "mobile-phones" || location.pathname.startsWith("/mobile-phones/");
      const urls = onCompare || form?.dataset.category === "all" ? [PRODUCTS_API_URL, PHONES_API_URL] : [isPhonePage ? PHONES_API_URL : PRODUCTS_API_URL];
      const updates = (await Promise.all(urls.map(url => fetchUpdates(fetch, 12000, url)))).flat();
      for (const update of updates) {
        const product = products.find((product) => product.id === update.id);
        if (product && product.source === `https://dummyjson.com/products/${update.id}`) product.priceAmount = update.priceAmount;
      }
      $$("[data-price-id]").forEach((element) => {
        const product = products.find(
          (product) => String(product.id) === element.dataset.priceId,
        );
        if (product) element.textContent = price(product);
      });
      renderCatalog();
      renderComparison();
      if (apiStatus)
        apiStatus.textContent =
          "Demo prices updated from DummyJSON. Not live retailer pricing.";
    } catch (error) {
      if (apiStatus)
        apiStatus.textContent =
          error.name === "AbortError"
            ? "The update timed out. You can still browse the saved collection."
            : "Update unavailable. You can still browse the saved collection.";
      if (retry) retry.hidden = false;
    } finally {
      loading = false;
    }
  }
  retry?.addEventListener("click", refresh);
  refresh();
}
initializeCatalog();
