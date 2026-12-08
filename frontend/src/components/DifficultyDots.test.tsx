import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DifficultyDots } from "./DifficultyDots";

describe("DifficultyDots", () => {
  it("names the level for screen readers and fills that many dots", () => {
    render(<DifficultyDots level={3} />);
    const dots = screen.getByRole("img", { name: "Difficulty 3 of 5" });
    expect(dots).toHaveAttribute("title", "Difficulty 3/5");
    const marks = Array.from(dots.children);
    expect(marks).toHaveLength(5);
    expect(marks.filter((m) => m.className.includes("bg-g600"))).toHaveLength(3);
    expect(marks.filter((m) => m.className.includes("bg-g300"))).toHaveLength(2);
  });

  it.each([1, 5])("uses the neutral ramp for level %i: no green, amber or red", (level) => {
    render(<DifficultyDots level={level} />);
    const dots = screen.getByRole("img", { name: `Difficulty ${level} of 5` });
    expect(dots.innerHTML).not.toMatch(/green-|amber-|red-|emerald-/);
    expect(dots.children[0].className).toContain("bg-g600");
    expect(dots.children[4].className).toContain(level === 5 ? "bg-g600" : "bg-g300");
  });
});
