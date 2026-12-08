import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { companyApi, type CompanyAdmin } from "@/lib/api";
import { SURFACE_DARK, SURFACE_LIGHT, readableOn } from "@/lib/brand";
import { LocaleProvider } from "@/lib/i18n/locale";

import BrandingPage from "./page";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/branding",
}));

vi.mock("@/components/CustomDomainCard", () => ({
  CustomDomainCard: () => null,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    companyApi: {
      get: vi.fn(),
      updateBranding: vi.fn(),
      updateSettings: vi.fn(),
      uploadLogo: vi.fn(),
      removeLogo: vi.fn(),
    },
  };
});

const mocked = vi.mocked(companyApi);

/** jsdom serialises an inline `background: #rrggbb` as rgb(r, g, b). */
function hexToCssRgb(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(value >> 16) & 0xff}, ${(value >> 8) & 0xff}, ${value & 0xff})`;
}

function makeCompany(overrides: Partial<CompanyAdmin> = {}): CompanyAdmin {
  return {
    screening_questions: [],
    slug: "acme",
    mode: "multi" as const,
    smtp_configured: true,
    name: "ACME Ganek",
    description: "",
    logo_url: null,
    website: null,
    socials: {},
    theme: {},
    settings: {},
    ...overrides,
  };
}

describe("BrandingPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.get.mockResolvedValue(makeCompany());
    mocked.updateBranding.mockImplementation((patch) =>
      Promise.resolve(
        makeCompany({
          theme: {
            ...(patch.primary_color ? { primary_color: patch.primary_color } : {}),
            ...(patch.radius ? { radius: patch.radius } : {}),
          },
        }),
      ),
    );
  });

  it("loads company branding, shows domain and preview", async () => {
    render(<BrandingPage />);
    // multi mode: careers live under /c/{slug} on this host - never ganek.dev
    expect(
      await screen.findByText(`${window.location.host}/c/acme`),
    ).toBeInTheDocument();
    // the preview is the real careers hero with the company's own data
    expect(screen.getByText("Careers at ACME Ganek")).toBeInTheDocument();
    // near-black default: white text 17.7:1
    expect(screen.getByText("Button text is readable (17.7:1)")).toBeInTheDocument();
    expect(screen.getByLabelText("Brand color hex")).toHaveValue("#18181b");
    expect(screen.getByRole("radio", { name: "Default" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("hydrates saved theme values", async () => {
    mocked.get.mockResolvedValue(
      makeCompany({ theme: { primary_color: "#E4572E", radius: "round" } }),
    );
    render(<BrandingPage />);
    expect(await screen.findByLabelText("Brand color hex")).toHaveValue("#E4572E");
    expect(screen.getByRole("radio", { name: "Round" })).toHaveAttribute("aria-checked", "true");
  });

  it("saves color and radius, sending null for defaults", async () => {
    render(<BrandingPage />);
    const hex = await screen.findByLabelText("Brand color hex");
    await userEvent.clear(hex);
    await userEvent.type(hex, "#7E14FF");
    await userEvent.click(screen.getByRole("radio", { name: "Round" }));
    await userEvent.click(screen.getByRole("button", { name: "Save branding" }));
    await waitFor(() =>
      expect(mocked.updateBranding).toHaveBeenCalledWith({
        primary_color: "#7E14FF",
        radius: "round",
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Branding saved");
  });

  it("resets to defaults with nulls when saving the default color", async () => {
    mocked.get.mockResolvedValue(
      makeCompany({ theme: { primary_color: "#E4572E", radius: "round" } }),
    );
    render(<BrandingPage />);
    const hex = await screen.findByLabelText("Brand color hex");
    await userEvent.clear(hex);
    await userEvent.type(hex, "#18181b");
    await userEvent.click(screen.getByRole("radio", { name: "Default" }));
    await userEvent.click(screen.getByRole("button", { name: "Save branding" }));
    await waitFor(() =>
      expect(mocked.updateBranding).toHaveBeenCalledWith({
        primary_color: null,
        radius: null,
      }),
    );
  });

  it("flags invalid hex and disables save", async () => {
    render(<BrandingPage />);
    const hex = await screen.findByLabelText("Brand color hex");
    await userEvent.clear(hex);
    await userEvent.type(hex, "#zzz");
    expect(screen.getByText("Enter #rrggbb")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save branding" })).toBeDisabled();
  });

  it("warns when the button text misses AA, with the ratio floored", async () => {
    // mid gray: white text 3.9:1, black text 4.48:1 - neither reaches 4.5, and
    // 4.48 must not print as 4.5:1 next to "hard to read"
    mocked.get.mockResolvedValue(makeCompany({ theme: { primary_color: "#808080" } }));
    render(<BrandingPage />);
    expect(await screen.findByText("Button text is hard to read (4.4:1)")).toBeInTheDocument();
    expect(screen.queryByText(/Button text is readable/)).not.toBeInTheDocument();
  });

  it("reports the button text ratio on a mid-tone brand", async () => {
    // green #22c55e: white text would be 2.3:1, black 7.8:1
    mocked.get.mockResolvedValue(makeCompany({ theme: { primary_color: "#22c55e" } }));
    render(<BrandingPage />);
    expect(await screen.findByText("Button text is readable (7.7:1)")).toBeInTheDocument();
  });

  it("says when the button fill is lost against the dark page", async () => {
    // indigo: readable white text, 15.9:1 on the light surface, 1.0:1 on #1b1b1f
    mocked.get.mockResolvedValue(makeCompany({ theme: { primary_color: "#1e1b4b" } }));
    render(<BrandingPage />);
    const readout = await screen.findByRole("list", { name: "Contrast check" });
    expect(readout).toHaveTextContent("Button text is readable (15.9:1)");
    expect(readout).toHaveTextContent(
      "Button stands out from the page: light 15.9:1, dark 1.0:1 - too low",
    );
    expect(readout.textContent).not.toMatch(/[\u2013\u2014]/);
  });

  it("passes the button fill row when the brand clears 3:1 on both themes", async () => {
    // #888888: 3.5:1 on white, 4.8:1 on the dark surface
    mocked.get.mockResolvedValue(makeCompany({ theme: { primary_color: "#888888" } }));
    render(<BrandingPage />);
    expect(
      await screen.findByText("Button stands out from the page: light 3.5:1, dark 4.8:1"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/too low/)).not.toBeInTheDocument();
  });

  it("shows the adjusted link colours brand.ts gives candidate pages", async () => {
    // ganek purple passes as text on white and is lifted on the dark surface
    mocked.get.mockResolvedValue(makeCompany({ theme: { primary_color: "#6d28d9" } }));
    render(<BrandingPage />);
    const readout = await screen.findByRole("list", { name: "Contrast check" });
    const light = readableOn("#6d28d9", SURFACE_LIGHT);
    const dark = readableOn("#6d28d9", SURFACE_DARK);
    expect(light).toBe("#6d28d9");
    expect(dark).not.toBe("#6d28d9");
    expect(readout).toHaveTextContent(`Links and timer: we use ${light} on light and ${dark} on dark`);
    // one swatch per colour, painted with that colour
    const swatches = readout.querySelectorAll("span[aria-hidden]");
    expect([...swatches].map((el) => (el as HTMLElement).style.background)).toEqual(
      [light, dark].map((hex) => hexToCssRgb(hex)),
    );
  });

  it("recomputes the readout as the hex is typed", async () => {
    render(<BrandingPage />);
    const hex = await screen.findByLabelText("Brand color hex");
    await userEvent.clear(hex);
    await userEvent.type(hex, "#facc15");
    // yellow: black text 11.5:1; 1.5:1 on white is too low, 11.2:1 on dark
    expect(screen.getByText("Button text is readable (11.5:1)")).toBeInTheDocument();
    expect(
      screen.getByText("Button stands out from the page: light 1.5:1 - too low, dark 11.2:1"),
    ).toBeInTheDocument();
  });

  it("uploads a logo from the Upload control and shows it", async () => {
    mocked.uploadLogo.mockResolvedValue(
      makeCompany({ logo_url: "http://localhost/api/v1/public/companies/acme/logo?v=1" }),
    );
    render(<BrandingPage />);
    const input = (await screen.findByText("Upload")).querySelector("input")!;
    const file = new File(["fake-png"], "logo.png", { type: "image/png" });
    await userEvent.upload(input, file);
    await waitFor(() => expect(mocked.uploadLogo).toHaveBeenCalledWith(file));
    expect(await screen.findByRole("status")).toHaveTextContent("Logo updated");
    expect(screen.getByAltText("Company logo")).toHaveAttribute(
      "src",
      "http://localhost/api/v1/public/companies/acme/logo?v=1",
    );
    // once a logo exists the control reads Replace and Remove appears
    expect(screen.getByText("Replace")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove" })).toBeInTheDocument();
  });

  it("rejects oversized files client-side without calling the API", async () => {
    render(<BrandingPage />);
    const input = (await screen.findByText("Upload")).querySelector("input")!;
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], "big.png", {
      type: "image/png",
    });
    await userEvent.upload(input, big);
    expect(await screen.findByRole("alert")).toHaveTextContent("Logo must be 2 MB or smaller");
    expect(mocked.uploadLogo).not.toHaveBeenCalled();
  });

  it("removes the logo", async () => {
    mocked.get.mockResolvedValue(
      makeCompany({ logo_url: "http://localhost/api/v1/public/companies/acme/logo?v=1" }),
    );
    mocked.removeLogo.mockResolvedValue(makeCompany());
    render(<BrandingPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(mocked.removeLogo).toHaveBeenCalled());
    expect(await screen.findByRole("status")).toHaveTextContent("Logo removed");
    expect(screen.queryByAltText("Company logo")).not.toBeInTheDocument();
  });
});

describe("BrandingPage in German", () => {
  const renderGerman = () =>
    render(
      <LocaleProvider>
        <BrandingPage />
      </LocaleProvider>,
    );

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem("ganek.admin.locale", "de");
    mocked.get.mockResolvedValue(makeCompany());
    mocked.updateBranding.mockResolvedValue(makeCompany());
  });
  afterEach(() => window.localStorage.clear());

  it("renders the cards in German and keeps the candidate preview copy", async () => {
    renderGerman();
    expect(await screen.findByLabelText("Markenfarbe als Hex-Wert")).toHaveValue("#18181b");
    // the h1 and the tab strip belong to the shared settings frame
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.getByText("Hochladen")).toBeInTheDocument();
    expect(screen.getByText(/^PNG, JPG oder SVG/)).toBeInTheDocument();
    // the readout in German, with a decimal comma
    const readout = screen.getByRole("list", { name: "Kontrastprüfung" });
    expect(readout).toHaveTextContent("Schaltflächentext ist lesbar (17,7:1)");
    expect(readout).toHaveTextContent("Links und Timer: wir verwenden #18181b auf Hell und");
    expect(readout).toHaveTextContent("Dunkel 1,0:1 - zu niedrig");
    expect(screen.getByRole("radiogroup", { name: "Eckenradius" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Standard" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Eckig" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Rund" })).toBeInTheDocument();
    expect(screen.getByText("Karriereseite")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "URL der Karriereseite kopieren" })).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "Live-Vorschau" })).toBeInTheDocument();
    expect(screen.getByText("Live-Vorschau - so sehen es Bewerberinnen und Bewerber")).toBeInTheDocument();
    // the preview shows the (not yet translated) candidate page
    expect(screen.getByText("Careers at ACME Ganek")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Dunkel" })).toBeInTheDocument();
  });

  it("flags an invalid hex and saves with a German confirmation", async () => {
    const user = userEvent.setup();
    renderGerman();
    const hex = await screen.findByLabelText("Markenfarbe als Hex-Wert");
    await user.clear(hex);
    await user.type(hex, "#12");
    expect(screen.getByText("#rrggbb eingeben")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Branding speichern" })).toBeDisabled();
    await user.clear(hex);
    await user.type(hex, "#E4572E");
    await user.click(screen.getByRole("button", { name: "Branding speichern" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Branding gespeichert");
  });

  it("says the careers headline is cut when the description is long", async () => {
    const description = "We build the robots that move the boxes. ".repeat(4).trim();
    mocked.get.mockResolvedValue(makeCompany({ description }));
    render(<BrandingPage />);
    const note = await screen.findByRole("note");
    expect(note).toHaveTextContent("headline of the careers page");
    expect(note).toHaveTextContent(`${description.length} characters long`);
    expect(note).toHaveTextContent("first three lines, about 70 characters");
    expect(note.textContent).not.toMatch(/[\u2013\u2014]/);
  });

  it("shows no headline note for a short or empty description", async () => {
    mocked.get.mockResolvedValue(makeCompany({ description: "We make anvils." }));
    render(<BrandingPage />);
    // the hero prints the description itself
    expect(await screen.findByText("We make anvils.")).toBeInTheDocument();
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("tells the admin how a wide logo is shown", async () => {
    render(<BrandingPage />);
    expect(await screen.findByText(/a wide logo keeps its shape, up to 160px wide/)).toBeInTheDocument();
  });

  it("rejects an oversized logo in German", async () => {
    renderGerman();
    const input = (await screen.findByText("Hochladen")).querySelector("input")!;
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], "big.png", { type: "image/png" });
    await userEvent.upload(input, big);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Das Logo darf höchstens 2 MB groß sein",
    );
  });
});
