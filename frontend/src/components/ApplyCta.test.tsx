import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { APPLIED_EVENT, ApplyCta } from "./ApplyCta";

describe("ApplyCta", () => {
  it("jumps to the form until the application is in, then leaves the page", () => {
    render(<ApplyCta />);
    expect(screen.getByRole("link", { name: "Apply for this position" })).toHaveAttribute(
      "href",
      "#apply",
    );

    act(() => {
      document.dispatchEvent(new CustomEvent(APPLIED_EVENT));
    });
    expect(screen.queryByRole("link", { name: "Apply for this position" })).toBeNull();
  });
});
