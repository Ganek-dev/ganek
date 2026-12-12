// node --test: runs before every docs build (package.json "build").
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dashRisks, inline, parseEnv, parseNotes, render } from "./sync-config.mjs";

test("VAR=value is one code span", () => {
  assert.equal(inline("set GANEK_COOKIE_SECURE=true."), "set `GANEK_COOKIE_SECURE=true`.");
});

test("VAR/NAME pairs are one code span", () => {
  assert.equal(
    inline("change GANEK_S3_ACCESS_KEY/SECRET_KEY and MINIO_ROOT_USER/PASSWORD"),
    "change `GANEK_S3_ACCESS_KEY/SECRET_KEY` and `MINIO_ROOT_USER/PASSWORD`",
  );
});

test("flags, paths and commands in backticks stay code", () => {
  assert.equal(inline("run compose with --profile clamav"), "run compose with `--profile` clamav");
  assert.equal(inline("run `docker compose --profile clamav up`"), "run `docker compose --profile clamav up`");
  assert.equal(inline("finds questions/ or /srv/questions"), "finds `questions/` or `/srv/questions`");
  assert.equal(inline("scripts/dev_seed.sh builds it."), "`scripts/dev_seed.sh` builds it.");
  assert.equal(inline("Unset = /c/<slug>."), "Unset = `/c/<slug>`.");
});

test("prose with capitals, numbers and placeholders stays prose", () => {
  assert.equal(inline("a self-hosted Sentry/GlitchTip"), "a self-hosted Sentry/GlitchTip");
  assert.equal(inline("binds 9000/9001 to localhost"), "binds 9000/9001 to localhost");
  assert.equal(inline("on <slug>.<this domain>"), "on &lt;slug&gt;.&lt;this domain&gt;");
});

test("a bare -- in prose is a dash risk, code and table rules are not", () => {
  const page = "---\ntitle: x\n---\n\n<!-- note -->\n|---|---|\nrun `--profile x`\nrun --profile x\n";
  assert.deepEqual(dashRisks(page), ["run --profile x"]);
});

test("a note replaces a prose-only section, a table section keeps its rows", () => {
  const env = "# ── A ──\nX_ONE=1   # one\n\n# ── Checklist ──\n# long list\n";
  const page = render(parseEnv(env), parseNotes("intro\n\n## Checklist\n\nSee the link.\n\n## A\n\nMore.\n"));
  assert.match(page, /\| `X_ONE` \| `1` \| One\. \|\n\nMore\./);
  assert.match(page, /## Checklist\n\nSee the link\.\n$/);
  assert.doesNotMatch(page, /long list/);
});

test("the committed page has one production checklist and no dash risks", () => {
  const page = readFileSync(new URL("../src/content/docs/configuration.md", import.meta.url), "utf8");
  assert.deepEqual(dashRisks(page), []);
  assert.match(page, /\/self-hosting\/#production-checklist/);
  assert.doesNotMatch(page, /^- HTTPS everywhere/m);
});
