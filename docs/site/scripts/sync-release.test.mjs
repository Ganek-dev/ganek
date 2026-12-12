// node --test: runs before every docs build (package.json "build").
import assert from "node:assert/strict";
import { test } from "node:test";
import { releaseHref, releaseLabel } from "../src/lib/release-label.mjs";
import {
  releaseFromDescribe,
  resolveRelease,
  sameRelease,
  versionFromPyproject,
} from "./sync-release.mjs";

test("the tag commit is a release", () => {
  assert.deepEqual(releaseFromDescribe("v0.6.0\n"), { version: "0.6.0", channel: "release" });
});

test("a commit after the tag is main", () => {
  assert.deepEqual(releaseFromDescribe("v0.6.0-345-gaef9fcc\n"), {
    version: "0.6.0",
    channel: "main",
  });
});

test("describe output that is not a release tag is ignored", () => {
  assert.equal(releaseFromDescribe("nightly-3-gabc1234"), null);
  assert.equal(releaseFromDescribe(""), null);
});

test("pyproject version parses", () => {
  assert.equal(versionFromPyproject('[project]\nname = "x"\nversion = "0.6.0"\n'), "0.6.0");
  assert.equal(versionFromPyproject("[project]\n"), null);
});

test("git describe wins when pyproject matches the tag", () => {
  const described = { version: "0.6.0", channel: "main" };
  assert.deepEqual(resolveRelease(described, "0.6.0", null), described);
});

test("a pyproject bump above the latest tag is the release being cut", () => {
  const described = { version: "0.6.0", channel: "main" };
  assert.deepEqual(resolveRelease(described, "0.6.1", null), { version: "0.6.1", channel: "release" });
});

test("without tags the committed channel is kept for the same version", () => {
  const committed = { version: "0.6.0", channel: "main" };
  assert.deepEqual(resolveRelease(null, "0.6.0", committed), committed);
});

test("without tags a new pyproject version reads as a release", () => {
  const committed = { version: "0.6.0", channel: "main" };
  assert.deepEqual(resolveRelease(null, "0.6.1", committed), { version: "0.6.1", channel: "release" });
});

test("without any source nothing is resolved", () => {
  assert.equal(resolveRelease(null, null, { version: "0.6.0", channel: "main" }), null);
});

test("the drift guard compares version and channel", () => {
  assert.ok(sameRelease({ version: "0.6.0", channel: "main" }, { version: "0.6.0", channel: "main" }));
  assert.ok(!sameRelease({ version: "0.6.0", channel: "main" }, { version: "0.6.0", channel: "release" }));
  assert.ok(!sameRelease({ version: "0.6.0", channel: "main" }, null));
});

test("main builds say main and link the commits", () => {
  const release = { version: "0.6.0", channel: "main" };
  assert.equal(releaseLabel(release), "Docs for main (after v0.6.0)");
  assert.equal(releaseHref(release), "https://github.com/Ganek-dev/ganek/commits/main");
});

test("release builds name the release and link its tag", () => {
  const release = { version: "0.6.0", channel: "release" };
  assert.equal(releaseLabel(release), "Docs for Ganek v0.6.0");
  assert.equal(releaseHref(release), "https://github.com/Ganek-dev/ganek/releases/tag/v0.6.0");
});
