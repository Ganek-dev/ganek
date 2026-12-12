// Writes src/release.json: the Ganek release these docs describe, and
// whether the build is that release or main after it. The header line
// (src/components/SocialIcons.astro) and quickstart.mdx read it, so no page
// hand-types a version.
//
// Source, first one that answers:
//   1. git describe on HEAD, when the checkout has tags: "v0.6.0" means HEAD
//      is the release commit, "v0.6.0-345-gaef9fcc" means main after it. A
//      backend/pyproject.toml version above the latest tag is a release being
//      cut (the release commit bumps it right before tagging): that version,
//      as a release.
//   2. the version in backend/pyproject.toml (CI checkouts are shallow and
//      carry no tags). It cannot tell the release commit from main, so the
//      committed channel is kept.
// The docs image is built from docs/ alone and sees neither, so the output is
// committed and kept as it is there. When a source answers in CI and the
// committed file disagrees, the build fails: run `pnpm sync` and commit.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DESCRIBE = /^v?(\d+\.\d+\.\d+)(?:-(\d+)-g[0-9a-f]+)?$/;

/** Parses `git describe --tags` output into { version, channel }. */
export function releaseFromDescribe(output) {
  const match = output.trim().match(DESCRIBE);
  if (!match) return null;
  const ahead = match[2] ? Number(match[2]) : 0;
  return { version: match[1], channel: ahead > 0 ? "main" : "release" };
}

export function versionFromPyproject(text) {
  const match = text.match(/^version\s*=\s*"(\d+\.\d+\.\d+)"/m);
  return match ? match[1] : null;
}

function compareVersions(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

/**
 * Picks the release from what the checkout knows. `described` is the parsed
 * git describe (null without tags), `pyprojectVersion` the backend version
 * (null without the repo), `committed` the current src/release.json.
 */
export function resolveRelease(described, pyprojectVersion, committed) {
  if (described) {
    if (pyprojectVersion && compareVersions(pyprojectVersion, described.version) > 0) {
      return { version: pyprojectVersion, channel: "release" };
    }
    return described;
  }
  if (pyprojectVersion) {
    const channel = committed?.version === pyprojectVersion ? committed.channel : "release";
    return { version: pyprojectVersion, channel: channel ?? "release" };
  }
  return null;
}

/** True when two release records say the same thing. */
export function sameRelease(a, b) {
  return Boolean(a && b && a.version === b.version && a.channel === b.channel);
}

function describeHead(repo) {
  const result = spawnSync("git", ["describe", "--tags", "--match", "v[0-9]*"], {
    cwd: repo,
    encoding: "utf-8",
  });
  if (result.error || result.status !== 0) return null;
  return releaseFromDescribe(result.stdout);
}

function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const repo = join(here, "..", "..", "..");
  const pyproject = join(repo, "backend", "pyproject.toml");
  const target = join(here, "..", "src", "release.json");

  const committed = existsSync(target) ? JSON.parse(readFileSync(target, "utf-8")) : null;
  const pyprojectVersion = existsSync(pyproject)
    ? versionFromPyproject(readFileSync(pyproject, "utf-8"))
    : null;
  const release = resolveRelease(describeHead(repo), pyprojectVersion, committed);

  if (!release) {
    if (!committed) {
      console.error("sync-release: no release version found and src/release.json is missing");
      process.exit(1);
    }
    console.log(`sync-release: no tag or pyproject here, keeping v${committed.version} (${committed.channel})`);
  } else if (!sameRelease(release, committed)) {
    if (process.env.CI) {
      console.error(
        `sync-release: src/release.json says ${JSON.stringify(committed)}, the checkout says ${JSON.stringify(release)}. Run pnpm sync in docs/site and commit.`,
      );
      process.exit(1);
    }
    writeFileSync(target, `${JSON.stringify(release, null, 2)}\n`);
    console.log(`sync-release: wrote v${release.version} (${release.channel})`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
