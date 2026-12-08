import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import type { CompanyAdmin } from "@/lib/api";
import { AA_TEXT, SURFACE_DARK, SURFACE_LIGHT, contrastRatio, readableOn } from "@/lib/brand";
import { LocaleProvider } from "@/lib/i18n/locale";

import {
  BrandingPreview,
  BrandingPreviewCompact,
  PreviewTimerRing,
  previewCompany,
  previewJobs,
} from "./BrandingPreview";

const company: CompanyAdmin = {
  screening_questions: [],
  slug: "acme",
  mode: "multi",
  smtp_configured: true,
  name: "ACME Ganek",
  description: "We build the robots that move the boxes.",
  logo_url: null,
  website: "https://acme.example",
  socials: {},
  theme: {},
  settings: {},
};

describe("BrandingPreview", () => {
  it("renders the real careers hero and job cards with the company's data", () => {
    render(<BrandingPreview company={company} color="#6d28d9" radius="default" />);
    const frame = screen.getByTestId("branding-preview");
    expect(within(frame).getByText("ACME Ganek")).toBeInTheDocument();
    expect(within(frame).getByText("We build the robots that move the boxes.")).toBeInTheDocument();
    expect(within(frame).getByText("acme.example")).toBeInTheDocument();
    expect(within(frame).getByText("Senior Frontend Engineer")).toBeInTheDocument();
    expect(within(frame).getByText("Backend Engineer (Python)")).toBeInTheDocument();
    expect(within(frame).getByText("Apply for this position")).toBeInTheDocument();
    // a picture of the candidate pages: not a second set of links and headings
    expect(frame).toHaveAttribute("inert");
    expect(frame).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("carries the colour and radius being edited as brand variables", () => {
    render(<BrandingPreview company={company} color="#6d28d9" radius="round" />);
    const frame = screen.getByTestId("branding-preview");
    expect(frame.style.getPropertyValue("--brand-primary")).toBe("#6d28d9");
    expect(frame.style.getPropertyValue("--brand-primary-foreground")).toBe("#ffffff");
    expect(frame.style.getPropertyValue("--radius-lg")).toBe("18px");
  });

  it("draws the timer arc in the brand as text, never the raw brand", () => {
    render(<BrandingPreview company={company} color="#facc15" radius="default" />);
    const frame = screen.getByTestId("branding-preview");
    expect(within(frame).getByTestId("preview-ring-arc")).toHaveAttribute(
      "stroke",
      "var(--brand-primary-text)",
    );
    // the frame's text colour comes from brandStyle: both theme variants
    const text = frame.style.getPropertyValue("--brand-primary-text");
    expect(text).toContain(readableOn("#facc15", SURFACE_LIGHT));
    expect(text).toContain(readableOn("#facc15", SURFACE_DARK));
    expect(frame.querySelector('[style*="color: var(--brand-primary)"]')).toBeNull();
  });

  it("switches the preview theme without touching the admin theme", async () => {
    const htmlBefore = document.documentElement.getAttributeNames().join(",");
    render(<BrandingPreview company={company} color="#6d28d9" radius="default" />);
    const frame = screen.getByTestId("branding-preview");
    expect(frame).toHaveClass("theme-light");
    expect(screen.getByRole("radio", { name: "Light" })).toBeChecked();

    await userEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(frame).toHaveClass("theme-dark");
    expect(frame).not.toHaveClass("theme-light");
    expect(frame).toHaveAttribute("data-preview-theme", "dark");
    expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
    // the admin theme is untouched: no class or attribute lands on <html>
    expect(document.documentElement.getAttributeNames().join(",")).toBe(htmlBefore);
    expect(document.documentElement.className).toBe("");
    expect(document.documentElement).not.toHaveAttribute("data-theme");
    expect(document.body.className).toBe("");
  });

  it("switches with the keyboard (native radios in a named group)", async () => {
    render(<BrandingPreview company={company} color="#6d28d9" radius="default" />);
    expect(screen.getByRole("group", { name: "Preview theme" })).toBeInTheDocument();
    const light = screen.getByRole("radio", { name: "Light" });
    light.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
    expect(screen.getByTestId("branding-preview")).toHaveClass("theme-dark");
  });

  it("labels the switch in German", () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    try {
      render(
        <LocaleProvider>
          <BrandingPreview company={company} color="#6d28d9" radius="default" />
        </LocaleProvider>,
      );
      expect(screen.getByRole("group", { name: "Design der Vorschau" })).toBeInTheDocument();
      expect(screen.getByRole("radio", { name: "Hell" })).toBeChecked();
      expect(screen.getByRole("radio", { name: "Dunkel" })).toBeInTheDocument();
      expect(screen.getByText(/Das Admin-Design bleibt unverändert/)).toBeInTheDocument();
      // candidate copy stays English
      expect(screen.getByText("Apply for this position")).toBeInTheDocument();
    } finally {
      window.localStorage.clear();
    }
  });
});

describe("BrandingPreviewCompact", () => {
  it("shows the apply button and the ring in light and in dark at once", () => {
    render(<BrandingPreviewCompact color="#1e1b4b" radius="sharp" />);
    const strip = screen.getByTestId("branding-preview-compact");
    const frames = strip.querySelectorAll("[data-preview-theme]");
    expect(Array.from(frames, (f) => f.getAttribute("data-preview-theme"))).toEqual([
      "light",
      "dark",
    ]);
    expect(frames[0]).toHaveClass("theme-light");
    expect(frames[1]).toHaveClass("theme-dark");
    for (const frame of frames) {
      expect(frame).toHaveAttribute("inert");
      expect(within(frame as HTMLElement).getByText("Apply")).toBeInTheDocument();
      expect(within(frame as HTMLElement).getByTestId("preview-ring-arc")).toHaveAttribute(
        "stroke",
        "var(--brand-primary-text)",
      );
      expect((frame as HTMLElement).style.getPropertyValue("--radius-md")).toBe("4px");
    }
    expect(within(strip).getByText("Light")).toBeInTheDocument();
    expect(within(strip).getByText("Dark")).toBeInTheDocument();
  });
});

describe("preview data", () => {
  it("builds the public company from the admin one with the edited theme", () => {
    const pub = previewCompany(company, "#6d28d9", "round");
    expect(pub).toMatchObject({
      slug: "acme",
      name: "ACME Ganek",
      website: "https://acme.example",
      theme: { primary_color: "#6d28d9", radius: "round" },
      powered_by: "none",
    });
  });

  it("dates the sample jobs relative to now so the cards show an age", () => {
    const jobs = previewJobs(new Date("2026-12-08T12:00:00Z"));
    expect(jobs.map((job) => job.published_at)).toEqual([
      "2026-11-24T12:00:00.000Z",
      "2026-11-17T12:00:00.000Z",
    ]);
    expect(jobs.every((job) => job.tags.length === 3)).toBe(true);
  });

  it("the ring's brand text clears AA on the dark surface for ACME indigo", () => {
    // #6d28d9 as raw text on #1b1b1f is about 2.3:1; the preview uses the
    // lifted --brand-primary-text, the same value the quiz ring uses
    expect(contrastRatio("#6d28d9", SURFACE_DARK)!).toBeLessThan(AA_TEXT);
    const dark = readableOn("#6d28d9", SURFACE_DARK);
    expect(contrastRatio(dark, SURFACE_DARK)!).toBeGreaterThanOrEqual(AA_TEXT);
    const light = readableOn("#6d28d9", SURFACE_LIGHT);
    expect(contrastRatio(light, SURFACE_LIGHT)!).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it("the ring digits keep the foreground colour like the quiz", () => {
    render(<PreviewTimerRing size={40} label="0:09" />);
    const digits = screen.getByText("0:09");
    expect(digits).toHaveClass("text-foreground");
    expect(digits.style.color).toBe("");
  });
});
