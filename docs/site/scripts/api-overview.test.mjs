// node --test: runs before every docs build (package.json "build").
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  API_OVERVIEW_TITLE,
  addOperationSummaries,
  isApiListPage,
  isApiOverview,
  retitleRoute,
  summariesFromSidebar,
} from "../src/lib/api-overview.mjs";

const link = (label, href) => ({ type: "link", label, href, isCurrent: false, attrs: {} });
const group = (label, entries) => ({ type: "group", label, entries, collapsed: true });

const sidebar = [
  group("Run it", [link("Quickstart", "/quickstart/")]),
  group("API reference", [
    link("Overview", "/api/"),
    group("Jobs", [
      link("Overview", "/api/operations/tags/jobs/"),
      link("List jobs", "/api/operations/list_jobs/"),
      link("Delete <draft> & job", "/api/operations/delete_job/"),
    ]),
  ]),
];

// The markup starlight-openapi 0.27 renders for one overview row.
const row = (href, path) =>
  `<div class="sl-openapi-overview-navigation-link" data-astro-cid-r4wfqayn>` +
  `<div class="sl-openapi-operation-method-badge get" data-astro-cid-ogkqlo7y>GET</div>` +
  `<span class="sl-openapi-overview-navigation-link-content" data-astro-cid-r4wfqayn>` +
  `<a href="${href}" data-astro-cid-r4wfqayn>${path}</a></span></div>`;

test("the overview and tag pages are list pages, operation pages are not", () => {
  assert.equal(isApiOverview("/api/"), true);
  assert.equal(isApiOverview("/api/operations/tags/jobs/"), false);
  assert.equal(isApiListPage("/api/"), true);
  assert.equal(isApiListPage("/api/operations/tags/jobs/"), true);
  assert.equal(isApiListPage("/api/operations/list_jobs/"), false);
  assert.equal(isApiListPage("/api-embed/"), false);
});

test("summaries come from operation links only", () => {
  const summaries = summariesFromSidebar(sidebar);
  assert.deepEqual([...summaries.keys()], ["/api/operations/list_jobs/", "/api/operations/delete_job/"]);
  assert.equal(summaries.get("/api/operations/list_jobs/"), "List jobs");
});

test("every known row gets its summary inside the link, escaped", () => {
  const html =
    row("/api/operations/list_jobs/", "/api/v1/jobs") +
    row("/api/operations/delete_job/", "/api/v1/jobs/{id}") +
    row("/api/operations/unknown/", "/api/v1/unknown");
  const out = addOperationSummaries(html, summariesFromSidebar(sidebar));
  assert.match(
    out,
    /<a href="\/api\/operations\/list_jobs\/" data-astro-cid-r4wfqayn><span class="ganek-api-summary">List jobs<\/span> \/api\/v1\/jobs<\/a>/,
  );
  assert.match(out, /<span class="ganek-api-summary">Delete &lt;draft&gt; &amp; job<\/span>/);
  assert.equal(out.match(/ganek-api-summary/g).length, 2);
  assert.ok(out.includes(row("/api/operations/unknown/", "/api/v1/unknown")));
});

test("the overview is retitled in the entry, <title> and og:title", () => {
  const route = {
    entry: { data: { title: "Overview" } },
    head: [
      { tag: "title", content: "Overview | Ganek docs" },
      { tag: "meta", attrs: { property: "og:title", content: "Overview" } },
      { tag: "meta", attrs: { name: "description", content: "Overview of things" } },
    ],
  };
  retitleRoute(route, API_OVERVIEW_TITLE);
  assert.equal(route.entry.data.title, "API reference");
  assert.equal(route.head[0].content, "API reference | Ganek docs");
  assert.equal(route.head[1].attrs.content, "API reference");
  assert.equal(route.head[2].attrs.content, "Overview of things");
});
