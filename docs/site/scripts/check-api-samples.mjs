// Runs after astro build (package.json "build"): starlight-openapi fills an
// optional query parameter from its enum or default, so a pasted sample came
// out as ?stage=hired&quiz=completed&... and matched almost nothing. The
// patch in patches/ leaves such parameters out unless openapi.json gives an
// explicit example (PARAMETER_EXAMPLES in backend openapi_export.py). This
// checks what the build printed for the API-key list routes.
import { readFileSync } from "node:fs";

const SAMPLES = {
  list_applications_api_v1_applications_get: "/api/v1/applications?limit=20",
  export_applications_api_v1_applications_export_get: "/api/v1/applications/export?format=csv",
};

const failures = [];
for (const [slug, expected] of Object.entries(SAMPLES)) {
  const page = new URL(`../dist/api/operations/${slug}/index.html`, import.meta.url);
  const text = readFileSync(page, "utf8").replace(/<[^>]+>/g, "").replaceAll("&amp;", "&");
  const urls = [...text.matchAll(/https:\/\/ganek\.example\.com(\/api\/v1\/applications[^\s'"<]*)/g)];
  const queries = new Set(urls.map((m) => m[1]).filter((url) => url.includes("?")));
  if (queries.size !== 1 || !queries.has(expected)) {
    failures.push(`${slug}: expected only ${expected}, found ${[...queries].join(", ") || "no query"}`);
  }
}
if (failures.length) {
  console.error(`check-api-samples: optional filters in a code sample:\n${failures.join("\n")}`);
  process.exit(1);
}
console.log("check-api-samples: list samples carry only their explicit examples");
