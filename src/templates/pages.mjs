import { icon } from "./components.mjs";

export function infoPage(type) {
  const info = {
    about: [
      "About Mavora",
      "Browse clothing, electronics, home goods, outdoor gear and personal care in one shop.",
      "<h2>Our collection</h2><p>Mavora brings three ReactBD sample catalogs together. We group related products by department and show the selling price alongside any previous price.</p><h2>What you can try</h2><p>Compare prices, pick a size and save favorites to your wishlist. The cart and demo checkout work without an account.</p><h2>About the photos</h2><p>Some photos illustrate a style or department. Check the product name and details for the item you selected.</p>",
    ],
    contact: [
      "Shopping help",
      "Find a product, save it for later or try checkout.",
      "<h2>How do I find a product?</h2><p>Open <a href='/shop/'>Shop</a> and search by name, brand or product type. Filter by department and price, or sort by price and rating. Clear filters to see the full collection.</p><h2>How do I save a product?</h2><p>Open the product and choose Save to wishlist. Your wishlist and cart stay with your current browser session for up to eight hours. Select a size before adding clothing to your cart.</p><h2>Can I place an order?</h2><p>You can place a demo order from <a href='/cart/'>your cart</a>. No payment is taken and no delivery is arranged. Open <a href='/account/orders/'>Demo orders</a> to review your session history.</p><h2>Why does a product show a category photo?</h2><p>When an item photo is missing or unrelated, a labeled department photo takes its place.</p>",
    ],
    privacy: [
      "Privacy at Mavora",
      "How this demo store uses your browser and shopping session.",
      "<h2>Browser storage</h2><p>Your theme preference stays in local storage. A necessary HttpOnly cookie identifies a server session that expires after eight hours. The session holds cart selections, wishlist items and up to ten demo orders. Clearing site data disconnects this browser from that session.</p><h2>Product requests</h2><p>Mavora fetches the public ReactBD catalog on the server and keeps a copy for outages. New images may load directly from Pexels, ImgBB or Fake Store API, which receive normal browser connection information.</p><h2>Search and sharing</h2><p>Search words and filters appear in the page address and may appear in hosting logs. Anyone you share the link with can see them.</p><h2>Demo orders</h2><p>Checkout requires no payment or delivery information. Cart, wishlist and demo order details stay on the Mavora server.</p>",
    ],
  }[type];
  const parts = [...info[2].matchAll(/<h2>(.*?)<\/h2>([\s\S]*?)(?=<h2>|$)/g)].map(([_, title, content], i) => ({ title, content, id: type === "contact" && i === 2 ? "orders" : `topic-${i + 1}` }));
  return {
    title: info[0],
    active: type,
    content: `<section class="wrap information-page"><header class="information-heading"><h1>${info[0]}</h1><p class="lead">${info[1]}</p></header><div class="information-layout"><nav class="information-nav" aria-label="On this page"><h2>${type === "contact" ? "Find an answer" : "On this page"}</h2>${parts.map(p => `<a href="#${p.id}">${p.title}</a>`).join("")}<a href="/shop/">Browse the collection ${icon("arrow")}</a>${type !== "contact" ? `<a href="/contact/">Get shopping help ${icon("arrow")}</a>` : ""}</nav><div class="information-body">${parts.map((p, i) => type === "contact" ? `<details class="help-answer" id="${p.id}"${i === 0 ? " open" : ""}><summary><h2>${p.title}</h2>${icon("disclosure")}</summary><div>${p.content}</div></details>` : `<section id="${p.id}"><h2>${p.title}</h2>${p.content}</section>`).join("")}<a class="button" href="/shop/">Browse products ${icon("arrow")}</a></div></div></section>`,
  };
}
