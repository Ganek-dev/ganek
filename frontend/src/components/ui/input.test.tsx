import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it } from "vitest";

import { Input } from "./input";

describe("Input", () => {
  it("defaults to the large size: 1.5px border, h-11", () => {
    render(<Input aria-label="Email" />);
    const input = screen.getByRole("textbox", { name: "Email" });
    expect(input).toHaveClass("h-11", "border-[1.5px]", "w-full", "rounded-md", "border-edge");
    expect(input).toHaveAttribute("data-size", "lg");
  });

  it("has a small admin size: 1px border, h-9", () => {
    render(<Input aria-label="Name" size="sm" />);
    const input = screen.getByRole("textbox", { name: "Name" });
    expect(input).toHaveClass("h-9", "border");
    expect(input).not.toHaveClass("h-11", "border-[1.5px]");
    expect(input).toHaveAttribute("data-size", "sm");
  });

  it("maps aria-invalid to the danger border", () => {
    render(<Input aria-label="Email" aria-invalid />);
    const input = screen.getByRole("textbox", { name: "Email" });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveClass("aria-invalid:border-danger");
  });

  it("forwards the ref and native props, and appends extra classes", () => {
    const ref = createRef<HTMLInputElement>();
    render(<Input ref={ref} aria-label="Password" type="password" className="pr-11" />);
    expect(ref.current).toBeInstanceOf(HTMLInputElement);
    expect(ref.current).toHaveAttribute("type", "password");
    expect(ref.current).toHaveClass("pr-11", "h-11");
  });
});
