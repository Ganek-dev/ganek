import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DeadEnd } from "./DeadEnd";
import { NotFoundScreen } from "./NotFoundScreen";

const acme = {
  name: "ACME Ganek",
  logo_url: null,
  powered_by: "none" as const,
};

describe("DeadEnd", () => {
  it("with a company: the company header and a way out in its colour", () => {
    render(
      <DeadEnd
        company={acme}
        overline="No longer open"
        title="This role is gone"
        action={{ href: "/", label: "See open positions" }}
      >
        <p>Body copy.</p>
      </DeadEnd>,
    );
    expect(screen.getByText("ACME Ganek")).toBeInTheDocument();
    expect(screen.queryByText("anek")).toBeNull();
    expect(screen.getByText("No longer open")).toHaveClass("text-brand-text");
    expect(screen.getByRole("heading", { name: "This role is gone" })).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "See open positions" });
    expect(link).toHaveClass("bg-brand", "text-brand-foreground", "pointer-coarse:min-h-11");
  });

  it("without a company: the Ganek wordmark, dark-safe, and a neutral way out", () => {
    render(
      <DeadEnd company={null} title="Careers page not found" action={{ href: "/", label: "Home" }}>
        <p>Body copy.</p>
      </DeadEnd>,
    );
    // the plain accent measures 3.0:1 on the dark surface; accent-text is the soft one there
    expect(screen.getByText("G")).toHaveClass("text-accent-text");
    const link = screen.getByRole("link", { name: "Home" });
    expect(link).not.toHaveClass("bg-brand");
    // no Ganek violet on a candidate page
    expect(link.className).not.toMatch(/accent/);
  });

  it("renders the recovery slot and no link when there is no way out", () => {
    render(
      <DeadEnd
        company={acme}
        title="Link expired"
        action={null}
        recovery={<form aria-label="Get a new link" />}
      >
        <p>Body copy.</p>
      </DeadEnd>,
    );
    expect(screen.getByRole("form", { name: "Get a new link" })).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("NotFoundScreen on the DeadEnd frame", () => {
  it("names the company when it is known and wears its theme", () => {
    render(
      <NotFoundScreen
        title="Page not found"
        body="Nothing here."
        home={{ href: "/", label: "See open positions at ACME Ganek" }}
        company={{
          slug: "acme",
          name: "ACME Ganek",
          description: "",
          logo_url: null,
          website: null,
          socials: {},
          theme: { primary_color: "#0a7d3c" },
        }}
      />,
    );
    expect(screen.getByText("ACME Ganek")).toBeInTheDocument();
    expect(screen.getByRole("main").style.getPropertyValue("--brand-primary")).not.toBe("");
  });
});
