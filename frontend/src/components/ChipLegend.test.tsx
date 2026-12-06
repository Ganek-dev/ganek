import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { ChipLegend } from "./ChipLegend";

describe("ChipLegend", () => {
  it("stays closed until asked, then explains score, flag, mismatch and waiting", async () => {
    const user = userEvent.setup();
    render(<ChipLegend />);
    const trigger = screen.getByRole("button", { name: "What the chips mean" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("group", { name: "What the chips mean" })).not.toBeInTheDocument();

    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const panel = screen.getByRole("group", { name: "What the chips mean" });
    for (const term of ["Score", "Flag", "Mismatch", "Waiting (-)"]) {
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
    expect(screen.queryByRole("group", { name: "What the chips mean" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("closes on a click outside", async () => {
    const user = userEvent.setup();
    render(
      <div>
        <ChipLegend />
        <p>elsewhere</p>
      </div>,
    );
    await user.click(screen.getByRole("button", { name: "What the chips mean" }));
    await user.click(screen.getByText("elsewhere"));
    expect(screen.queryByRole("group", { name: "What the chips mean" })).not.toBeInTheDocument();
  });
});
