import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { companyApi, type CompanyAdmin } from "@/lib/api";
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
    expect(screen.getByText("AA contrast ok: white text")).toBeInTheDocument();
    expect(screen.getByLabelText("Brand color hex")).toHaveValue("#18181b");
    expect(screen.getByRole("radio", { name: "default" })).toHaveAttribute(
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
    expect(screen.getByRole("radio", { name: "round" })).toHaveAttribute("aria-checked", "true");
  });

  it("saves color and radius, sending null for defaults", async () => {
    render(<BrandingPage />);
    const hex = await screen.findByLabelText("Brand color hex");
    await userEvent.clear(hex);
    await userEvent.type(hex, "#7E14FF");
    await userEvent.click(screen.getByRole("radio", { name: "round" }));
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
    await userEvent.click(screen.getByRole("radio", { name: "default" }));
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
    expect(screen.getByText("enter #rrggbb")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save branding" })).toBeDisabled();
  });

  it("warns when the brand color misses AA contrast", async () => {
    // mid gray: white text 3.9:1, black text 4.48:1 - neither reaches 4.5
    mocked.get.mockResolvedValue(makeCompany({ theme: { primary_color: "#808080" } }));
    render(<BrandingPage />);
    expect(await screen.findByText("contrast below AA: black text")).toBeInTheDocument();
    expect(screen.queryByText(/AA contrast ok/)).not.toBeInTheDocument();
  });

  it("says the page uses black text on a mid-tone brand", async () => {
    // green #22c55e: white text would be 2.3:1, black 7.8:1
    mocked.get.mockResolvedValue(makeCompany({ theme: { primary_color: "#22c55e" } }));
    render(<BrandingPage />);
    expect(await screen.findByText("AA contrast ok: black text")).toBeInTheDocument();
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
    expect(screen.getByText("AA-Kontrast ok: weiße Schrift")).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Eckenradius" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Standard" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "eckig" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "rund" })).toBeInTheDocument();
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
