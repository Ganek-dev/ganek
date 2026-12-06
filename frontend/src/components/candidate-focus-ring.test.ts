import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  SURFACE_DARK,
  SURFACE_LIGHT,
  brandForeground,
  contrastRatio,
  readableOn,
} from "@/lib/brand";

// Careers, job and apply pages share ONE keyboard focus ring: the
// .candidate-focus rule in globals.css (2px --brand-primary-text, 2px offset).
// Before it, inputs swapped a 1.5px border to the raw brand fill (2.42:1 for
// the demo purple on the dark surface) and everything else fell back to the
// browser's blue outline.

const SRC = join(process.cwd(), "src");
const read = (file: string) => readFileSync(join(SRC, file), "utf8");

/** WCAG 2.2 SC 1.4.11 / 2.4.13: a focus indicator needs 3:1. */
const FOCUS_MIN = 3;

const CANDIDATE_PAGES = [
  "app/c/[slug]/page.tsx",
  "app/c/[slug]/jobs/[jobSlug]/page.tsx",
  "app/jobs/[jobSlug]/page.tsx",
];
const CANDIDATE_COMPONENTS = [
  "components/careers-list.tsx",
  "components/careers.tsx",
  "components/JobPosting.tsx",
  "components/ApplyForm.tsx",
];

describe("candidate pages: one focus ring", () => {
  it("globals.css draws the ring with the readable brand token", () => {
    const css = read("app/globals.css");
    const rule = css.match(/\.candidate-focus :focus-visible\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toContain("outline: 2px solid var(--brand-primary-text)");
    expect(rule![1]).toContain("outline-offset: 2px");
    // a hidden control (CV file input) passes the same ring to its styled label
    const proxied = css.match(/\.candidate-focus \.sr-only:focus-visible \+ label\s*\{([^}]*)\}/);
    expect(proxied).not.toBeNull();
    expect(proxied![1]).toContain("outline: 2px solid var(--brand-primary-text)");
    expect(proxied![1]).toContain("outline-offset: 2px");
    // on a brand-filled band the ring switches to the brand's foreground
    const onBrand = css.match(/\.candidate-focus \.bg-brand :focus-visible\s*\{([^}]*)\}/);
    expect(onBrand).not.toBeNull();
    expect(onBrand![1]).toContain("outline-color: var(--brand-primary-foreground)");
  });

  it.each(CANDIDATE_PAGES)("%s scopes every <main> with candidate-focus", (file) => {
    const mains = read(file).match(/<main\b[^>]*>/g) ?? [];
    expect(mains.length).toBeGreaterThan(0);
    for (const tag of mains) expect(tag).toContain("candidate-focus");
  });

  it.each(CANDIDATE_COMPONENTS)("%s never removes or restyles the focus outline", (file) => {
    const offenders = read(file)
      .split("\n")
      .map((line, i) => [i + 1, line] as const)
      .filter(([, line]) => /focus(?:-visible)?:(?:outline|border|ring)/.test(line))
      .map(([n, line]) => `${n}: ${line.trim()}`);
    expect(offenders).toEqual([]);
  });

  const brands: Array<[string, string]> = [
    ["demo purple", "#6d28d9"],
    ["demo orange", "#E4572E"],
    ["light yellow brand", "#f5d90a"],
    ["white brand", "#ffffff"],
    ["near-black default", "#18181b"],
  ];
  // page backgrounds the ring can sit on, per theme (globals.css --surface
  // and --background)
  const LIGHT_BACKGROUNDS = [SURFACE_LIGHT, "#fafafa"];
  const DARK_BACKGROUNDS = [SURFACE_DARK, "#131316"];

  it.each(brands)("%s ring clears 3:1 in both themes", (_name, brand) => {
    for (const background of LIGHT_BACKGROUNDS) {
      const ring = readableOn(brand, SURFACE_LIGHT);
      expect(contrastRatio(ring, background)!).toBeGreaterThanOrEqual(FOCUS_MIN);
    }
    for (const background of DARK_BACKGROUNDS) {
      const ring = readableOn(brand, SURFACE_DARK);
      expect(contrastRatio(ring, background)!).toBeGreaterThanOrEqual(FOCUS_MIN);
    }
    // inside the brand-filled hero the ring is the brand foreground
    expect(contrastRatio(brandForeground(brand), brand)!).toBeGreaterThanOrEqual(FOCUS_MIN);
  });
});
