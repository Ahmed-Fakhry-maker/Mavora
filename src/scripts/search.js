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
    ["q", "brand", "budget", "sort"].map((key) => [key, params.get(key) || ""]),
  );
}

export function stateURL(state, pathname) {
  const params = new URLSearchParams();
  for (const key of ["q", "brand", "budget", "sort"])
    if (state[key]) params.set(key, state[key]);
  return pathname + (params.size ? `?${params}` : "");
}
