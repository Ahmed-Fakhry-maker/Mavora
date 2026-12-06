import { existsSync } from "node:fs";

export function validateProducts(products) {
  if (!Array.isArray(products) || !products.length)
    throw new Error("The catalog must contain products.");
  const ids = new Set();
  const slugs = new Set();
  for (const product of products) {
    if (!Number.isInteger(product.id) || ids.has(product.id))
      throw new Error("Invalid or duplicate product ID.");
    if (!["laptops", "mobile-phones"].includes(product.category))
      throw new Error("Invalid product category.");
    if (
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(product.slug) ||
      slugs.has(product.slug)
    )
      throw new Error("Invalid or duplicate product slug.");
    if (
      !product.name?.trim() ||
      !product.brand?.trim() ||
      !product.description?.trim()
    )
      throw new Error("Missing product content.");
    if (!Number.isFinite(product.priceAmount) || product.priceAmount < 0)
      throw new Error("Invalid price.");
    if (!["demo", "published"].includes(product.status))
      throw new Error("Invalid publication status.");
    if (
      product.status === "published" &&
      (!/^[A-Z]{3}$/.test(product.currency || "") ||
        !product.verifiedAt ||
        Object.values(product.specs).some((value) => !value))
    )
      throw new Error(
        "Published products require currency, verified specifications and a verification date.",
      );
    if (
      !product.images.length ||
      product.images.some(
        (image) =>
          !image.alt ||
          !image.width ||
          !image.height ||
          !existsSync(`public${image.src}`),
      )
    )
      throw new Error("Missing local image or image metadata.");
    ids.add(product.id);
    slugs.add(product.slug);
  }
  return products;
}
