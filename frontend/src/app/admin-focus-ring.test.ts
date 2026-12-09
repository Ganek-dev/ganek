import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The applicants page and every dialog share ONE keyboard focus ring: the
// .admin-focus rule in globals.css (2px --focus-ring, 2px offset). Before it
// buttons and pills showed the browser default and selects and inputs only
// swapped a border colour behind `outline-none`.

const SRC = join(process.cwd(), "src");
const read = (file: string) => readFileSync(join(SRC, file), "utf8");

describe("admin: one focus ring", () => {
  const css = read("app/globals.css");

  it("globals.css draws the ring from the --focus-ring token", () => {
    const rule = css.match(/\.admin-focus :focus-visible\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toContain("outline: 2px solid var(--focus-ring)");
    expect(rule![1]).toContain("outline-offset: 2px");
    // applicant rows fill a clipped card: their ring is drawn inside
    const row = css.match(/\.admin-focus \[data-row\]:focus-visible\s*\{([^}]*)\}/);
    expect(row).not.toBeNull();
    expect(row![1]).toContain("outline-offset: -2px");
  });

  it("the token follows the accent-as-text colour, which is lifted on dark", () => {
    expect(css).toMatch(/--focus-ring:\s*var\(--accent-text\);/);
    const dark = css.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]*)\}/);
    expect(dark).not.toBeNull();
    expect(dark![1]).toContain("--accent-text: var(--accent-soft)");
  });

  it("the rule is unlayered, so it beats the outline-none utilities", () => {
    const before = css.slice(0, css.indexOf(".admin-focus :focus-visible"));
    const opened = (before.match(/@layer[^;{]*\{/g) ?? []).length;
    expect(opened).toBe(0);
  });

  it("the dashboard carries the scope and no control opts out of the ring", () => {
    expect(read("app/admin/page.tsx")).toMatch(/<section className="admin-focus /);
    // the queue, Today and Activity render inside that section
    expect(read("components/DashboardPanels.tsx")).not.toContain("outline-none");
  });

  it("the admin shell scopes the ring on the page area, so every admin page has it", () => {
    expect(read("app/admin/layout.tsx")).toMatch(/<main[^>]*className="admin-focus /);
  });

  it("jobs, the job form and the screening editor no longer hide the outline", () => {
    for (const file of [
      "app/admin/jobs/page.tsx",
      "app/admin/reports/page.tsx",
      "components/reports/ReportFilters.tsx",
      "components/JobForm.tsx",
      "components/ScreeningQuestionsEditor.tsx",
    ]) {
      expect(read(file), file).not.toContain("outline-none");
    }
  });

  it("a wrapper-drawn field takes the ring on the wrapper, not on the bare input", () => {
    const wrapper = css.match(/\.admin-focus \[data-field\]:has\(input:focus-visible\)\s*\{([^}]*)\}/);
    expect(wrapper).not.toBeNull();
    expect(wrapper![1]).toContain("outline: 2px solid var(--focus-ring)");
    expect(css).toMatch(/\.admin-focus \[data-field\] input:focus-visible\s*\{\s*outline: none;/);
    // URL slug (prefix + input) and Tags (chips + input)
    expect(read("components/JobForm.tsx").match(/data-field/g)).toHaveLength(2);
  });

  it("a visually hidden input hands a 2px ring to the label that wraps it", () => {
    const rule = css.match(
      /\.admin-focus label:has\(> input\.sr-only:focus-visible\)\s*\{([^}]*)\}/,
    );
    expect(rule).not.toBeNull();
    expect(rule![1]).toContain("outline: 2px solid var(--focus-ring)");
    expect(rule![1]).toContain("outline-offset: 2px");
    // Branding: logo upload and the corner radius segments are such labels
    const branding = read("app/admin/(settings)/branding/page.tsx");
    expect(branding.match(/className="sr-only"/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("the applicants page and the dialog content carry the scope", () => {
    expect(read("app/admin/applicants/page.tsx")).toMatch(/<section className="admin-focus /);
    expect(read("components/ui/dialog.tsx")).toContain("shadow-lg admin-focus ");
  });
});

// Placeholders used the Tailwind default (the text colour at half alpha):
// #858585 on white, 3.7:1. Admin placeholders now take --placeholder.
describe("admin: readable placeholders", () => {
  const css = read("app/globals.css");
  const light = css.match(/:root\s*\{([^}]*)\}/)![1];
  const dark = css.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]*)\}/)![1];

  const hex = (block: string, token: string): string => {
    const found = block.match(new RegExp(`--${token}:\\s*(#[0-9a-fA-F]{6})\\b`));
    expect(found, token).not.toBeNull();
    return found![1];
  };
  const luminance = (colour: string): number => {
    const [r, g, b] = [1, 3, 5].map((at) => {
      const channel = parseInt(colour.slice(at, at + 2), 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string): number => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  it("the admin scope paints placeholders from the token, fully opaque", () => {
    const rule = css.match(/\.admin-focus ::placeholder\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toContain("color: var(--placeholder)");
    expect(rule![1]).toContain("opacity: 1");
    expect(light).toMatch(/--placeholder:\s*var\(--gray-500\);/);
    // dark inherits the token, which follows the dark --gray-500
    expect(dark).not.toContain("--placeholder:");
  });

  it.each([
    ["light", light],
    ["dark", dark],
  ])("the placeholder is 4.5:1 or more on the card and the page in %s", (_theme, block) => {
    const placeholder = hex(block, "gray-500");
    expect(contrast(placeholder, hex(block, "surface"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(placeholder, hex(block, "background"))).toBeGreaterThanOrEqual(4.5);
  });
});
