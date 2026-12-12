import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// DESIGN.md "The Scale Rule": candidate pages use the text tokens (11, 12,
// 12.5, 13, 13.5, 15, 22, 26) plus the 16px body-reading style. Off-scale
// one-offs (11.5, 14.5, 17, 20, 25, 27) crept back into the status,
// interview, privacy and dead-end pages; this scan keeps them out.

const SRC = join(process.cwd(), "src");

const CANDIDATE_FILES = [
  "app/application/[token]/page.tsx",
  "app/interview/[token]/page.tsx",
  "components/privacy-notice.tsx",
  "components/JobPosting.tsx",
  "components/DeadEnd.tsx",
  "components/NotFoundScreen.tsx",
  "app/error.tsx",
];

// DESIGN "Display": candidate heroes may run larger on wide screens.
const ALLOWED = new Set(["sm:text-[34px]"]);

function read(rel: string): string {
  return readFileSync(join(SRC, rel), "utf8");
}

describe("candidate page type scale", () => {
  it.each(CANDIDATE_FILES)("%s has no arbitrary text-[Npx] sizes", (rel) => {
    const found = [...read(rel).matchAll(/(?:[\w-]+:)*text-\[\d+(?:\.\d+)?px\]/g)]
      .map((m) => m[0])
      .filter((cls) => !ALLOWED.has(cls));
    expect(found).toEqual([]);
  });

  it("the body-reading style is 16/27", () => {
    const css = read("app/globals.css");
    const rule = css.match(/\.body-reading\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toContain("font-size: 16px");
    expect(rule![1]).toContain("line-height: 27px");
  });

  it("privacy reading lines are capped near 65 characters, not max-w-prose", () => {
    const src = read("components/privacy-notice.tsx");
    expect(src).toMatch(/const pCls = "[^"]*max-w-\[56ch\][^"]*body-reading/);
    expect(src).toMatch(/const liCls = "[^"]*max-w-\[56ch\][^"]*body-reading/);
  });

  it("dead-end overlines use label-overline", () => {
    // the job-gone page passes its overline to the shared DeadEnd frame
    expect(read("components/JobPosting.tsx")).toContain('overline="No longer open"');
    expect(read("components/DeadEnd.tsx")).toMatch(
      /`label-overline \$\{company \? "text-brand-text"/,
    );
    expect(read("app/application/[token]/page.tsx")).toContain(
      '<div className="label-overline text-g500">Status link</div>',
    );
  });
});
