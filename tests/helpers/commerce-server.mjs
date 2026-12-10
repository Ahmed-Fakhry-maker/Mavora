import { createServer } from "node:http";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { resolve, sep, extname } from "node:path";
import { createCommerceHandler } from "../../scripts/shop.mjs";
import { createRouteClient } from "../../scripts/route-api.mjs";
import { createSessionStore } from "../../scripts/session.mjs";
export const ids = {
  product: "6428ebc6dc1175abc65ca0b9",
  other: "6428eb43dc1175abc65ca0b3",
  user: "6407cf6f515bdcf347c09f17",
  stranger: "6407cf6f515bdcf347c09f18",
  cart: "65cb72e38462ab02c71ee050",
  address: "62289d4d66fbb7edb6b5cab7",
  review: "6428ebc6dc1175abc65ca0b8",
  order: "6428ebc6dc1175abc65ca0b7",
};
export async function mockProvider() {
  const fixture = JSON.parse(
    await readFile(
      new URL("../fixtures/route-public.json", import.meta.url),
      "utf8",
    ),
  );
  const base = fixture.data[0];
  const state = {
    calls: [],
    categories: [
      { ...base.category, image: base.imageCover },
      { _id: "6439d2d167d9aa4ca970649f", name: "Electronics", image: "https://ecommerce.routemisr.com/Route-Academy-categories/1681511121316.png" },
    ],
    products: Array.from({ length: 13 }, (_, i) => ({
      ...base,
      _id:
        i === 0
          ? ids.product
          : i === 1
            ? ids.other
            : `6428ebc6dc1175abc65ca0${String(i).padStart(2, "0")}`,
      title: i === 0 ? base.title : `Shop product ${i + 1}`,
    })),
    cart: [],
    addresses: [],
    wishlist: [],
    reviews: [],
    orders: [],
    coupon: false,
    delay: 0,
    unknownCart: false,
    unknownOrder: false,
    foreignOrders: false,
    referenceOrderProducts: false,
    addressesUnavailable: false,
  };
  const page = (items, q) => {
    const limit = Number(q.get("limit") || 12),
      current = Number(q.get("page") || 1);
    return {
      results: items.length,
      metadata: {
        currentPage: current,
        numberOfPages: Math.ceil(items.length / limit),
        limit,
      },
      data: items.slice((current - 1) * limit, current * limit),
    };
  };
  state.cartId = ids.cart;
  state.nextCart = 1;
  const cart = () => ({
    data: {
      _id: state.cartId,
      totalCartPrice: state.cart.reduce((sum, l) => sum + l.price * l.count, 0),
      ...(state.coupon ? { totalPriceAfterDiscount: 100 } : {}),
      products: state.cart,
    },
  });
  const fetchImpl = async (url, options) => {
    const u = new URL(url),
      path = u.pathname,
      method = options.method;
    const body = options.body ? JSON.parse(options.body) : undefined;
    state.calls.push({
      path,
      method,
      headers: options.headers,
      body,
      query: u.searchParams,
    });
    if (state.delay && method !== "GET")
      await new Promise((r) => setTimeout(r, state.delay));
    const ok = (value, status = 200) =>
      new Response(JSON.stringify(value), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    if (path === "/api/v1/auth/signin" || path === "/api/v1/auth/signup")
      return ok({
        token: "private-test-token",
        user: { name: "Test customer", email: body.email, role: "user" },
      });
    if (path === "/api/v1/auth/verifyToken")
      return ok({ decoded: { id: ids.user } });
    if (path.includes("/auth/")) return ok({ status: "Success" });
    if (path === "/api/v1/products") {
      let rows = state.products;
      if (u.searchParams.get("category[in]")) rows = rows.filter(p => p.category._id === u.searchParams.get("category[in]"));
      if (u.searchParams.get("brand")) rows = rows.filter(p => p.brand._id === u.searchParams.get("brand"));
      if (u.searchParams.has("price[gte]")) rows = rows.filter(p => p.price >= Number(u.searchParams.get("price[gte]")));
      if (u.searchParams.has("price[lte]")) rows = rows.filter(p => p.price <= Number(u.searchParams.get("price[lte]")));
      if (u.searchParams.get("keyword"))
        rows = rows.filter((p) =>
          p.title
            .toLowerCase()
            .includes(u.searchParams.get("keyword").toLowerCase()),
        );
      return ok(page(rows, u.searchParams));
    }
    if (/^\/api\/v1\/(categories|brands)$/.test(path))
      return ok(
        page(
          path.endsWith("brands") ? [base.brand] : state.categories,
          u.searchParams,
        ),
      );
    if (/\/products\/[a-f\d]+$/.test(path))
      return state.products.some((p) => p._id === path.split("/").at(-1))
        ? ok({
            data: state.products.find((p) => p._id === path.split("/").at(-1)),
          })
        : ok({}, 404);
    if (path.endsWith("/reviews") && method === "GET")
      return ok(page(state.reviews, u.searchParams));
    if (/\/reviews\//.test(path) && method === "GET")
      return ok({
        data: state.reviews.find((r) => r._id === path.split("/").at(-1)),
      });
    if (!options.headers.token) return ok({}, 401);
    if (path.includes("/users/"))
      return ok({
        user: { name: body.name, email: body.email, phone: body.phone },
      });
    if (path.includes("/wishlist")) {
      if (method === "POST")
        state.wishlist = [...new Set([...state.wishlist, body.productId])];
      if (method === "DELETE")
        state.wishlist = state.wishlist.filter(
          (p) => p !== path.split("/").at(-1),
        );
      return ok({
        data: state.products.filter((p) => state.wishlist.includes(p._id)),
      });
    }
    if (path.includes("/addresses")) {
      if (method === "GET" && state.addressesUnavailable) return ok({}, 503);
      if (method === "POST")
        state.addresses.push({ ...body, _id: ids.address });
      if (method === "DELETE")
        state.addresses = state.addresses.filter(
          (a) => a._id !== path.split("/").at(-1),
        );
      return ok({ data: state.addresses });
    }
    if (path.includes("/cart")) {
      if (method === "POST") {
        const p = state.products.find((p) => p._id === body.productId);
        const line = state.cart.find((l) => l.product._id === p._id);
        if (line) line.count++;
        else state.cart.push({ product: p, price: p.price, count: 1 });
        if (state.unknownCart) throw new Error("Lost response after mutation");
      } else if (method === "PUT" && path.endsWith("applyCoupon")) {
        if (body.couponName !== "TEST")
          return ok({ message: "Invalid coupon" }, 400);
        state.coupon = true;
      } else if (method === "PUT")
        state.cart.find((l) => l.product._id === path.split("/").at(-1)).count =
          body.count;
      else if (method === "DELETE")
        state.cart =
          path === "/api/v2/cart"
            ? []
            : state.cart.filter(
                (l) => l.product._id !== path.split("/").at(-1),
              );
      return ok(cart());
    }
    if (path.includes("/orders/user/"))
      return ok(
        state.foreignOrders
          ? [{ ...state.orders[0], user: ids.stranger }]
          : state.orders,
      );
    if (path.includes("checkout-session"))
      return ok({
        session: { url: "https://checkout.stripe.com/c/pay/test_mock" },
      });
    if (path.startsWith("/api/v2/orders/")) {
      const created = {
        _id: ids.order,
        id: state.orders.length + 1,
        user: ids.user,
        totalOrderPrice: cart().data.totalPriceAfterDiscount ?? cart().data.totalCartPrice,
        isPaid: false,
        paymentMethodType: "cash",
        cartItems: [...state.cart],
        shippingAddress: body.shippingAddress,
        shippingPrice: 0,
        taxPrice: 0,
        createdAt: "2026-12-10T12:00:00Z",
      };
      state.orders.push(created);
      state.cart = [];
      state.coupon = false;
      state.cartId = `65cb72e38462ab02c71ee0${String(state.nextCart++).padStart(2, "0")}`;
      if (state.unknownOrder) throw new Error("Lost order response");
      return ok({ data: state.referenceOrderProducts
        ? { ...created, cartItems: created.cartItems.map(l => ({ ...l, product: l.product._id })) }
        : created });
    }
    if (path.endsWith("/reviews") && method === "POST") {
      state.reviews.push({
        _id: ids.review,
        product: path.split("/")[4],
        user: { _id: ids.user, name: "Test customer" },
        ...body,
      });
      return ok({ data: state.reviews.at(-1) });
    }
    if (path.includes("/reviews/")) {
      if (method === "DELETE")
        state.reviews = state.reviews.filter(
          (r) => r._id !== path.split("/").at(-1),
        );
      else
        Object.assign(
          state.reviews.find((r) => r._id === path.split("/").at(-1)),
          body,
        );
      return ok({ data: state.reviews[0] });
    }
    return ok({}, 404);
  };
  return { state, client: createRouteClient({ fetchImpl }) };
}
export async function startCommerceServer(overrides = {}) {
  const mock = await mockProvider();
  const sessions = await createSessionStore();
  const config = {
    enabled: true,
    accountsEnabled: true,
    keywordSearchEnabled: true,
    cashEnabled: true,
    onlineEnabled: true,
    ordersEnabled: true,
    currency: "EGP",
    production: false,
    ...overrides,
  };
  const handler = await createCommerceHandler({
    client: mock.client,
    config,
    sessions,
  });
  const server = createServer(async (req, res) => {
    if (await handler(req, res)) return;
    try {
      const root = resolve("dist"),
        path = resolve(
          root,
          "." + new URL(req.url, "http://localhost").pathname,
        );
      if (!path.startsWith(root + sep)) throw new Error();
      const file = await readFile(path);
      res.writeHead(200, {
        "Content-Type":
          {
            ".css": "text/css",
            ".js": "text/javascript",
            ".svg": "image/svg+xml",
            ".json": "application/json",
          }[extname(path)] || "application/octet-stream",
      });
      res.end(file);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    ...mock,
    sessions,
    server,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(r);
      }),
  };
}
