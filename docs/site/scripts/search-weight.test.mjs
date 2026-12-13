// node --test: runs before every docs build (package.json "build"). The
// ranking itself is checked against the built index by search-rank.check.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bodyWeight,
  ignoreHeadingBadges,
  isOperationPage,
  keywordsMeta,
  SEARCH_RANKING,
  titleWeight,
  weightHeadings,
  weightSettingNames,
} from "../src/lib/search-weight.mjs";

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

test("the API overview and tag pages count for less than a guide", () => {
  assert.ok(Number(bodyWeight("/api/")) < 1);
  assert.ok(Number(bodyWeight("/api/operations/tags/health/")) < 1);
});

test("guide table header cells count above body text", () => {
  const out = weightHeadings("<table><thead><tr><th>Scope</th><th>Endpoints</th></tr></thead></table>", "/api-embed/");
  assert.equal(out.match(/<th data-pagefind-weight="3">/g).length, 2);
  assert.equal(weightHeadings("<th>Name</th>", operation), "<th>Name</th>");
});

test("a badge inside a heading is left out of the index", () => {
  const html =
    '<h2 data-pagefind-weight="10" id="overview" class="sl-openapi-heading">API reference <span class="sl-badge default large">main after v0.6.0</span></h2><p><span class="sl-badge">GET</span></p>';
  const out = ignoreHeadingBadges(html);
  assert.match(out, /API reference <span data-pagefind-ignore class="sl-badge default large">main after v0\.6\.0<\/span><\/h2>/);
  assert.match(out, /<p><span class="sl-badge">GET/);
});

test("setting names weigh like headings on the configuration page only", () => {
  const html = "<tr>\n<td><code dir=\"auto\">GANEK_SECRET_KEY</code></td>\n<td>none</td>\n</tr>";
  assert.match(weightSettingNames(html, "/configuration/"), /<tr>\n<td data-pagefind-weight="6"><code dir="auto">GANEK_SECRET_KEY/);
  assert.match(weightSettingNames(html, "/configuration/"), /<td>none<\/td>/);
  assert.equal(weightSettingNames(html, "/self-hosting/"), html);
});

test("keywords go to the quickstart only, and the ranking weighs them", () => {
  assert.equal(keywordsMeta("/quickstart/"), "keywords:health check");
  assert.equal(keywordsMeta("/quickstart"), "keywords:health check");
  assert.equal(keywordsMeta("/api-embed/"), undefined);
  assert.ok(!keywordsMeta("/quickstart/").slice("keywords:".length).includes(","));
  assert.ok(SEARCH_RANKING.metaWeights.keywords > 0);
});
