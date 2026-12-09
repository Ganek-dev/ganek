import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, companyApi, type UserOut } from "@/lib/api";
import { LocaleProvider } from "@/lib/i18n/locale";

import SettingsLayout from "./layout";

let pathname = "/admin/branding";

vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: { ...original.api, me: vi.fn() },
    companyApi: { ...original.companyApi, plan: vi.fn() },
  };
});

const mockedApi = vi.mocked(api);
const mockedCompany = vi.mocked(companyApi);

function user(role: UserOut["role"]): UserOut {
  return { id: "u1", company_id: "c1", email: "grumpy@acme.dev", has_password: true, role };
}

/** What a settings page shows before its own fetch has answered. */
function LoadingPage() {
  return (
    <section aria-busy="true" data-testid="page">
      <div className="h-24 animate-pulse" />
    </section>
  );
}

describe("SettingsLayout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pathname = "/admin/branding";
    mockedApi.me.mockResolvedValue(user("admin"));
    mockedCompany.plan.mockResolvedValue({
      plan: "free",
      billing_enabled: false,
      limits: { max_live_jobs: 1 },
      live_jobs: 0,
      over_limit: false,
      upgrade_url: null,
    });
  });
  afterEach(() => window.localStorage.clear());

  it("renders the title and the tabs while the page is still loading", () => {
    mockedApi.me.mockReturnValue(new Promise(() => {}));
    render(
      <SettingsLayout>
        <LoadingPage />
      </SettingsLayout>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Settings sections" });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Branding" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Developers" })).toHaveAttribute(
      "href",
      "/admin/developers",
    );
    expect(screen.getByTestId("page")).toHaveAttribute("aria-busy", "true");
  });

  it("keeps the tabs when the page below reports an error", () => {
    render(
      <SettingsLayout>
        <p role="alert">Failed to load</p>
      </SettingsLayout>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Failed to load");
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toBeInTheDocument();
  });

  it("shows the same title on every tab", () => {
    for (const path of ["/admin/hiring", "/admin/emails", "/admin/billing", "/admin/account"]) {
      pathname = path;
      const view = render(
        <SettingsLayout>
          <LoadingPage />
        </SettingsLayout>,
      );
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Settings");
      view.unmount();
    }
  });

  it("translates the title and the tabs together", async () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    pathname = "/admin/emails";
    render(
      <LocaleProvider>
        <SettingsLayout>
          <LoadingPage />
        </SettingsLayout>
      </LocaleProvider>,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Einstellungen");
    expect(screen.getByRole("navigation", { name: "Einstellungsbereiche" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "E-Mails" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Datenschutz" })).toHaveAttribute(
      "href",
      "/admin/privacy",
    );
    await waitFor(() => expect(mockedApi.me).toHaveBeenCalled());
  });

  it("puts the not-translated line below the tabs, never above the title", async () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    pathname = "/admin/emails";
    render(
      <LocaleProvider>
        <SettingsLayout>
          <LoadingPage />
        </SettingsLayout>
      </LocaleProvider>,
    );
    const heading = screen.getByRole("heading", { level: 1 });
    const nav = screen.getByRole("navigation", { name: "Einstellungsbereiche" });
    const line = screen.getByTestId("not-translated");
    expect(line).toHaveTextContent("Diese Seite ist noch nicht übersetzt.");
    expect(line).toHaveAttribute("lang", "de");
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(heading, nav)).toBe(true);
    expect(follows(nav, line)).toBe(true);
    expect(follows(line, screen.getByTestId("page"))).toBe(true);
    // the title and the strip come first in the frame on every tab
    expect(heading.parentElement?.firstElementChild).toBe(heading);
    await waitFor(() => expect(mockedApi.me).toHaveBeenCalled());
  });

  it("drops the line on a translated tab and in English", async () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    pathname = "/admin/privacy";
    const view = render(
      <LocaleProvider>
        <SettingsLayout>
          <LoadingPage />
        </SettingsLayout>
      </LocaleProvider>,
    );
    expect(screen.queryByTestId("not-translated")).toBeNull();
    view.unmount();
    window.localStorage.clear();
    pathname = "/admin/emails";
    render(
      <LocaleProvider>
        <SettingsLayout>
          <LoadingPage />
        </SettingsLayout>
      </LocaleProvider>,
    );
    expect(screen.queryByTestId("not-translated")).toBeNull();
    await waitFor(() => expect(mockedApi.me).toHaveBeenCalled());
  });

  it("hides the tabs from a member, who only gets here for Account", async () => {
    pathname = "/admin/account";
    mockedApi.me.mockResolvedValue(user("member"));
    render(
      <SettingsLayout>
        <LoadingPage />
      </SettingsLayout>,
    );
    await waitFor(() =>
      expect(screen.queryByRole("navigation", { name: "Settings sections" })).toBeNull(),
    );
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(screen.getByTestId("page")).toBeInTheDocument();
  });

  it("keeps the tabs for an admin once the user is known", async () => {
    pathname = "/admin/account";
    render(
      <SettingsLayout>
        <LoadingPage />
      </SettingsLayout>,
    );
    await waitFor(() => expect(mockedApi.me).toHaveBeenCalled());
    await Promise.resolve();
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("aria-current", "page");
  });
});
