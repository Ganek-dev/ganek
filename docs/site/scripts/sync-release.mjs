// Writes src/release.json: the Ganek release these docs describe. The header
// line (src/components/SocialIcons.astro) and the image tags in
// quickstart.mdx read it, so no page hand-types a version.
//
// Source, first one that answers:
//   1. the latest release tag reachable from HEAD (git describe), when the
//      checkout has tags;
//   2. the version in backend/pyproject.toml, which the release commit bumps
//      right before tagging (CI checkouts are shallow and carry no tags).
// The docs image is built from docs/ alone and sees neither, so the output is
// committed and kept as it is there. When a source answers in CI and the
// committed file disagrees, the build fails: run `pnpm sync` and commit.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const pyproject = join(repo, "backend", "pyproject.toml");
const target = join(here, "..", "src", "release.json");

const SEMVER = /^v?(\d+\.\d+\.\d+)$/;

export function versionFromTag(output) {
  const match = output.trim().match(SEMVER);
  return match ? match[1] : null;
}

export function versionFromPyproject(text) {
  const match = text.match(/^version\s*=\s*"(\d+\.\d+\.\d+)"/m);
  return match ? match[1] : null;
}

function fromGit() {
  const result = spawnSync("git", ["describe", "--tags", "--abbrev=0", "--match", "v[0-9]*"], {
    cwd: repo,
    encoding: "utf-8",
  });
  if (result.error || result.status !== 0) return null;
  return versionFromTag(result.stdout);
}

function fromPyproject() {
  return existsSync(pyproject) ? versionFromPyproject(readFileSync(pyproject, "utf-8")) : null;
}

const committed = existsSync(target) ? JSON.parse(readFileSync(target, "utf-8")).version : null;
const version = fromGit() ?? fromPyproject();

if (!version) {
  if (!committed) {
    console.error("sync-release: no release version found and src/release.json is missing");
    process.exit(1);
  }
  console.log(`sync-release: no tag or pyproject here, keeping v${committed}`);
} else if (version !== committed) {
  if (process.env.CI) {
    console.error(
      `sync-release: src/release.json says ${committed}, the release is ${version}. Run pnpm sync in docs/site and commit.`,
    );
    process.exit(1);
  }
  writeFileSync(target, `${JSON.stringify({ version }, null, 2)}\n`);
  console.log(`sync-release: wrote v${version}`);
}
