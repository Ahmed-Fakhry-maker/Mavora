import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createOrderRepository,
  ownerHash,
} from "../scripts/order-repository.mjs";
import { createCheckoutService } from "../scripts/checkout-service.mjs";

const delivery = {
  name: "Test Buyer",
  email: "buyer@example.test",
  phone: "+201000000000",
  address: "Test street",
  city: "Cairo",
  country: "EG",
};
function setup(t, options = {}) {
  const repository = createOrderRepository({ file: ":memory:", ...options });
  t.after(() => repository.close());
  repository.addInventory("shirt-M", 2);
  repository.addInventory("shirt-L", 0);
  const catalog = {
    commercial: true,
    get: async (sku) => ({
      sku,
      sellable: true,
      title: "Shirt",
      size: sku.split("-")[1],
      currency: "EGP",
      unitAmount: 10550,
    }),
  };
  const service = createCheckoutService({
    repository,
    catalog,
    shipping: async () => ({ shippingAmount: 500, taxAmount: 100 }),
    ...options,
  });
  const quote = (
    ownerToken = "owner-a",
    lines = [{ sku: "shirt-M", quantity: 1 }],
  ) => service.quote({ ownerToken, delivery, lines });
  return { repository, service, quote };
}

test("commercial checkout uses server minor units, immutable snapshots and owner isolation", async (t) => {
  const { repository, service, quote } = setup(t);
  const q = await quote();
  assert.deepEqual(q.totals, {
    subtotal: 10550,
    shipping: 500,
    tax: 100,
    total: 11150,
  });
  q.items[0].unitAmount = 1;
  const order = service.place({
    ownerToken: "owner-a",
    quoteId: q.id,
    attempt: "attempt-1",
  });
  assert.equal(order.items[0].unitAmount, 10550);
  assert.equal(order.paymentState, "pending");
  assert.equal(order.state, "pending_payment");
  assert.equal(repository.available("shirt-M"), 1);
  assert.equal(repository.get(order.id, ownerHash("owner-b")), undefined);
  assert.deepEqual(repository.list(ownerHash("owner-b")), []);
  assert.throws(
    () =>
      service.place({
        ownerToken: "owner-b",
        quoteId: q.id,
        attempt: "attempt-1",
      }),
    /Review checkout/,
  );
});

test("retries return the existing order, and reused keys reject different quotes", async (t) => {
  const { repository, service, quote } = setup(t);
  const q = await quote();
  const request = {
    ownerToken: "owner-a",
    quoteId: q.id,
    attempt: "stable-key",
  };
  const first = service.place(request);
  assert.equal(service.place(request).id, first.id);
  assert.equal(repository.available("shirt-M"), 1);
  assert.throws(
    () => service.place({ ...request, quoteId: "different" }),
    /different details/,
  );
});

test("competing checkout cannot oversell, and reservation expiry releases stock once", async (t) => {
  let time = 100000;
  const { repository, service, quote } = setup(t, { now: () => time });
  const a = await quote("a", [{ sku: "shirt-M", quantity: 2 }]);
  const b = await quote("b");
  const first = service.place({ ownerToken: "a", quoteId: a.id, attempt: "a" });
  assert.throws(
    () => service.place({ ownerToken: "b", quoteId: b.id, attempt: "b" }),
    /no longer available/,
  );
  assert.equal(repository.list(ownerHash("b")).length, 0);
  time += 16 * 60 * 1000;
  assert.equal(repository.expireReservations(), 1);
  assert.equal(repository.expireReservations(), 0);
  assert.equal(repository.available("shirt-M"), 2);
  assert.equal(
    repository.get(first.id, ownerHash("a")).events.at(-1).kind,
    "expired",
  );
});

test("invalid delivery, duplicate SKU quantities, unavailable variants and expired quotes fail", async (t) => {
  let time = 100000;
  const { service, quote } = setup(t, { now: () => time });
  await assert.rejects(
    service.quote({
      ownerToken: "a",
      delivery: { ...delivery, email: "invalid" },
      lines: [{ sku: "shirt-M", quantity: 1 }],
    }),
    /email/,
  );
  await assert.rejects(
    quote("a", [{ sku: "shirt-L", quantity: 1 }]),
    /unavailable/,
  );
  await assert.rejects(
    quote("a", [
      { sku: "shirt-M", quantity: 99 },
      { sku: "shirt-M", quantity: 1 },
    ]),
    /quantity/,
  );
  const q = await quote();
  time += 11 * 60 * 1000;
  assert.throws(
    () =>
      service.place({
        ownerToken: "owner-a",
        quoteId: q.id,
        attempt: "expired",
      }),
    /expired/,
  );
  assert.throws(
    () => createCheckoutService({ catalog: { commercial: false } }),
    /commercial catalog/,
  );
});

test("persistent orders and idempotency survive connections and restart", async () => {
  const directory = mkdtempSync(join(tmpdir(), "mavora-orders-"));
  const file = join(directory, "orders.sqlite");
  let one, two;
  try {
    one = createOrderRepository({ file });
    one.addInventory("sku", 1);
    two = createOrderRepository({ file });
    const input = {
      owner: ownerHash("a"),
      attempt: "key",
      fingerprint: "quote",
      contact: delivery,
      quote: {
        currency: "JPY",
        items: [{ sku: "sku", quantity: 1, unitAmount: 100 }],
        totals: { total: 100 },
        expires: Date.now() + 60000,
      },
    };
    const first = one.place(input);
    assert.equal(two.place(input).id, first.id);
    assert.equal(two.available("sku"), 0);
    one.close();
    one = null;
    two.close();
    two = createOrderRepository({ file });
    assert.equal(two.get(first.id, input.owner).contact.email, delivery.email);
    assert.equal(two.place(input).id, first.id);
    assert.equal(two.list(input.owner).length, 1);
  } finally {
    one?.close();
    two?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("database cannot be created in served directories", () => {
  assert.throws(
    () => createOrderRepository({ file: "public/orders.sqlite" }),
    /outside served/,
  );
});
