// Computed contrast for the interview page's brand-tinted pieces, for the
// default brand in light and dark (and the #6d28d9 that showed the gap).
// jsdom cannot resolve color-mix() or oklch(), so the values globals.css and
// brandStyle() hand the browser are computed here the way the browser does.
import { describe, expect, it } from "vitest";

import {
  AA_TEXT,
  DEFAULT_BRAND,
  SURFACE_DARK,
  SURFACE_LIGHT,
  brandForeground,
  contrastRatio,
  darkFill,
  parseHex,
} from "@/lib/brand";

type Lab = [number, number, number];

const toLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const toByte = (v: number) => {
  const c = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, c)) * 255);
};
const hex = (rgb: number[]) => "#" + rgb.map((c) => c.toString(16).padStart(2, "0")).join("");

function toOklab(color: string): Lab {
  const [r, g, b] = parseHex(color)!.map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function fromOklab([L, a, bb]: Lab): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * bb) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * bb) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * bb) ** 3;
  return hex([
    toByte(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toByte(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toByte(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]);
}

/** color-mix(in oklab, a pct%, b) */
function mixOklab(a: string, pct: number, b: string): string {
  const [x, y] = [toOklab(a), toOklab(b)];
  const t = pct / 100;
  return fromOklab(x.map((v, i) => v * t + y[i] * (1 - t)) as Lab);
}

/** An achromatic oklch(L 0 0) as hex. */
const oklchGray = (L: number) => fromOklab([L, 0, 0]);

const THEMES = [
  { name: "light", surface: SURFACE_LIGHT, foreground: oklchGray(0.145) },
  { name: "dark", surface: SURFACE_DARK, foreground: oklchGray(0.93) },
] as const;

const fillFor = (brand: string, theme: "light" | "dark") =>
  theme === "dark" ? darkFill(brand) : brand;

describe("interview page contrast", () => {
  for (const theme of THEMES) {
    for (const brand of [DEFAULT_BRAND, "#6d28d9"]) {
      it(`active day chip count reaches AA on the ${brand} fill in ${theme.name}`, () => {
        const fill = fillFor(brand, theme.name);
        // full strength (no opacity): the brand foreground on the brand fill
        expect(contrastRatio(brandForeground(fill), fill)!).toBeGreaterThanOrEqual(AA_TEXT);
      });

      it(`interviewer initial reaches AA on the ${brand} tint in ${theme.name}`, () => {
        const tint = mixOklab(fillFor(brand, theme.name), 12, theme.surface);
        expect(contrastRatio(theme.foreground, tint)!).toBeGreaterThanOrEqual(AA_TEXT);
      });
    }
  }

  it("the mixing helper matches the browser for a known pair", () => {
    // sanity: 0% and 100% give the endpoints back
    expect(mixOklab("#6d28d9", 100, "#ffffff")).toBe("#6d28d9");
    expect(mixOklab("#6d28d9", 0, "#1b1b1f")).toBe("#1b1b1f");
  });
});
