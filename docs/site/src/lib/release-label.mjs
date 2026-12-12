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
