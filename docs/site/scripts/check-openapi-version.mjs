// Fails the docs build when the API reference (public/openapi.json) names a
// different version than src/release.json, so the header line, the reference
// and the compliance download stamps all describe the same release. The
// backend export writes the version from release.json: after `pnpm sync`
// changes it, regenerate the schema with
// `uv run python -m app.services.openapi_export` in backend/.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { apiVersion } from "../src/lib/release-label.mjs";

/** The mismatch message, or null when the schema matches the release. */
export function openapiVersionMismatch(schema, release) {
  const expected = apiVersion(release);
  const actual = schema?.info?.version;
  if (actual === expected) return null;
  return `public/openapi.json says info.version ${JSON.stringify(actual)}, src/release.json wants ${JSON.stringify(expected)}. Run \`uv run python -m app.services.openapi_export\` in backend/ and commit.`;
}

function main() {
  const site = join(dirname(fileURLToPath(import.meta.url)), "..");
  const schema = JSON.parse(readFileSync(join(site, "public", "openapi.json"), "utf-8"));
  const release = JSON.parse(readFileSync(join(site, "src", "release.json"), "utf-8"));
  const problem = openapiVersionMismatch(schema, release);
  if (problem) {
    console.error(`check-openapi-version: ${problem}`);
    process.exit(1);
  }
  console.log(`check-openapi-version: API reference is ${apiVersion(release)}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
