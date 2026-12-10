import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { PublicPrivacyNotice } from "@/lib/public-api";

import { PrivacyNotice } from "./privacy-notice";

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
      />,
    );
    expect(screen.getByText("Acme Labs Sp. z o.o.")).toBeInTheDocument();
    expect(screen.getByText("12 months")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← Back to careers" })).toHaveAttribute(
      "href",
      "/c/acme",
    );
  });

  it("scopes the page with the candidate focus ring and a readable header tag", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/" />);
    expect(screen.getByRole("main")).toHaveClass("candidate-focus");
    expect(screen.getByText("Careers · Privacy")).toHaveClass("text-g500");
  });

  it("names no calendar processor", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/" />);
    expect(screen.queryByText(/Google/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Calendar/)).not.toBeInTheDocument();
  });

  it("singularizes one month", () => {
    render(<PrivacyNotice notice={makeNotice({ retention_months: 1 })} backHref="/" />);
    expect(screen.getByText("1 month")).toBeInTheDocument();
  });

  it("discloses the link lifetimes, the 60-day interview link included", () => {
    render(<PrivacyNotice notice={makeNotice({})} backHref="/" />);
    const lifetimes = screen.getByText(/private links you receive expire/);
    expect(lifetimes.textContent).toContain("status links after 30 days");
    expect(lifetimes.textContent).toContain("interview booking links after 60 days");
    expect(lifetimes.textContent).toContain("at the deadline stated in the invitation");
  });

  it("discloses the complete integrity-signal list, pastes included", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/" />);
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
      />,
    );
    expect(screen.getByRole("link", { name: "privacy@acme.dev" })).toHaveAttribute(
      "href",
      "mailto:privacy@acme.dev",
    );
    expect(screen.getByText(/no longer have the link, email/)).toBeInTheDocument();
    unmount();
    render(<PrivacyNotice notice={makeNotice()} backHref="/" />);
    expect(screen.queryByText(/contact Acme Labs directly/)).toBeNull();
    expect(screen.queryByRole("link", { name: /@/ })).toBeNull();
  });

  it("always leads the rights section with the self-service path", () => {
    for (const contact of [null, "privacy@acme.dev"]) {
      const { unmount } = render(
        <PrivacyNotice notice={makeNotice({ privacy_contact_email: contact })} backHref="/" />,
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
    render(<PrivacyNotice notice={makeNotice()} backHref="/" />);
    expect(screen.getByText("Withdrawing is not deleting")).toBeInTheDocument();
    expect(screen.queryByText(/silent deletion/)).toBeNull();
  });

  it("shows the own-policy card only when a URL is set", () => {
    const { unmount } = render(
      <PrivacyNotice
        notice={makeNotice({ privacy_policy_url: "https://acme.dev/privacy" })}
        backHref="/"
      />,
    );
    expect(
      screen.getByRole("link", { name: /maintains its own privacy policy/ }),
    ).toHaveAttribute("href", "https://acme.dev/privacy");
    unmount();
    render(<PrivacyNotice notice={makeNotice()} backHref="/" />);
    expect(screen.queryByRole("link", { name: /maintains its own privacy policy/ })).toBeNull();
  });

  it("states the no-auto-reject and no-tracker guarantees", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/" />);
    expect(screen.getByText(/no one is rejected by a machine/)).toBeInTheDocument();
    expect(screen.getByText(/sets no cookies and runs no analytics/)).toBeInTheDocument();
  });
});

describe("PrivacyNotice screening questions", () => {
  it("lists the answers to the job's screening questions among the application data", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/" />);
    expect(
      screen.getByText(/your answers to the job's screening questions/),
    ).toBeInTheDocument();
  });
});

describe("PrivacyNotice imports", () => {
  it("covers people the company imported, with the source and the legal basis", () => {
    render(<PrivacyNotice notice={makeNotice()} backHref="/" />);
    expect(screen.getByText("Imported details")).toBeInTheDocument();
    expect(
      screen.getByText(/The first email you get from this site names that source/),
    ).toBeInTheDocument();
    expect(screen.getByText("Imported candidates")).toBeInTheDocument();
  });
});
