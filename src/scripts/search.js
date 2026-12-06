export function normalizeQuery(value = "") {
  return String(value).trim().replace(/\s+/g, " ").toLowerCase();
}

// Model names may already include their brand. Accept either way of typing
// the beginning of a name, but never match an arbitrary substring.
export function matchesPrefix(product, value = "") {
  const query = normalizeQuery(value);
  const name = normalizeQuery(product.name);
  const brand = normalizeQuery(product.brand);
  const model = brand && name.startsWith(`${brand} `)
    ? name.slice(brand.length + 1)
    : name;
  return [name, brand, model, `${brand} ${model}`.trim()]
    .some((candidate) => candidate.startsWith(query));
}

export function selectProducts(products, state = {}) {
  const query = normalizeQuery(state.q);
  const matches = products.filter(
    (product) =>
      matchesPrefix(product, query) &&
      (!state.brand || product.brand === state.brand) &&
      (!state.budget || product.priceAmount <= Number(state.budget)),
  );
  return matches.sort((a, b) =>
    state.sort === "price-asc"
      ? a.priceAmount - b.priceAmount
      : state.sort === "price-desc"
        ? b.priceAmount - a.priceAmount
        : state.sort === "name"
          ? a.name.localeCompare(b.name)
          : a.id - b.id,
  );
}

export function validSelection(ids, products) {
  const allowed = new Set(products.map((product) => String(product.id)));
  return [...new Set(ids.map(String))]
    .filter((id) => allowed.has(id))
    .slice(0, 3);
}

export function readState(search) {
  const params = new URLSearchParams(search);
  return Object.fromEntries(
    ["q", "brand", "budget", "sort", "page"].map((key) => [key, params.get(key) || ""]),
  );
}

export function stateURL(state, pathname) {
  const params = new URLSearchParams();
  for (const key of ["q", "brand", "budget", "sort", "page"])
    if (state[key]) params.set(key, state[key]);
  return pathname + (params.size ? `?${params}` : "");
}

export const PAGE_SIZE = 12;

export function paginateProducts(products, state = {}) {
  const matches = selectProducts(products, state);
  const totalPages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const requested = /^\d+$/.test(String(state.page)) ? Number(state.page) : 1;
  const page = Math.min(totalPages, Math.max(1, requested));
  const start = (page - 1) * PAGE_SIZE;
  return { matches, page, totalPages, start, items: matches.slice(start, start + PAGE_SIZE) };
}

export function catalogStatus(result, noun) {
  return result.matches.length
    ? `Showing ${result.start + 1}–${result.start + result.items.length} of ${result.matches.length} ${noun}`
    : `0 ${noun} found`;
}
