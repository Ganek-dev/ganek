import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog";

function Open({ showClose }: { showClose?: boolean }) {
  return (
    <Dialog open>
      <DialogContent showClose={showClose}>
        <DialogTitle>Move to interview</DialogTitle>
        <DialogDescription>One stage forward.</DialogDescription>
      </DialogContent>
    </Dialog>
  );
}

describe("DialogContent", () => {
  it("puts the overlay and the panel on the overlay layer, above the sticky header and bars", () => {
    render(<Open />);
    const panel = screen.getByRole("dialog", { name: "Move to interview" });
    expect(panel).toHaveClass("z-50");
    const overlay = document.querySelector(".bg-black\\/40");
    expect(overlay).not.toBeNull();
    expect(overlay).toHaveClass("fixed", "inset-0", "z-50");
  });

  it("gives Close a 32px hit box with a hover fill", () => {
    render(<Open />);
    const close = screen.getByRole("button", { name: "Close" });
    expect(close).toHaveClass("h-8", "w-8", "hover:bg-muted-fill");
  });

  it("drops the corner Close when asked", () => {
    render(<Open showClose={false} />);
    expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
  });
});
