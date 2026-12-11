import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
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

// Every non-test .tsx under src. The scan started at src/app/admin and the
// files it imports, so the same failures survived on the sign-in, review and
// error pages (2026-12-10 audit). The wordmark is the logo (exempt from
// contrast), so it is left out.
function sourceFiles(): string[] {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((entry) => {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) return walk(full);
      return /\.tsx$/.test(entry) && !/\.test\./.test(entry) ? [full] : [];
    });
  return walk(SRC).filter((file) => !file.endsWith("Wordmark.tsx"));
}

// Each rule returns the offending snippets in one file's text.
const RULES: { name: string; fix: string; find: (text: string) => string[] }[] = [
  {
    // 2.6:1 on white, 3.5:1 on dark. Decorative glyphs (aria-hidden on the
    // same line) carry no text and stay allowed.
    name: "text-g400",
    fix: "use text-g500",
    find: (text) =>
      text
        .split("\n")
        .filter((line) => /text-g400(?![\w-])/.test(line) && !/aria-hidden/.test(line)),
  },
  {
    // the raw fill colour is 2.8:1 as text on dark; hover: included
    name: "text-accent",
    fix: "use text-accent-text",
    find: (text) => [...text.matchAll(/\S*text-accent(?![\w/-])/g)].map((m) => m[0]),
  },
  {
    name: "text below 11px",
    fix: "use 11px or more",
    find: (text) =>
      [...text.matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g)]
        .filter((m) => Number(m[1]) < 11)
        .map((m) => m[0]),
  },
  {
    // amber-600 is 3.2:1 and emerald-600 3.8:1 on white: enough for an icon
    // (3:1, one sized with h-/w-), not for text.
    name: "amber-600 or emerald-600 text",
    fix: "use text-warn or text-ok",
    find: (text) =>
      [...text.matchAll(/className="([^"]*)"/g)]
        .map((m) => m[1])
        .filter(
          (cls) =>
            /(^|\s)text-(amber|emerald)-600(?![\w-])/.test(cls) && !/(^|\s)h-\S+ w-\S+/.test(cls),
        ),
  },
];

describe("app sources keep the AA floor", () => {
  const files = sourceFiles().map((file) => ({
    name: relative(SRC, file),
    text: readFileSync(file, "utf8"),
  }));

  it("the scan reaches admin, sign-in, review and shared components", () => {
    const names = files.map((file) => file.name);
    expect(names).toContain(join("app", "admin", "applicants", "page.tsx"));
    expect(names).toContain(join("app", "reset", "page.tsx"));
    expect(names).toContain(join("app", "review", "[applicationId]", "page.tsx"));
    expect(names).toContain(join("components", "InterviewCard.tsx"));
    expect(names).not.toContain(join("components", "Wordmark.tsx"));
  });

  for (const rule of RULES) {
    it(`no ${rule.name}`, () => {
      for (const { name, text } of files) {
        expect(rule.find(text), `${name}: ${rule.fix}`).toEqual([]);
      }
    });
  }

  it("each rule catches a planted violation outside the admin", () => {
    const planted: Record<string, string> = {
      "text-g400": '<span className="text-g400">hint</span>',
      "text-accent": '<Link className="font-medium text-accent hover:underline">x</Link>',
      "text below 11px": '<span className="text-[10.5px] text-g500">x</span>',
      "amber-600 or emerald-600 text": '<p className="text-[12.5px] text-amber-600">x</p>',
    };
    for (const rule of RULES) {
      expect(rule.find(planted[rule.name]), rule.name).not.toEqual([]);
    }
    const allowed = [
      '<span aria-hidden className="text-g400">·</span>',
      '<a className="text-accent-text hover:text-accent-text">x</a>',
      '<Check aria-hidden className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />',
    ];
    for (const text of allowed) {
      for (const rule of RULES) expect(rule.find(text), `${rule.name}: ${text}`).toEqual([]);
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

// `oklch(L C h)` straight to sRGB (no gamut mapping: the tokens below sit
// inside sRGB, so clipping only guards against rounding).
function oklch(value: string): Rgb {
  const match = value.match(/^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/);
  if (!match) throw new Error(`not a plain oklch(): ${value}`);
  const [L, C, h] = match.slice(1).map(Number);
  const A = C * Math.cos((h * Math.PI) / 180);
  const B = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const clip = (c: number) => Math.min(1, Math.max(0, toGamma(Math.min(1, Math.max(0, c)))));
  return [
    clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

// A hex, an oklch() or an rgba() over `under` (alpha composited in sRGB,
// as the browser paints it).
function paint(value: string, under: Rgb): Rgb {
  if (value.startsWith("#")) return hex(value);
  if (value.startsWith("oklch(")) return oklch(value);
  const match = value.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/);
  if (!match) throw new Error(`unsupported colour: ${value}`);
  const [r, g, b, a] = match.slice(1).map(Number);
  return [r / 255, g / 255, b / 255].map((c, i) => c * a + under[i] * (1 - a)) as Rgb;
}

const themeLight = css.slice(css.indexOf(".theme-light {"), css.indexOf(".theme-dark {"));
const themeDark = css.slice(css.indexOf(".theme-dark {"), css.indexOf("@theme inline"));

describe("warning chips and the empty score chip reach AA", () => {
  const blocks = [
    { name: "light (:root)", block: light },
    { name: "dark (media)", block: dark },
    { name: ".theme-light", block: themeLight },
    { name: ".theme-dark", block: themeDark },
  ];

  for (const { name, block } of blocks) {
    it(`${name}: warn text on warn-soft (StatusChip, QuizPreviewPanel badge)`, () => {
      const soft = oklch(token(block, "warn-soft"));
      expect(contrast(oklch(token(block, "warn")), soft)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(oklch(token(block, "warn")), hex(token(block, "surface")))).toBeGreaterThanOrEqual(4.5);
    });

    it(`${name}: the '-' chip (g600 on muted fill) on plain and selected rows`, () => {
      const surface = hex(token(block, "surface"));
      // selected applicant row: bg-accent/[0.06] over the surface
      const accent = hex(token(light, "accent"));
      const selected = accent.map((c, i) => c * 0.06 + surface[i] * 0.94) as Rgb;
      const text = hex(token(block, "gray-600"));
      for (const row of [surface, hex(token(block, "background")), selected]) {
        const chip = paint(token(block, "muted-fill"), row);
        expect(contrast(text, chip)).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  it("light and .theme-light carry the same warn value", () => {
    expect(token(themeLight, "warn")).toBe(token(light, "warn"));
  });

  it("the muted chip tone (the '-' score chip) uses g600, not g500", () => {
    const chips = readFileSync(join(SRC, "components", "ApplicantChips.tsx"), "utf8");
    const block = chips.match(/muted:\s*\{([^}]*)\}/);
    expect(block).not.toBeNull();
    expect(block![1]).toMatch(/chip:\s*"border-edge bg-muted-fill text-g600"/);
  });
});
