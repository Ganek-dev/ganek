import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import Loading from "./loading";

describe("root loading", () => {
  it("is a labelled status on the surface tone", () => {
    render(<Loading />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Loading");
    expect(screen.getByRole("main")).toHaveClass("bg-surface");
    expect(screen.getByRole("main")).not.toHaveClass("bg-background");
  });
});
