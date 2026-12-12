import { createHash } from "node:crypto";
import { CommerceError } from "./commerce-models.mjs";
import { ownerHash } from "./order-repository.mjs";

const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const text = (value, label, max = 200) => {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    throw new CommerceError(`Enter a valid ${label}.`);
  return value.trim();
};
const amount = (value) => {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new CommerceError("Invalid commercial amount.", 502);
  return value;
};

// Trusted adapters return minor units. This service deliberately cannot accept ReactBD prices.
export function createCheckoutService({
  repository,
  catalog,
  shipping,
  now = Date.now,
}) {
  if (catalog?.commercial !== true || typeof shipping !== "function")
    throw new Error(
      "Checkout requires a commercial catalog and shipping/tax quote adapter.",
    );
  const quotes = new Map();
  return {
    async quote({ ownerToken, lines, delivery }) {
      const owner = ownerHash(text(ownerToken, "order access credential", 500));
      if (!Array.isArray(lines) || !lines.length || lines.length > 100)
        throw new CommerceError("Review your cart.");
      const contact = Object.fromEntries(
        ["name", "email", "phone", "address", "city", "country"].map((key) => [
          key,
          text(delivery?.[key], key, key === "address" ? 500 : 200),
        ]),
      );
      contact.postalCode =
        typeof delivery.postalCode === "string"
          ? delivery.postalCode.trim().slice(0, 30)
          : "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email))
        throw new CommerceError("Enter a valid email.");
      const grouped = new Map();
      for (const line of lines) {
        const sku = text(line.sku, "SKU");
        if (
          !Number.isInteger(line.quantity) ||
          line.quantity < 1 ||
          line.quantity > 99
        )
          throw new CommerceError("Invalid quantity.");
        const quantity = (grouped.get(sku) || 0) + line.quantity;
        if (quantity > 99) throw new CommerceError("Invalid quantity.");
        grouped.set(sku, quantity);
      }
      let currency;
      const items = [];
      for (const [sku, quantity] of [...grouped].sort(([a], [b]) =>
        a.localeCompare(b),
      )) {
        const product = await catalog.get(sku);
        if (
          !product ||
          product.sku !== sku ||
          product.sellable !== true ||
          repository.available(sku) < quantity
        )
          throw new CommerceError(
            "An item is unavailable.",
            409,
            "stock_limit",
          );
        if (!/^[A-Z]{3}$/.test(product.currency))
          throw new CommerceError("Invalid selling currency.", 502);
        new Intl.NumberFormat("en", {
          style: "currency",
          currency: product.currency,
        });
        if (currency && currency !== product.currency)
          throw new CommerceError("Mixed currencies are unsupported.", 502);
        currency = product.currency;
        items.push({
          sku,
          quantity,
          title: text(product.title, "product title"),
          size: product.size || "",
          unitAmount: amount(product.unitAmount),
        });
      }
      const subtotal = amount(
        items.reduce(
          (total, line) => total + line.unitAmount * line.quantity,
          0,
        ),
      );
      const rates = await shipping({
        contact: structuredClone(contact),
        items: structuredClone(items),
        currency,
        subtotal,
      });
      const shippingAmount = amount(rates.shippingAmount),
        tax = amount(rates.taxAmount);
      const quote = {
        currency,
        items,
        totals: {
          subtotal,
          shipping: shippingAmount,
          tax,
          total: amount(subtotal + shippingAmount + tax),
        },
        expires: now() + 10 * 60 * 1000,
      };
      const id = hash({ owner, quote, contact });
      for (const [key, entry] of quotes)
        if (entry.quote.expires <= now()) quotes.delete(key);
      if (quotes.size >= 2000)
        throw new CommerceError("Checkout is busy. Try again shortly.", 503);
      quotes.set(id, { owner, quote, contact });
      return { id, ...structuredClone(quote) };
    },
    place({ ownerToken, quoteId, attempt }) {
      const owner = ownerHash(text(ownerToken, "order access credential", 500));
      attempt = text(attempt, "checkout key", 100);
      const previous = repository.findAttempt(owner, attempt, quoteId);
      if (previous) return previous;
      const entry = quotes.get(quoteId);
      if (!entry || entry.owner !== owner)
        throw new CommerceError("Review checkout again.", 409, "quote_expired");
      return repository.place({
        owner,
        attempt,
        fingerprint: quoteId,
        quote: entry.quote,
        contact: entry.contact,
      });
    },
  };
}
