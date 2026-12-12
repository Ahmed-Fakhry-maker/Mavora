import snapshot from "../src/data/reactbd.json" with { type: "json" };
import { existsSync } from "node:fs";
import { CommerceError, shopQuery } from "./commerce-models.mjs";

const base = "https://fakestoreapi.noksha.dev/api";
const feeds = ["products", "amazonproducts", "walmartproducts"];
const invalid = () => {
  throw new Error("Incomplete ReactBD catalog");
};
const clean = (value) => (typeof value === "string" ? value.trim() : "");
const fold = (value) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}|['’]/gu, "");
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
export function normalizeCatalog(raw) {
  const nodes = new Map(),
    byNumber = new Map(),
    brands = new Map(),
    index = new Map();
  for (const c of raw.categories) {
    const id = slug(clean(c.name));
    if (
      !id ||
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
      const before = !sale && Number.isFinite(old) && old > row.price;
      const sizes = Array.isArray(row.size)
        ? [...new Set(row.size.map(clean).filter(Boolean))]
        : [];
      index.set(id, {
        provider: "reactbd",
        id,
        title,
        category: nodes.get(key),
        categories: trail,
        brand: brands.get(brandId) ?? null,
        images: [image.url],
        lifestyle: !!image.lifestyle,
        representative: !!image.representative,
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
  function listing(params) {
    const q = shopQuery(params, { slugs: true });
    const words = fold(
      titleCorrections.get(q.get("keyword")) ?? q.get("keyword") ?? "",
    )
      .split(/\s+/)
      .map((w) => (w.length > 4 ? w.replace(/s$/, "") : w));
    const filtered = products.filter((p) => {
      if (
        q.has("category[in]") &&
        !p.categories.includes(q.get("category[in]"))
      )
        return false;
      if (q.has("brand") && p.brand?.id !== q.get("brand")) return false;
      if (
        sellingPrice(p) < Number(q.get("price[gte]") ?? 0) ||
        sellingPrice(p) > Number(q.get("price[lte]") ?? Infinity)
      )
        return false;
      const haystack = fold(
        [
          p.title,
          p.type,
          p.brand?.name,
          ...p.categories.map((k) => nodes.get(k).name),
          p.description,
        ].join(" "),
      );
      return words.every((w) => haystack.includes(w));
    });
    const sort = q.get("sort");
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
    get,
    index,
  };
}
export async function loadCatalog(fetchImpl = fetch) {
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
      const data = await response.json();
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
  return normalizeCatalog(
    Object.fromEntries(await Promise.all(["categories", ...feeds].map(load))),
  );
}

// Serve the last complete catalog during refreshes, including on cold starts.
export function createCatalog({ load = loadCatalog, now = Date.now } = {}) {
  let current = normalizeCatalog(snapshot),
    next = 0,
    pending;
  function refresh() {
    return (pending ??= load()
      .then((value) => {
        current = value;
        next = now() + 300000;
      })
      .catch((error) => {
        console.warn("Using last complete ReactBD catalog.", error.message);
        next = now() + 60000;
      })
      .finally(() => {
        pending = null;
      }));
  }
  return {
    read() {
      if (now() >= next) void refresh();
      return current;
    },
    refresh,
  };
}
