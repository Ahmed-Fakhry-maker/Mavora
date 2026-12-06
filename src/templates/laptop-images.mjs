import products from "../data/products.json" with { type: "json" };
import { escapeHTML as e } from "./components.mjs";

const laptops = products.filter((product) => product.category === "laptops");
const normalize = (value = "") => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function laptopImage(device) {
  const brand = normalize(device.brand);
  const identity = ` ${normalize(`${device.name || ""} ${device.version || ""}`)} `;
  const candidates = laptops.filter((product) => normalize(product.brand) === brand);
  const match = candidates.find((product) => identity.includes(` ${normalize(product.name)} `));
  const reference = match || candidates[0] || laptops.find((product) => product.id === 82);
  return { ...reference.images[0], referenceName: `${reference.brand} ${reference.name}`, matched: Boolean(match) };
}

export function laptopCardImage(device) {
  const image = laptopImage(device);
  // Photos describe model families, never an API configuration's verified appearance.
  return `<span class="laptop-tab-image${image.width === image.height ? " laptop-tab-image-square" : ""}"><img src="${e(image.src)}" alt="${e(`${image.referenceName}${image.matched ? ", model reference" : ", illustrative reference; exact model photo unavailable"}`)}" width="${image.width}" height="${image.height}" loading="lazy" decoding="async"><span class="laptop-image-label">${image.matched ? "Model reference" : "Illustrative image"}</span></span>`;
}
