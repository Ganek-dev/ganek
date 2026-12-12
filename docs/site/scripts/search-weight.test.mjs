// node --test: runs before every docs build (package.json "build").
import assert from "node:assert/strict";
import { test } from "node:test";
import { bodyWeight, isOperationPage, titleWeight } from "../src/lib/search-weight.mjs";

const operation = "/api/operations/list_webhooks_api_v1_webhooks_get/";

test("only generated operation pages count as operation pages", () => {
  assert.equal(isOperationPage(operation), true);
  assert.equal(isOperationPage("/api/"), false);
  assert.equal(isOperationPage("/api-embed/"), false);
  assert.equal(isOperationPage("/self-hosting/"), false);
});

test("a guide body outweighs an operation page body", () => {
  assert.ok(Number(bodyWeight("/api-embed/")) > Number(bodyWeight(operation)));
  assert.ok(Number(bodyWeight(operation)) < 1);
});

test("guides keep the h1 weight, operation titles do not", () => {
  assert.equal(titleWeight("/api-embed/"), undefined);
  assert.ok(Number(titleWeight(operation)) < 1);
});
