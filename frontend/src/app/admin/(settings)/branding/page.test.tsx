import Link from "next/link";

import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { companyApi, type CompanyAdmin } from "@/lib/api";
import {
  AA_NON_TEXT,
  AA_TEXT,
  SURFACE_DARK,
  SURFACE_LIGHT,
  brandForeground,
  contrastRatio,
  readableOn,
} from "@/lib/brand";
import { LocaleProvider } from "@/lib/i18n/locale";

import BrandingPage from "./page";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/branding",
  useRouter: () => ({ push }),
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

/** Clicks a link and reports whether the leave guard held it back. jsdom
 * cannot navigate, so a bubble listener cancels whatever got through. */
async function clickThrough(name: string): Promise<boolean> {
  const reached = vi.fn((event: MouseEvent) => event.preventDefault());
  document.addEventListener("click", reached);
  try {
    await userEvent.click(screen.getByRole("link", { name }));
  } finally {
    document.removeEventListener("click", reached);
  }
  return reached.mock.calls.length === 0;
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

  it("confirms theme saves on the shared save row", async () => {
    render(<BrandingPage />);
    await screen.findByText(`${window.location.host}/c/acme`);
    expect(screen.getByTestId("save-status")).toBeInTheDocument();
  });

  it("loads company branding, shows domain and preview", async () => {
    render(<BrandingPage />);
    // multi mode: careers live under /c/{slug} on this host - never ganek.dev
    expect(
      await screen.findByText(`${window.location.host}/c/acme`),
    ).toBeInTheDocument();
    // the preview is the real careers hero with the company's own data
    expect(screen.getByText("Careers at ACME Ganek")).toBeInTheDocument();
    // default brand: white on near-black 17.7:1 in light, near-black on the
    // light dark-theme fill 15.1:1; the readout reports the lower one
    expect(screen.getByText("Button text is readable (15.1:1)")).toBeInTheDocument();
    expect(screen.getByLabelText("Brand color")).toHaveValue("#18181b");
    expect(screen.getByRole("radio", { name: "Default" })).toBeChecked();
  });

  it("an unset brand passes its own checks in both themes", async () => {
    render(<BrandingPage />);
    const readout = await screen.findByRole("list", { name: "Contrast check" });
    // the default fill on the dark page is #ededf0, not #18181b (1.0:1)
    expect(readout).toHaveTextContent("Button stands out from the page: light 17.7:1, dark 14.6:1");
    expect(screen.queryByText(/too low/)).not.toBeInTheDocument();
  });

  it("Keep default stores the choice on a first visit", async () => {
    render(<BrandingPage />);
    const keep = await screen.findByRole("button", { name: "Keep default" });
    expect(screen.getByRole("button", { name: "Save theme" })).toBeDisabled();
    await userEvent.click(keep);
    await waitFor(() =>
      expect(mocked.updateBranding).toHaveBeenCalledWith({
        primary_color: null,
        radius: "default",
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Default theme kept");
    // stored now: the action is gone and the checklist counts branding done
    expect(screen.queryByRole("button", { name: "Keep default" })).not.toBeInTheDocument();
  });

  it("offers Keep default only while nothing is stored and nothing changed", async () => {
    mocked.get.mockResolvedValue(makeCompany({ theme: { radius: "round" } }));
    const { unmount } = render(<BrandingPage />);
    await screen.findByLabelText("Brand color");
    expect(screen.queryByRole("button", { name: "Keep default" })).not.toBeInTheDocument();
    unmount();

    mocked.get.mockResolvedValue(makeCompany());
    render(<BrandingPage />);
    await screen.findByRole("button", { name: "Keep default" });
    await userEvent.click(screen.getByRole("radio", { name: "Round" }));
    expect(screen.queryByRole("button", { name: "Keep default" })).not.toBeInTheDocument();
  });

  it("labels the preview jobs as samples", async () => {
    render(<BrandingPage />);
    expect(await screen.findByTestId("preview-sample-label")).toHaveTextContent("Sample jobs");
  });

  it("hydrates saved theme values", async () => {
    mocked.get.mockResolvedValue(
      makeCompany({ theme: { primary_color: "#E4572E", radius: "round" } }),
    );
    render(<BrandingPage />);
    expect(await screen.findByLabelText("Brand color")).toHaveValue("#E4572E");
    expect(screen.getByRole("radio", { name: "Round" })).toBeChecked();
  });

  it("saves color and radius, sending null for defaults", async () => {
    render(<BrandingPage />);
    const hex = await screen.findByLabelText("Brand color");
    await userEvent.clear(hex);
    await userEvent.type(hex, "#7E14FF");
    await userEvent.click(screen.getByRole("radio", { name: "Round" }));
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    await waitFor(() =>
      expect(mocked.updateBranding).toHaveBeenCalledWith({
        primary_color: "#7e14ff",
        radius: "round",
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Theme saved");
  });

  it("resets to defaults with nulls when saving the default color", async () => {
    mocked.get.mockResolvedValue(
      makeCompany({ theme: { primary_color: "#E4572E", radius: "round" } }),
    );
    render(<BrandingPage />);
    const hex = await screen.findByLabelText("Brand color");
    await userEvent.clear(hex);
    await userEvent.type(hex, "#18181b");
    await userEvent.click(screen.getByRole("radio", { name: "Default" }));
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    await waitFor(() =>
      expect(mocked.updateBranding).toHaveBeenCalledWith({
        primary_color: null,
        radius: null,
      }),
    );
  });

  it("flags invalid hex and disables save", async () => {
    render(<BrandingPage />);
    const hex = await screen.findByLabelText("Brand color");
    await userEvent.clear(hex);
    await userEvent.type(hex, "#zzz");
    expect(screen.getByText("Enter #rrggbb")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save theme" })).toBeDisabled();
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
    const hex = await screen.findByLabelText("Brand color");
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
    expect(await screen.findByText("Logo updated")).toHaveAttribute("role", "status");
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

  it("removes the logo after the Undo window, not before", async () => {
    mocked.get.mockResolvedValue(
      makeCompany({ logo_url: "http://localhost/api/v1/public/companies/acme/logo?v=1" }),
    );
    mocked.removeLogo.mockResolvedValue(makeCompany());
    render(<BrandingPage />);
    await screen.findByRole("button", { name: "Remove" });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await user.click(screen.getByRole("button", { name: "Remove" }));
      // off the card at once, with a way back; the server has not heard yet
      expect(screen.queryByAltText("Company logo")).not.toBeInTheDocument();
      expect(screen.getByText("Logo removed").closest('[role="status"]')).not.toBeNull();
      expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
      expect(mocked.removeLogo).not.toHaveBeenCalled();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(8000 + 50);
      });
      expect(mocked.removeLogo).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
      expect(screen.queryByAltText("Company logo")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("Undo brings the logo back without a request", async () => {
    mocked.get.mockResolvedValue(
      makeCompany({ logo_url: "http://localhost/api/v1/public/companies/acme/logo?v=1" }),
    );
    render(<BrandingPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByAltText("Company logo")).toBeInTheDocument();
    expect(screen.queryByText("Logo removed")).not.toBeInTheDocument();
    expect(mocked.removeLogo).not.toHaveBeenCalled();
  });

  it("moves the radius selection with the arrow keys from one tab stop", async () => {
    const user = userEvent.setup();
    render(<BrandingPage />);
    const def = await screen.findByRole("radio", { name: "Default" });
    const group = screen.getByRole("radiogroup", { name: "Corner radius" });
    // native radios share one name, so the browser gives the group one tab stop
    const names = within(group)
      .getAllByRole("radio")
      .map((radio) => radio.getAttribute("name"));
    expect(new Set(names).size).toBe(1);
    def.focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Round" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Round" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Save theme" })).toBeEnabled();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("radio", { name: "Default" })).toBeChecked();
  });

  it("heads every card with one h2 card title", async () => {
    render(<BrandingPage />);
    await screen.findByLabelText("Brand color");
    const preview = screen.getByRole("complementary");
    const titles = screen
      .getAllByRole("heading", { level: 2 })
      .filter((heading) => !preview.contains(heading));
    expect(titles.map((heading) => heading.textContent)).toEqual(["Logo", "Theme", "Careers page"]);
    for (const heading of titles) expect(heading).toHaveClass("card-title");
  });

  it("keeps the Save label while saving, with a busy spinner", async () => {
    let finish: (value: CompanyAdmin) => void = () => {};
    mocked.updateBranding.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<BrandingPage />);
    await userEvent.click(await screen.findByRole("radio", { name: "Round" }));
    const save = screen.getByRole("button", { name: "Save theme" });
    await userEvent.click(save);
    expect(save).toHaveAttribute("aria-busy", "true");
    expect(save).toHaveTextContent(/^Save theme$/);
    await act(async () => finish(makeCompany({ theme: { radius: "round" } })));
    expect(save).not.toHaveAttribute("aria-busy");
  });

  it("keeps the Upload label while a logo uploads", async () => {
    let finish: (value: CompanyAdmin) => void = () => {};
    mocked.uploadLogo.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<BrandingPage />);
    const label = (await screen.findByText("Upload")).closest("label")!;
    const input = label.querySelector("input")!;
    await userEvent.upload(input, new File(["x"], "logo.png", { type: "image/png" }));
    expect(label).toHaveAttribute("aria-busy", "true");
    expect(label).toHaveTextContent(/^Upload$/);
    await act(async () => finish(makeCompany()));
    expect(label).not.toHaveAttribute("aria-busy");
  });

  it("uses a neutral Save so the brand is the only colour that changes", async () => {
    render(<BrandingPage />);
    const save = await screen.findByRole("button", { name: "Save theme" });
    expect(save).toHaveClass("bg-inverse", "text-inverse-foreground");
    expect(save).not.toHaveClass("bg-accent");
  });

  it("offers Open next to Copy for the careers page", async () => {
    render(<BrandingPage />);
    const open = await screen.findByRole("link", { name: "Open careers page" });
    expect(open).toHaveAttribute("href", `${window.location.origin}/c/acme`);
    expect(open).toHaveAttribute("target", "_blank");
    expect(open).toHaveAttribute("rel", "noopener noreferrer");
    expect(open).toHaveTextContent("Open");
    const copy = screen.getByRole("button", { name: "Copy careers URL" });
    expect(copy.parentElement).toContainElement(open);
  });

  it("splits the logo hint into a short format line and a quieter second line", async () => {
    render(<BrandingPage />);
    expect(await screen.findByText("PNG, JPG or SVG, max 2 MB")).toBeInTheDocument();
    expect(screen.getByText(/^Shown on every candidate page\./)).toHaveClass("text-[11.5px]");
  });

  it("keeps Save off until the theme changes, and offers Reset", async () => {
    mocked.get.mockResolvedValue(makeCompany({ theme: { primary_color: "#E4572E" } }));
    render(<BrandingPage />);
    const hex = await screen.findByLabelText("Brand color");
    const save = screen.getByRole("button", { name: "Save theme" });
    expect(save).toBeDisabled();
    expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
    // a blur that only changes the case is not a change
    await userEvent.click(hex);
    await userEvent.tab();
    expect(hex).toHaveValue("#e4572e");
    expect(save).toBeDisabled();

    await userEvent.click(screen.getByRole("radio", { name: "Round" }));
    expect(save).toBeEnabled();
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.getByRole("radio", { name: "Default" })).toBeChecked();
    expect(save).toBeDisabled();
    expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();

    await userEvent.clear(hex);
    await userEvent.type(hex, "#2563eb");
    expect(save).toBeEnabled();
    await userEvent.click(save);
    await waitFor(() =>
      expect(mocked.updateBranding).toHaveBeenCalledWith({ primary_color: "#2563eb", radius: null }),
    );
    // the result sits next to the button and Save goes quiet again
    expect(await screen.findByRole("status")).toHaveTextContent("Theme saved");
    expect(save.parentElement).toContainElement(screen.getByRole("status"));
    expect(save).toBeDisabled();
    expect(mocked.updateBranding).toHaveBeenCalledTimes(1);
  });

  it("accepts a hex without # and saves it normalised", async () => {
    render(<BrandingPage />);
    const hex = await screen.findByLabelText("Brand color");
    await userEvent.clear(hex);
    await userEvent.type(hex, "FACC15");
    // valid while typing: no chip, the readout follows the color
    expect(screen.queryByText("Enter #rrggbb")).not.toBeInTheDocument();
    expect(screen.getByText("Button text is readable (11.5:1)")).toBeInTheDocument();
    await userEvent.tab();
    expect(hex).toHaveValue("#facc15");
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    await waitFor(() =>
      expect(mocked.updateBranding).toHaveBeenCalledWith({ primary_color: "#facc15", radius: null }),
    );
  });

  it("offers swatches that pass every readout row and selects one on click", async () => {
    render(<BrandingPage />);
    const group = await screen.findByRole("group", { name: "Suggested colors" });
    const swatches = group.querySelectorAll("button");
    expect(swatches.length).toBeGreaterThanOrEqual(5);
    expect(swatches.length).toBeLessThanOrEqual(6);
    for (const swatch of swatches) {
      const hex = (swatch.getAttribute("aria-label") ?? "").split(" ").at(-1) ?? "";
      expect(hex).toMatch(/^#[0-9a-f]{6}$/);
      expect(contrastRatio(hex, brandForeground(hex)) ?? 0).toBeGreaterThanOrEqual(AA_TEXT);
      expect(contrastRatio(hex, SURFACE_LIGHT) ?? 0).toBeGreaterThanOrEqual(AA_NON_TEXT);
      expect(contrastRatio(hex, SURFACE_DARK) ?? 0).toBeGreaterThanOrEqual(AA_NON_TEXT);
      expect(swatch).toHaveAttribute("aria-pressed", "false");
    }
    await userEvent.click(screen.getByRole("button", { name: "Blue #2563eb" }));
    expect(screen.getByLabelText("Brand color")).toHaveValue("#2563eb");
    expect(screen.getByRole("button", { name: "Blue #2563eb" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Save theme" })).toBeEnabled();
    expect(screen.queryByText(/too low/)).not.toBeInTheDocument();
  });

  it("asks before another settings tab drops an unsaved color", async () => {
    render(
      <>
        <Link href="/admin/hiring">Hiring</Link>
        <BrandingPage />
      </>,
    );
    const hex = await screen.findByLabelText("Brand color");
    // clean: the tab link goes through without a word
    expect(await clickThrough("Hiring")).toBe(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await userEvent.clear(hex);
    await userEvent.type(hex, "#2563eb");
    expect(await clickThrough("Hiring")).toBe(true);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Leave without saving?");
    await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(hex).toHaveValue("#2563eb");
    expect(push).not.toHaveBeenCalled();

    // Leave without saving goes where the tab pointed
    expect(await clickThrough("Hiring")).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Leave without saving" }));
    expect(push).toHaveBeenCalledWith("/admin/hiring");
  });

  it("asks the browser before a reload only while the theme is dirty", async () => {
    render(<BrandingPage />);
    const hex = await screen.findByLabelText("Brand color");
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    await userEvent.click(screen.getByRole("radio", { name: "Sharp" }));
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
    // put back: no prompt
    await userEvent.click(screen.getByRole("radio", { name: "Default" }));
    const again = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(again);
    expect(again.defaultPrevented).toBe(false);
    expect(hex).toHaveValue("#18181b");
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
    expect(await screen.findByLabelText("Markenfarbe")).toHaveValue("#18181b");
    // the h1 and the tab strip belong to the shared settings frame
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.getByText("Hochladen")).toBeInTheDocument();
    expect(screen.getByText(/^PNG, JPG oder SVG/)).toBeInTheDocument();
    // the readout in German, with a decimal comma
    const readout = screen.getByRole("list", { name: "Kontrastprüfung" });
    expect(readout).toHaveTextContent("Schaltflächentext ist lesbar (15,1:1)");
    expect(readout).toHaveTextContent("Links und Timer: wir verwenden #18181b auf Hell und");
    expect(readout).toHaveTextContent("Hell 17,7:1, Dunkel 14,6:1");
    expect(screen.getByRole("button", { name: "Standard behalten" })).toBeInTheDocument();
    expect(screen.getByTestId("preview-sample-label")).toHaveTextContent("Beispiel-Stellen");
    expect(screen.getByRole("radiogroup", { name: "Eckenradius" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Standard" })).toBeChecked();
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
    const hex = await screen.findByLabelText("Markenfarbe");
    await user.clear(hex);
    await user.type(hex, "#12");
    expect(screen.getByText("#rrggbb eingeben")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Design speichern" })).toBeDisabled();
    await user.clear(hex);
    await user.type(hex, "#E4572E");
    await user.click(screen.getByRole("button", { name: "Design speichern" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Design gespeichert");
  });

  it("asks in German before a tab drops unsaved changes", async () => {
    render(
      <LocaleProvider>
        <Link href="/admin/hiring">Einstellen</Link>
        <BrandingPage />
      </LocaleProvider>,
    );
    await userEvent.click(await screen.findByRole("radio", { name: "Rund" }));
    expect(screen.getByText("Ungespeicherte Änderungen")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Zurücksetzen" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Farbvorschläge" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Einstellen" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Ohne Speichern verlassen?");
    expect(dialog.textContent).not.toMatch(/[\u2013\u2014]/);
    await userEvent.click(screen.getByRole("button", { name: "Weiter bearbeiten" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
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
