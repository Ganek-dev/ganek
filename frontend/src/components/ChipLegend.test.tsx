import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { ChipLegend, legendPosition } from "./ChipLegend";

describe("ChipLegend", () => {
  it("stays closed until asked, then explains score, flag, mismatch and waiting", async () => {
    const user = userEvent.setup();
    render(<ChipLegend />);
    const trigger = screen.getByRole("button", { name: "What the chips mean" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("group", { name: "What the chips mean" }),
    ).not.toBeInTheDocument();

    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const panel = screen.getByRole("group", { name: "What the chips mean" });
    for (const term of ["Score", "Flag", "Mismatch", "Not finished (-)"]) {
      expect(panel).toHaveTextContent(term);
    }
    expect(panel).toHaveTextContent("there is no pass line");
    expect(panel).not.toHaveTextContent(/suspicious|cheat/i);
  });

  it("closes on Escape and hands focus back to the trigger", async () => {
    const user = userEvent.setup();
    render(<ChipLegend />);
    const trigger = screen.getByRole("button", { name: "What the chips mean" });
    await user.click(trigger);
    await user.keyboard("{Escape}");
    expect(
      screen.queryByRole("group", { name: "What the chips mean" }),
    ).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("opens outside the clipped applicant list card, in a portal on the page body", async () => {
    const user = userEvent.setup();
    render(
      <div data-testid="card" className="overflow-clip">
        <ChipLegend />
      </div>,
    );
    await user.click(
      screen.getByRole("button", { name: "What the chips mean" }),
    );
    const panel = screen.getByRole("group", { name: "What the chips mean" });
    expect(screen.getByTestId("card")).not.toContainElement(panel);
    expect(panel.parentElement).toBe(document.body);
    expect(panel).toHaveClass("fixed");
  });

  it("stays open on a click inside the panel", async () => {
    const user = userEvent.setup();
    render(<ChipLegend />);
    await user.click(
      screen.getByRole("button", { name: "What the chips mean" }),
    );
    await user.click(screen.getByText("Mismatch"));
    expect(
      screen.getByRole("group", { name: "What the chips mean" }),
    ).toBeInTheDocument();
  });

  it("keeps the panel inside a 390px viewport", () => {
    // Trigger near the right edge of a phone: the panel is pulled back left.
    expect(legendPosition({ left: 300, bottom: 120 }, 390)).toEqual({
      top: 124,
      left: 86,
      width: 288,
    });
    // Desktop: left-aligned with the trigger.
    expect(legendPosition({ left: 500, bottom: 200 }, 1440)).toEqual({
      top: 204,
      left: 500,
      width: 288,
    });
    // Very narrow: the panel shrinks to fit with the edge gap on both sides.
    expect(legendPosition({ left: 10, bottom: 50 }, 280)).toEqual({
      top: 54,
      left: 16,
      width: 248,
    });
  });

  it("closes on a click outside", async () => {
    const user = userEvent.setup();
    render(
      <div>
        <ChipLegend />
        <p>elsewhere</p>
      </div>,
    );
    await user.click(
      screen.getByRole("button", { name: "What the chips mean" }),
    );
    await user.click(screen.getByText("elsewhere"));
    expect(
      screen.queryByRole("group", { name: "What the chips mean" }),
    ).not.toBeInTheDocument();
  });
});
