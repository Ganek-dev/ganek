// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { compile } from "tailwindcss";
import { describe, expect, it } from "vitest";

/** Compiles the real globals.css the way the build does, for a handful of
 * utilities. The radius tokens must stay in a non-inline `@theme` block: with
 * `@theme inline` Tailwind bakes `border-radius: 10px` into rounded-md and the
 * per-company override from brandStyle() (lib/brand.ts) never applies. */
const root = path.resolve(__dirname, "../..");
const globals = path.join(root, "src/app/globals.css");
const tailwind = path.join(root, "node_modules/tailwindcss");

async function loadStylesheet(id: string, base: string) {
  const file = id === "tailwindcss" ? path.join(tailwind, "index.css") : path.resolve(base, id);
  return { path: file, base: path.dirname(file), content: fs.readFileSync(file, "utf8") };
}

async function buildCss(candidates: string[]): Promise<string> {
  const { build } = await compile(fs.readFileSync(globals, "utf8"), {
    base: path.dirname(globals),
    loadStylesheet,
    loadModule: async () => {
      throw new Error("globals.css loads no JS modules");
    },
  });
  return build(candidates);
}

describe("globals.css radius tokens", () => {
  it("rounded-* utilities resolve the radius variables at use site", async () => {
    const css = await buildCss(["rounded-sm", "rounded-md", "rounded-lg", "rounded-xl"]);
    for (const size of ["sm", "md", "lg", "xl"]) {
      expect(css).toContain(`border-radius: var(--radius-${size})`);
    }
    // the default scale is still emitted, as :root variables
    expect(css).toMatch(/--radius-sm: 8px/);
    expect(css).toMatch(/--radius-md: 10px/);
    expect(css).toMatch(/--radius-lg: 12px/);
    expect(css).toMatch(/--radius-xl: 14px/);
    // nothing baked in: a literal value here means the token went back inline
    expect(css).not.toMatch(/\.rounded-(?:sm|md|lg|xl)\s*\{[^}]*border-radius:\s*\d/);
  });

  it(".card follows the card radius token", async () => {
    const css = await buildCss(["card"]);
    const rule = /\.card\s*\{[^}]*\}/.exec(css)?.[0] ?? "";
    expect(rule).toContain("border-radius: var(--radius-lg)");
  });
});
