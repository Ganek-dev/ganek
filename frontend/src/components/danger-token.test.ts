import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Error text and error borders once mixed raw red classes with the danger
// token. They now use text-danger and border-danger, which reach 4.5:1 in
// every theme block, so the raw pairs must not come back.

const SRC = join(process.cwd(), "src");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

const RAW_ERROR = [
  "text-red-600 dark:text-red-400",
  "border-red-600 dark:border-red-400",
  "aria-invalid:border-red-",
  "aria-[invalid=true]:border-red-",
  "border-red-500",
];

describe("error text and borders use the danger token", () => {
  const files = sources(SRC);

  it("scans the source tree", () => {
    expect(files.length).toBeGreaterThan(50);
  });

  for (const raw of RAW_ERROR) {
    it(`no source file uses ${raw}`, () => {
      const hits = files.filter((f) => readFileSync(f, "utf8").includes(raw));
      expect(hits).toEqual([]);
    });
  }

  it("the shared InlineError uses text-danger", () => {
    const source = readFileSync(join(SRC, "components", "InlineError.tsx"), "utf8");
    expect(source).toContain('className="text-sm text-danger"');
  });
});
