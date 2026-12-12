// Runs after astro build (package.json "build"): the security schemes keep
// code-like keys in openapi.json (session, apiKey, webhookSecret), and the
// patch in patches/ prints their x-displayName instead. This fails the build
// when a raw key comes back as a heading or link text on an /api/ page, or
// when the plugin's "Security scheme type" line returns.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const KEYS = new Set(["session", "apiKey", "webhookSecret"]);
const root = fileURLToPath(new URL("../dist/api/", import.meta.url));

function* pages(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* pages(path);
    else if (entry.name === "index.html") yield path;
  }
}

const text = (html) => html.replace(/<[^>]+>/g, "").trim();
const failures = [];
let checked = 0;
for (const page of pages(root)) {
  checked += 1;
  const html = readFileSync(page, "utf8");
  for (const match of html.matchAll(/<(h[1-6]|a)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    if (KEYS.has(text(match[2]))) failures.push(`${page}: ${text(match[2])}`);
  }
  if (html.includes("Security scheme type")) failures.push(`${page}: Security scheme type`);
}
if (checked === 0 || failures.length) {
  console.error(`check-api-auth-names: raw scheme names on the API pages:\n${failures.join("\n") || "no pages built"}`);
  process.exit(1);
}
console.log(`check-api-auth-names: ${checked} API pages name their auth schemes plainly`);
