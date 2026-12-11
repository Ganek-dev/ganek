// Copies docs/compliance/*.md (the single source of truth, linked from the
// README, CONTRIBUTING and .env.example) into the Starlight content tree with
// the frontmatter Starlight needs. Sibling links become site routes; the edit
// link points at the original file (labelled "Suggest a correction" by
// src/components/EditLink.astro). Output is gitignored.
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "..", "..", "compliance");
const target = join(here, "..", "src", "content", "docs", "compliance");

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

// The pages are documents to fill in and keep, so each one (not the
// overview) opens with a link to its plain Markdown source on GitHub.
function download(file) {
  if (file === "README.md") return "";
  const raw = `https://raw.githubusercontent.com/Ganek-dev/ganek/main/docs/compliance/${file}`;
  return [
    ":::tip[Use this document]",
    `[Download this template](${raw}) as Markdown (\`${file}\`). It opens in any text editor or word processor; fill in your details and keep the copy with your records.`,
    ":::",
    "",
    "",
  ].join("\n");
}

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });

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
}
console.log(`synced ${files.length} compliance pages`);
