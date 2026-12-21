import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import raw from "../src/data/reactbd.json" with { type: "json" };
import { normalizeCatalog } from "../scripts/reactbd.mjs";
import { testStore, fakeAuth, backend } from "./helpers/stores.mjs";

const catalog = normalizeCatalog(raw);
const options = { timeout: 30000 };
const line = (productId, count = 1, size = "") => ({ productId, size, count });
const addLine = (productId) => (session) => {
  const found = session.reactbd.lines.find((l) => l.productId === productId);
  if (found) found.count++;
  else session.reactbd.lines.push(line(productId));
};
async function member(store, email = "me@example.com", guest) {
  guest ||= await store.createGuest();
  return store.signIn(guest.sid, await store.verify("shopper-login", { email, password: "secret1" }));
}

test(`${backend}: sessions open, expire and are never handed out live`, options, async (t) => {
  const { store } = await testStore(t, { ttl: 1500 });
  const { sid, session } = await store.createGuest();
  assert.match(sid, /^[a-f\d]{64}$/);
  assert.match(session.csrf, /^[a-f\d]{64}$/);
  assert.notEqual(session.csrf, sid);
  const opened = await store.open(sid);
  assert.equal(opened.csrf, session.csrf);
  opened.reactbd = { lines: [line("products-1")], saved: [], orders: [], compared: [], recent: [] };
  assert.deepEqual((await store.open(sid)).reactbd?.lines ?? [], []);
  assert.equal(await store.open("f".repeat(64)), null);
  await sleep(1600);
  assert.equal(await store.open(sid), null);
  await assert.rejects(store.change(sid, () => {}), { code: "session_changed" });
});

test(`${backend}: every kind of shopping state round-trips in order`, options, async (t) => {
  const { store } = await testStore(t);
  const { sid } = await store.createGuest();
  const state = {
    lines: [line("products-2", 3, "M"), line("products-1", 99), line("products-2", 1, "L")],
    saved: ["products-9", "products-1"], compared: ["amazon-2", "amazon-1"], recent: ["walmart-101", "products-3"],
    orders: [{ id: "0b6f3c1e-5d4e-4c39-8a43-0d7c3a1f0a11", createdAt: "2026-12-14T10:00:00.123Z", currency: "USD", total: 12.35, items: [{ ...line("products-1"), title: "é <b>", price: 12.35 }] }],
    undo: { id: "undo", line: line("products-7"), expires: 4102444800000 },
  };
  const { result, session } = await store.change(sid, (s) => { s.reactbd = structuredClone(state); return "result"; });
  assert.equal(result, "result");
  assert.deepEqual(session.reactbd, state);
  assert.deepEqual((await store.open(sid)).reactbd, state);
  await store.change(sid, (s) => { s.reactbd.lines.shift(); delete s.reactbd.undo; s.reactbd.recent.reverse(); s.reactbd.orders = []; });
  const next = (await store.open(sid)).reactbd;
  assert.deepEqual(next.lines, state.lines.slice(1));
  assert.equal(next.undo, undefined);
  assert.deepEqual(next.recent, ["products-3", "walmart-101"]);
  assert.deepEqual(next.orders, []);
});

test(`${backend}: a rejected edit saves nothing and edits must be synchronous`, options, async (t) => {
  const { store } = await testStore(t);
  const { sid } = await store.createGuest();
  await store.change(sid, addLine("products-1"));
  await assert.rejects(store.change(sid, (s) => { addLine("products-2")(s); throw new Error("no"); }), /no/);
  await assert.rejects(store.change(sid, async (s) => { addLine("products-2")(s); }), TypeError);
  assert.deepEqual((await store.open(sid)).reactbd.lines, [line("products-1")]);
});

test(`${backend}: rotation ends the old session and nothing can revive it`, options, async (t) => {
  const { store } = await testStore(t, { auth: fakeAuth() });
  const guest = await store.createGuest();
  const { sid, session } = await member(store, "me@example.com", guest);
  assert.notEqual(sid, guest.sid);
  assert.notEqual(session.csrf, guest.session.csrf);
  assert.deepEqual(session.shopper, { name: "me", email: "me@example.com" });
  assert.equal(await store.open(guest.sid), null);
  await assert.rejects(store.change(guest.sid, () => {}), { code: "session_changed" });
  const out = await store.signOut(sid);
  assert.equal(out.session.shopper, undefined);
  for (const work of [() => store.change(sid, () => {}), () => store.signOut(sid), () => member(store, "x@example.com", { sid })])
    await assert.rejects(work, { code: "session_changed" });
  assert.equal(await store.open(sid), null);
  assert.equal((await store.open(out.sid)).shopper, undefined);
});

test(`${backend}: simultaneous changes to one cart are all kept`, options, async (t) => {
  const { store } = await testStore(t, { auth: fakeAuth() });
  const guest = await store.createGuest();
  await Promise.all(Array.from({ length: 20 }, () => store.change(guest.sid, addLine("products-1"))));
  assert.equal((await store.open(guest.sid)).reactbd.lines[0].count, 20);
  const devices = await Promise.all(Array.from({ length: 5 }, () => member(store)));
  await Promise.all(devices.flatMap(({ sid }) => [store.change(sid, addLine("products-1")), store.change(sid, addLine("products-2"))]));
  for (const { sid } of devices)
    assert.deepEqual((await store.open(sid)).reactbd.lines.map((l) => l.count), [5, 5]);
});

test(`${backend}: simultaneous first sign-ins create one profile holding every guest cart`, options, async (t) => {
  const { store } = await testStore(t, { auth: fakeAuth() });
  const guests = await Promise.all(Array.from({ length: 6 }, () => store.createGuest()));
  await Promise.all(guests.map(({ sid }, i) => store.change(sid, addLine(`products-${i + 1}`))));
  const devices = await Promise.all(guests.map((guest) => member(store, "me@example.com", guest)));
  assert.equal(new Set(devices.map(({ session }) => session.reviewerId)).size, 1);
  assert.equal((await store.open(devices[0].sid)).reactbd.lines.length, 6);
});

test(`${backend}: signing in keeps profile quantities and adds missing guest items`, options, async (t) => {
  const { store } = await testStore(t, { auth: fakeAuth() });
  const first = await member(store);
  await store.change(first.sid, (s) => { s.reactbd.lines = [line("products-1", 4)]; s.reactbd.saved = ["products-1"]; });
  const guest = await store.createGuest();
  await store.change(guest.sid, (s) => { s.reactbd.lines = [line("products-1", 9), line("products-2", 2)]; s.reactbd.saved = ["products-2"]; });
  await member(store, "me@example.com", guest);
  const { reactbd } = await store.open(first.sid);
  assert.deepEqual(reactbd.lines, [line("products-1", 4), line("products-2", 2)]);
  assert.deepEqual(reactbd.saved, ["products-1", "products-2"]);
  await assert.rejects(member(store, "other@example.com", first), /Sign out/);
});

test(`${backend}: one review per person and product, one vote per person and review`, options, async (t) => {
  const { store } = await testStore(t, { auth: fakeAuth() });
  const productId = "products-1";
  const write = (sid, review, rating = 5) => store.review(sid, "shopper-review", { productId, rating, review }, catalog);
  const guest = await store.createGuest();
  await assert.rejects(write(guest.sid, "Guests cannot write."), { code: "profile_required" });
  const devices = await Promise.all([member(store), member(store), member(store)]);
  await Promise.all(devices.map(({ sid }, i) => write(sid, `A useful demo review ${i}.`)));
  let reviews = await store.reviews(productId);
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].name, "me");
  assert.equal(reviews[0].author, devices[0].session.reviewerId);
  const vote = (sid) => store.review(sid, "shopper-review-helpful", { productId, reviewId: reviews[0].id }, catalog);
  await assert.rejects(vote(devices[0].sid), { status: 400 });
  const voters = await Promise.all(Array.from({ length: 8 }, (_, i) => member(store, `voter${i}@example.com`)));
  await Promise.all(voters.map(({ sid }) => vote(sid)));
  assert.equal((await store.reviews(productId))[0].helpful.length, 8);
  await Promise.all([vote(voters[0].sid), vote(voters[0].sid), vote(voters[0].sid)]);
  assert.equal((await store.reviews(productId))[0].helpful.length, 7);
  await write(voters[0].sid, "The newest review is first.", 2);
  reviews = await store.reviews(productId);
  assert.deepEqual(reviews.map((r) => r.rating), [2, 5]);
  await store.review(devices[0].sid, "shopper-review-delete", { productId }, catalog);
  assert.equal((await store.reviews(productId)).length, 1);
  await assert.rejects(store.review(devices[0].sid, "shopper-review-helpful", { productId, reviewId: "not-an-id" }, catalog), { status: 400 });
});

test(`${backend}: simultaneous decisions, edits and reports leave one consistent outcome`, options, async (t) => {
  const { store } = await testStore(t, { auth: fakeAuth() });
  const productId = "products-1";
  const [author, ...shoppers] = await Promise.all(["me", "a", "b", "c", "d"].map((name) => member(store, `${name}@example.com`)));
  const write = (review) => store.review(author.sid, "shopper-review", { productId, rating: 1, review }, catalog);
  for (let round = 0; round < 5; round++) {
    await write(`The review of round ${round}.`);
    const [review] = await store.reviews(productId);
    const seen = review.updatedAt || review.createdAt;
    await Promise.all(shoppers.map(({ sid }) => store.review(sid, "shopper-review-report", { productId, reviewId: review.id, reason: "abuse" }, catalog)));
    const decide = ({ sid }) => store.moderate(sid, "hide", { productId, reviewId: review.id, seen, reason: "abuse" }, () => true);
    const [edit, ...decisions] = await Promise.allSettled([write(`An edit in round ${round}.`), ...shoppers.map(decide)]);
    assert.equal(edit.status, "fulfilled", edit.reason?.message);
    for (const { status, reason } of decisions) if (status === "rejected") assert.equal(reason.code, "review_changed", reason.message);
    const hidden = decisions.filter(({ status }) => status === "fulfilled").length;
    assert.ok(hidden <= 1, "one decision at most");
    const queue = await store.reviewQueue();
    assert.deepEqual([queue.hidden.length, queue.waiting, (await store.reviews(productId)).length], hidden ? [1, 0, 0] : [0, 1, 1]);
    await store.review(author.sid, "shopper-review-delete", { productId }, catalog);
    // Leave the next round a clean start, whatever this one's outcome was.
    if (!hidden) continue;
    await write("Waiting for a restore.");
    const [back] = (await store.reviewQueue()).hidden;
    await store.moderate(shoppers[0].sid, "restore", { productId, reviewId: back.id, seen: back.createdAt }, () => true);
    await store.review(author.sid, "shopper-review-delete", { productId }, catalog);
  }
});

test(`${backend}: moderators who keep a review at the same moment record one decision`, options, async (t) => {
  const { store } = await testStore(t, { auth: fakeAuth() });
  const [author, reader, ...moderators] = await Promise.all(["me", "a", "b", "c", "d", "e"].map((name) => member(store, `${name}@example.com`)));
  for (let round = 1; round <= 5; round++) {
    const productId = `products-${round}`;
    await store.review(author.sid, "shopper-review", { productId, rating: 1, review: "A review people disagree on." }, catalog);
    const [{ id: reviewId, createdAt: seen }] = await store.reviews(productId);
    await store.review(reader.sid, "shopper-review-report", { productId, reviewId, reason: "other" }, catalog);
    const results = await Promise.allSettled(moderators.map(({ sid }) => store.moderate(sid, "keep", { productId, reviewId, seen }, () => true)));
    for (const { status, reason } of results) if (status === "rejected") assert.equal(reason.code, "review_changed", reason.message);
    const { waiting, decisions } = await store.reviewQueue();
    assert.deepEqual([waiting, decisions.length], [0, round]);
  }
});

test(`${backend}: guests replace only guests, and those with carts go last`, options, async (t) => {
  const { store } = await testStore(t, { auth: fakeAuth(), max: 3 });
  const shopper = await member(store);
  const buyer = await store.createGuest();
  await store.change(buyer.sid, addLine("products-1"));
  for (let i = 0; i < 8; i++) await store.createGuest();
  assert.equal((await store.open(buyer.sid)).reactbd.lines.length, 1);
  assert.equal((await store.open(shopper.sid)).shopper.name, "me");
  for (let i = 0; i < 2; i++) await member(store);
  await assert.rejects(member(store), { code: "capacity" });
});

test(`${backend}: full profile storage refuses new profiles only`, options, async (t) => {
  let calls = 0;
  const auth = fakeAuth();
  const { store } = await testStore(t, { auth: { ...auth, authenticate: (...args) => (calls++, auth.authenticate(...args)) }, limits: { profiles: 1 } });
  await member(store);
  const guest = await store.createGuest();
  const before = calls;
  await assert.rejects(store.verify("shopper-register", { email: "new@example.com", password: "secret1" }), { code: "capacity" });
  assert.equal(calls, before);
  await assert.rejects(member(store, "new@example.com", guest), { code: "capacity" });
  assert.ok(await store.open(guest.sid), "the guest session survives the refusal");
  await member(store);
});

test(`${backend}: an expired profile signs out and its successor starts empty`, options, async (t) => {
  const { store, expireProfile } = await testStore(t, { auth: fakeAuth() });
  const old = await member(store);
  await store.change(old.sid, addLine("products-1"));
  await expireProfile(old.sid);
  assert.equal((await store.open(old.sid))?.shopper, undefined);
  const next = await member(store);
  assert.deepEqual(next.session.reactbd.lines, []);
  assert.notEqual(next.session.reviewerId, old.session.reviewerId);
});

test(`${backend}: deleting an account removes its data, sessions, reviews and votes only`, options, async (t) => {
  const { store, dump } = await testStore(t, { auth: fakeAuth() });
  const [phone, laptop, other] = [await member(store), await member(store), await member(store, "other@example.com")];
  await store.change(phone.sid, addLine("products-1"));
  await store.change(other.sid, addLine("products-2"));
  for (const { sid } of [phone, other])
    await store.review(sid, "shopper-review", { productId: "products-1", rating: 5, review: "A useful demo review." }, catalog);
  const theirs = (await store.reviews("products-1")).find((r) => r.name === "other");
  await store.review(phone.sid, "shopper-review-helpful", { productId: "products-1", reviewId: theirs.id }, catalog);
  await assert.rejects(store.deleteShopper(phone.sid, "other@example.com"), { status: 403 });
  const guest = await store.deleteShopper(phone.sid, "me@example.com");
  assert.equal(guest.session.shopper, undefined);
  assert.equal((await store.open(phone.sid))?.shopper, undefined);
  assert.equal((await store.open(laptop.sid))?.shopper, undefined);
  const reviews = await store.reviews("products-1");
  assert.deepEqual(reviews.map((r) => [r.name, r.helpful.length]), [["other", 0]]);
  assert.equal((await store.open(other.sid)).reactbd.lines.length, 1);
  assert.doesNotMatch(await dump(), /me@example\.com/);
  assert.deepEqual((await member(store)).session.reactbd.lines, []);
});

test(`${backend}: signing out everywhere ends one account's sessions and keeps its data`, options, async (t) => {
  const { store } = await testStore(t, { auth: fakeAuth() });
  const [a, a2, other] = [await member(store), await member(store), await member(store, "other@example.com")];
  await store.change(a.sid, addLine("products-1"));
  await store.review(a.sid, "shopper-review", { productId: "products-1", rating: 5, review: "A review to keep" }, catalog);
  // Changes already on their way are saved or refused, never half done.
  const racing = Promise.allSettled(Array.from({ length: 4 }, () => store.change(a2.sid, addLine("products-2"))));
  const guest = await store.signOutEverywhere(a.sid);
  const saved = (await racing).filter(({ status, reason }) => {
    if (status === "rejected") assert.ok(["session_changed", "unauthorized"].includes(reason.code), reason.message);
    return status === "fulfilled";
  }).length;
  assert.equal(guest.session.shopper, undefined);
  assert.deepEqual((await store.open(guest.sid)).reactbd?.lines ?? [], []);
  for (const { sid } of [a, a2]) {
    assert.equal(await store.open(sid), null);
    await assert.rejects(store.change(sid, () => {}), ({ code }) => ["session_changed", "unauthorized"].includes(code));
  }
  assert.equal((await store.open(other.sid)).shopper.email, "other@example.com");
  await assert.rejects(store.signOutEverywhere(guest.sid), { code: "unauthorized" });
  const again = await member(store);
  assert.equal(again.session.reactbd.lines.find((l) => l.productId === "products-1").count, 1);
  assert.equal(again.session.reactbd.lines.find((l) => l.productId === "products-2")?.count ?? 0, saved);
  await store.review(again.sid, "shopper-review", { productId: "products-1", rating: 4, review: "Still the same author" }, catalog);
  assert.equal((await store.reviews("products-1")).length, 1);
  // After a password reset only the email address is known. Capitals do not matter.
  await store.endAccount("ME@example.com");
  assert.equal(await store.open(again.sid), null);
  assert.ok((await store.open(other.sid)).shopper);
  await store.endAccount("nobody@example.com");
});

test(`${backend}: limits are counted exactly and reset`, options, async (t) => {
  const { store } = await testStore(t);
  const take = () => store.consume("sign-in:192.0.2.1", { limit: 5, seconds: 1 });
  const results = await Promise.all(Array.from({ length: 12 }, take));
  assert.equal(results.filter((r) => r.allowed).length, 5);
  assert.ok(results.every((r) => r.retryAfter >= 1));
  assert.equal((await store.consume("sign-in:192.0.2.2", { limit: 5, seconds: 1 })).allowed, true);
  await sleep(1100);
  assert.equal((await take()).allowed, true);
});

test(`${backend}: cleanup removes expired records and keeps the rest`, options, async (t) => {
  const { store, dump, expireProfile } = await testStore(t, { auth: fakeAuth() });
  const kept = await member(store, "kept@example.com");
  const gone = await member(store, "gone@example.com");
  await expireProfile(gone.sid);
  const counts = await store.cleanup();
  assert.equal(counts.profiles, 1);
  assert.doesNotMatch(await dump(), /gone@example/);
  assert.equal((await store.open(kept.sid)).shopper.name, "kept");
});

test(`${backend}: text the database cannot hold is refused politely`, options, async (t) => {
  const { store } = await testStore(t, { auth: fakeAuth() });
  const { sid } = await member(store);
  await assert.rejects(store.review(sid, "shopper-review", { productId: "products-1", rating: 5, review: "A nul byte \0 in a review." }, catalog), { status: 400 });
});

test(`${backend}: the health check can tell that storage answers`, options, async (t) => {
  const { store } = await testStore(t);
  assert.equal(await store.ping(), backend);
});
