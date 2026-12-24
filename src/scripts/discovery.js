// Search and shopping remain usable through ordinary links and forms.
let searchNumber = 0;
for (const input of document.querySelectorAll(
  'input[type="search"][name="keyword"]',
)) {
  const host = input.closest(".catalog-search") || input.parentElement;
  host.classList.add("search-host");
  const panel = document.createElement("div");
  panel.className = "search-suggestions";
  panel.id = `search-suggestions-${++searchNumber}`;
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-label", "Search suggestions");
  panel.hidden = true;
  host.append(panel);
  input.autocomplete = "off";
  input.setAttribute("aria-controls", panel.id);
  let timer,
    controller,
    revision = 0;
  const close = () => {
    panel.hidden = true;
  };
  const link = (href, label, detail) => {
    const item = document.createElement("a");
    item.href = href;
    item.textContent = label;
    if (detail) {
      const note = document.createElement("small");
      note.textContent = detail;
      item.append(note);
    }
    panel.append(item);
  };
  input.addEventListener("input", () => {
    clearTimeout(timer);
    controller?.abort();
    const current = ++revision;
    const keyword = input.value.trim();
    close();
    if (keyword.length < 2 || keyword.length > 100) return;
    timer = setTimeout(async () => {
      controller = new AbortController();
      try {
        const response = await fetch(
          `/api/commerce/suggestions?${new URLSearchParams({ keyword })}`,
          { signal: controller.signal },
        );
        if (!response.ok) return;
        const result = await response.json();
        if (current !== revision || document.activeElement !== input) return;
        panel.replaceChildren();
        for (const c of result.categories)
          link(
            `/shop/?${new URLSearchParams({ category: c.id })}`,
            c.name,
            "Department",
          );
        for (const p of result.products)
          link(
            `/shop/products/${encodeURIComponent(p.id)}/`,
            p.title,
            p.category,
          );
        link(
          `/shop/?${new URLSearchParams({ keyword })}`,
          `Search for “${keyword}”`,
          "View all matching products",
        );
        panel.hidden = false;
      } catch {
        /* The search form remains available when suggestions fail. */
      }
    }, 180);
  });
  host.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      close();
      input.focus();
      return;
    }
    if (panel.hidden || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    const links = [...panel.querySelectorAll("a")];
    const index = links.indexOf(document.activeElement);
    const next = event.key === "ArrowDown" ? index + 1 : index - 1;
    if (next < 0 || next >= links.length) input.focus();
    else links[next].focus();
  });
  host.addEventListener("focusout", (event) => {
    if (!host.contains(event.relatedTarget)) close();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!host.contains(event.target)) close();
  });
}

// The finder sentence shows its matches as it changes. The form still opens the full finder.
const sentence = document.querySelector("[data-finder]");
const matches = document.querySelector("[data-matches]");
if (sentence && matches) {
  let request;
  const { currency } = matches.dataset;
  const money = new Intl.NumberFormat("en", currency ? { style: "currency", currency } : { maximumFractionDigits: 2 });
  const row = (p) => {
    const item = document.createElement("li"), link = document.createElement("a"), image = document.createElement("img");
    const text = document.createElement("span"), title = document.createElement("b"), detail = document.createElement("small"), cost = document.createElement("strong");
    link.href = `/shop/products/${encodeURIComponent(p.id)}/`;
    image.alt = "";
    image.width = image.height = 48;
    image.addEventListener("error", () => { image.src = "/images/shop-unavailable.svg"; }, { once: true });
    image.src = p.images[0];
    title.textContent = p.title;
    detail.textContent = p.category.name;
    cost.textContent = money.format(p.discountedPrice ?? p.price) + (currency ? "" : " · currency unconfirmed");
    text.append(title, detail);
    link.append(image, text, cost);
    item.append(link);
    return item;
  };
  sentence.addEventListener("change", async () => {
    request?.abort();
    const current = (request = new AbortController());
    const count = matches.querySelector("[data-match-count]");
    matches.setAttribute("aria-busy", "true");
    try {
      const response = await fetch(`/api/commerce/products?${new URLSearchParams([...new FormData(sentence), ["limit", "4"]].filter(([, value]) => value))}`, { signal: current.signal });
      if (!response.ok) throw new Error("No matches");
      const { items, total } = await response.json();
      count.textContent = total ? `${total} matching ${total === 1 ? "product" : "products"}` : "No matching products. Try a higher price.";
      matches.querySelector("ul").replaceChildren(...items.map(row));
    } catch (error) {
      if (error.name === "AbortError") return;
      // Never leave the old matches beside a changed sentence.
      count.textContent = "Choose Find matching products to see the results.";
      matches.querySelector("ul").replaceChildren();
    }
    matches.removeAttribute("aria-busy");
  });
}

const zoom = document.querySelector("[data-product-zoom]");
const dialog = document.querySelector(".photo-dialog");
if (zoom && dialog && typeof dialog.showModal === "function") {
  zoom.addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    const main = document.querySelector(".shop-main-image");
    dialog.querySelector("img").src = main.src;
    dialog.querySelector("img").alt = main.alt;
    dialog.showModal();
  });
  dialog
    .querySelector("[data-close-zoom]")
    .addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}
