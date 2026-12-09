import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { type Scorecard } from "@/lib/api";

import { SubmittedBody } from "./ScorecardParts";

describe("SubmittedBody", () => {
  it("draws empty rating dots with a g500 border so 3 of 4 reads apart from 4 of 4", () => {
    const row = {
      criteria: [{ id: "c1", label: "Communication", hint: "" }],
      ratings: { c1: 3 },
      comment: null,
    } as unknown as Scorecard;
    render(<SubmittedBody row={row} />);
    const dots = screen.getByRole("img", { name: "3 of 4" }).querySelectorAll("span");
    expect(dots).toHaveLength(4);
    expect(dots[2]).toHaveClass("bg-inverse");
    expect(dots[3]).toHaveClass("border-g500");
    expect(dots[3]).not.toHaveClass("border-edge");
  });
});
