import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Status colour goes through the ok / warn / danger tokens (and their -soft
// variants) only: they swap per theme and each text / soft pair reaches
// 4.5:1. Raw Tailwind red / amber / emerald classes must not come back in
// src. Owner decision 2026-12-10 (design system foundations, point 2).

const SRC = join(process.cwd(), "src");
const RAW_STATUS = /(text|bg|border)-(red|amber|emerald)-[0-9]+/g;

// Documented exemptions: exact class strings that are not status colour or
// cannot follow the theme. Anything else in these files is still checked.
const EXEMPT: Record<string, { allow: string[]; why: string }> = {
  "components/CompanySwitcher.tsx": {
    allow: ['"text-red-300"'],
    why: "the admin sidebar is dark in both themes, so its error text cannot use the theme-swapped danger token",
  },
  "app/admin/team/page.tsx": {
    allow: [
      '"bg-emerald-100 dark:bg-emerald-950"',
      '"text-emerald-700 dark:text-emerald-300"',
      '"bg-amber-100 dark:bg-amber-950"',
      '"text-amber-700 dark:text-amber-300"',
    ],
    why: "AVATAR_PALETTE is decorative identity colour beside sky, rose and violet, not status",
  },
};

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

function rawStatusHits(file: string, source: string): string[] {
  let text = source;
  for (const allowed of EXEMPT[file]?.allow ?? []) text = text.split(allowed).join("");
  return [...text.matchAll(RAW_STATUS)].map((m) => `${file}: ${m[0]}`);
}

describe("status colour uses the ok, warn and danger tokens", () => {
  const files = sources(SRC);

  it("scans the source tree", () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it("no source file uses raw red, amber or emerald classes", () => {
    const hits = files.flatMap((f) =>
      rawStatusHits(relative(SRC, f).split("\\").join("/"), readFileSync(f, "utf8")),
    );
    expect(hits).toEqual([]);
  });

  it("every exemption still matches its file", () => {
    for (const [file, { allow }] of Object.entries(EXEMPT)) {
      const source = readFileSync(join(SRC, file), "utf8");
      for (const allowed of allow) expect(source, `${file} ${allowed}`).toContain(allowed);
    }
  });

  it("catches a planted raw class and ignores the tokens", () => {
    expect(rawStatusHits("components/X.tsx", 'className="text-amber-700"')).toEqual([
      "components/X.tsx: text-amber-700",
    ]);
    expect(rawStatusHits("components/X.tsx", 'className="dark:bg-emerald-950"')).toHaveLength(1);
    expect(rawStatusHits("components/X.tsx", 'className="hover:border-red-400"')).toHaveLength(1);
    expect(
      rawStatusHits("components/X.tsx", 'className="border-warn/30 bg-warn-soft text-warn"'),
    ).toEqual([]);
  });

  it("an exemption covers only its own file and string", () => {
    expect(rawStatusHits("components/CompanySwitcher.tsx", '"text-red-300"')).toEqual([]);
    expect(rawStatusHits("components/CompanySwitcher.tsx", '"text-red-700"')).toHaveLength(1);
    expect(rawStatusHits("components/Other.tsx", '"text-red-300"')).toHaveLength(1);
  });
});
