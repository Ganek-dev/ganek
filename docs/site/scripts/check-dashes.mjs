// Runs after astro build (package.json "build"): the configuration page is
// generated from .env.example, and Starlight's smartypants turns a bare "--"
// into an en dash, which breaks copy-paste of flags and the no-dash rule.
// sync-config.mjs refuses a "--" outside code before the build; this checks
// what the build actually printed.
import { readFileSync } from "node:fs";

const page = new URL("../dist/configuration/index.html", import.meta.url);
const html = readFileSync(page, "utf8");
const hits = [...html.matchAll(/.{0,60}[\u2013\u2014].{0,20}/g)].map((m) => m[0]);
if (hits.length) {
  console.error(`check-dashes: em or en dash in dist/configuration/index.html:\n${hits.join("\n")}`);
  process.exit(1);
}
console.log("check-dashes: no em or en dash on the configuration page");
