// One independent shop server for the two-process tests. No Firebase, no live catalog.
import { createServer } from "node:http";
import raw from "../../src/data/reactbd.json" with { type: "json" };
import { normalizeCatalog } from "../../scripts/reactbd.mjs";
import { createCommerceHandler } from "../../scripts/shop.mjs";
import { createPostgresStore } from "../../scripts/postgres-store.mjs";
import { fakeAuth } from "./stores.mjs";

const auth = fakeAuth(), catalog = normalizeCatalog(raw);
const handler = await createCommerceHandler({
  firebaseAuth: auth, catalog: { read: () => catalog },
  store: createPostgresStore({ url: process.env.DATABASE_URL, auth }),
  // Both processes accept forms from one public address, as behind a load balancer.
  config: { enabled: true, currency: "USD", origin: "https://shop.example" },
});
const server = createServer(handler);
server.listen(0, "127.0.0.1", () => process.send(server.address().port));
