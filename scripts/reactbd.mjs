import snapshot from "../src/data/reactbd.json" with { type: "json" };
import { existsSync } from "node:fs";
import { CommerceError, shopQuery } from "./commerce-models.mjs";
import { errorFields, log } from "./log.mjs";

const base = "https://fakestoreapi.noksha.dev/api";
const feeds = ["products", "amazonproducts", "walmartproducts"];
const invalid = () => {
  throw Object.assign(new Error("Incomplete ReactBD catalog"), { code: "catalog_incomplete" });
};
const clean = (value) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");
const fold = (value) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}|['’]/gu, "");
const aliases = new Map([["hoody", "hoodie"], ["jins", "jean"], ["khakhi", "khaki"], ["wollen", "wool"], ["earphone", "earbud"]]);
const tokens = (value) => fold(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  .map(w => aliases.get(w) || (w.length > 4 ? w.replace(/s$/, "") : w));
// Bounded edit distance also handles a swapped pair of letters.
export function closeWord(a, b) {
  const tolerance = a.length >= 7 ? 2 : a.length >= 4 ? 1 : 0;
  if (Math.abs(a.length - b.length) > tolerance) return false;
  const rows = [Array.from({ length: b.length + 1 }, (_, i) => i)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(row[j - 1] + 1, rows[i - 1][j] + 1, rows[i - 1][j - 1] + Number(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        row[j] = Math.min(row[j], rows[i - 2][j - 2] + 1);
    }
    rows.push(row);
  }
  return rows[a.length][b.length] <= tolerance;
}
const slug = (name) =>
  fold(name)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const path = (file) => `/images/catalog/${file}`;
const cachedImages = new Map();
for (const feed of feeds)
  for (const row of snapshot[feed]) {
    const num = row._id ?? row.id;
    const file = `${feed}-${num}.${row.image.endsWith(".webp") ? "webp" : "jpg"}`;
    if (existsSync(new URL(`../public${path(file)}`, import.meta.url)))
      cachedImages.set(feed + num, { url: row.image, file });
  }
const covers = {
  fashion: "products-8.jpg",
  electronics: "walmartproducts-126.jpg",
  "home-garden": "walmartproducts-109.webp",
  "sports-outdoors": "walmartproducts-125.jpg",
  "beauty-personal-care": "walmartproducts-113.jpg",
  "mens-clothing": "products-6.jpg",
  "womens-clothing": "products-1.jpg",
  "kids-clothing": "products-14.jpg",
  accessories: "amazonproducts-1.jpg",
  skincare: "walmartproducts-131.jpg",
  "athletic-wear": "walmartproducts-128.jpg",
  audio: "walmartproducts-126.jpg",
};
function photo(feed, row, trail) {
  const cached = cachedImages.get(feed + (row._id ?? row.id));
  if (cached && row.image === cached.url)
    return {
      url: path(cached.file),
      lifestyle: cached.url.startsWith("https://images.pexels.com/"),
    };
  // Known missing or mismatched photos must not appear as product shots.
  if (!snapshot[feed].some((old) => old.image === row.image)) {
    try {
      const u = new URL(row.image);
      if (
        row.image.length <= 2000 &&
        [
          "https://images.pexels.com",
          "https://i.ibb.co",
          "https://fakestoreapi.com",
        ].includes(u.origin) &&
        !u.username &&
        !u.password
      )
        return { url: u.href };
    } catch {}
  }
  const cover = trail.find((id) => Object.hasOwn(covers, id));
  return {
    url: cover ? path(covers[cover]) : "/images/shop-unavailable.svg",
    representative: true,
    lifestyle: true,
  };
}

// Products reference free-text labels, never the IDs from /categories.
const labels = new Map(
  Object.entries({
    women: "womens-clothing",
    men: "mens-clothing",
    kids: "kids-clothing",
    jewelery: "jewelry",
    "beauty-product": "skincare",
    "home-decoration": "home-garden",
    equipments: "sports-outdoors",
  }),
);
const rules = [
  [/earbuds|galaxy buds/i, "wireless-earbuds"],
  [/headphones|beats solo|speaker/i, "audio"],
  [/iphone|smartphone/i, "smartphones"],
  [/canon eos|camera/i, "cameras"],
  [/wallet|belt|backpack, fits/i, "accessories"],
  [/^girls/i, "kids-clothing"],
  [/mascara|lipstick/i, "makeup"],
  [/tv stand/i, "furniture"],
  [/patio|picnic table/i, "outdoor-decor"],
  [/camping|backpack cooler/i, "camping-gear"],
  [/yoga pants|running shoes/i, "athletic-wear"],
  [/beauty products/i, "skincare"],
  [/\bmens?\b/i, "mens-clothing"],
  [/\bwomens?\b/i, "womens-clothing"],
];
const titleCorrections = new Map([
  ["Long sleeve Jacket", "Long Sleeve Jacket"],
  ["Compact fashion t-shirt", "Compact Fashion T-Shirt"],
  ["Black t-shirt for women", "Women’s Black T-Shirt"],
  ["Black top with jeans", "Black Top with Jeans"],
  ["Clothes with bag", "Kids’ Clothing Set with Bag"],
  ["Black full sleeve", "Black Long Sleeve Top"],
  ["Light tops", "Light Tops"],
  ["T-Shirt Men", "Men’s T-Shirt"],
  ["Grill Heavy Duty", "Heavy Duty Grill"],
  ["Yellow Hoody", "Yellow Hoodie"],
  ["Blue jins", "Blue Jeans"],
  ["Gouwn with Red velvet", "Red Velvet Gown"],
  ["Jacket with wollen hat", "Jacket with Wool Hat"],
  ["Khakhi jeans", "Khaki Jeans"],
  ["Stylish jeans in lightblue", "Light Blue Jeans"],
  ["Jean's stylish Jacket", "Denim Jacket"],
  ["Unknown horizon", "Men’s Jacket"],
  ["Formal for Men", "Men’s Formal Suit"],
  ["Skirts with full setup", "Matching Skirt Set"],
  ["Pink beauty", "Pink Dress"],
]);
const priority = [
  "products-6",
  "walmart-101",
  "amazon-1",
  "walmart-118",
  "products-8",
  "walmart-125",
  "amazon-5",
  "walmart-106",
  "products-10",
  "walmart-109",
  "amazon-3",
  "walmart-104",
];
export const sellingPrice = (p) => p.discountedPrice ?? p.price;

// What one product may hold. Sizes match the size filter's limit, so every size
// shown can be chosen. A product beyond these is left out; when more than `share`
// of the products are, the feed itself is wrong and the whole update is refused.
export const productLimits = { title: 200, description: 5000, label: 80, sizes: 20, size: 30, price: 100_000, share: 0.05 };
const control = /\p{Cc}/u;
// Text that is not a string is ignored, as before; text that is a string must fit.
const unfit = (value, max) => typeof value === "string" && (clean(value).length > max || control.test(clean(value)));
function beyondLimits(row) {
  const { title, description, label, sizes, size, price } = productLimits;
  return unfit(row.title, title) ||
    unfit(row.description ?? row.des, description) ||
    [row.category, row.brand, row.type].some((value) => unfit(value, label)) ||
    (Array.isArray(row.size) && (row.size.length > sizes || row.size.some((value) => typeof value !== "string" || unfit(value, size)))) ||
    row.price > price;
}
export function normalizeCatalog(raw) {
  const nodes = new Map(),
    byNumber = new Map(),
    brands = new Map(),
    index = new Map(),
    skipped = [];
  for (const c of raw.categories) {
    const id = slug(clean(c.name));
    if (
      !id ||
      unfit(c.name, productLimits.label) ||
      unfit(c.description, 500) ||
      !Number.isSafeInteger(c._id) ||
      byNumber.has(c._id) ||
      nodes.has(id)
    )
      invalid();
    byNumber.set(c._id, id);
    nodes.set(id, {
      id,
      name: c.name.trim(),
      description: clean(c.description),
      count: 0,
      parentId: null,
    });
  }
  for (const c of raw.categories)
    if (c.parentId != null) {
      nodes.get(byNumber.get(c._id)).parentId =
        byNumber.get(c.parentId) || invalid();
    }
  function add(id, name, parentId = null) {
    if (!nodes.has(id)) nodes.set(id, { id, name, count: 0, parentId });
  }
  add("kids-clothing", "Kids’ Clothing", "fashion");
  add("jewelry", "Jewelry", "accessories");
  for (const feed of feeds)
    for (const row of raw[feed]) {
      const num = row._id ?? row.id;
      const id = feed.replace(/^(amazon|walmart)products$/, "$1") + "-" + num;
      const original = clean(row.title);
      const title = titleCorrections.get(original) ?? original,
        label = slug(clean(row.category));
      if (
        !Number.isSafeInteger(num) ||
        num < 1 ||
        !title ||
        !label ||
        index.has(id) ||
        !Number.isFinite(row.price) ||
        row.price < 0
      )
        invalid();
      if (beyondLimits(row)) {
        skipped.push(id);
        continue;
      }
      const key =
        label === "jewelery"
          ? "jewelry"
          : (rules.find(([regex]) => regex.test(fold(title)))?.[1] ??
            labels.get(label) ??
            label);
      add(key, clean(row.category));
      const trail = [];
      for (let k = key; k; k = nodes.get(k).parentId) {
        if (trail.includes(k) || !nodes.has(k)) invalid();
        trail.push(k);
      }
      const image = photo(feed, row, trail);
      const extraPhotos = (Array.isArray(row.images) ? row.images : []).slice(0, 8)
        .filter(value => typeof value === "string")
        .map(value => photo(feed, { ...row, image: value }, trail))
        .filter(value => !value.representative)
        .map(value => value.url);
      for (const k of trail) {
        const node = nodes.get(k);
        node.count++;
        node.image ||= Object.hasOwn(covers, k) ? path(covers[k]) : image.url;
      }
      const brand = clean(row.brand);
      const brandId = slug(brand);
      if (brandId && brandId !== "unknown" && !brands.has(brandId))
        brands.set(brandId, { name: brand, id: brandId });
      const description = clean(row.description ?? row.des);
      const rating = row.rating?.rate ?? row.rating;
      const old = Number(row.oldPrice);
      const sale =
        Number.isFinite(row.discountedPrice) &&
        row.discountedPrice >= 0 &&
        row.discountedPrice < row.price;
      const before = !sale && Number.isFinite(old) && old > row.price && old <= productLimits.price;
      const sizes = Array.isArray(row.size)
        ? [...new Set(row.size.map(clean).filter(Boolean))]
        : [];
      index.set(id, {
        provider: "reactbd",
        id,
        title,
        sourceTitle: original,
        category: nodes.get(key),
        categories: trail,
        brand: brands.get(brandId) ?? null,
        images: [...new Set([image.url, ...extraPhotos])].slice(0, 8),
        lifestyle: !!image.lifestyle,
        representative: !!image.representative,
        photoKind: image.representative ? "Category photo" : image.lifestyle ? "Illustrative photo" : "Supplier photo",
        source: feed === "products" ? "ReactBD" : feed === "amazonproducts" ? "ReactBD Amazon feed" : "ReactBD Walmart feed",
        price: before ? old : row.price,
        discountedPrice: sale ? row.discountedPrice : before ? row.price : null,
        quantity:
          Number.isSafeInteger(row.stock) && row.stock >= 0 ? row.stock : null,
        rating:
          Number.isFinite(rating) && rating >= 0 && rating <= 5 ? rating : null,
        ratingCount: Number.isSafeInteger(row.rating?.count)
          ? row.rating.count
          : null,
        sizes,
        type: clean(row.type),
        isNew: row.isNew === true,
        description: /^lorem ipsum/i.test(description) ? "" : description,
      });
    }
  const supplied = feeds.reduce((sum, feed) => sum + raw[feed].length, 0);
  if (skipped.length > supplied * productLimits.share)
    throw Object.assign(new Error("Too many ReactBD products are beyond the limits"), { code: "catalog_limits" });
  const categories = [];
  function visit(parentId) {
    for (const node of nodes.values())
      if (node.parentId === parentId && node.count) {
        categories.push(node);
        visit(node.id);
      }
  }
  visit(null);
  if (!index.size || !categories.length) invalid();
  const rank = (p) => {
    const i = priority.indexOf(p.id);
    return i < 0 ? (p.representative ? 1000 : 100) : i;
  };
  const products = [...index.values()].sort((a, b) => rank(a) - rank(b));
  const searchWords = new Map(products.map(p => [p.id, tokens([p.title, p.sourceTitle, p.type, p.brand?.name, ...p.categories.map(k => nodes.get(k).name), p.description].join(" "))]));
  function listing(params) {
    const q = shopQuery(params, { slugs: true });
    const words = tokens(titleCorrections.get(q.get("keyword")) ?? q.get("keyword") ?? "");
    const searchMatches = new Set(products.filter(p => words.every(w => searchWords.get(p.id).some(t => t.includes(w) || closeWord(w, t)))).map(p => p.id));
    const matches = (p, omit = "") => {
      if (q.has("category[in]") && !p.categories.includes(q.get("category[in]"))) return false;
      if (omit !== "brand" && q.has("brand") && p.brand?.id !== q.get("brand")) return false;
      if (sellingPrice(p) < Number(q.get("price[gte]") ?? 0) || sellingPrice(p) > Number(q.get("price[lte]") ?? Infinity)) return false;
      if (omit !== "size" && q.has("size") && !p.sizes.includes(q.get("size"))) return false;
      if (omit !== "rating" && q.has("rating") && (p.rating == null || p.rating < Number(q.get("rating")))) return false;
      if (omit !== "availability" && q.get("availability") === "in-stock" && !(p.quantity > 0)) return false;
      if (omit !== "availability" && q.get("availability") === "out-of-stock" && p.quantity !== 0) return false;
      return searchMatches.has(p.id);
    };
    const filtered = products.filter(p => matches(p));
    const facet = (key, choices, test) => choices.map(choice => ({ ...choice, count: products.filter(p => matches(p, key) && test(p, choice.id)).length }));
    const facets = {
      brands: facet("brand", [...brands.values()], (p, id) => p.brand?.id === id),
      sizes: facet("size", [...new Set(products.flatMap(p => p.sizes))].map(id => ({ id, name: id })), (p, id) => p.sizes.includes(id)),
      ratings: facet("rating", [4, 3, 2, 1].map(n => ({ id: String(n), name: `${n} stars & up` })), (p, id) => p.rating != null && p.rating >= Number(id)),
      availability: facet("availability", [{ id: "in-stock", name: "In stock" }, { id: "out-of-stock", name: "Out of stock" }], (p, id) => id === "in-stock" ? p.quantity > 0 : p.quantity === 0),
    };
    const sort = q.get("sort");
    if (sort === "-createdAt" && words.length) {
      const relevance = p => words.reduce((score, word) => score + Math.max(...tokens(p.title).map(t => t.includes(word) ? 6 : closeWord(word, t) ? 3 : 0), 0), 0);
      filtered.sort((a, b) => relevance(b) - relevance(a));
    }
    if (sort === "price" || sort === "-price")
      filtered.sort(
        (a, b) =>
          (sellingPrice(a) - sellingPrice(b)) * (sort === "price" ? 1 : -1),
      );
    if (sort === "title")
      filtered.sort((a, b) => a.title.localeCompare(b.title, "en"));
    if (sort === "-ratingsAverage")
      filtered.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
    const page = Number(q.get("page")),
      limit = Number(q.get("limit")),
      start = (page - 1) * limit;
    return {
      facets,
      items: filtered.slice(start, start + limit),
      total: filtered.length,
      page,
      limit,
      pages: Math.ceil(filtered.length / limit),
    };
  }
  function get(id) {
    if (!index.has(id))
      throw new CommerceError(
        "This product is no longer in the collection.",
        404,
        "not_found",
      );
    return index.get(id);
  }
  return {
    categories,
    brands: [...brands.values()].sort((a, b) =>
      a.name.localeCompare(b.name, "en"),
    ),
    listing,
    suggestions(value) {
      const keyword = String(value || "").trim();
      if (keyword.length < 2) return { products: [], categories: [] };
      const result = listing(new URLSearchParams({ keyword, limit: "5" }));
      return {
        products: result.items.map(p => ({ id: p.id, title: p.title, image: p.images[0], price: sellingPrice(p), category: p.category.name })),
        categories: categories.filter(c => tokens(keyword).every(w => tokens(c.name).some(t => t.includes(w) || closeWord(w, t)))).slice(0, 3).map(c => ({ id: c.id, name: c.name })),
      };
    },
    get,
    index,
    // Supplier products left out for being beyond productLimits.
    skipped,
  };
}
// A page holds at most 50 products, about 20 KB today; a page near this size is not a catalog.
const pageBytes = 1024 * 1024;
const tooLarge = () => {
  throw Object.assign(new Error("ReactBD page is too large"), { code: "catalog_too_large" });
};
async function readPage(response) {
  if (Number(response.headers.get("content-length")) > pageBytes) {
    await response.body?.cancel().catch(() => {});
    tooLarge();
  }
  if (!response.body) invalid();
  const chunks = [];
  let size = 0;
  // Leaving the loop early cancels the download.
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > pageBytes) tooLarge();
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    invalid();
  }
}
export async function loadFeeds(fetchImpl = fetch) {
  const signal = AbortSignal.timeout(10000);
  async function load(feed) {
    const rows = [];
    let total, pages;
    for (let page = 1; page <= 20; page++) {
      const response = await fetchImpl(
        `${base}/${feed}?perPage=50&page=${page}`,
        { signal, redirect: "error" },
      );
      if (!response.ok) invalid();
      const data = await readPage(response);
      const count =
        feed === "categories" ? data.totalCategories : data.totalProducts;
      total ??= count;
      pages ??= data.totalPages;
      if (
        !Number.isSafeInteger(total) ||
        total < 1 ||
        total > 1000 ||
        count !== total ||
        !Number.isSafeInteger(pages) ||
        pages > 20 ||
        pages !== data.totalPages ||
        data.currentPage !== page ||
        !Array.isArray(data.data)
      )
        invalid();
      rows.push(...data.data);
      if (page === pages && rows.length === total) return [feed, rows];
      if (page >= pages) invalid();
    }
    invalid();
  }
  return Object.fromEntries(await Promise.all(["categories", ...feeds].map(load)));
}
export const loadCatalog = async (fetchImpl) => normalizeCatalog(await loadFeeds(fetchImpl));

// Serve the last complete catalog during refreshes, including on cold starts.
// `cache` shares one refresh between servers, so they all show the same prices.
// `background` keeps a serverless function alive until a refresh has finished.
export function createCatalog({
  load = loadCatalog, loadFeeds: feedsFrom = loadFeeds, cache, background = () => {}, now = Date.now,
} = {}) {
  let current = normalizeCatalog(snapshot),
    version = 0,
    loaded = 0,
    next = 0,
    pending;
  async function adopt() {
    const found = await cache.newerThan(version);
    if (!found) return;
    current = normalizeCatalog(found.data);
    version = found.refreshed;
  }
  // Logged where the supplier's data arrives, not each time a server adopts a shared copy.
  const leftOut = ({ skipped = [] }) => {
    if (skipped.length) log("warn", "Supplier products were left out.", { count: skipped.length, products: skipped.slice(0, 20) });
  };
  async function refreshShared() {
    await adopt();
    // Another server has refreshed recently, or is contacting the supplier now.
    if (!await cache.claim(300000, 60000)) return;
    const raw = await feedsFrom();
    const value = normalizeCatalog(raw); // Reject bad data before sharing it.
    leftOut(value);
    version = await cache.save(raw);
    current = value;
  }
  function refresh() {
    return (pending ??= (cache ? refreshShared() : load().then((value) => { leftOut(value); current = value; loaded = now(); }))
      .then(() => {
        next = now() + (cache ? 60000 : 300000);
      })
      .catch((error) => {
        log("warn", "Using last complete ReactBD catalog.", { error: errorFields(error) });
        next = now() + 60000;
      })
      .finally(() => {
        pending = null;
      }));
  }
  return {
    read() {
      if (now() >= next) background(refresh());
      return current;
    },
    refresh,
    // For the health check. Zero means the bundled snapshot is still in use.
    status() {
      const updatedAt = (cache ? version : loaded) || null;
      return { updatedAt, age: updatedAt && now() - updatedAt, products: current.index.size };
    },
    // Start from the shared catalog when there is one, without delaying startup for long.
    async warm(limit = 1500) {
      if (!cache) return;
      let timer;
      await Promise.race([adopt().catch(() => {}), new Promise((resolve) => { timer = setTimeout(resolve, limit); })]);
      clearTimeout(timer);
    },
  };
}
