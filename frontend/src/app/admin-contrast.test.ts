import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Admin text has an AA floor: the tokens it uses reach 4.5:1 on --surface
// and --background in both themes, nothing is set below 11px, and the accent
// is only used as text through --accent-text (lifted on dark, where the raw
// #7e14ff fill colour is 2.8:1). Before this, g400 metadata was 2.6:1 on
// white, accent links 2.7:1 on dark and score strip labels 10.5px.

const SRC = join(process.cwd(), "src");
const css = readFileSync(join(SRC, "app", "globals.css"), "utf8");
const darkStart = css.indexOf("@media (prefers-color-scheme: dark)");
const light = css.slice(0, darkStart);
const dark = css.slice(darkStart, css.indexOf("@theme inline"));

function token(block: string, name: string): string {
  const match = block.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!match) throw new Error(`--${name} not found`);
  return match[1].trim();
}

type Rgb = [number, number, number];

function hex(value: string): Rgb {
  const match = value.match(/^#([0-9a-f]{6})$/i);
  if (!match) throw new Error(`not a 6-digit hex: ${value}`);
  const n = parseInt(match[1], 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

function luminance([r, g, b]: Rgb): number {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// `oklch(from <hex> calc(l + d) c h)`: lift the OKLab lightness, keep a/b,
// clip back to sRGB. Browsers gamut-map instead of clipping; the difference
// is far smaller than the margin asserted below.
function liftOklch(color: Rgb, delta: number): Rgb {
  const [r, g, b] = color.map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s + delta;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const l2 = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m2 = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s2 = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const clip = (c: number) => Math.min(1, Math.max(0, toGamma(Math.min(1, Math.max(0, c)))));
  return [
    clip(4.0767416621 * l2 - 3.3077115913 * m2 + 0.2309699292 * s2),
    clip(-1.2684380046 * l2 + 2.6097574011 * m2 - 0.3413193965 * s2),
    clip(-0.0041960863 * l2 - 0.7034186147 * m2 + 1.707614701 * s2),
  ];
}

describe("admin text tokens reach AA (4.5:1)", () => {
  const themes = [
    { name: "light", block: light },
    { name: "dark", block: dark },
  ];

  for (const { name, block } of themes) {
    const surfaces = ["surface", "background"].map((s) => [s, hex(token(block, s))] as const);

    it(`${name}: g500, the metadata and placeholder gray`, () => {
      const g500 = hex(token(block, "gray-500"));
      for (const [surface, value] of surfaces) {
        expect(contrast(g500, value), `g500 on --${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  it("light: --accent-text is the accent itself", () => {
    expect(token(light, "accent-text")).toBe("#7e14ff");
    const accent = hex(token(light, "accent-text"));
    for (const s of ["surface", "background"]) {
      expect(contrast(accent, hex(token(light, s))), `on --${s}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("dark: --accent-text is the lifted violet, not the raw fill colour", () => {
    expect(token(dark, "accent-text")).toBe("var(--accent-soft)");
    const soft = token(light, "accent-soft").match(
      /^oklch\(from (#[0-9a-f]{6}) calc\(l \+ ([\d.]+)\) c h\)$/i,
    );
    expect(soft, "--accent-soft is no longer a lightness lift of a hex").not.toBeNull();
    const lifted = liftOklch(hex(soft![1]), Number(soft![2]));
    for (const s of ["surface", "background"]) {
      const on = hex(token(dark, s));
      expect(contrast(lifted, on), `on --${s}`).toBeGreaterThanOrEqual(4.5);
      // the reason the token exists: the fill colour fails as text here
      expect(contrast(hex(token(light, "accent")), on)).toBeLessThan(4.5);
    }
  });
});

// Every non-test source file reachable from src/app/admin, the admin surface.
// The wordmark is the logo (exempt from contrast, and shared with candidate
// pages), so it is left out.
function adminSources(): string[] {
  const resolve = (from: string, spec: string): string | null => {
    const base = spec.startsWith("@/")
      ? join(SRC, spec.slice(2))
      : spec.startsWith(".")
        ? join(dirname(from), spec)
        : null;
    if (base === null) return null;
    for (const candidate of [`${base}.tsx`, `${base}.ts`, join(base, "index.tsx"), join(base, "index.ts")]) {
      if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    }
    return null;
  };
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((entry) => {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) return walk(full);
      return /\.tsx?$/.test(entry) && !/\.test\./.test(entry) ? [full] : [];
    });
  const seen = new Set<string>();
  const queue = walk(join(SRC, "app", "admin"));
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const match of readFileSync(file, "utf8").matchAll(/from\s+["']([^"']+)["']/g)) {
      const target = resolve(file, match[1]);
      if (target !== null) queue.push(target);
    }
  }
  return [...seen].filter((file) => file.endsWith(".tsx") && !file.endsWith("Wordmark.tsx"));
}

describe("admin sources keep the floor", () => {
  const files = adminSources().map((file) => ({
    name: relative(SRC, file),
    text: readFileSync(file, "utf8"),
  }));

  it("the scan reaches the applicants page and its components", () => {
    const names = files.map((file) => file.name);
    expect(names).toContain(join("app", "admin", "applicants", "page.tsx"));
    expect(names).toContain(join("components", "ApplicantFilterBar.tsx"));
    expect(names).toContain(join("components", "CvFileLink.tsx"));
  });

  it("no text or placeholder in g400 (2.6:1 on white, 3.5:1 on dark)", () => {
    for (const { name, text } of files) {
      expect(text, `${name} uses text-g400; use text-g500`).not.toMatch(/text-g400(?![\w-])/);
    }
  });

  it("the accent is used as text only through text-accent-text", () => {
    for (const { name, text } of files) {
      expect(text, `${name} uses text-accent; use text-accent-text`).not.toMatch(
        /text-accent(?![\w/-])/,
      );
    }
  });

  it("no text below 11px", () => {
    for (const { name, text } of files) {
      for (const match of text.matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g)) {
        expect(Number(match[1]), `${name} sets ${match[0]}`).toBeGreaterThanOrEqual(11);
      }
    }
  });
});

describe("score strip marks", () => {
  it("globals.css hatches wrong segments with the surface colour", () => {
    const rule = css.match(/\.score-hatch\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toContain("repeating-linear-gradient");
    expect(rule![1]).toContain("var(--surface)");
  });

  it("each outcome has its own shape: solid, hatched, hollow", () => {
    const chips = readFileSync(join(SRC, "components", "ApplicantChips.tsx"), "utf8");
    const block = chips.match(/export const SCORE_SEGMENT = \{([^}]*)\}/);
    expect(block).not.toBeNull();
    expect(block![1]).toMatch(/correct:\s*"bg-emerald-600 dark:bg-emerald-400"/);
    expect(block![1]).toMatch(/wrong:\s*"score-hatch bg-red-800 dark:bg-red-600"/);
    expect(block![1]).toMatch(/timeout:\s*"border border-g500"/);
  });
});
