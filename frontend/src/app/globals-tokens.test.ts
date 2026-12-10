import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// A gN utility class whose token is missing from the @theme block renders
// NOTHING - the class silently emits no CSS. That shipped once as invisible
// light-mode timeline bars on the integrity screen (bg-g300/70 with no
// --color-g300 mapping), so this scan locks every used gray to a mapping.

const SRC = join(process.cwd(), "src");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("gray token coverage", () => {
  it("every gN utility class used in src has a --color-gN mapping", () => {
    const theme = readFileSync(join(SRC, "app", "globals.css"), "utf8");
    const used = new Set<string>();
    for (const file of walk(SRC)) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(
        /(?:text|bg|border|divide|ring|fill|stroke)-g(\d{3})\b/g,
      )) {
        used.add(match[1]);
      }
    }
    expect(used.size).toBeGreaterThan(0); // the scan itself must find something
    for (const n of [...used].sort()) {
      expect(theme, `--color-g${n} is not mapped in globals.css @theme`).toContain(
        `--color-g${n}:`,
      );
    }
  });
});

// A custom class named like a Tailwind utility gets BOTH rules: our label
// class was called "overline", so Tailwind also emitted
// text-decoration-line: overline and every label had a stray rule above it.
const TAILWIND_BARE_UTILITIES = [
  "overline", "underline", "line-through", "no-underline",
  "uppercase", "lowercase", "capitalize", "normal-case",
  "italic", "not-italic", "truncate", "antialiased", "subpixel-antialiased",
  "block", "inline", "inline-block", "flex", "inline-flex", "grid", "inline-grid",
  "contents", "hidden", "table", "flow-root", "list-item",
  "static", "fixed", "absolute", "relative", "sticky",
  "visible", "invisible", "collapse", "isolate", "container", "grow", "shrink",
  "border", "rounded", "shadow", "outline", "ring", "blur", "transition",
  "transform", "filter", "sr-only", "not-sr-only", "prose",
];

describe("custom classes in globals.css", () => {
  it("never reuse a bare Tailwind utility name", () => {
    const css = readFileSync(join(SRC, "app", "globals.css"), "utf8");
    const declared = [...css.matchAll(/^\s*\.([a-z][\w-]*)\s*[{,:]/gm)].map((m) => m[1]);
    expect(declared).toContain("label-overline"); // the scan itself must find something
    for (const name of declared) {
      expect(TAILWIND_BARE_UTILITIES, `.${name} collides with a Tailwind utility`).not.toContain(
        name,
      );
    }
  });
});

// Without color-scheme the dark palette still gets light UA chrome: unchecked
// radios were bright white discs on the dark apply form, and select popups
// and the search clear glyph stayed light.
describe("color-scheme", () => {
  const css = readFileSync(join(SRC, "app", "globals.css"), "utf8");
  const darkStart = css.indexOf("@media (prefers-color-scheme: dark)");

  it("is light on :root by default", () => {
    expect(darkStart).toBeGreaterThan(0);
    const light = css.slice(0, darkStart);
    expect(light).toMatch(/:root\s*\{[^}]*\bcolor-scheme:\s*light;/);
  });

  it("is dark on :root inside the dark media block", () => {
    const dark = css.slice(darkStart);
    expect(dark).toMatch(
      /^@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{[^}]*\bcolor-scheme:\s*dark;/,
    );
  });

  it("is announced in the document head before the stylesheet loads", () => {
    const layout = readFileSync(join(SRC, "app", "layout.tsx"), "utf8");
    expect(layout).toMatch(/export const viewport[^=]*=\s*\{[^}]*colorScheme:\s*"light dark"/);
  });
});

// transition-colors also animates outline-color, so the candidate ring faded
// in from currentColor; under .candidate-focus it must appear at once.
describe("candidate focus ring", () => {
  const css = readFileSync(join(SRC, "app", "globals.css"), "utf8");

  it("takes outline-color out of the transition on focused controls", () => {
    const rule = /\.candidate-focus \.transition-colors:focus-visible[^{]*\{([^}]*)\}/.exec(css);
    expect(rule).not.toBeNull();
    const props = /transition-property:\s*([^;]+);/.exec(rule![1])![1];
    expect(props).toContain("background-color");
    expect(props).not.toContain("outline");
  });
});
