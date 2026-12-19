// Route identities deliberately never enter the numeric sample-product model.
export class CommerceError extends Error {
  constructor(message, status = 400, code = "invalid_request") {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export function id(value) {
  if (typeof value !== "string" || !/^[a-f\d]{24}$/i.test(value))
    throw new CommerceError("Invalid Route identifier.");
  return value;
}
export function text(value, name, max = 200, min = 1) {
  if (
    typeof value !== "string" ||
    value.length < min ||
    value.length > max ||
    value.includes("\0")
  )
    throw new CommerceError(`Check ${name}.`);
  return value;
}
// Different products and sizes one cart may hold, so its storage stays bounded.
export const cartLineLimit = 50;
export const cartFull = () =>
  new CommerceError(`Your cart can hold up to ${cartLineLimit} different items. Remove one to add another.`);
export function integer(value, name, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new CommerceError(`Check ${name}.`);
  return n;
}
const bad = () => {
  throw new CommerceError(
    "The shop received an unsupported provider response. Please try again later.",
    502,
    "invalid_response",
  );
};
const object = (v) =>
  v && typeof v === "object" && !Array.isArray(v) ? v : bad();
const number = (v) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : bad();
const providerId = (v) =>
  typeof v === "string" && /^[a-f\d]{24}$/i.test(v) ? v : bad();
const providerText = (v) => (typeof v === "string" ? v : bad());
export function imageURL(value) {
  try {
    const u = new URL(value);
    if (
      u.origin === "https://ecommerce.routemisr.com" &&
      !u.username &&
      !u.password
    )
      return u.href;
  } catch {}
  return "/images/shop-unavailable.svg";
}
export function taxonomy(value) {
  const v = object(value);
  return { id: providerId(v._id || v.id), name: providerText(v.name), image: imageURL(v.image) };
}
export function product(value) {
  const v = object(value);
  const images = [
    ...new Set(
      [v.imageCover, ...(Array.isArray(v.images) ? v.images : [])]
        .filter(Boolean)
        .map(imageURL),
    ),
  ];
  return {
    provider: "route",
    id: providerId(v._id || v.id),
    title: providerText(v.title),
    description: providerText(v.description ?? ""),
    images: images.length ? images : [imageURL(null)],
    price: number(v.price),
    discountedPrice:
      v.priceAfterDiscount == null ? null : number(v.priceAfterDiscount),
    quantity: v.quantity == null ? null : number(v.quantity),
    rating: v.ratingsAverage == null ? null : number(v.ratingsAverage),
    ratingCount: v.ratingsQuantity == null ? null : number(v.ratingsQuantity),
    category: v.category ? taxonomy(v.category) : null,
    brand: v.brand ? taxonomy(v.brand) : null,
  };
}
export function collection(value, normalize = (v) => v) {
  const v = object(value);
  if (!Array.isArray(v.data)) return bad();
  const m = object(v.metadata);
  const page = number(m.currentPage),
    pages = number(m.numberOfPages),
    limit = number(m.limit),
    total = number(v.results);
  if (
    ![page, pages, limit, total].every(Number.isInteger) ||
    page < 1 ||
    limit < 1
  )
    return bad();
  return { items: v.data.map(normalize), page, pages, limit, total };
}
export function address(value) {
  const v = object(value);
  return {
    id: providerId(v._id || v.id),
    name: providerText(v.name),
    details: providerText(v.details),
    city: providerText(v.city),
    phone: providerText(v.phone),
  };
}
export function user(value) {
  const v = object(value);
  return {
    id: providerId(v._id || v.id),
    name: providerText(v.name ?? ""),
    email: providerText(v.email ?? ""),
    phone: providerText(v.phone ?? ""),
  };
}
export function review(value) {
  const v = object(value);
  const rating = number(v.rating);
  const createdAt = typeof v.createdAt === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v.createdAt)
    ? new Date(v.createdAt) : null;
  if (rating < 1 || rating > 5) return bad();
  return {
    id: providerId(v._id || v.id),
    rating,
    review: providerText(v.review),
    productId: providerId(
      typeof v.product === "string" ? v.product : v.product?._id,
    ),
    userId: providerId(typeof v.user === "string" ? v.user : v.user?._id),
    name: typeof v.user?.name === "string" ? v.user.name : "Shop customer",
    createdAt: createdAt && Number.isFinite(createdAt.getTime()) ? createdAt.toISOString() : null,
  };
}
export function cart(value) {
  const v = object(value.data);
  if (!Array.isArray(v.products)) return bad();
  return {
    id: providerId(v._id || v.id),
    total: number(v.totalCartPrice),
    discountedTotal:
      v.totalPriceAfterDiscount == null
        ? null
        : number(v.totalPriceAfterDiscount),
    items: v.products.map((line) => {
      const p = object(line.product);
      return {
        productId: providerId(p._id || p.id),
        title: providerText(p.title),
        image: imageURL(p.imageCover),
        count: number(line.count),
        price: number(line.price),
      };
    }),
  };
}
const providerDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
};
export function order(value, fallbackItems = []) {
  const v = object(value);
  if (!Array.isArray(v.cartItems)) return bad();
  return {
    id: providerId(v._id),
    number: Number.isSafeInteger(v.id) && v.id > 0 ? v.id : null,
    userId: providerId(typeof v.user === "string" ? v.user : v.user?._id),
    total: number(v.totalOrderPrice),
    paid: v.isPaid === true,
    delivered: v.isDelivered === true,
    method: providerText(v.paymentMethodType),
    createdAt: providerDate(v.createdAt),
    paidAt: providerDate(v.paidAt),
    deliveredAt: providerDate(v.deliveredAt),
    shippingPrice: v.shippingPrice == null ? null : number(v.shippingPrice),
    taxPrice: v.taxPrice == null ? null : number(v.taxPrice),
    shippingAddress: v.shippingAddress == null ? null : {
      details: providerText(v.shippingAddress.details ?? ""),
      city: providerText(v.shippingAddress.city ?? ""),
      phone: providerText(v.shippingAddress.phone ?? ""),
      postalCode: providerText(v.shippingAddress.postalCode ?? ""),
    },
    items: v.cartItems.map((line) => {
      const p = line.product;
      const productId = p == null ? null : providerId(typeof p === "string" ? p : p._id || p.id);
      const fallback = fallbackItems.find(item => item.productId === productId);
      const count = number(line.count);
      if (!Number.isInteger(count) || count < 1) return bad();
      return {
        productId,
        title: p?.title == null ? fallback?.title || "Product details unavailable" : providerText(p.title),
        image: imageURL(p?.imageCover || fallback?.image),
        count,
        price: number(line.price),
      };
    }),
  };
}
export function listData(value, normalize) {
  if (!Array.isArray(value?.data)) return bad();
  return value.data.map(normalize);
}
export function shopQuery(params, { slugs = false } = {}) {
  const q = new URLSearchParams();
  const allowed = new Set([
    "keyword",
    "brand",
    "category",
    "min",
    "max",
    "sort",
    "page",
    "limit",
    ...(slugs ? ["size", "rating", "availability"] : []),
  ]);
  for (const [key] of params)
    if (!allowed.has(key) || params.getAll(key).length !== 1)
      throw new CommerceError("Unsupported shop filter.");
  if (slugs) {
    if (params.get("size")) q.set("size", text(params.get("size"), "size", 30));
    if (params.get("rating")) {
      if (!["1", "2", "3", "4", "5"].includes(params.get("rating")))
        throw new CommerceError("Choose a rating between 1 and 5.");
      q.set("rating", params.get("rating"));
    }
    if (params.get("availability")) {
      if (!["in-stock", "out-of-stock"].includes(params.get("availability")))
        throw new CommerceError("Choose an availability filter.");
      q.set("availability", params.get("availability"));
    }
  }
  const keyword = params.get("keyword")?.trim();
  if (keyword) q.set("keyword", text(keyword, "search", 100));
  for (const key of ["brand", "category"])
    if (params.get(key)) {
      const value = params.get(key);
      if (slugs && !/^[a-z0-9][a-z0-9-]{0,99}$/.test(value))
        throw new CommerceError("Invalid shop filter.");
      q.set(key === "category" ? "category[in]" : key, slugs ? value : id(value));
    }
  for (const [key, api] of [
    ["min", "price[gte]"],
    ["max", "price[lte]"],
  ]) {
    const value = params.get(key);
    if (value) {
      if (!/^\d+(\.\d{1,2})?$/.test(value) || Number(value) > 1e8)
        throw new CommerceError("Check the price range.");
      q.set(api, value);
    }
  }
  if (
    q.has("price[gte]") &&
    q.has("price[lte]") &&
    Number(q.get("price[gte]")) > Number(q.get("price[lte]"))
  )
    throw new CommerceError("Minimum price must not exceed maximum price.");
  const sort = params.get("sort") || "-createdAt";
  if (
    !["-createdAt", "price", "-price", "title", "-ratingsAverage"].includes(
      sort,
    )
  )
    throw new CommerceError("Unsupported sort order.");
  q.set("sort", sort);
  q.set("page", String(integer(params.get("page") || 1, "page", 1, 10000)));
  q.set(
    "limit",
    String(integer(params.get("limit") || 12, "page size", 1, 50)),
  );
  return q;
}
