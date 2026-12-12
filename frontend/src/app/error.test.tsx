import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { usePathname } = vi.hoisted(() => ({ usePathname: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname }));

import { careersHrefFor } from "@/lib/candidate-paths";

import ErrorPage from "./error";
import GlobalError from "./global-error";

const COPY = "Something went wrong on our side. It wasn't anything you did. Try again in a moment.";

beforeEach(() => vi.clearAllMocks());

describe("root error boundary", () => {
  it("on a careers page: plain copy, a way back, no platform logo", () => {
    usePathname.mockReturnValue("/c/acme/jobs/dev");
    render(<ErrorPage error={new Error("boom")} reset={() => {}} />);
    expect(screen.getByText(COPY)).toBeInTheDocument();
    expect(screen.queryByText(/logs/)).toBeNull();
    expect(screen.queryByText("Ganek")).toBeNull();
    expect(screen.getByRole("link", { name: "Back to the careers page" })).toHaveAttribute(
      "href",
      "/c/acme",
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    // 44px on a touch screen (DESIGN.md candidate target).
    expect(screen.getByRole("button", { name: "Try again" })).toHaveClass("pointer-coarse:min-h-11");
    expect(screen.getByRole("link", { name: "Back to the careers page" })).toHaveClass(
      "pointer-coarse:min-h-11",
    );
  });

  it("scopes the focus ring by audience: candidate pages brand, everything else admin", () => {
    usePathname.mockReturnValue("/c/acme/jobs/dev");
    const { unmount } = render(<ErrorPage error={new Error("boom")} reset={() => {}} />);
    expect(screen.getByRole("main")).toHaveClass("candidate-focus");
    unmount();
    usePathname.mockReturnValue("/login");
    render(<ErrorPage error={new Error("boom")} reset={() => {}} />);
    expect(screen.getByRole("main")).toHaveClass("admin-focus");
  });

  it("on a token page: no careers link it cannot know", () => {
    usePathname.mockReturnValue("/application/tok");
    render(<ErrorPage error={new Error("boom")} reset={() => {}} />);
    expect(screen.getByText(COPY)).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("calls reset on Try again", () => {
    usePathname.mockReturnValue("/admin");
    const reset = vi.fn();
    render(<ErrorPage error={new Error("boom")} reset={reset} />);
    screen.getByRole("button", { name: "Try again" }).click();
    expect(reset).toHaveBeenCalledOnce();
  });
});

describe("careersHrefFor", () => {
  it("derives the way back from the path", () => {
    expect(careersHrefFor("/c/acme")).toBe("/c/acme");
    expect(careersHrefFor("/c/acme/jobs/dev/apply")).toBe("/c/acme");
    expect(careersHrefFor("/jobs/dev")).toBe("/");
    expect(careersHrefFor("/privacy")).toBe("/");
    expect(careersHrefFor("/quiz/tok")).toBeNull();
    expect(careersHrefFor("/admin/jobs")).toBeNull();
  });
});

describe("global error boundary", () => {
  it("says nothing about logs and carries a dark-mode override", () => {
    const { container } = render(<GlobalError error={new Error("boom")} reset={() => {}} />);
    expect(container.textContent).toContain(COPY);
    expect(container.textContent).not.toMatch(/logs/);
    const style = document.querySelector("style");
    expect(style?.textContent).toMatch(/prefers-color-scheme: dark/);
  });
});
