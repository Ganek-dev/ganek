import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";

import { Button, buttonClass } from "./button";

describe("Button", () => {
  it("defaults to a primary md button of type button", () => {
    render(<Button>Save</Button>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveAttribute("data-variant", "primary");
    expect(button).toHaveAttribute("data-size", "md");
    expect(button).toHaveClass("bg-inverse", "text-inverse-foreground", "h-9", "rounded-md");
  });

  it.each([
    ["primary", ["bg-inverse", "text-inverse-foreground"]],
    ["secondary", ["border", "border-edge", "bg-surface", "text-g700"]],
    ["brand", ["bg-brand", "text-brand-foreground"]],
    ["danger", ["border", "border-danger", "text-danger"]],
  ] as const)("renders the %s variant", (variant, classes) => {
    render(<Button variant={variant}>Go</Button>);
    expect(screen.getByRole("button", { name: "Go" })).toHaveClass(...classes);
  });

  it.each([
    ["sm", "h-8", "text-13"],
    ["md", "h-9", "text-13.5"],
    ["lg", "h-11", "text-15"],
  ] as const)("renders the %s size", (size, height, text) => {
    render(<Button size={size}>Go</Button>);
    expect(screen.getByRole("button", { name: "Go" })).toHaveClass(height, text);
  });

  it("gives bordered variants the 1.5px border at lg only", () => {
    render(
      <>
        <Button variant="secondary" size="lg">
          Large
        </Button>
        <Button variant="secondary" size="sm">
          Small
        </Button>
        <Button size="lg">Filled</Button>
      </>,
    );
    const large = screen.getByRole("button", { name: "Large" });
    expect(large).toHaveClass("border-[1.5px]");
    expect(large).not.toHaveClass("border");
    expect(screen.getByRole("button", { name: "Small" })).toHaveClass("border");
    const filled = screen.getByRole("button", { name: "Filled" });
    expect(filled).not.toHaveClass("border");
    expect(filled).not.toHaveClass("border-[1.5px]");
  });

  it("keeps its accessible name while busy, with a spinner, aria-busy and disabled", () => {
    const { container } = render(<Button busy>Log in</Button>);
    const button = screen.getByRole("button", { name: "Log in" });
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toBeDisabled();
    expect(container.querySelector("svg.animate-spin")).not.toBeNull();
  });

  it("has no spinner or aria-busy when idle", () => {
    const { container } = render(<Button>Log in</Button>);
    const button = screen.getByRole("button", { name: "Log in" });
    expect(button).not.toHaveAttribute("aria-busy");
    expect(button).toBeEnabled();
    expect(container.querySelector("svg.animate-spin")).toBeNull();
  });

  it("forwards the ref, native props and extra classes", async () => {
    const ref = createRef<HTMLButtonElement>();
    const onClick = vi.fn();
    render(
      <Button ref={ref} type="submit" className="w-full" onClick={onClick}>
        Send
      </Button>,
    );
    expect(ref.current).toBeInstanceOf(HTMLButtonElement);
    expect(ref.current).toHaveAttribute("type", "submit");
    expect(ref.current).toHaveClass("w-full");
    await userEvent.click(ref.current!);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("buttonClass styles a link the same way", () => {
    expect(buttonClass({ variant: "secondary", size: "lg", className: "w-full" })).toContain(
      "border-[1.5px]",
    );
    expect(buttonClass()).toContain("bg-inverse");
  });
});
