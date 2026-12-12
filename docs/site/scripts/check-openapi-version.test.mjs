import assert from "node:assert/strict";
import { test } from "node:test";

import { apiVersion } from "../src/lib/release-label.mjs";
import { openapiVersionMismatch } from "./check-openapi-version.mjs";

const main = { version: "0.6.0", channel: "main" };
const tag = { version: "0.6.1", channel: "release" };

test("a main build names main after the release, never the bare version", () => {
  assert.equal(apiVersion(main), "main after v0.6.0");
});

test("a tag build names the tag", () => {
  assert.equal(apiVersion(tag), "0.6.1");
});

test("a schema that matches the release passes", () => {
  assert.equal(openapiVersionMismatch({ info: { version: "main after v0.6.0" } }, main), null);
  assert.equal(openapiVersionMismatch({ info: { version: "0.6.1" } }, tag), null);
});

test("a deliberate mismatch fails", () => {
  assert.match(openapiVersionMismatch({ info: { version: "0.6.0" } }, main), /main after v0\.6\.0/);
  assert.match(openapiVersionMismatch({ info: { version: "0.6.0" } }, tag), /0\.6\.1/);
  assert.ok(openapiVersionMismatch({ info: {} }, tag));
});
