import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { NotFoundScreen } from "./NotFoundScreen";

describe("NotFoundScreen", () => {
  it("carries the candidate focus ring instead of the browser default", () => {
    render(
      <NotFoundScreen title="Page not found" body="Nothing here." home={{ href: "/", label: "Home" }} />,
    );
    expect(screen.getByRole("main")).toHaveClass("candidate-focus");
  });

  it("keeps its way out 44px tall on a touch screen", () => {
    render(
      <NotFoundScreen title="Page not found" body="Nothing here." home={{ href: "/", label: "Home" }} />,
    );
    expect(screen.getByRole("link", { name: "Home" })).toHaveClass("pointer-coarse:min-h-11");
  });
});
