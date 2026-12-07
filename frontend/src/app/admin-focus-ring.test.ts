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

  it("the applicants page and the dialog content carry the scope", () => {
    expect(read("app/admin/applicants/page.tsx")).toMatch(/<section className="admin-focus /);
    expect(read("components/ui/dialog.tsx")).toContain("shadow-lg admin-focus ");
  });
});
