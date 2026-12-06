export const PRODUCTS_API_URL =
  "https://dummyjson.com/products/category/laptops?limit=12";
export const PHONES_API_URL =
  "https://dummyjson.com/products/category/smartphones?limit=0";
export function normalizeUpdates(data) {
  if (!data || !Array.isArray(data.products) || !data.products.length)
    throw new Error("Invalid product response");
  return data.products.map((product) => {
    if (
      !Number.isInteger(product?.id) ||
      typeof product.title !== "string" ||
      !product.title.trim() ||
      !Number.isFinite(product.price) ||
      product.price < 0
    )
      throw new Error("Invalid product record");
    return { id: product.id, priceAmount: product.price };
  });
}
export async function fetchUpdates(fetcher = fetch, timeout = 12000, url = PRODUCTS_API_URL) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetcher(url, {
      signal: controller.signal,
    });
    if (!response.ok)
      throw new Error(`Product request failed: ${response.status}`);
    return normalizeUpdates(await response.json());
  } finally {
    clearTimeout(timer);
  }
}
