// node --test: runs before every docs build (package.json "build").
import assert from "node:assert/strict";
import { test } from "node:test";
import { download, downloadFile, downloadLabel, releaseLine } from "./sync-compliance.mjs";

test("templates and the other documents get their own download label", () => {
  assert.equal(downloadLabel("dpia-template.md"), "Download the template");
  assert.equal(downloadLabel("records-of-processing-template.md"), "Download the template");
  assert.equal(downloadLabel("self-hosting-gdpr-guide.md"), "Download the guide");
  assert.equal(downloadLabel("breach-runbook.md"), "Download the runbook");
  assert.equal(downloadLabel("telemetry-legitimate-interests.md"), "Download the assessment");
  assert.equal(downloadLabel("ai-act-statement.md"), "Download the statement");
});

test("the download link is same-origin and saves under the document's name", () => {
  const block = download("breach-runbook.md");
  assert.match(
    block,
    /<a class="compliance-download" href="\/compliance\/files\/breach-runbook\.md" download="breach-runbook\.md">Download the runbook<\/a>/,
  );
  assert.doesNotMatch(block, /raw\.githubusercontent\.com/);
  assert.doesNotMatch(block, /fill in your details/i);
  assert.match(download("dpia-template.md"), /Fill in your details/);
});

test("the overview has no download", () => {
  assert.equal(download("README.md"), "");
});

test("each downloaded file opens with the release label line", () => {
  const release = { version: "0.6.0", channel: "release" };
  assert.equal(
    releaseLine(release, "dpia-template.md"),
    "> Docs for Ganek v0.6.0. Source: https://ganek.dev/compliance/dpia-template/",
  );
  const file = downloadFile("# DPIA\n\nBody\n", { version: "0.6.0", channel: "main" }, "dpia-template.md");
  assert.ok(file.startsWith("> Docs for main (after v0.6.0). Source: "));
  assert.ok(file.endsWith("# DPIA\n\nBody\n"));
});

test("no em or en dash in the generated copy", () => {
  for (const f of ["dpia-template.md", "ai-act-statement.md"]) {
    assert.doesNotMatch(download(f), /[\u2013\u2014]/);
  }
});
