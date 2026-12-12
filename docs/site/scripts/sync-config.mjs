// Builds src/content/docs/configuration.md from the repository's .env.example
// (the single source of every setting) plus src/configuration-notes.md (the
// hand-written intro and per-section notes). The output is committed because
// the docs image is built from docs/ alone and cannot see .env.example; when
// .env.example is out of reach the committed page is kept as it is.
// backend/tests/test_env_example.py fails when config.py has a setting that
// .env.example lacks, or when the committed page misses a variable.
//
// .env.example format:
//   # ── Section ──────          starts a section (an H2)
//   VAR=value   # description    an active variable
//   #VAR=value  # description    an optional one; the value shown is its default
//               # more text      indented "#" lines continue the description
//   # Some prose                 a paragraph above the next table ("#" alone
//                                splits paragraphs; "#   " lines make a list)
//   [default: ...] in a description names a default that differs from the value
//   (markdown, so `code` stays code).
// A section without variables that has a note in configuration-notes.md shows
// the note in place of its .env.example prose (the production checklist keeps a
// copy in the file for operators, the site keeps one on /self-hosting/).
// Starlight's smartypants turns a bare "--" into an en dash, so every flag,
// command, path and VAR=value lands in a code span, and a "--" left in prose
// fails the sync (scripts/check-dashes.mjs re-checks the built page).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "..", "..", "..", ".env.example");
const notesFile = join(here, "..", "src", "configuration-notes.md");
const target = join(here, "..", "src", "content", "docs", "configuration.md");

const SECTION = /^# ──\s*(.+?)\s*─*$/;
const VARIABLE = /^(#)?([A-Z][A-Z0-9_]*)=(\S*)\s*(?:#\s?(.*))?$/;
const CONTINUATION = /^\s+#\s?(.*)$/;
const PROSE = /^#(?: (.*))?$/;
const DEFAULT = /\[default:\s*([^\]]+)\]\s*/;

export function parseEnv(text) {
  const sections = [];
  let section = null;
  let last = null;
  for (const [index, raw] of text.split("\n").entries()) {
    const line = raw.trimEnd();
    const where = `.env.example:${index + 1}`;
    let match;
    if ((match = line.match(SECTION))) {
      section = { title: match[1], items: [] };
      sections.push(section);
      last = null;
    } else if (!section) {
      continue; // the preamble above the first section explains the file itself
    } else if ((match = line.match(VARIABLE))) {
      last = { type: "var", name: match[2], value: match[3], optional: Boolean(match[1]), text: [match[4] ?? ""] };
      section.items.push(last);
    } else if ((match = line.match(CONTINUATION))) {
      if (!last || last.type !== "var") throw new Error(`${where}: indented comment with no variable above it`);
      last.text.push(match[1]);
    } else if ((match = line.match(PROSE))) {
      if (!last || last.type !== "prose") {
        last = { type: "prose", lines: [] };
        section.items.push(last);
      }
      last.lines.push(match[1] ?? "");
    } else if (line.trim() === "") {
      last = null;
    } else {
      throw new Error(`${where}: cannot read ${JSON.stringify(line)}`);
    }
  }
  for (const s of sections) {
    for (const item of s.items) {
      if (item.type !== "var") continue;
      let text = item.text.map((t) => t.trim()).filter(Boolean).join(" ");
      const override = text.match(DEFAULT);
      text = text.replace(DEFAULT, "").trim();
      if (!text) throw new Error(`.env.example: ${item.name} has no description`);
      item.description = text;
      item.default = override ? override[1].trim() : null;
    }
  }
  return sections;
}

// Inline formatting outside code spans: URLs, variable names (with a /NAME
// sibling or an =value), paths and command-line flags become code; angle
// brackets and pipes are escaped for the table.
const CODE = new RegExp(
  [
    /[a-z][a-z+]*:\/\/[^\s,;)]+[^\s,;).]/.source, // URL
    /\$\{[A-Z_]+\}\S*/.source, // ${VAR}/path
    /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+(?:\/[A-Z][A-Z0-9_]*)*(?:=[^\s,;)]*[^\s,;).])?/.source, // VAR, VAR/VAR, VAR=value
    /(?<![\w.:\/])\/[a-z0-9_.][a-z0-9_.<>\/-]*[a-z0-9_\/>-]/.source, // /absolute/path
    /\b[a-z][a-z0-9_-]*\/(?:[a-z0-9_.<>\/-]*[a-z0-9_\/>-])?/.source, // relative/path
    /(?<![\w-])--[a-z][a-z0-9-]*/.source, // --flag
  ].join("|"),
  "g",
);

export function inline(text) {
  return text
    .split(/(`[^`]*`)/)
    .map((part, i) => {
      if (i % 2 === 1) return part.replace(/\|/g, "\\|");
      return part
        .replace(CODE, (m) => `\u0000${m}\u0001`)
        .split(/(\u0000[^\u0001]*\u0001)/)
        .map((bit) =>
          bit.startsWith("\u0000")
            ? "`" + bit.slice(1, -1) + "`"
            : bit.replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\|/g, "\\|"),
        )
        .join("");
    })
    .join("");
}

function sentence(text) {
  const out = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?]$/.test(out) ? out : `${out}.`;
}

function defaultCell(item) {
  if (item.default) return inline(item.default);
  return item.value ? "`" + item.value + "`" : "unset";
}

function prose(lines) {
  const paragraphs = [];
  let current = [];
  for (const line of lines) {
    if (line.trim() === "") {
      if (current.length) paragraphs.push(current);
      current = [];
    } else current.push(line);
  }
  if (current.length) paragraphs.push(current);
  return paragraphs.map((p) => {
    if (!p.some((l) => /^\s{2,}/.test(l))) return inline(p.map((l) => l.trim()).join(" "));
    const items = [];
    for (const l of p) {
      if (/^\s{2,}/.test(l) && items.length) items[items.length - 1] += ` ${l.trim()}`;
      else items.push(l.trim());
    }
    return items.map((item) => `- ${inline(item)}`).join("\n");
  });
}

export function parseNotes(text) {
  const parts = text.split(/^## /m);
  const notes = new Map();
  for (const part of parts.slice(1)) {
    const newline = part.indexOf("\n");
    notes.set(part.slice(0, newline).trim(), part.slice(newline + 1).trim());
  }
  return { intro: parts[0].trim(), notes };
}

export function render(sections, { intro, notes }) {
  const titles = new Set(sections.map((s) => s.title));
  for (const title of notes.keys()) {
    if (!titles.has(title)) throw new Error(`configuration-notes.md: "## ${title}" matches no .env.example section`);
  }
  const out = [
    "---",
    "title: Configuration",
    "description: Every Ganek environment variable, grouped, with defaults.",
    "editUrl: https://github.com/Ganek-dev/ganek/edit/main/.env.example",
    "sidebar: { order: 2 }",
    "---",
    "",
    "<!-- Generated by docs/site/scripts/sync-config.mjs from .env.example and src/configuration-notes.md. Edit those, then run pnpm sync. -->",
    "",
  ];
  if (intro) out.push(intro, "");
  for (const section of sections) {
    out.push(`## ${section.title}`, "");
    const note = notes.get(section.title);
    const replaced = note && section.items.every((item) => item.type === "prose");
    let table = false;
    for (const item of replaced ? [] : section.items) {
      if (item.type === "prose") {
        table = false;
        if (out[out.length - 1] !== "") out.push("");
        for (const paragraph of prose(item.lines)) out.push(paragraph, "");
        continue;
      }
      if (!table) {
        if (out[out.length - 1] !== "") out.push("");
        out.push("| Variable | Default | What it does |", "|---|---|---|");
        table = true;
      }
      out.push(`| \`${item.name}\` | ${defaultCell(item)} | ${sentence(inline(item.description))} |`);
    }
    if (table) out.push("");
    if (note) out.push(note, "");
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

// Lines of the page where smartypants would print an en or em dash: a "--"
// outside code, the frontmatter fences, table rules and the HTML comment.
export function dashRisks(page) {
  return page
    .replace(/^---\n[\s\S]*?\n---\n/, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .split("\n")
    .filter((line) => !/^\|[-|: ]+\|$/.test(line))
    .filter((line) => /--|[\u2013\u2014]/.test(line.replace(/`[^`]*`/g, "")));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!existsSync(source)) {
    console.log("sync-config: .env.example not in reach (docs-only build), keeping the committed configuration page");
  } else {
    const page = render(parseEnv(readFileSync(source, "utf8")), parseNotes(readFileSync(notesFile, "utf8")));
    const risks = dashRisks(page);
    if (risks.length) {
      throw new Error(
        `configuration page: an em or en dash, or a "--" outside code that smartypants turns into one; ` +
          `put flags and commands in backticks in .env.example:\n${risks.join("\n")}`,
      );
    }
    writeFileSync(target, page);
    console.log("sync-config: configuration page generated from .env.example");
  }
}
