import { describe, expect, it } from "vitest";

import {
  AA_NON_TEXT,
  AA_TEXT,
  DEFAULT_BRAND,
  DEFAULT_BRAND_DARK,
  SURFACE_DARK,
  SURFACE_LIGHT,
  brandForeground,
  brandStyle,
  brandTextValue,
  contrastRatio,
  darkFill,
  isBrandRadius,
  isDefaultBrand,
  normalizeHex,
  parseHex,
  readableOn,
  relativeLuminance,
} from "./brand";

describe("brand", () => {
  it("parses 3- and 6-digit hex", () => {
    expect(parseHex("#fff")).toEqual([255, 255, 255]);
    expect(parseHex("#18181b")).toEqual([24, 24, 27]);
    expect(parseHex("#E4572E")).toEqual([228, 87, 46]);
    expect(parseHex("not-a-color")).toBeNull();
    expect(parseHex("#12345")).toBeNull();
  });

  it("computes relative luminance at the extremes", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1);
  });

  it("picks the more readable of white and near-black text", () => {
    expect(brandForeground("#ffffff")).toBe("#18181b"); // light brand -> dark text
    expect(brandForeground("#f5d90a")).toBe("#18181b"); // yellow -> dark text
    expect(brandForeground("#18181b")).toBe("#ffffff"); // near-black -> white
    expect(brandForeground("#6D28D9")).toBe("#ffffff"); // ganek purple -> white
    // mid-tone brands that used to get white text below AA
    expect(brandForeground("#E4572E")).toBe("#18181b"); // demo orange: 4.8 vs 3.7
    expect(brandForeground("#22c55e")).toBe("#18181b"); // green: white was 2.3:1
    expect(brandForeground("#f97316")).toBe("#18181b"); // orange: white was 2.8:1
    expect(brandForeground("#0ea5e9")).toBe("#18181b"); // sky: white was 2.8:1
    expect(brandForeground("#10b981")).toBe("#18181b"); // emerald: white was 2.5:1
    expect(brandForeground("nope")).toBe("#ffffff");
  });

  it("brandForeground is always the better of the two and clears AA when either can", () => {
    const steps = [0x00, 0x22, 0x44, 0x66, 0x88, 0xaa, 0xcc, 0xee, 0xff];
    const hex = (n: number) => n.toString(16).padStart(2, "0");
    let checked = 0;
    for (const r of steps) {
      for (const g of steps) {
        for (const b of steps) {
          const brand = `#${hex(r)}${hex(g)}${hex(b)}`;
          const onWhite = contrastRatio(brand, "#ffffff")!;
          const onDark = contrastRatio(brand, "#18181b")!;
          const picked = contrastRatio(brand, brandForeground(brand))!;
          expect(picked).toBeCloseTo(Math.max(onWhite, onDark), 10);
          if (Math.max(onWhite, onDark) >= AA_TEXT) expect(picked).toBeGreaterThanOrEqual(AA_TEXT);
          checked++;
        }
      }
    }
    expect(checked).toBe(steps.length ** 3);
  });

  it("brandStyle sets both CSS variables and falls back on bad input", () => {
    expect(brandStyle("#E4572E")).toEqual({
      "--brand-primary": "#E4572E",
      "--brand-primary-foreground": "#18181b",
      "--brand-primary-text": "color-mix(in srgb, #cb4d29, #e4572e var(--theme-dark-mix, 0%))",
    });
    const fallback = brandStyle(undefined);
    expect(fallback["--brand-primary" as keyof typeof fallback]).toBe(
      "color-mix(in srgb, #18181b, #ededf0 var(--theme-dark-mix, 0%))",
    );
    expect(brandStyle("javascript:alert(1)")).toEqual(brandStyle(undefined));
  });

  it("the default brand gets a light fill on dark surfaces that stands out", () => {
    // #18181b saved is the same as unset (Save stores it as null)
    expect(brandStyle("#18181B")).toEqual(brandStyle(undefined));
    const style = brandStyle(undefined) as Record<string, string>;
    expect(style["--brand-primary-foreground"]).toBe(
      "color-mix(in srgb, #ffffff, #18181b var(--theme-dark-mix, 0%))",
    );
    expect(isDefaultBrand("#18181b")).toBe(true);
    expect(isDefaultBrand("#2563eb")).toBe(false);
    expect(darkFill("#18181b")).toBe(DEFAULT_BRAND_DARK);
    expect(darkFill("#2563eb")).toBe("#2563eb");
    expect(contrastRatio(DEFAULT_BRAND_DARK, SURFACE_DARK)!).toBeGreaterThanOrEqual(AA_NON_TEXT);
    expect(contrastRatio(DEFAULT_BRAND, SURFACE_LIGHT)!).toBeGreaterThanOrEqual(AA_NON_TEXT);
    expect(
      contrastRatio(DEFAULT_BRAND_DARK, brandForeground(DEFAULT_BRAND_DARK))!,
    ).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it("exposes the WCAG floors the branding readout compares against", () => {
    expect(AA_TEXT).toBe(4.5);
    expect(AA_NON_TEXT).toBe(3);
    // the indigo from the critique: fine as a button with white text, lost on the dark card
    expect(contrastRatio("#1e1b4b", SURFACE_DARK)!).toBeLessThan(AA_NON_TEXT);
    expect(contrastRatio("#1e1b4b", SURFACE_LIGHT)!).toBeGreaterThan(AA_NON_TEXT);
  });

  it("contrastRatio is symmetric, WCAG-scaled, null on bad input", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    // near-black brand on white text clears AA comfortably
    expect(contrastRatio("#18181b", brandForeground("#18181b"))!).toBeGreaterThan(4.5);
    expect(contrastRatio("nope", "#ffffff")).toBeNull();
  });

  describe("normalizeHex (what a hex field accepts)", () => {
    it("adds the missing #, expands #rgb and lowercases", () => {
      expect(normalizeHex("facc15")).toBe("#facc15");
      expect(normalizeHex(" #FACC15 ")).toBe("#facc15");
      expect(normalizeHex("#abc")).toBe("#aabbcc");
      expect(normalizeHex("ABC")).toBe("#aabbcc");
    });

    it("is null for anything that is not a color", () => {
      expect(normalizeHex("")).toBeNull();
      expect(normalizeHex("#")).toBeNull();
      expect(normalizeHex("#zzz")).toBeNull();
      expect(normalizeHex("facc1")).toBeNull();
      expect(normalizeHex("##facc15")).toBeNull();
    });
  });

  describe("readableOn (brand as text, AA on each theme surface)", () => {
    const brands: Array<[string, string]> = [
      ["near-black default", "#18181b"],
      ["ganek purple", "#6d28d9"],
      ["demo orange", "#E4572E"],
      ["very light yellow", "#f5d90a"],
      ["white", "#ffffff"],
      ["black", "#000000"],
      ["mid blue", "#3d5afe"],
    ];
    it.each(brands)("%s clears 4.5:1 on light and dark surfaces", (_name, brand) => {
      expect(contrastRatio(readableOn(brand, SURFACE_LIGHT), SURFACE_LIGHT)!).toBeGreaterThanOrEqual(
        AA_TEXT,
      );
      expect(contrastRatio(readableOn(brand, SURFACE_DARK), SURFACE_DARK)!).toBeGreaterThanOrEqual(
        AA_TEXT,
      );
    });

    it("keeps a brand that already passes and only darkens on light / lightens on dark", () => {
      expect(readableOn("#6d28d9", SURFACE_LIGHT)).toBe("#6d28d9"); // 7.1:1 on white
      expect(readableOn("#f5d90a", SURFACE_DARK)).toBe("#f5d90a"); // yellow on dark is fine
      const lightened = readableOn("#6d28d9", SURFACE_DARK); // 2.4:1 -> mixed toward white
      expect(relativeLuminance(lightened)!).toBeGreaterThan(relativeLuminance("#6d28d9")!);
      const darkened = readableOn("#f5d90a", SURFACE_LIGHT); // 1.4:1 -> mixed toward black
      expect(relativeLuminance(darkened)!).toBeLessThan(relativeLuminance("#f5d90a")!);
    });

    it("stays as close to the brand as possible (one step less fails AA)", () => {
      const lifted = readableOn("#6d28d9", SURFACE_DARK);
      expect(contrastRatio(lifted, SURFACE_DARK)!).toBeLessThan(AA_TEXT + 0.2);
    });

    it("falls back to the default brand on malformed input", () => {
      expect(readableOn("nope", SURFACE_LIGHT)).toBe(readableOn("#18181b", SURFACE_LIGHT));
    });

    it("brandTextValue switches per theme via --theme-dark-mix", () => {
      expect(brandTextValue("#6d28d9")).toBe(
        `color-mix(in srgb, #6d28d9, ${readableOn("#6d28d9", SURFACE_DARK)} var(--theme-dark-mix, 0%))`,
      );
    });
  });

  it("brandStyle layers radius token overrides for sharp/round only", () => {
    const round = brandStyle("#E4572E", "round") as Record<string, string>;
    expect(round["--radius-lg"]).toBe("18px");
    const sharp = brandStyle("#E4572E", "sharp") as Record<string, string>;
    expect(sharp["--radius-lg"]).toBe("6px");
    const untouched = brandStyle("#E4572E", "default") as Record<string, string>;
    expect(untouched["--radius-lg"]).toBeUndefined();
    expect(brandStyle("#E4572E", "pill")).toEqual(brandStyle("#E4572E"));
    expect(isBrandRadius("round")).toBe(true);
    expect(isBrandRadius("pill")).toBe(false);
  });
});
