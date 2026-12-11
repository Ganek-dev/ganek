import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BusyLabel } from "./BusyLabel";

describe("BusyLabel", () => {
  it("keeps the label and adds a hidden spinner while busy", () => {
    render(
      <button type="button" aria-busy>
        <BusyLabel busy>Yes, reject</BusyLabel>
      </button>,
    );
    const button = screen.getByRole("button", { name: "Yes, reject" });
    expect(button.querySelector("svg.animate-spin")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  });

  it("renders only the label when idle", () => {
    render(
      <button type="button">
        <BusyLabel busy={false}>Save</BusyLabel>
      </button>,
    );
    expect(
      screen.getByRole("button", { name: "Save" }).querySelector("svg"),
    ).toBeNull();
  });
});
