import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { SURFACE_DARK, SURFACE_LIGHT, contrastRatio, readableOn } from "@/lib/brand";

// The status, interview and privacy pages missed the earlier candidate-page
// passes: brand text was the raw fill (2.4:1 on dark for the demo purple),
// meaningful small text was --gray-400 (2.6:1 light, 3.4:1 dark) down to
// 10.5px, and no <main> carried the candidate focus ring.

const SRC = join(process.cwd(), "src");
const read = (file: string) => readFileSync(join(SRC, file), "utf8");

const FILES = [
  "app/application/[token]/page.tsx",
  "app/interview/[token]/page.tsx",
  "components/privacy-notice.tsx",
];

/** WCAG 2.2 SC 1.4.3 for normal-size text. */
const AA_TEXT = 4.5;

function themeToken(css: string, name: string, theme: "light" | "dark"): string {
  // the light value is the first :root declaration; the dark one lives in the
  // prefers-color-scheme block
  const block =
    theme === "light"
      ? css.slice(0, css.indexOf("@media (prefers-color-scheme: dark)"))
      : css.slice(css.indexOf("@media (prefers-color-scheme: dark)"));
  const match = block.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
  expect(match, `${name} (${theme})`).not.toBeNull();
  return match![1];
}

describe("candidate status, interview and privacy pages: AA text and focus", () => {
  it.each(FILES)("%s scopes every <main> with candidate-focus", (file) => {
    const mains = read(file).match(/<main\b[^>]*>/g) ?? [];
    expect(mains.length).toBeGreaterThan(0);
    for (const tag of mains) expect(tag).toContain("candidate-focus");
  });

  it.each(FILES)("%s colours text with text-brand-text, never text-brand", (file) => {
    const offenders = read(file)
      .split("\n")
      .map((line, i) => [i + 1, line] as const)
      .filter(([, line]) => /(?:^|[\s"'`:])text-brand(?![\w-])/.test(line))
      .map(([n, line]) => `${n}: ${line.trim()}`);
    expect(offenders).toEqual([]);
  });

  it.each(FILES)("%s keeps --gray-400 off text (decorative icons only)", (file) => {
    const offenders = read(file)
      .split("\n")
      .map((line, i) => [i + 1, line] as const)
      .filter(([, line]) => /text-g400/.test(line) && !/aria-hidden/.test(line))
      .map(([n, line]) => `${n}: ${line.trim()}`);
    expect(offenders).toEqual([]);
  });

  it.each(FILES)("%s sets no text below 11px", (file) => {
    const sizes = [...read(file).matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g)].map((m) =>
      Number(m[1]),
    );
    expect(sizes.filter((px) => px < 11)).toEqual([]);
  });

  it.each(["light", "dark"] as const)("--gray-500 reaches 4.5:1 on the %s surface", (theme) => {
    const css = read("app/globals.css");
    const gray = themeToken(css, "gray-500", theme);
    const surface = themeToken(css, "surface", theme);
    expect(contrastRatio(gray, surface)!).toBeGreaterThanOrEqual(AA_TEXT);
  });

  const brands = ["#6d28d9", "#E4572E", "#f5d90a", "#ffffff", "#18181b", "#3b82f6"];
  it.each(brands)("brand %s as text reaches 4.5:1 in both themes", (brand) => {
    expect(contrastRatio(readableOn(brand, SURFACE_LIGHT), SURFACE_LIGHT)!).toBeGreaterThanOrEqual(
      AA_TEXT,
    );
    expect(contrastRatio(readableOn(brand, SURFACE_DARK), SURFACE_DARK)!).toBeGreaterThanOrEqual(
      AA_TEXT,
    );
  });
});
