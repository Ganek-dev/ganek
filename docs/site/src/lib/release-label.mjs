// Header text and link for src/release.json. A release build names the
// release and links its tag; a build from main says so and links the
// commits, so nobody reads main's docs as a description of the last release.
const REPO = "https://github.com/Ganek-dev/ganek";

export function releaseLabel(release) {
  return release.channel === "main"
    ? `Docs for main (after v${release.version})`
    : `Docs for Ganek v${release.version}`;
}

export function releaseHref(release) {
  return release.channel === "main"
    ? `${REPO}/commits/main`
    : `${REPO}/releases/tag/v${release.version}`;
}

// info.version of the API reference (public/openapi.json). The backend export
// (app/services/openapi_export.py, api_version) writes the same text, and
// scripts/check-openapi-version.mjs fails the build when the two drift.
export function apiVersion(release) {
  return release.channel === "main" ? `main after v${release.version}` : release.version;
}
