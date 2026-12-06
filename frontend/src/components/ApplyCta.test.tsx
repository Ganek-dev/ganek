import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { APPLIED_EVENT, ApplyCta, HeroApplyCta, StickyApplyBar } from "./ApplyCta";

function markApplied() {
  act(() => {
    document.dispatchEvent(new CustomEvent(APPLIED_EVENT));
  });
}

describe("ApplyCta", () => {
  it("jumps to the form until the application is in, then leaves the page", () => {
    render(<ApplyCta />);
    expect(screen.getByRole("link", { name: "Apply for this position" })).toHaveAttribute(
      "href",
      "#apply",
    );

    markApplied();
    expect(screen.queryByRole("link", { name: "Apply for this position" })).toBeNull();
  });
});

describe("HeroApplyCta", () => {
  it("is an anchor to the form with the effort next to it, gone once applied", () => {
    render(<HeroApplyCta effort="three fields, about two minutes" />);
    const link = screen.getByRole("link", { name: "Apply now" });
    expect(link).toHaveAttribute("href", "#apply");
    // inverse of the hero: computed brand foreground as fill, never a fixed colour
    expect(link).toHaveClass("bg-brand-foreground", "text-brand");
    expect(screen.getByText("three fields, about two minutes")).toBeInTheDocument();

    markApplied();
    expect(screen.queryByRole("link", { name: "Apply now" })).toBeNull();
    expect(screen.queryByText("three fields, about two minutes")).toBeNull();
  });
});

describe("StickyApplyBar", () => {
  type Callback = (entries: Partial<IntersectionObserverEntry>[]) => void;
  let notify: Callback | undefined;
  let observed: Element | undefined;

  function stubObserver() {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: Callback) {
          notify = callback;
        }
        observe(element: Element) {
          observed = element;
        }
        disconnect() {}
      },
    );
  }

  function scrollForm(isIntersecting: boolean, top: number) {
    act(() => {
      notify?.([{ isIntersecting, boundingClientRect: { top } as DOMRectReadOnly }]);
    });
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    notify = undefined;
    observed = undefined;
  });

  const bar = () => screen.queryByRole("link", { name: "Apply - about 2 min" });

  it("is a phone-only fixed anchor to the form", () => {
    render(<StickyApplyBar minutes={2} />);
    expect(bar()).toHaveAttribute("href", "#apply");
    // fixed = out of flow, so showing or hiding it cannot shift the page
    expect(bar()?.parentElement).toHaveClass("fixed", "bottom-0", "sm:hidden");
  });

  it("steps aside while the form is on screen or already scrolled past", () => {
    stubObserver();
    render(
      <>
        <section id="apply" />
        <StickyApplyBar minutes={2} />
      </>,
    );
    expect(observed).toBe(document.getElementById("apply"));
    expect(bar()).toBeInTheDocument();

    scrollForm(true, 300);
    expect(bar()).toBeNull();

    // form above the viewport: the candidate is past it, the bar stays away
    scrollForm(false, -900);
    expect(bar()).toBeNull();

    // scrolled back up above the form: the bar returns
    scrollForm(false, 1200);
    expect(bar()).toBeInTheDocument();
  });

  it("leaves for good once the application is in", () => {
    render(<StickyApplyBar minutes={2} />);
    markApplied();
    expect(bar()).toBeNull();
  });
});
