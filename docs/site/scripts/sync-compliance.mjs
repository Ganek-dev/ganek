// Copies docs/compliance/*.md (the single source of truth, linked from the
// README, CONTRIBUTING and .env.example) into the Starlight content tree with
// the frontmatter Starlight needs. Sibling links become site routes; the edit
// link points at the original file (labelled "Suggest a correction" by
// src/components/EditLink.astro). Each document is also copied, as the
// download, to public/compliance/files/ with the release label line on top,
// so the file a DPO saves is served by ganek.dev and matches the build.
// Output is gitignored.
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { releaseLabel } from "../src/lib/release-label.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "..", "..", "compliance");
const target = join(here, "..", "src", "content", "docs", "compliance");
const filesTarget = join(here, "..", "public", "compliance", "files");
const FILES_ROUTE = "/compliance/files/";

const ORDER = [
  "README.md",
  "self-hosting-gdpr-guide.md",
  "dpia-template.md",
  "records-of-processing-template.md",
  "breach-runbook.md",
  "telemetry-legitimate-interests.md",
  "ai-act-statement.md",
];

// Sidebar labels: the H1s are long and wrap to two lines in the sidebar.
const LABELS = {
  "README.md": "Overview",
  "self-hosting-gdpr-guide.md": "GDPR guide",
  "dpia-template.md": "DPIA template",
  "records-of-processing-template.md": "Art. 30 records",
  "breach-runbook.md": "Breach runbook",
  "telemetry-legitimate-interests.md": "Telemetry LIA",
  "ai-act-statement.md": "AI Act statement",
};

function route(file) {
  return file === "README.md" ? "/compliance/" : `/compliance/${basename(file, ".md")}/`;
}

// The copies are gitignored, so Starlight finds no history for them: carry
// the source file's last commit date instead. Without git (the docs image)
// the page shows no date rather than a wrong one.
function lastCommit(file) {
  const result = spawnSync("git", ["log", "-1", "--format=%cI", "--", file], {
    cwd: source,
    encoding: "utf8",
  });
  const date = result.error || result.status !== 0 ? "" : result.stdout.trim();
  return date === "" ? null : date;
}

// What each document is, for its download label. Only the DPIA and the
// records of processing are templates to fill in; the rest are read and kept.
const KINDS = {
  "dpia-template.md": "template",
  "records-of-processing-template.md": "template",
  "self-hosting-gdpr-guide.md": "guide",
  "breach-runbook.md": "runbook",
  "telemetry-legitimate-interests.md": "assessment",
  "ai-act-statement.md": "statement",
};

export function downloadLabel(file) {
  return `Download the ${KINDS[file] ?? "document"}`;
}

/** The release line every downloaded file opens with. */
export function releaseLine(release, file) {
  return `> ${releaseLabel(release)}. Source: https://ganek.dev${route(file)}`;
}

/** The downloadable copy: the release line, then the document as written. */
export function downloadFile(raw, release, file) {
  return `${releaseLine(release, file)}\n\n${raw}`;
}

// The pages are documents to keep, so each one (not the overview) opens
// with a same-origin link to its Markdown copy. The download attribute makes
// the browser save it under its own name instead of showing plain text.
export function download(file) {
  if (file === "README.md") return "";
  const use =
    KINDS[file] === "template"
      ? "Fill in your details and keep the copy with your records."
      : "Keep a copy with your records.";
  return [
    ":::tip[Use this document]",
    `${use} The file is plain Markdown and opens in any text editor or word processor.`,
    "",
    `<a class="compliance-download" href="${FILES_ROUTE}${file}" download="${file}">${downloadLabel(file)}</a> (\`${file}\`)`,
    ":::",
    "",
    "",
  ].join("\n");
}

function main() {
  const release = JSON.parse(readFileSync(join(here, "..", "src", "release.json"), "utf8"));

  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  rmSync(filesTarget, { recursive: true, force: true });
  mkdirSync(filesTarget, { recursive: true });

  const files = readdirSync(source).filter((f) => f.endsWith(".md"));
  for (const file of files) {
    const raw = readFileSync(join(source, file), "utf8");
    const lines = raw.split("\n");
    const h1 = lines.findIndex((l) => l.startsWith("# "));
    if (h1 === -1) throw new Error(`${file}: no H1`);
    const title = lines[h1].slice(2).trim();
    const body = [...lines.slice(0, h1), ...lines.slice(h1 + 1)]
      .join("\n")
      .replace(/\]\((?:\.\/)?([A-Za-z0-9-]+\.md)(#[^)]*)?\)/g, (_m, name, hash) => `](${route(name)}${hash ?? ""})`);
    const order = ORDER.indexOf(file);
    const updated = lastCommit(file);
    const front = [
      "---",
      `title: ${JSON.stringify(title)}`,
      `editUrl: https://github.com/Ganek-dev/ganek/edit/main/docs/compliance/${file}`,
      `sidebar: { order: ${order === -1 ? 99 : order}${LABELS[file] ? `, label: ${JSON.stringify(LABELS[file])}` : ""} }`,
      ...(updated ? [`lastUpdated: ${updated}`] : []),
      "---",
      "",
    ].join("\n");
    const out = file === "README.md" ? "index.md" : file;
    writeFileSync(join(target, out), front + download(file) + body.trimStart());
    if (file !== "README.md") writeFileSync(join(filesTarget, file), downloadFile(raw, release, file));
  }
  console.log(`synced ${files.length} compliance pages and their downloads`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
