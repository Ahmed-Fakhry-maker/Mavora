import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import raw from "../src/data/reactbd.json" with { type: "json" };
import { normalizeCatalog } from "../scripts/reactbd.mjs";
import { commerceConfig, createCommerceHandler } from "../scripts/shop.mjs";
import { fakeAuth, testStore } from "./helpers/stores.mjs";

const catalog = normalizeCatalog(raw);
const options = { timeout: 60000 };
const productId = "products-1";
const page = `/shop/products/${productId}/`;
const queue = "/account/moderation/";
const moderatorEmail = "Moderator@example.com";
// Identity is the submitted email. Addresses starting with "unconfirmed" are not confirmed.
const auth = fakeAuth({
  authenticate: async (action, { email }) => ({
    uid: email, projectId: "test", email, name: email.split("@")[0], emailVerified: !email.startsWith("unconfirmed"),
  }),
});

async function start(t, { moderators = [moderatorEmail.toLowerCase()] } = {}) {
  const { store, dump } = await testStore(t, { auth });
  const handler = await createCommerceHandler({
    firebaseAuth: auth, catalog: { read: () => catalog }, store, config: { enabled: true, currency: "USD", moderators },
  });
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const get = (path, who) => fetch(origin + path, { redirect: "manual", headers: who ? { cookie: who.cookie } : {} });
  const text = async (path, who) => (await get(path, who)).text();
  const post = (who, action, body = {}, headers = {}) => fetch(`${origin}/api/commerce/${action}`, {
    method: "POST", redirect: "manual",
    headers: { origin, cookie: who.cookie, accept: "application/json", "content-type": "application/json", ...headers },
    body: JSON.stringify({ _csrf: who.csrf, ...body }),
  });
  const session = async (cookie) => {
    const response = await get("/api/commerce/session", cookie && { cookie });
    return { cookie: cookie || response.headers.get("set-cookie").split(";")[0], csrf: (await response.json()).csrf };
  };
  async function member(email) {
    const response = await post(await session(), "shopper-login", { email, password: "secret1" });
    assert.equal(response.status, 200, await response.clone().text());
    return session(response.headers.get("set-cookie").split(";")[0]);
  }
  const write = async (who, review, rating = 5) =>
    assert.equal((await post(who, "shopper-review", { productId, rating, review })).status, 200);
  // The hidden fields of the one form for `action` on the moderation page.
  async function decide(who, action, reason) {
    const form = (await text(queue, who)).match(new RegExp(`action="/api/commerce/moderate-${action}"[\\s\\S]*?</form>`))[0];
    const fields = Object.fromEntries([...form.matchAll(/type="hidden" name="([^"]+)" value="([^"]*)"/g)].map(([, name, value]) => [name, value]));
    const { _csrf, _return, ...body } = fields;
    return { body: { ...body, ...(reason ? { reason } : {}) }, send: () => post(who, `moderate-${action}`, { ...body, ...(reason ? { reason } : {}) }) };
  }
  const idOf = async (name) => (await store.reviews(productId)).find((r) => r.name === name)?.id;
  const report = (who, reviewId, reason = "abuse") => post(who, "shopper-review-report", { productId, reviewId, reason });
  return { store, dump, get, text, post, session, member, write, decide, idOf, report };
}

test("only a confirmed moderator can open the queue or decide", options, async (t) => {
  const shop = await start(t);
  const [author, other] = [await shop.member("author@example.com"), await shop.member("other@example.com")];
  const moderator = await shop.member(moderatorEmail);
  await shop.write(author, "A review nobody else may hide.");
  const reviewId = await shop.idOf("author");
  assert.equal((await shop.report(other, reviewId)).status, 200);

  const visitor = await shop.get(queue);
  assert.equal(visitor.status, 303);
  assert.equal(visitor.headers.get("location"), "/account/sign-in/?next=%2Faccount%2Fmoderation%2F");
  assert.equal((await shop.get(queue, other)).status, 403);
  assert.doesNotMatch(await shop.text(queue, other), /nobody else may hide/);
  assert.equal((await shop.get(queue, moderator)).status, 200);
  assert.match(await shop.text("/account/", moderator), /href="\/account\/moderation\/"[^>]*>Moderate reviews \(1\)/);
  assert.doesNotMatch(await shop.text("/account/", other), /account\/moderation/);

  const { body } = await shop.decide(moderator, "hide", "abuse");
  assert.equal((await shop.post(await shop.session(), "moderate-hide", body)).status, 401);
  for (const who of [other, author]) assert.equal((await shop.post(who, "moderate-hide", body)).status, 403);
  assert.equal((await shop.post(moderator, "moderate-hide", { ...body, _csrf: "0".repeat(64) })).status, 403);
  assert.equal((await shop.post(moderator, "moderate-hide", body, { origin: "https://elsewhere.example" })).status, 403);
  assert.match(await shop.text(page), /nobody else may hide/);

  // The address alone is not enough: Firebase must have confirmed it.
  const strict = await start(t, { moderators: ["unconfirmed@example.com"] });
  assert.equal((await strict.get(queue, await strict.member("unconfirmed@example.com"))).status, 403);
  const none = await start(t, { moderators: undefined });
  assert.equal((await none.get(queue, await none.member("other@example.com"))).status, 403);
});

test("a hidden review leaves the page, the average and the votes until it is restored", options, async (t) => {
  const shop = await start(t);
  const [author, other, moderator] = [await shop.member("author@example.com"), await shop.member("other@example.com"), await shop.member(moderatorEmail)];
  await shop.write(author, "Dreadful words <script>alert(1)</script> here.", 1);
  await shop.write(other, "A perfectly good review.", 5);
  assert.match(await shop.text(page), /3\.0 \/ 5 from 2 Mavora reviews/);
  const reviewId = await shop.idOf("author");
  assert.equal((await shop.report(other, reviewId, "abuse")).status, 200);
  assert.equal((await shop.report(moderator, reviewId, "spam")).status, 200);

  const waiting = await shop.text(queue, moderator);
  assert.match(waiting, /Dreadful words &lt;script&gt;/);
  assert.doesNotMatch(waiting, /<script>alert/);
  assert.match(waiting, /Reported by 2 shoppers/);
  assert.match(waiting, /Offensive or abusive \(1\)/);
  assert.match(waiting, /Advertising or spam \(1\)/);
  assert.doesNotMatch(waiting, /author@example\.com|other@example\.com/, "no addresses are shown");

  assert.equal((await (await shop.decide(moderator, "hide", "abuse")).send()).status, 200);
  for (const who of [undefined, other]) {
    const html = await shop.text(page, who);
    assert.doesNotMatch(html, /Dreadful words/);
    assert.match(html, /5\.0 \/ 5 from 1 Mavora review</);
  }
  const mine = await shop.text(page, author);
  assert.match(mine, /A moderator hid your review: Offensive or abusive/);
  assert.match(mine, /5\.0 \/ 5 from 1 Mavora review</, "the author's own view uses the public average");
  assert.equal((await shop.post(other, "shopper-review-helpful", { productId, reviewId })).status, 400);
  assert.equal((await shop.report(other, reviewId)).status, 400);
  const after = await shop.text(queue, moderator);
  assert.match(after, /No reviews are waiting/);
  assert.match(after, /Moderator hid a review/);

  assert.equal((await (await shop.decide(moderator, "restore")).send()).status, 200);
  assert.match(await shop.text(page), /Dreadful words/);
  assert.doesNotMatch(await shop.text(page, author), /A moderator hid your review/);
  assert.match(await shop.text(queue, moderator), /Moderator restored a review/);
});

test("an author cannot publish a hidden review again by editing or rewriting it", options, async (t) => {
  const shop = await start(t);
  const [author, other, moderator] = [await shop.member("author@example.com"), await shop.member("other@example.com"), await shop.member(moderatorEmail)];
  await shop.write(author, "The first unwelcome text.");
  await shop.report(other, await shop.idOf("author"));
  await (await shop.decide(moderator, "hide", "spam")).send();
  await sleep(5);
  await shop.write(author, "An edited unwelcome text.");
  assert.doesNotMatch(await shop.text(page), /unwelcome/);
  assert.match(await shop.text(queue, moderator), /An edited unwelcome text\.[\s\S]*Changed by its author since it was hidden/);
  assert.equal((await shop.post(author, "shopper-review-delete", { productId })).status, 200);
  await shop.write(author, "A rewritten unwelcome text.");
  assert.doesNotMatch(await shop.text(page), /unwelcome/);
  assert.match(await shop.text(page, author), /A moderator hid your review: Advertising or spam/);
  await (await shop.decide(moderator, "restore")).send();
  assert.match(await shop.text(page), /A rewritten unwelcome text/);
  // After a restore the author starts afresh.
  await shop.post(author, "shopper-review-delete", { productId });
  await shop.write(author, "A later welcome text.");
  assert.match(await shop.text(page), /A later welcome text/);
});

test("decisions apply only to the text the moderator read", options, async (t) => {
  const shop = await start(t);
  const [author, other, moderator] = [await shop.member("author@example.com"), await shop.member("other@example.com"), await shop.member(moderatorEmail)];
  await shop.write(author, "A harmless first version.");
  await shop.report(other, await shop.idOf("author"));
  const keep = await shop.decide(moderator, "keep");
  await sleep(5);
  await shop.write(author, "A harmful second version.");
  const refused = await keep.send();
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).error.code, "review_changed");
  assert.match(await shop.text(queue, moderator), /A harmful second version/);
  const again = await shop.decide(moderator, "keep");
  assert.equal((await again.send()).status, 200);
  assert.equal((await again.send()).status, 409, "a second click does nothing");
  assert.match(await shop.text(queue, moderator), /Moderator kept a review/);
  assert.match(await shop.text(page), /A harmful second version/);
  // One report per person, until the review changes.
  assert.doesNotMatch(await shop.text(page, other), /shopper-review-report/);
  assert.match(await shop.text(page, other), /You reported this review/);
  await shop.report(other, await shop.idOf("author"));
  assert.match(await shop.text(queue, moderator), /No reviews are waiting/);
  await sleep(5);
  await shop.write(author, "A harmful third version.");
  assert.match(await shop.text(page, other), /shopper-review-report/);
  await shop.report(other, await shop.idOf("author"));
  assert.match(await shop.text(queue, moderator), /A harmful third version/);
});

test("reports are checked, counted once and logged without personal data", options, async (t) => {
  const shop = await start(t);
  const [author, other, moderator] = [await shop.member("author@example.com"), await shop.member("other@example.com"), await shop.member(moderatorEmail)];
  await shop.write(author, "A review with private words.");
  const reviewId = await shop.idOf("author");
  const lines = [];
  t.mock.method(console, "log", (...args) => lines.push(args.join(" ")));
  assert.equal((await shop.report(await shop.session(), reviewId)).status, 401);
  assert.equal((await shop.report(author, reviewId)).status, 400, "nobody reports their own review");
  assert.equal((await shop.report(other, reviewId, "because")).status, 400);
  assert.equal((await shop.report(other, "not-an-id")).status, 400);
  assert.match(await shop.text(queue, moderator), /No reviews are waiting/);
  for (let i = 0; i < 3; i++) assert.equal((await shop.report(other, reviewId, "personal")).status, 200);
  assert.match(await shop.text(queue, moderator), /Reported by 1 shopper: Shares personal information \(1\)/);
  await (await shop.decide(moderator, "hide", "personal")).send();
  const events = lines.map((line) => JSON.parse(line));
  const reported = events.filter(({ event }) => event === "A review was reported.");
  assert.deepEqual([reported[0].productId, reported[0].reviewId, reported[0].reason], [productId, reviewId, "personal"]);
  const [decided] = events.filter(({ event }) => event === "A review was moderated.");
  assert.deepEqual([decided.action, decided.reviewId, decided.reason], ["hide", reviewId, "personal"]);
  assert.doesNotMatch(lines.join("\n"), /example\.com|private words|"author"|"other"/);
});

test("deleting an account removes its reports and its name from decisions", options, async (t) => {
  const { store, dump } = await testStore(t, { auth });
  const member = async (email) => store.signIn((await store.createGuest()).sid, await store.verify("shopper-login", { email, password: "secret1" }));
  const [author, other, moderator] = [await member("author@example.com"), await member("other@example.com"), await member(moderatorEmail)];
  await store.review(author.sid, "shopper-review", { productId, rating: 5, review: "A review to be reported." }, catalog);
  const [review] = await store.reviews(productId);
  await store.review(other.sid, "shopper-review-report", { productId, reviewId: review.id, reason: "spam" }, catalog);
  assert.equal((await store.reviews(productId, other.session.reviewerId))[0].reported, true);
  assert.equal((await store.reviews(productId, author.session.reviewerId))[0].reported, undefined);
  assert.equal((await store.reviewQueue()).waiting, 1);
  await store.deleteShopper(other.sid, "other@example.com");
  assert.equal((await store.reviewQueue()).waiting, 0);
  const seen = review.createdAt;
  await assert.rejects(store.moderate(moderator.sid, "hide", { productId, reviewId: review.id, reason: "spam", seen }, () => false), { status: 403 });
  await store.moderate(moderator.sid, "hide", { productId, reviewId: review.id, reason: "spam", seen }, () => true);
  assert.deepEqual(await store.reviews(productId), []);
  let state = await store.reviewQueue();
  assert.deepEqual(state.hidden.map((r) => [r.productId, r.id, r.hidden.reason]), [[productId, review.id, "spam"]]);
  assert.deepEqual(state.decisions.map((d) => [d.action, d.reason, d.moderator, d.reviewId]), [["hide", "spam", "Moderator", review.id]]);
  await store.deleteShopper(moderator.sid, moderatorEmail);
  await store.deleteShopper(author.sid, "author@example.com");
  state = await store.reviewQueue();
  assert.deepEqual(state.hidden, []);
  assert.deepEqual(state.decisions.map((d) => [d.action, d.moderator]), [["hide", null]], "the decision itself is kept");
  assert.doesNotMatch(await dump(), /Moderator|author@/);
});

test("moderators come from REVIEW_MODERATORS, and unusable entries are ignored", (t) => {
  const lines = [];
  t.mock.method(console, "warn", (line) => lines.push(line));
  assert.deepEqual(commerceConfig({}).moderators, []);
  assert.deepEqual(commerceConfig({ REVIEW_MODERATORS: " Ann@Example.com , bo@example.com," }).moderators, ["ann@example.com", "bo@example.com"]);
  assert.equal(lines.length, 0);
  assert.deepEqual(commerceConfig({ REVIEW_MODERATORS: "ann, bo@example.com" }).moderators, ["bo@example.com"]);
  assert.equal(JSON.parse(lines[0]).ignored, 1);
  assert.doesNotMatch(lines[0], /ann|bo@/);
});
