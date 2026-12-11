import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { STAGE_LABELS, stageLabel } from "./stages";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("stageLabel", () => {
  it("reads the shared label for a known stage", () => {
    expect(stageLabel("new")).toBe("New");
    expect(stageLabel("rejected")).toBe("Rejected");
  });

  it("falls back to spaced words for an unknown key, never undefined", () => {
    expect(stageLabel("on_hold")).toBe("on hold");
  });
});

describe("STAGE_LABELS", () => {
  it("is defined once: no other source file keeps its own copy", () => {
    const src = join(process.cwd(), "src");
    const copies = sourceFiles(src).filter((path) =>
      /const STAGE_LABELS\b/.test(readFileSync(path, "utf8")),
    );
    expect(copies.map((path) => path.slice(src.length + 1))).toEqual(["lib/stages.ts"]);
    expect(Object.keys(STAGE_LABELS)).toHaveLength(7);
  });
});
