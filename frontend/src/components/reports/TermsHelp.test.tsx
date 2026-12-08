import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { TermsHelp } from "./TermsHelp";

const entries = [
  { term: "Reached", text: "Held this step or a later one." },
  { term: "Still here", text: "Live at this step right now." },
];

describe("TermsHelp", () => {
  it("stays closed until asked, then lists every term with its definition", async () => {
    const user = userEvent.setup();
    render(<TermsHelp label="What the terms mean" entries={entries} />);
    const trigger = screen.getByRole("button", { name: "What the terms mean" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("group", { name: "What the terms mean" })).not.toBeInTheDocument();

    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const panel = screen.getByRole("group", { name: "What the terms mean" });
    expect(screen.getByText("Reached", { selector: "dt" })).toBeInTheDocument();
    expect(panel.querySelectorAll("dd")).toHaveLength(2);
    expect(panel).toHaveTextContent("Live at this step right now.");
  });

  it("closes on Escape and hands focus back to the trigger", async () => {
    const user = userEvent.setup();
    render(<TermsHelp label="What the terms mean" entries={entries} />);
    const trigger = screen.getByRole("button", { name: "What the terms mean" });
    await user.click(trigger);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "What the terms mean" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("closes on a click outside", async () => {
    const user = userEvent.setup();
    render(
      <div>
        <TermsHelp label="What the terms mean" entries={entries} />
        <p>elsewhere</p>
      </div>,
    );
    await user.click(screen.getByRole("button", { name: "What the terms mean" }));
    expect(screen.getByRole("group", { name: "What the terms mean" })).toBeInTheDocument();
    await user.click(screen.getByText("elsewhere"));
    expect(screen.queryByRole("group", { name: "What the terms mean" })).not.toBeInTheDocument();
  });
});
