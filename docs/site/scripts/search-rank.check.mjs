// node --test, after astro build (package.json "build"): queries the built
// Pagefind index in dist/ the way the search box does, with the site's
// ranking (src/lib/search-weight.mjs), and checks that the guide that owns a
// topic comes first. Pagefind's runtime is the browser bundle in
// dist/pagefind/, so a throwaway local server hands it its index files.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SEARCH_RANKING } from "../src/lib/search-weight.mjs";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
let server;
let pagefind;

before(async () => {
  server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    try {
      if (path.includes("..")) throw new Error("outside dist");
      res.end(await readFile(dist + path.slice(1)));
    } catch {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  pagefind = await import(pathToFileURL(`${dist}pagefind/pagefind.js`).href);
  await pagefind.options({
    basePath: `http://127.0.0.1:${server.address().port}/pagefind/`,
    ranking: SEARCH_RANKING,
  });
  await pagefind.init();
});

after(async () => {
  await pagefind?.destroy?.();
  server?.close();
});

/** The top results as site paths, each with its best-scoring section. */
async function search(query, count = 3) {
  const { results } = await pagefind.search(query);
  const pages = await Promise.all(results.slice(0, count).map((r) => r.data()));
  return pages.map((page) => {
    const sections = [...page.sub_results].sort((a, b) => weight(b) - weight(a));
    return { url: local(page.url), section: sections[0] ? local(sections[0].url) : undefined };
  });
}

const weight = (sub) => (sub.weighted_locations ?? []).reduce((sum, loc) => sum + loc.weight, 0);
const local = (url) => url.replace(/^https?:\/\/[^/]+/, "");

for (const query of ["webhook", "webhooks"]) {
  test(`"${query}" opens the webhooks section of the API guide`, async () => {
    const [first] = await search(query);
    assert.equal(first.url, "/api-embed/");
    assert.equal(first.section, "/api-embed/#webhooks");
  });
}

test('"api key" opens the API keys section of the API guide', async () => {
  const [first] = await search("api key");
  assert.equal(first.url, "/api-embed/");
  assert.equal(first.section, "/api-embed/#api-keys");
});

test('"extra time" opens the jobs and applicants guide', async () => {
  const [first] = await search("extra time");
  assert.equal(first.url, "/jobs-and-applicants/");
  assert.equal(first.section, "/jobs-and-applicants/#extra-time-on-the-quiz");
});

test('"interview" opens the interviews section of the hiring round guide', async () => {
  const [first] = await search("interview");
  assert.equal(first.url, "/hiring-round/");
  assert.equal(first.section, "/hiring-round/#interviews");
});

test('"quiz" opens the hiring round guide', async () => {
  const [first] = await search("quiz");
  assert.equal(first.url, "/hiring-round/");
});

test('"list webhooks" still finds the List webhooks operation', async () => {
  const top = await search("list webhooks");
  assert.ok(
    top.some((r) => r.url === "/api/operations/list_webhooks_api_v1_webhooks_get/"),
    `List webhooks not in the top 3: ${top.map((r) => r.url).join(", ")}`,
  );
});
