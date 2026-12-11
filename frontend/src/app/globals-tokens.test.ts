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

// The light and dark tokens are written three times: the dark media block,
// .theme-light and .theme-dark (the Branding preview forces one theme on a
// subtree). A token missing from a theme class inherits the :root value of
// the other theme; for --focus-ring that was a 2.81:1 ring inside a forced
// dark subtree, because var() resolves where the token is declared.
describe("theme token lists", () => {
  const css = readFileSync(join(SRC, "app", "globals.css"), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  const darkStart = css.indexOf("@media (prefers-color-scheme: dark)");

  function block(source: string, selector: RegExp): Map<string, string> {
    const body = selector.exec(source)?.[1];
    expect(body, `no block for ${selector}`).toBeDefined();
    const decls = new Map<string, string>();
    for (const m of body!.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)) {
      decls.set(m[1], m[2].trim().replace(/\s+/g, " "));
    }
    return decls;
  }

  const root = block(css.slice(0, darkStart), /:root\s*\{([^}]*)\}/);
  const dark = block(css.slice(darkStart), /^@media[^{]*\{\s*:root\s*\{([^}]*)\}/);
  const themeLight = block(css, /\.theme-light\s*\{([^}]*)\}/);
  const themeDark = block(css, /\.theme-dark\s*\{([^}]*)\}/);

  // tokens built from another token (var(--...) on :root); the dark media
  // block is :root itself, so it resolves them there and needs no copy
  const derived = [...root].filter(([, value]) => /var\(--/.test(value)).map(([n]) => n);

  it("hold the same token names", () => {
    expect(derived).toContain("--focus-ring"); // the parse itself must find something
    const names = [...new Set([...dark.keys(), ...derived])].sort();
    expect([...themeLight.keys()].sort()).toEqual(names);
    expect([...themeDark.keys()].sort()).toEqual(names);
  });

  it(".theme-dark repeats the dark media block value for value", () => {
    for (const [name, value] of themeDark) {
      const expected = dark.get(name) ?? root.get(name);
      expect(value, `${name} in .theme-dark`).toBe(expected);
    }
  });

  it(".theme-light repeats the :root value for value", () => {
    for (const [name, value] of themeLight) {
      expect(root.get(name), `${name} in .theme-light`).toBe(value);
    }
  });

  it("re-declare every derived token in both theme classes", () => {
    for (const name of derived) {
      expect(themeLight.has(name), `${name} missing from .theme-light`).toBe(true);
      expect(themeDark.has(name), `${name} missing from .theme-dark`).toBe(true);
    }
  });
});

// The reduced-motion block collapses every animation to 0.01ms; a spinner
// frozen on its first frame no longer says "busy", so spin stays exempt.
describe("reduced motion", () => {
  const css = readFileSync(join(SRC, "app", "globals.css"), "utf8");
  const start = css.indexOf("@media (prefers-reduced-motion: reduce)");
  const media = css.slice(start, css.indexOf("\n}\n", start));

  it("collapses animations and transitions", () => {
    expect(start).toBeGreaterThan(0);
    expect(media).toMatch(/animation-duration:\s*0\.01ms !important/);
  });

  it("keeps spinners turning, slower than the default 1s", () => {
    const rule = /\.animate-spin\s*\{([^}]*)\}/.exec(media)?.[1] ?? "";
    expect(rule).toMatch(/animation-iteration-count:\s*infinite !important/);
    const seconds = Number(/animation-duration:\s*([\d.]+)s !important/.exec(rule)?.[1]);
    expect(seconds).toBeGreaterThan(1);
  });
});
