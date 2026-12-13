// node --test: runs before every docs build (package.json "build").
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  API_OVERVIEW_TITLE,
  addOperationSummaries,
  isApiListPage,
  isApiOverview,
  isApiTagPage,
  paginationInTag,
  removeOverviewHeading,
  removeOverviewMeta,
  replaceOperationList,
  retitleRoute,
  summariesFromSidebar,
  tagDescriptions,
  tagForPage,
  tagGroupsFromSidebar,
  tagIndexHtml,
  tagPageTitle,
  tocWithoutOverview,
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

// Two tags, so Previous/Next can be checked at the border between them.
const twoTags = [
  group("Run it", [link("Quickstart", "/quickstart/")]),
  group("API reference", [
    link("Overview", "/api/"),
    group("Jobs", [
      link("Overview", "/api/operations/tags/jobs/"),
      link("List jobs", "/api/operations/list_jobs/"),
      link("Delete job", "/api/operations/delete_job/"),
    ]),
    group("Webhooks", [
      link("Overview", "/api/operations/tags/webhooks/"),
      link("List webhooks", "/api/operations/list_webhooks/"),
    ]),
  ]),
];

test("tag groups come from the sidebar groups that start with a tag page", () => {
  const tags = tagGroupsFromSidebar(twoTags);
  assert.deepEqual(
    tags.map((tag) => [tag.name, tag.href, tag.links.length]),
    [
      ["Jobs", "/api/operations/tags/jobs/", 3],
      ["Webhooks", "/api/operations/tags/webhooks/", 2],
    ],
  );
  assert.equal(isApiTagPage("/api/operations/tags/jobs/"), true);
  assert.equal(isApiTagPage("/api/operations/list_jobs/"), false);
});

test("a page finds its tag, with or without the trailing slash", () => {
  assert.equal(tagForPage("/api/operations/tags/webhooks/", twoTags).name, "Webhooks");
  assert.equal(tagForPage("/api/operations/delete_job", twoTags).name, "Jobs");
  assert.equal(tagForPage("/api/", twoTags), undefined);
  assert.equal(tagPageTitle("Webhooks"), "Webhooks API");
});

test("Previous and Next stay inside the tag", () => {
  const lastJob = paginationInTag("/api/operations/delete_job/", twoTags);
  assert.equal(lastJob.prev.href, "/api/operations/list_jobs/");
  assert.equal(lastJob.next, undefined);
  const tagPage = paginationInTag("/api/operations/tags/webhooks/", twoTags);
  assert.equal(tagPage.prev, undefined);
  assert.equal(tagPage.next.href, "/api/operations/list_webhooks/");
  assert.equal(tagPage.next.isCurrent, false);
  const firstJob = paginationInTag("/api/operations/list_jobs/", twoTags);
  assert.equal(firstJob.prev.href, "/api/operations/tags/jobs/");
  assert.equal(paginationInTag("/api/", twoTags), undefined);
  assert.equal(paginationInTag("/quickstart/", twoTags), undefined);
});

test("the tag index lists each tag with its count and description, escaped", () => {
  const html = tagIndexHtml(
    tagGroupsFromSidebar(twoTags),
    tagDescriptions({ tags: [{ name: "Jobs", description: "Roles <and> quizzes." }] }),
  );
  assert.match(html, /^<ul class="ganek-api-tags not-content">/);
  assert.match(html, /<a href="\/api\/operations\/tags\/jobs\/"><span class="ganek-api-tag-name">Jobs<\/span>/);
  assert.match(html, /2 operations<\/span><\/a><p>Roles &lt;and&gt; quizzes.<\/p>/);
  assert.match(html, /1 operation<\/span><\/a><\/li>/);
});

const headingWrapper = (id, text) =>
  `<div class="sl-heading-wrapper level-h2"><h2 data-pagefind-weight="10" id="${id}" class="sl-openapi-heading">${text}</h2>` +
  `<a class="sl-anchor-link" href="#${id}"><span class="sr-only">Section titled ${text}</span></a></div>`;

test("the operation list becomes its heading plus the tag index", () => {
  const list =
    `<div class="sl-openapi-overview-navigation" data-astro-cid-x>${headingWrapper("operations", "Operations")}` +
    `<div class="sl-openapi-overview-navigation-links not-content">${row("/api/operations/list_jobs/", "/api/v1/jobs")}</div></div>`;
  const out = replaceOperationList(`<p>intro</p>${list}<h2 id="authentication">Auth</h2>`, "<ul>TAGS</ul>");
  assert.equal(out, `<p>intro</p>${headingWrapper("operations", "Operations")}<ul>TAGS</ul><h2 id="authentication">Auth</h2>`);
  assert.equal(replaceOperationList("<p>none</p>", "<ul>TAGS</ul>"), "<p>none</p>");
});

test("the H2 that repeats the title and the Information box go", () => {
  const html =
    headingWrapper("overview", 'API reference <span class="sl-badge">main after v0.6.0</span>') +
    `<div class="sl-openapi-markdown"><p>intro</p></div>` +
    `<div class="sl-openapi-overview-meta" data-astro-cid-y><article><div class="body"><ul><li>3.1.0</li></ul></div></article></div>` +
    headingWrapper("operations", "Operations");
  const out = removeOverviewMeta(removeOverviewHeading(html));
  assert.equal(out, `<div class="sl-openapi-markdown"><p>intro</p></div>${headingWrapper("operations", "Operations")}`);
  assert.equal(removeOverviewHeading("<p>x</p>"), "<p>x</p>");
});

test("the table of contents drops the overview heading only", () => {
  const toc = { minHeadingLevel: 2, maxHeadingLevel: 3, items: [{ slug: "_top" }, { slug: "overview" }, { slug: "operations" }] };
  assert.deepEqual(
    tocWithoutOverview(toc).items.map((item) => item.slug),
    ["_top", "operations"],
  );
  assert.equal(tocWithoutOverview(undefined), undefined);
});
