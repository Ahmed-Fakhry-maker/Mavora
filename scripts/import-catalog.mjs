import { readFile, writeFile } from "node:fs/promises";
// Import only the fields this guide uses. Reviews, stock and discounts are deliberately excluded.
const raw = JSON.parse(
  (await readFile("src/data/products-api.json", "utf8")).replace(/^\uFEFF/, ""),
);
const existing = JSON.parse(await readFile("src/data/products.json", "utf8"));
const names = {
  78: "MacBook Pro 14",
  79: "Zenbook Pro Duo",
  80: "MateBook X Pro",
  81: "Yoga 920",
  82: "XPS 13 9300",
};
const products = [];
for (const product of raw.products) {
  const images = [];
  for (const [index, source] of product.images.entries()) {
    const src = `/images/laptops/${product.id}-${index + 1}.webp`;
    const data = await readFile(`public${src}`);
    const type = data.toString("ascii", 12, 16);
    let width, height;
    if (type === "VP8X") {
      width = data.readUIntLE(24, 3) + 1;
      height = data.readUIntLE(27, 3) + 1;
    } else if (type === "VP8 ") {
      width = data.readUInt16LE(26) & 0x3fff;
      height = data.readUInt16LE(28) & 0x3fff;
    } else if (type === "VP8L") {
      const bits = data.readUInt32LE(21);
      width = (bits & 0x3fff) + 1;
      height = ((bits >>> 14) & 0x3fff) + 1;
    } else throw new Error(`Unsupported image: ${src}`);
    images.push({
      src,
      width,
      height,
      alt: `${product.title}, view ${index + 1}`,
      source,
    });
  }
  const name = names[product.id] || product.title;
  products.push({
    id: product.id,
    slug: `${product.brand} ${name}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/-$/, ""),
    brand: product.brand,
    category: "laptops",
    name,
    sourceName: product.title,
    description: existing.find(item => item.id === product.id)?.description || product.description,
    priceAmount: product.price,
    currency: null,
    status: "demo",
    source: `https://dummyjson.com/products/${product.id}`,
    retrievedAt: "2026-12-06",
    verifiedAt: null,
    specs: Object.fromEntries(
      [
        "Processor",
        "Graphics",
        "Memory",
        "Storage",
        "Display",
        "Weight",
        "Operating system",
      ].map((key) => [key, null]),
    ),
    images,
  });
}
await writeFile(
  "src/data/products.json",
  JSON.stringify([...products, ...existing.filter(item => !products.some(product => product.id === item.id))], null, 2) + "\n",
);
console.log(`Imported ${products.length} demonstration products.`);
