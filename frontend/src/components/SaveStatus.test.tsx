import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SaveStatus } from "./SaveStatus";

describe("SaveStatus", () => {
  it("keeps an empty status mounted while idle", () => {
    render(<SaveStatus />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows saving over saved, and an error as an alert", () => {
    const { rerender } = render(
      <SaveStatus saving="Saving..." saved="Saved" />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Saving...");
    rerender(<SaveStatus saved="Saved" error="Network down" />);
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
    expect(screen.getByRole("alert")).toHaveTextContent("Network down");
  });
});
