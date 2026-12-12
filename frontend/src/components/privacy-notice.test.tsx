import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PublicPrivacyNotice } from "@/lib/public-api";

import { ApiError, publicApplications } from "@/lib/api";

import { NOTICE_UPDATED_ON, PrivacyNotice } from "./privacy-notice";

const LINKS = "/api/v1/public/companies/acme/privacy/links";

function makeNotice(overrides: Partial<PublicPrivacyNotice> = {}): PublicPrivacyNotice {
  return {
    company_name: "Acme Labs",
    legal_name: "Acme Labs",
    privacy_contact_email: null,
    retention_months: 6,
    privacy_policy_url: null,
    brand_primary: null,
    logo_url: null,
    ...overrides,
  };
}

describe("PrivacyNotice", () => {
  it("names the controller and the retention period", () => {
    render(
      <PrivacyNotice
        notice={makeNotice({ legal_name: "Acme Labs Sp. z o.o.", retention_months: 12 })}
        backHref="/c/acme"
        linksPath={LINKS}
      />,
    );
    expect(screen.getByText("Acme Labs Sp. z o.o.")).toBeInTheDocument();
    expect(screen.getByText("12 months")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to careers" })).toHaveAttribute(
      "href",
      "/c/acme",
    );
  });

  it("scopes the page with the candidate focus ring and a readable header tag", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/"
        linksPath={LINKS} />);
    expect(screen.getByRole("main")).toHaveClass("candidate-focus");
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(crumbs.querySelector("ol")).toHaveClass("text-g500");
    expect(within(crumbs).getByText("Privacy")).toHaveAttribute("aria-current", "page");
  });

  it("links the logo, company name and breadcrumb back to the careers page", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/c/acme"
        linksPath={LINKS} />);
    expect(screen.getByRole("link", { name: "Acme Labs" })).toHaveAttribute("href", "/c/acme");
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(crumbs).getByRole("link", { name: "Careers" })).toHaveAttribute(
      "href",
      "/c/acme",
    );
  });

  it("gives its small links 44px hit areas on a touch screen", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/c/acme" linksPath={LINKS} />);
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(crumbs).getByRole("link", { name: "Careers" })).toHaveClass(
      "pointer-coarse:py-[14px]",
    );
    expect(screen.getByRole("link", { name: "Back to careers" })).toHaveClass(
      "pointer-coarse:min-h-11",
    );
    const box = screen.getByRole("region", { name: "In short" });
    for (const link of within(box).getAllByRole("link")) {
      expect(link).toHaveClass("pointer-coarse:py-[14px]");
    }
  });

  it("opens with an in-short box whose links land on real sections", () => {
    const { container } = render(
      <PrivacyNotice
        notice={makeNotice({ legal_name: "Acme Labs GmbH", retention_months: 9 })}
        backHref="/"
        linksPath={LINKS}
      />,
    );
    const box = screen.getByRole("region", { name: "In short" });
    expect(box.textContent).toContain("Acme Labs GmbH");
    expect(box.textContent).toContain("9 months after a decision");
    const targets: Record<string, string> = {
      "Who sees it": "Who sees your data",
      "How long it's kept": "How long it's kept",
      "Your rights": "Your rights",
    };
    for (const [label, heading] of Object.entries(targets)) {
      const href = within(box).getByRole("link", { name: label }).getAttribute("href")!;
      expect(href).toMatch(/^#/);
      const section = container.querySelector(href);
      expect(section, href).not.toBeNull();
      expect(within(section as HTMLElement).getByRole("heading", { level: 2 })).toHaveTextContent(
        heading,
      );
    }
  });

  it("keeps legal citations on one line and body text at a readable measure", () => {
    const { container } = render(<PrivacyNotice notice={makeNotice()} backHref="/"
        linksPath={LINKS} />);
    const cites = [...container.querySelectorAll("span.whitespace-nowrap")].map(
      (el) => el.textContent,
    );
    expect(cites).toContain("GDPR art. 6(1)(b)");
    expect(cites.filter((c) => c === "art. 6(1)(f)")).toHaveLength(3);
    for (const el of container.querySelectorAll("main li, main p")) {
      if (el.closest("nav")) continue;
      expect(el).toHaveClass("max-w-[56ch]");
    }
  });

  it("names no calendar processor", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/"
        linksPath={LINKS} />);
    expect(screen.queryByText(/Google/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Calendar/)).not.toBeInTheDocument();
  });

  it("singularizes one month", () => {
    render(<PrivacyNotice notice={makeNotice({ retention_months: 1 })} backHref="/"
        linksPath={LINKS} />);
    expect(screen.getByText("1 month")).toBeInTheDocument();
  });

  it("discloses the link lifetimes, the 60-day interview link included", () => {
    render(<PrivacyNotice notice={makeNotice({})} backHref="/"
        linksPath={LINKS} />);
    const lifetimes = screen.getByText(/private links you receive expire/);
    expect(lifetimes.textContent).toContain("status links after 30 days");
    expect(lifetimes.textContent).toContain("interview booking links after 60 days");
    expect(lifetimes.textContent).toContain("at the deadline stated in the invitation");
  });

  it("discloses the complete integrity-signal list, pastes included", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/"
        linksPath={LINKS} />);
    const signals = screen.getByText(/tab switches \(with how long you were away\)/);
    expect(signals.textContent).toContain("pastes");
    expect(signals.textContent).toContain("window resizes");
    expect(signals.textContent).toContain("tied to the question that was open");
  });

  it("links the privacy contact when set, falls back when not", () => {
    const { unmount } = render(
      <PrivacyNotice
        notice={makeNotice({ privacy_contact_email: "privacy@acme.dev" })}
        backHref="/"
        linksPath={LINKS}
      />,
    );
    expect(screen.getByRole("link", { name: "privacy@acme.dev" })).toHaveAttribute(
      "href",
      "mailto:privacy@acme.dev",
    );
    expect(screen.getByText(/For anything else, email/)).toBeInTheDocument();
    unmount();
    render(<PrivacyNotice notice={makeNotice()} backHref="/"
        linksPath={LINKS} />);
    expect(screen.queryByText(/contact Acme Labs directly/)).toBeNull();
    expect(screen.queryByRole("link", { name: /@/ })).toBeNull();
  });

  it("always leads the rights section with the self-service path", () => {
    for (const contact of [null, "privacy@acme.dev"]) {
      const { unmount } = render(
        <PrivacyNotice notice={makeNotice({ privacy_contact_email: contact })} backHref="/"
        linksPath={LINKS} />,
      );
      const rights = screen.getByRole("heading", { name: "Your rights" }).parentElement!;
      const paragraphs = rights.querySelectorAll("p");
      expect(paragraphs[1].textContent).toContain("From your application status page");
      expect(paragraphs[1].textContent).toContain("Request a copy of my data");
      expect(paragraphs[1].textContent).toContain("Ask for my data to be deleted");
      unmount();
    }
  });

  it("says plainly that withdrawing is not deleting", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/"
        linksPath={LINKS} />);
    expect(screen.getByText("Withdrawing is not deleting")).toBeInTheDocument();
    expect(screen.queryByText(/silent deletion/)).toBeNull();
  });

  it("shows the own-policy card only when a URL is set", () => {
    const { unmount } = render(
      <PrivacyNotice
        notice={makeNotice({ privacy_policy_url: "https://acme.dev/privacy" })}
        backHref="/"
        linksPath={LINKS}
      />,
    );
    expect(
      screen.getByRole("link", { name: /maintains its own privacy policy/ }),
    ).toHaveAttribute("href", "https://acme.dev/privacy");
    unmount();
    render(<PrivacyNotice notice={makeNotice()} backHref="/"
        linksPath={LINKS} />);
    expect(screen.queryByRole("link", { name: /maintains its own privacy policy/ })).toBeNull();
  });

  it("cues that the own-policy link opens a new tab", () => {
    render(
      <PrivacyNotice
        notice={makeNotice({ privacy_policy_url: "https://acme.dev/privacy" })}
        backHref="/"
        linksPath={LINKS}
      />,
    );
    const link = screen.getByRole("link", { name: /\(opens in a new tab\)/ });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.querySelector("svg")).not.toBeNull();
  });

  it("names reviewers among the people who see the data", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/"
        linksPath={LINKS} />);
    const whoSees = document.getElementById("who-sees")!;
    expect(
      within(whoSees).getByText(
        "Colleagues the hiring team asks to review you see your application and assessment, nothing else.",
      ),
    ).toBeInTheDocument();
  });

  it("applies the company corner radius from the branding settings", () => {
    render(<PrivacyNotice notice={makeNotice({ brand_radius: "round" })} backHref="/"
        linksPath={LINKS} />);
    expect(screen.getByRole("main").style.getPropertyValue("--radius-lg")).toBe("18px");
  });

  it("keeps the default radius scale when none is set", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/"
        linksPath={LINKS} />);
    expect(screen.getByRole("main").style.getPropertyValue("--radius-lg")).toBe("");
  });

  it("draws the back link arrow as an icon, not a text glyph", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/"
        linksPath={LINKS} />);
    const back = screen.getByRole("link", { name: "Back to careers" });
    expect(back.textContent).not.toMatch(/\u2190/);
    expect(back.querySelector("svg")).not.toBeNull();
  });

  it("states the no-auto-reject and no-tracker guarantees", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/"
        linksPath={LINKS} />);
    expect(screen.getByText(/no one is rejected by a machine/)).toBeInTheDocument();
    expect(screen.getByText(/sets no cookies and runs no analytics/)).toBeInTheDocument();
  });
});

describe("PrivacyNotice screening questions", () => {
  it("lists the answers to the job's screening questions among the application data", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/"
        linksPath={LINKS} />);
    expect(
      screen.getByText(/your answers to the job's screening questions/),
    ).toBeInTheDocument();
  });
});

describe("PrivacyNotice imports", () => {
  it("covers people the company imported, with the source and the legal basis", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/"
        linksPath={LINKS} />);
    expect(screen.getByText("Imported details")).toBeInTheDocument();
    expect(
      screen.getByText(/The first email you get from this site names that source/),
    ).toBeInTheDocument();
    expect(screen.getByText("Imported candidates")).toBeInTheDocument();
  });

  describe("lost status link", () => {
    afterEach(() => vi.restoreAllMocks());

    it("offers the recovery form whether or not a contact is set", () => {
      for (const contact of [null, "privacy@acme.dev"]) {
        const { unmount } = render(
          <PrivacyNotice
            notice={makeNotice({ privacy_contact_email: contact })}
            backHref="/"
            linksPath={LINKS}
          />,
        );
        expect(
          screen.getByRole("heading", { name: "Lost your status link or it expired?" }),
        ).toHaveAttribute("id", "status-links");
        expect(screen.getByLabelText("Email you applied with")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Email me fresh links" })).toBeInTheDocument();
        unmount();
      }
    });

    it("sends the address to the company's links path and answers neutrally", async () => {
      const send = vi
        .spyOn(publicApplications, "privacyLinks")
        .mockResolvedValue({ status: "received" });
      render(<PrivacyNotice notice={makeNotice()} backHref="/" linksPath={LINKS} />);
      await userEvent.type(screen.getByLabelText("Email you applied with"), "jane@acme.dev");
      await userEvent.click(screen.getByRole("button", { name: "Email me fresh links" }));
      expect(send).toHaveBeenCalledWith(LINKS, "jane@acme.dev");
      expect(await screen.findByRole("status")).toHaveTextContent(
        "If we have an application from that address, we've emailed your links.",
      );
    });

    it("says when the server refuses the address, on the field", async () => {
      vi.spyOn(publicApplications, "privacyLinks").mockRejectedValue(
        new ApiError(422, "value is not a valid email address"),
      );
      render(<PrivacyNotice notice={makeNotice()} backHref="/" linksPath={LINKS} />);
      const field = screen.getByLabelText("Email you applied with");
      await userEvent.type(field, "jane@acme");
      await userEvent.click(screen.getByRole("button", { name: "Email me fresh links" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Check the email address - it doesn't look complete.",
      );
      expect(field).toHaveAttribute("aria-invalid", "true");
    });
  });

  it("dates the notice text", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/" linksPath={LINKS} />);
    const stamp = screen.getByText(/Last updated/).querySelector("time");
    expect(stamp).toHaveAttribute("dateTime", NOTICE_UPDATED_ON);
    expect(stamp?.textContent).toMatch(/^\d{1,2} [A-Z][a-z]+ \d{4}$/);
  });
});
