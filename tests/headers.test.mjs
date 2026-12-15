import { test } from "node:test";
import assert from "node:assert/strict";
import { layout } from "../src/templates/components.mjs";
import { customerReviews } from "../src/templates/reviews.mjs";

test("templates need no inline styles or scripts", () => {
  const product = { id: "p", rating: 3.94, ratingCount: 2 };
  const html = layout({ title: "T", description: "D", content: customerReviews({ product, reviews: { items: [] } }), demo: true });
  assert.match(html, /3\.94 out of 5 stars/);
  assert.doesNotMatch(html, /\sstyle=|<style|<script>|\son\w+=/);
});
