import { readFile, writeFile, mkdir } from "node:fs/promises";
import { chromium } from "@playwright/test";

// Reviewed model references. Prices are explicitly illustrative, never retailer offers.
const additions = [
  {
    id: 1001, brand: "Apple", name: "MacBook Air M1",
    description: "A fanless 13.3-inch MacBook with Apple's M1 chip, a Retina display and Touch ID. Its lightweight aluminum design keeps everyday writing, browsing and creative work portable.",
    priceAmount: 999.99,
    source: "https://www.apple.com/newsroom/2020/11/introducing-the-next-generation-of-mac/",
    imageSources: ["https://www.apple.com/newsroom/images/product/mac/standard/Apple_new-macbookair-gold-retina-display-screen_11102020_big.jpg.large.jpg"],
  },
  {
    id: 1002, brand: "Apple", name: "MacBook Air M2",
    description: "The redesigned MacBook Air pairs an M2 chip with a 13.6-inch Liquid Retina display. A 1080p camera and MagSafe charging distinguish it from the earlier M1 model.",
    priceAmount: 1199.99,
    source: "https://www.apple.com/newsroom/2022/06/apple-unveils-all-new-macbook-air-supercharged-by-the-new-m2-chip/",
    imageSources: ["https://www.apple.com/newsroom/images/product/mac/standard/Apple-WWDC22-MacBook-Air-hero-220606_big.jpg.large.jpg"],
  },
  {
    id: 1003, brand: "Asus", name: "Zenbook 14 OLED UX3402",
    description: "A 14-inch notebook built around a 2.8K OLED display and 12th-generation Intel Core processors. Its 16:10 screen gives documents and browser windows more vertical space.",
    priceAmount: 1299.99,
    source: "https://www.notebookcheck.net/Asus-Zenbook-14-UX3402ZA-i5-1240P.646598.0.html",
    imageSources: [1, 2, 3].map(i => `https://www.notebookcheck.net/uploads/tx_nbc2/AsusZenbook14UX3402__${i}__01.jpg`),
  },
  {
    id: 1004, brand: "Dell", name: "XPS 13 9310",
    description: "A compact 13.4-inch XPS with a 16:10 display and 11th-generation Intel Core processors. Thunderbolt 4 connections support compatible docks, displays and external storage.",
    priceAmount: 1599.99,
    source: "https://www.notebookcheck.net/Dell-XPS-13-9310-Core-i7-Laptop-Review-The-11th-Gen-Tiger-Lake-Difference.499291.0.html",
    imageSources: ["https://www.notebookcheck.net/fileadmin/Notebooks/Dell/XPS_13_9310_Core_i7_FHD/9310.png"],
  },
  {
    id: 1005, brand: "Dell", name: "XPS 15 9500",
    description: "The larger XPS offers a 15.6-inch, 16:10 display, a spacious touchpad and an SD card reader. Its aluminum chassis houses 10th-generation Intel Core hardware.",
    priceAmount: 1699.99,
    source: "https://www.notebookcheck.net/Dell-XPS-15-9500-Core-i5-Review-Now-Even-More-Like-a-MacBook-Pro.466868.0.html",
    imageSources: ["https://www.notebookcheck.net/fileadmin/Notebooks/Dell/XPS_15_9500_Core_i5/downloadxps15.png"],
  },
  {
    id: 1006, brand: "Lenovo", name: "ThinkPad X1 Carbon Gen 9",
    description: "A 14-inch business laptop with a 16:10 display, the ThinkPad TrackPoint and 11th-generation Intel Core processors. USB-A, HDMI and Thunderbolt 4 provide a practical mix of connections.",
    priceAmount: 1849.99,
    source: "https://www.notebookcheck.net/Lenovo-ThinkPad-X1-Carbon-Gen-9-Laptop-Review-Big-16-10-upgrade-with-Intel-Tiger-Lake.537905.0.html",
    imageSources: ["https://www.notebookcheck.net/fileadmin/Notebooks/Lenovo/ThinkPad_X1_Carbon_G9-20XWCTO1WW/teaser.jpg"],
  },
  {
    id: 1007, brand: "Huawei", name: "MateBook 14 2020",
    description: "A 14-inch aluminum notebook with a 2K, 3:2 display for documents and web pages. The 2020 MateBook 14 family offers Intel Core and AMD Ryzen configurations with USB-C charging.",
    priceAmount: 1549.99,
    source: "https://www.notebookcheck.net/Huawei-MateBook-14-2020-laptop-review-3-2-clamshell-convinces-both-with-Intel-and-AMD-CPUs.508467.0.html",
    imageSources: ["https://www.notebookcheck.net/fileadmin/Notebooks/Huawei/MateBook_14_2020_Intel/teaser1.jpg"],
  },
];
const laptopDescriptions = {
  78: "A 14-inch MacBook Pro with Apple's M1 Pro chip and a Liquid Retina XDR display. HDMI, an SDXC card slot and MagSafe charging make it useful for desk and creative setups.",
  79: "A dual-screen Windows laptop with a second touchscreen above the keyboard. The ScreenPad Plus gives creative apps, timelines and reference windows their own workspace alongside the main display.",
  80: "A slim aluminum notebook with a high-resolution touchscreen and a tall 3:2 screen. The MateBook X Pro's display shape leaves extra room for documents, spreadsheets and web pages.",
  81: "A convertible laptop with a 13.9-inch touchscreen and Lenovo's distinctive watchband hinge. Fold the screen back for tablet use or stand it up for presentations and video calls.",
  82: "A compact 13.4-inch notebook with a 16:10 InfinityEdge display and narrow bezels. Its aluminum body and carbon-fiber keyboard deck give the XPS 13 a distinctive everyday design.",
};
const phoneDescriptions = {
  122: "An earlier iPhone with a 4.7-inch Retina HD display, aluminum body and Touch ID Home button. Its A8 chip and 8-megapixel rear camera mark Apple's 2014 generation.",
  123: "A 6.1-inch iPhone with an A15 Bionic chip and a ProMotion OLED display. Three rear cameras offer wide, ultra-wide and telephoto views, with macro photography support.",
  124: "The iPhone that introduced Face ID and an edge-to-edge 5.8-inch OLED display. Its glass-backed design includes wireless charging and dual 12-megapixel rear cameras.",
  125: "This earlier OPPO A57 design has rounded edges, a slim body and a single rear camera in the upper corner. OPPO reused the A57 name for later models, so check the release year and region when comparing specifications.",
  126: "A 5G Android phone with a MediaTek Dimensity 800U processor and a Super AMOLED screen. Its 48-megapixel main camera and 50W charging distinguish the F19 Pro+.",
  127: "A 6.4-inch AMOLED phone with a Snapdragon 660 processor and an in-display fingerprint reader. A 25-megapixel front camera sits in the small waterdrop notch.",
  128: "A 6.6-inch Full HD Android phone with a Unisoc T616 processor. The C35 combines a 50-megapixel main camera, a 5,000mAh battery and a flat-edged body.",
  129: "A 6.53-inch AMOLED smartphone with a motorized pop-up selfie camera. The notch-free display is paired with a Snapdragon 710 processor and a 48-megapixel main camera.",
  130: "A 6.4-inch Super AMOLED phone with a Snapdragon 712 chip and an in-display fingerprint sensor. Its four-camera rear array is led by a 64-megapixel main camera.",
  131: "A 5.1-inch Galaxy with a Super AMOLED display, a physical Home button and a 12-megapixel rear camera. It includes wireless charging and microSD storage expansion.",
  132: "A Galaxy phone with a curved 5.8-inch Infinity Display and a rear fingerprint reader. USB-C, wireless charging and a 3.5mm headphone socket are part of its design.",
  133: "A 6.1-inch Galaxy with a Dynamic AMOLED display and an ultrasonic in-display fingerprint reader. Wide, ultra-wide and telephoto rear cameras offer three different perspectives.",
};

const products = JSON.parse(await readFile("src/data/products.json", "utf8"))
  .filter(p => Object.hasOwn(laptopDescriptions, p.id))
  .map(p => ({ ...p, category: "laptops", description: laptopDescriptions[p.id] }));
const response = await fetch("https://dummyjson.com/products/category/smartphones?limit=0");
if (!response.ok) throw new Error(`Phone import failed: ${response.status}`);
const raw = await response.json();
await writeFile("src/data/phones-api.json", JSON.stringify(raw, null, 2) + "\n");
const phones = raw.products.filter(p => Object.hasOwn(phoneDescriptions, p.id)).map(p => ({
  id: p.id, brand: p.brand, name: p.title.replace(new RegExp(`^${p.brand} `, "i"), ""),
  description: phoneDescriptions[p.id], priceAmount: p.price,
  source: `https://dummyjson.com/products/${p.id}`, imageSources: p.images,
  category: "mobile-phones",
  coverIndex: p.id === 123 ? 2 : 0,
}));
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage();
try {
  for (const item of [...additions, ...phones]) {
    const category = item.category || "laptops";
    const images = [];
    await mkdir(`public/images/${category}`, { recursive: true });
    for (const [index, source] of item.imageSources.entries()) {
      const response = await fetch(source);
      if (!response.ok) throw new Error(`Image ${source}: ${response.status}`);
      const input = Buffer.from(await response.arrayBuffer()).toString("base64");
      const converted = await page.evaluate(async ({ input, type }) => {
        const image = new Image();
        image.src = `data:${type};base64,${input}`;
        await image.decode();
        const scale = Math.min(1, 1000 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(image.naturalWidth * scale);
        canvas.height = Math.round(image.naturalHeight * scale);
        canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
        return { data: canvas.toDataURL("image/webp", 0.85).split(",")[1], width: canvas.width, height: canvas.height };
      }, { input, type: response.headers.get("content-type") || "image/jpeg" });
      const src = `/images/${category}/${item.id}-${index + 1}.webp`;
      await writeFile(`public${src}`, Buffer.from(converted.data, "base64"));
      images.push({ src, width: converted.width, height: converted.height, alt: `${item.brand} ${item.name}, view ${index + 1}`, source,
        credit: new URL(source).hostname.includes("notebookcheck") ? "Notebookcheck" : new URL(source).hostname.includes("apple.com") ? "Apple Newsroom" : "DummyJSON" });
    }
    const { imageSources, ...content } = item;
    products.push({ ...content, category,
      slug: `${item.brand} ${item.name}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, ""),
      currency: null, status: "demo", retrievedAt: "2026-12-06", verifiedAt: null,
      priceSource: category === "laptops" ? "Illustrative catalog value" : "DummyJSON demonstration record",
      specs: Object.fromEntries((category === "laptops" ? ["Processor", "Graphics", "Memory", "Storage", "Display", "Weight", "Operating system"] : ["Processor", "Memory", "Storage", "Display", "Rear camera", "Battery", "Operating system"]).map(key => [key, null])),
      images,
    });
    console.log(`Imported ${item.brand} ${item.name}: ${images.length} images`);
  }
  await writeFile("src/data/products.json", JSON.stringify(products, null, 2) + "\n");
  await writeFile("public/images/provenance.json", JSON.stringify(products.flatMap(p => p.images), null, 2) + "\n");
} finally {
  await browser.close();
}
