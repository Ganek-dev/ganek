/** Per-company brand theming (design handoff §Architecture).
 *
 * Every brand-dependent value on candidate surfaces goes through CSS variables:
 * `--brand-primary` plus a computed `--brand-primary-foreground` (white or
 * near-black, whichever has the higher WCAG contrast on the brand). Never
 * hard-code a brand color in candidate components.
 *
 * Brand colour used AS TEXT (links, markers, icons, the timer arc) goes through
 * `--brand-primary-text` instead: the brand mixed toward black (light theme) or
 * white (dark theme) until it clears WCAG AA (4.5:1) on that theme's surface.
 * Fills keep `--brand-primary`.
 */

import type { CSSProperties } from "react";

export const DEFAULT_BRAND = "#18181b";

/** The unset brand on dark surfaces: near-black #18181b vanishes on the dark
 * card (1.0:1), so a company that never picked a colour gets the light
 * neutral the admin's own dark primary button uses (globals.css
 * --primary-btn), with near-black text on it. */
export const DEFAULT_BRAND_DARK = "#ededf0";

const DARK_TEXT = "#18181b";
const LIGHT_TEXT = "#ffffff";

/** Card surfaces the brand text sits on (globals.css --surface per theme). */
export const SURFACE_LIGHT = "#ffffff";
export const SURFACE_DARK = "#1b1b1f";

/** WCAG AA for normal-size text. */
export const AA_TEXT = 4.5;

/** WCAG 1.4.11 non-text contrast: a control's fill against the page it sits
 * on (the apply button on the card surface). */
export const AA_NON_TEXT = 3;

/** Parse #rgb / #rrggbb into [r, g, b] (0-255). Null when malformed. */
export function parseHex(color: string): [number, number, number] | null {
  const match = /^#(?:([0-9a-f]{3})|([0-9a-f]{6}))$/i.exec(color.trim());
  if (!match) return null;
  const hex = match[1] ? [...match[1]].map((c) => c + c).join("") : match[2];
  const value = Number.parseInt(hex, 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

/** "#rrggbb" from what was typed into a hex field: trims, adds a missing
 * "#", expands #rgb and lowercases. Null when it is not a color. */
export function normalizeHex(value: string): string | null {
  const trimmed = value.trim();
  const rgb = parseHex(trimmed.startsWith("#") ? trimmed : `#${trimmed}`);
  if (!rgb) return null;
  return `#${rgb.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/** WCAG relative luminance, 0 (black) - 1 (white). */
export function relativeLuminance(color: string): number | null {
  const rgb = parseHex(color);
  if (!rgb) return null;
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Text color that stays readable on the given brand color: white or
 * near-black, whichever has the higher WCAG contrast on it (the switch sits
 * near luminance 0.18, so mid-tone greens, oranges and sky blues get dark
 * text). A tie keeps white. */
export function brandForeground(color: string): string {
  const onLight = contrastRatio(color, LIGHT_TEXT);
  const onDark = contrastRatio(color, DARK_TEXT);
  if (onLight === null || onDark === null) return LIGHT_TEXT; // default brand is near-black
  return onDark > onLight ? DARK_TEXT : LIGHT_TEXT;
}

/** True when `color` is the default brand (unset, or #18181b, which Save
 * stores as unset). */
export function isDefaultBrand(color: string): boolean {
  return normalizeHex(color) === DEFAULT_BRAND;
}

/** The fill a candidate sees on the dark surface: the brand itself, or
 * DEFAULT_BRAND_DARK for the default brand. */
export function darkFill(color: string): string {
  return isDefaultBrand(color) ? DEFAULT_BRAND_DARK : color;
}

/** WCAG contrast ratio (1-21) between two hex colors. Null when malformed. */
export function contrastRatio(a: string, b: string): number | null {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  if (la === null || lb === null) return null;
  const [light, dark] = la >= lb ? [la, lb] : [lb, la];
  return (light + 0.05) / (dark + 0.05);
}

function toHex([r, g, b]: [number, number, number]): string {
  return "#" + [r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("");
}

/** The brand colour as readable text on `surface`: returned unchanged when it
 * already reaches `min` contrast, otherwise mixed step by step toward black
 * (light surface) or white (dark surface) until it does. Lowercase #rrggbb. */
export function readableOn(color: string, surface: string, min: number = AA_TEXT): string {
  const rgb = parseHex(color) ?? parseHex(DEFAULT_BRAND)!;
  const surfaceLuminance = relativeLuminance(surface) ?? 1;
  const target: [number, number, number] =
    surfaceLuminance > 0.18 ? [0, 0, 0] : [255, 255, 255];
  for (let step = 0; step <= 100; step++) {
    const t = step / 100;
    const mixed = rgb.map((c, i) => Math.round(c + (target[i] - c) * t)) as [
      number,
      number,
      number,
    ];
    const hex = toHex(mixed);
    if ((contrastRatio(hex, surface) ?? 0) >= min) return hex;
  }
  return toHex(target);
}

/** `--brand-primary-text` value: the light-theme and dark-theme readable
 * variants, picked by `--theme-dark-mix` (0% light, 100% dark; globals.css)
 * which inherits from :root, so it works inside an inline style. */
export function brandTextValue(color: string): string {
  const light = readableOn(color, SURFACE_LIGHT);
  const dark = readableOn(color, SURFACE_DARK);
  if (light === dark) return light;
  return `color-mix(in srgb, ${light}, ${dark} var(--theme-dark-mix, 0%))`;
}

export type BrandRadius = "sharp" | "default" | "round";

/** Per-company corner radius: overrides the `--radius-*` tokens that
 * Tailwind's rounded-* utilities resolve at use site. "default" keeps the
 * globals.css scale (8/10/12/14). */
const RADIUS_SCALES: Record<BrandRadius, CSSProperties | null> = {
  sharp: {
    "--radius-sm": "2px",
    "--radius-md": "4px",
    "--radius-lg": "6px",
    "--radius-xl": "8px",
  } as CSSProperties,
  default: null,
  round: {
    "--radius-sm": "10px",
    "--radius-md": "14px",
    "--radius-lg": "18px",
    "--radius-xl": "22px",
  } as CSSProperties,
};

export function isBrandRadius(value: unknown): value is BrandRadius {
  return value === "sharp" || value === "default" || value === "round";
}

/** Inline style carrying the brand CSS variables for a candidate surface. */
export function brandStyle(primary?: unknown, radius?: unknown): CSSProperties {
  const color =
    typeof primary === "string" && parseHex(primary) !== null ? primary : DEFAULT_BRAND;
  const scale = isBrandRadius(radius) ? RADIUS_SCALES[radius] : null;
  if (isDefaultBrand(color)) {
    // per-theme default fill, picked by --theme-dark-mix like the text colour
    const mix = (light: string, dark: string) =>
      `color-mix(in srgb, ${light}, ${dark} var(--theme-dark-mix, 0%))`;
    return {
      "--brand-primary": mix(DEFAULT_BRAND, DEFAULT_BRAND_DARK),
      "--brand-primary-foreground": mix(
        brandForeground(DEFAULT_BRAND),
        brandForeground(DEFAULT_BRAND_DARK),
      ),
      "--brand-primary-text": brandTextValue(DEFAULT_BRAND),
      ...scale,
    } as CSSProperties;
  }
  return {
    "--brand-primary": color,
    "--brand-primary-foreground": brandForeground(color),
    "--brand-primary-text": brandTextValue(color),
    ...scale,
  } as CSSProperties;
}
