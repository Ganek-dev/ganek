// node --test: runs before every docs build (package.json "build").
import assert from "node:assert/strict";
import { test } from "node:test";
import { API_GROUP_LABEL, isApiPage, sidebarForPage } from "../src/lib/sidebar-topics.mjs";

const link = (label, href, isCurrent = false) => ({
  type: "link",
  label,
  href,
  isCurrent,
  badge: undefined,
  attrs: {},
});
const group = (label, entries, collapsed = false) => ({
  type: "group",
  label,
  entries,
  collapsed,
  badge: undefined,
});

const sidebar = () => [
  group("Run it", [link("Quickstart", "/quickstart/"), link("Configuration", "/configuration/")]),
  group("Compliance pack", [link("Overview", "/compliance/")], true),
  group(API_GROUP_LABEL, [
    link("Overview", "/api/"),
    group("Jobs", [link("List jobs", "/api/operations/list_jobs/")], true),
    group("Webhooks", [link("List webhooks", "/api/operations/list_webhooks/")], true),
  ]),
];

const links = (entries) =>
  entries.flatMap((e) => (e.type === "group" ? links(e.entries) : [e]));

test("only /api/ pages belong to the API reference", () => {
  assert.equal(isApiPage("/api/"), true);
  assert.equal(isApiPage("/api/operations/list_jobs/"), true);
  assert.equal(isApiPage("/api-embed/"), false);
  assert.equal(isApiPage("/quickstart/"), false);
});

test("a guide page shows the API reference as one link to its overview", () => {
  const result = sidebarForPage("/quickstart/", sidebar());
  const api = result.at(-1);
  assert.equal(api.type, "link");
  assert.equal(api.label, API_GROUP_LABEL);
  assert.equal(api.href, "/api/");
  assert.equal(api.isCurrent, false);
  assert.equal(links(result).filter((l) => l.href.startsWith("/api/operations/")).length, 0);
});

test("a guide page keeps its own groups as they are", () => {
  const input = sidebar();
  const result = sidebarForPage("/quickstart/", input);
  assert.deepEqual(result.slice(0, 2), input.slice(0, 2));
});

test("an /api/ page keeps every operation link and collapses the guides", () => {
  const result = sidebarForPage("/api/operations/list_jobs/", sidebar());
  assert.equal(links(result).filter((l) => l.href.startsWith("/api/operations/")).length, 2);
  assert.equal(result[0].collapsed, true);
  assert.equal(result[1].collapsed, true);
  assert.equal(result.at(-1).type, "group");
});

test("the input sidebar is not changed", () => {
  const input = sidebar();
  const before = JSON.stringify(input);
  sidebarForPage("/quickstart/", input);
  sidebarForPage("/api/", input);
  assert.equal(JSON.stringify(input), before);
});
