import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AuthShell } from "@/components/AuthShell";

// Every page shows ONE keyboard focus ring: candidate pages the brand-text
// ring (.candidate-focus), admin and sign-in pages the accent ring
// (.admin-focus). The self-host careers root, the quiz and the auth pages
// had no scope and fell back to the browser default.

const SRC = join(process.cwd(), "src");
const read = (file: string) => readFileSync(join(SRC, file), "utf8");

describe("focus ring scope", () => {
  it("the single-mode careers root main carries the candidate scope, like /c/[slug]", () => {
    expect(read("app/page.tsx")).toMatch(/<main\s+className="candidate-focus /);
    expect(read("app/c/[slug]/page.tsx")).toMatch(/<main\s+className="candidate-focus /);
  });

  it("every quiz screen main carries the candidate scope", () => {
    const mains = read("app/quiz/[token]/page.tsx").match(/<main\s+className=[^\n]*/g) ?? [];
    expect(mains.length).toBeGreaterThan(0);
    for (const main of mains) expect(main).toContain("candidate-focus");
  });

  it("the auth shell (login, setup, reset, verify) carries the admin scope", () => {
    render(
      <AuthShell title="Sign in">
        <input aria-label="Email" />
      </AuthShell>,
    );
    expect(screen.getByRole("main")).toHaveClass("admin-focus");
  });
});
