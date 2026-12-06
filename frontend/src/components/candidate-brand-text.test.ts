import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// --brand-primary is a FILL colour: on text it fails contrast (the demo
// purple is 2.4:1 on the dark surface, a yellow brand 1.5:1 on white).
// Brand-coloured text and icons on the candidate pages use
// --brand-primary-text (text-brand-text), which lib/brand.ts lifts to
// 4.5:1 per theme. Fills (bg-brand, border-brand, accent) keep the brand.

const SRC = join(process.cwd(), "src");
const CANDIDATE_FILES = [
  "components/careers-list.tsx",
  "components/careers.tsx",
  "components/JobPosting.tsx",
  "components/ApplyForm.tsx",
];

describe("candidate pages: brand colour as text", () => {
  it.each(CANDIDATE_FILES)("%s colours text with text-brand-text, never text-brand", (file) => {
    const text = readFileSync(join(SRC, file), "utf8");
    const offenders = text
      .split("\n")
      .map((line, i) => [i + 1, line] as const)
      .filter(([, line]) => /(?:^|[\s"'`:])text-brand(?![\w-])/.test(line))
      .map(([n, line]) => `${n}: ${line.trim()}`);
    expect(offenders).toEqual([]);
  });

  it("job description links use the readable brand text token", () => {
    const css = readFileSync(join(SRC, "app", "globals.css"), "utf8");
    const rule = css.match(/\.job-body a\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toContain("color: var(--brand-primary-text)");
  });
});
