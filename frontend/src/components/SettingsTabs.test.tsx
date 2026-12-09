import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { companyApi, type PlanOut } from "@/lib/api";
import { LocaleProvider } from "@/lib/i18n/locale";

import { SETTINGS_ROUTES, SettingsTabs } from "./SettingsTabs";

let pathname = "/admin/branding";

vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return { ...original, companyApi: { ...original.companyApi, plan: vi.fn() } };
});

const mocked = vi.mocked(companyApi);

function plan(billing_enabled: boolean): PlanOut {
  return {
    plan: "free",
    billing_enabled,
    limits: { max_live_jobs: 1 },
    live_jobs: 0,
    over_limit: false,
    upgrade_url: null,
  };
}

describe("SettingsTabs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pathname = "/admin/branding";
  });

  it("shows the Billing tab when the instance bills", async () => {
    mocked.plan.mockResolvedValue(plan(true));
    render(<SettingsTabs />);
    expect(await screen.findByRole("link", { name: "Billing" })).toHaveAttribute(
      "href",
      "/admin/billing",
    );
  });

  it("hides it on a self-hosted instance", async () => {
    mocked.plan.mockResolvedValue(plan(false));
    render(<SettingsTabs />);
    await screen.findByRole("link", { name: "Branding" });
    await Promise.resolve();
    expect(screen.queryByRole("link", { name: "Billing" })).toBeNull();
  });

  it("never shows Billing when billing is off, on any pathname", async () => {
    mocked.plan.mockResolvedValue(plan(false));
    for (const path of ["/admin/billing", "/admin/billing/", "/admin/branding", "/admin/account"]) {
      pathname = path;
      const view = render(<SettingsTabs />);
      await screen.findByRole("link", { name: "Branding" });
      await waitFor(() => expect(mocked.plan).toHaveBeenCalled());
      await Promise.resolve();
      expect(screen.queryByRole("link", { name: "Billing" })).toBeNull();
      view.unmount();
    }
  });

  it("keeps Billing out while the plan is unknown, also on /admin/billing", async () => {
    pathname = "/admin/billing";
    mocked.plan.mockReturnValue(new Promise(() => {}));
    render(<SettingsTabs />);
    expect(await screen.findByRole("link", { name: "Branding" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Billing" })).toBeNull();
  });

  it("keeps the other tabs when the plan cannot be read", async () => {
    mocked.plan.mockRejectedValue(new Error("offline"));
    render(<SettingsTabs />);
    expect(await screen.findByRole("link", { name: "Developers" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Billing" })).toBeNull();
  });

  it("leaves Team to the sidebar", async () => {
    mocked.plan.mockResolvedValue(plan(true));
    render(<SettingsTabs />);
    await screen.findByRole("link", { name: "Billing" });
    expect(screen.queryByRole("link", { name: "Team" })).toBeNull();
    expect(SETTINGS_ROUTES).not.toContain("/admin/team");
    expect(SETTINGS_ROUTES).toContain("/admin/billing");
  });

  it("scrolls on its own instead of widening the page", async () => {
    mocked.plan.mockResolvedValue(plan(false));
    render(<SettingsTabs />);
    const branding = await screen.findByRole("link", { name: "Branding" });
    const strip = branding.parentElement as HTMLElement;
    expect(strip.className).toContain("overflow-x-auto");
    expect(strip.className).toContain("whitespace-nowrap");
    // every tab fits: no fade on either edge
    expect(screen.queryByTestId("tabs-fade-start")).toBeNull();
    expect(screen.queryByTestId("tabs-fade-end")).toBeNull();
  });

  it("fades the edge that hides more tabs", async () => {
    mocked.plan.mockResolvedValue(plan(false));
    render(<SettingsTabs />);
    const strip = (await screen.findByRole("link", { name: "Branding" }))
      .parentElement as HTMLElement;
    // a 390px phone: the strip is wider than the page
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 504 });
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 343 });
    strip.scrollLeft = 0;
    fireEvent.scroll(strip);
    expect(screen.queryByTestId("tabs-fade-start")).toBeNull();
    expect(screen.getByTestId("tabs-fade-end")).toBeInTheDocument();
    strip.scrollLeft = 80;
    fireEvent.scroll(strip);
    expect(screen.getByTestId("tabs-fade-start")).toBeInTheDocument();
    expect(screen.getByTestId("tabs-fade-end")).toBeInTheDocument();
    strip.scrollLeft = 161;
    fireEvent.scroll(strip);
    expect(screen.getByTestId("tabs-fade-start")).toBeInTheDocument();
    expect(screen.queryByTestId("tabs-fade-end")).toBeNull();
  });

  it("labels the tabs in the admin language", async () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    pathname = "/admin/account";
    mocked.plan.mockResolvedValue(plan(true));
    try {
      render(
        <LocaleProvider>
          <SettingsTabs />
        </LocaleProvider>,
      );
      expect(await screen.findByRole("link", { name: "Abrechnung" })).toHaveAttribute(
        "href",
        "/admin/billing",
      );
      expect(screen.getByRole("link", { name: "Konto" })).toHaveAttribute("aria-current", "page");
      expect(screen.getByRole("navigation", { name: "Einstellungsbereiche" })).toBeInTheDocument();
    } finally {
      window.localStorage.clear();
    }
  });
});
