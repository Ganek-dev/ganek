import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The type scale decided 2026-12-10: 11, 12, 12.5, 13, 13.5, 15, 22 and 26px,
// as --text-* tokens in globals.css. Surfaces move off arbitrary text-[Npx]
// one PR at a time; the files listed in MIGRATED have moved and stay moved.

const SRC = join(process.cwd(), "src");
const css = readFileSync(join(SRC, "app", "globals.css"), "utf8");

const SCALE = ["11", "12", "12.5", "13", "13.5", "15", "22", "26"];

/** --text-12\.5: 12.5px -> { "12.5": "12.5px" } */
function textTokens(): Record<string, string> {
  const tokens: Record<string, string> = {};
  for (const m of css.matchAll(/--text-([\d\\.]+):\s*([^;]+);/g)) {
    tokens[m[1].replace(/\\/g, "")] = m[2].trim();
  }
  return tokens;
}

const MIGRATED = [
  join("components", "ApplicantChips.tsx"),
  join("components", "StatusChip.tsx"),
  join("components", "JobStatus.tsx"),
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [full] : [];
  });
}

describe("text size tokens", () => {
  it("the theme defines exactly the decided scale, in px", () => {
    const tokens = textTokens();
    expect(Object.keys(tokens).sort()).toEqual([...SCALE].sort());
    for (const size of SCALE) expect(tokens[size]).toBe(`${size}px`);
  });

  it("nothing on the scale sits below the 11px floor", () => {
    for (const value of Object.values(textTokens())) {
      expect(Number.parseFloat(value)).toBeGreaterThanOrEqual(11);
    }
  });

  it("migrated surfaces use the tokens, not arbitrary sizes", () => {
    for (const file of MIGRATED) {
      const text = readFileSync(join(SRC, file), "utf8");
      expect(text, file).not.toMatch(/text-\[\d+(?:\.\d+)?px\]/);
      expect(text, file).toMatch(/(?<![\w-])text-1[12](?![\w.])/);
    }
  });

  // A text-N class with no --text-N token emits no CSS at all, so the text
  // silently falls back to the inherited size.
  it("every numeric text-N class used in src has a token", () => {
    const tokens = textTokens();
    const used = new Set<string>();
    for (const file of walk(SRC)) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/(?<![\w-])text-(\d+(?:\.\d+)?)(?![\w.[-])/g)) {
        used.add(m[1]);
      }
    }
    expect(used.size).toBeGreaterThan(0);
    for (const size of used) {
      expect(tokens, `text-${size} has no --text-${size} token`).toHaveProperty([size]);
    }
  });
});
