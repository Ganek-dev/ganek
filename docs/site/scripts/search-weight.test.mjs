// node --test: runs before every docs build (package.json "build"). The
// ranking itself is checked against the built index by search-rank.check.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { bodyWeight, isOperationPage, titleWeight, weightHeadings } from "../src/lib/search-weight.mjs";

const operation = "/api/operations/list_webhooks_api_v1_webhooks_get/";

test("only generated operation pages count as operation pages", () => {
  assert.equal(isOperationPage(operation), true);
  assert.equal(isOperationPage("/api/"), false);
  assert.equal(isOperationPage("/api-embed/"), false);
  assert.equal(isOperationPage("/self-hosting/"), false);
});

test("guide bodies keep the default weight, operation bodies count for little", () => {
  assert.equal(bodyWeight("/api-embed/"), undefined);
  assert.ok(Number(bodyWeight(operation)) < 0.2);
});

test("guides keep the h1 weight, operation titles do not", () => {
  assert.equal(titleWeight("/api-embed/"), undefined);
  assert.ok(Number(titleWeight(operation)) < 1);
});

test("guide headings h2-h4 get a weight above Pagefind's own", () => {
  const html = '<h2 id="webhooks">Webhooks</h2><h3>Retries</h3><h4 id="x">X</h4><h5>Y</h5><header>Z</header>';
  const out = weightHeadings(html, "/api-embed/");
  assert.match(out, /<h2 data-pagefind-weight="10" id="webhooks">/);
  assert.match(out, /<h3 data-pagefind-weight="9">/);
  assert.match(out, /<h4 data-pagefind-weight="8" id="x">/);
  assert.match(out, /<h5>Y/);
  assert.match(out, /<header>Z/);
});

test("operation pages keep their headings unweighted", () => {
  const html = "<h2>Responses</h2>";
  assert.equal(weightHeadings(html, operation), html);
});
