import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { CHIP_TONE } from "./ApplicantChips";
import { STATUS_PILL } from "./JobStatus";

// Chips once used two colour systems for the same meanings: CHIP_TONE and
// STATUS_PILL / AssessmentChip on raw emerald / amber / red, StatusChip on
// the ok / warn / danger tokens, and the greens and ambers differed side by
// side. Every tone now sits on the tokens, and each text / soft pair reaches
// 4.5:1 in every theme block.

const SRC = join(process.cwd(), "src");
const css = readFileSync(join(SRC, "app", "globals.css"), "utf8");
const RAW = /(^|\s|:)(text|bg|border)-(emerald|amber|red|green|yellow)-\d+/;

describe("chip tones use the semantic tokens", () => {
  const tones = [
    { name: "positive", tone: CHIP_TONE.positive, token: "ok" },
    { name: "caution", tone: CHIP_TONE.caution, token: "warn" },
    { name: "negative", tone: CHIP_TONE.negative, token: "danger" },
  ];

  for (const { name, tone, token } of tones) {
    it(`CHIP_TONE.${name} is ${token} on ${token}-soft`, () => {
      expect(tone.chip.split(" ")).toEqual(
        expect.arrayContaining([`bg-${token}-soft`, `text-${token}`]),
      );
      expect(tone.text).toBe(`text-${token}`);
      expect(tone.chip).not.toMatch(RAW);
    });
  }

  it("the open job pill matches the positive tone", () => {
    expect(STATUS_PILL.published).toBe(CHIP_TONE.positive.chip);
    for (const cls of Object.values(STATUS_PILL)) expect(cls).not.toMatch(RAW);
  });

  it("AssessmentChip's 'no quiz yet' uses the warn tokens", () => {
    const source = readFileSync(join(SRC, "components", "JobStatus.tsx"), "utf8");
    const body = source.slice(source.indexOf("export function AssessmentChip"));
    expect(body).toContain("bg-warn-soft");
    expect(body).toContain("text-warn");
    expect(body).not.toMatch(RAW);
  });

  it("the raw-palette pattern catches the old classes", () => {
    expect("border-emerald-200 bg-emerald-50 text-emerald-700").toMatch(RAW);
    expect("dark:text-red-400").toMatch(RAW);
    expect("border-ok/20 bg-ok-soft text-ok").not.toMatch(RAW);
  });
});

function token(block: string, name: string): string {
  const match = block.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!match) throw new Error(`--${name} not found`);
  return match[1].trim();
}

type Rgb = [number, number, number];

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

function luminance([r, g, b]: Rgb): number {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function hex(value: string): Rgb {
  const match = value.match(/^#([0-9a-f]{6})$/i);
  if (!match) throw new Error(`not a 6-digit hex: ${value}`);
  const n = parseInt(match[1], 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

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

const darkStart = css.indexOf("@media (prefers-color-scheme: dark)");
const BLOCKS = [
  { name: "light (:root)", block: css.slice(0, darkStart) },
  { name: "dark (media)", block: css.slice(darkStart, css.indexOf(".theme-light {")) },
  {
    name: ".theme-light",
    block: css.slice(css.indexOf(".theme-light {"), css.indexOf(".theme-dark {")),
  },
  {
    name: ".theme-dark",
    block: css.slice(css.indexOf(".theme-dark {"), css.indexOf("@theme inline")),
  },
];

describe("chip tone pairs reach AA (4.5:1)", () => {
  for (const { name, block } of BLOCKS) {
    for (const tone of ["ok", "warn", "danger"]) {
      it(`${name}: ${tone} on ${tone}-soft, and ${tone} text on the surface`, () => {
        const text = oklch(token(block, tone));
        expect(contrast(text, oklch(token(block, `${tone}-soft`)))).toBeGreaterThanOrEqual(4.5);
        expect(contrast(text, hex(token(block, "surface")))).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});
