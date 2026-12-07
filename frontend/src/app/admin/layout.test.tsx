import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, companyApi, stats, type CompanyAdmin } from "@/lib/api";

import AdminLayout from "./layout";

const replace = vi.fn();
let pathname = "/admin/jobs";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  usePathname: () => pathname,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: {
      ...original.api,
      me: vi.fn(),
      logout: vi.fn(),
      providers: vi.fn(),
      companies: vi.fn(),
    },
    companyApi: { ...original.companyApi, get: vi.fn(), usage: vi.fn(), plan: vi.fn() },
    stats: { overview: vi.fn() },
  };
});

const mockedApi = vi.mocked(api);
const mockedCompany = vi.mocked(companyApi);
const mockedStats = vi.mocked(stats);

describe("AdminLayout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pathname = "/admin/jobs";
    mockedApi.me.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy@acme.dev",
      has_password: true,
      role: "admin",
    });
    mockedApi.logout.mockResolvedValue(undefined);
    mockedApi.providers.mockResolvedValue({ google: false, mode: "single" });
    mockedApi.companies.mockResolvedValue([]);
    mockedCompany.usage.mockResolvedValue({
      emails_today: 0,
      emails_per_day_limit: 500,
      applications_this_hour: 0,
      applications_per_hour_limit: 100,
      active_jobs: 1,
      active_jobs_limit: 50,
      warnings: [],
    });
    mockedCompany.plan.mockResolvedValue({
      plan: "self_hosted",
      billing_enabled: false,
      limits: { max_live_jobs: null },
      live_jobs: 1,
      over_limit: false,
      upgrade_url: null,
    });
    mockedCompany.get.mockResolvedValue({
      slug: "acme",
      name: "Acme",
      description: "",
      mode: "single",
      smtp_configured: true,
      logo_url: null,
      website: null,
      socials: {},
      theme: {},
      settings: {},
    } as CompanyAdmin);
    mockedStats.overview.mockResolvedValue({
      jobs: { draft: 1, published: 3, closed: 0 },
      applications: { total: 10, new: 7, last_7_days: 2 },
      quiz: {
        attempts_total: 0,
        attempts_started: 0,
        attempts_completed: 0,
        completion_rate: null,
        avg_score: null,
        median_score: null,
        avg_duration_seconds: null,
        score_distribution: [],
      },
      per_job: [],
      weekly: [],
      recent: [],
    });
  });

  it("renders sidebar nav with counters and marks the active item", async () => {
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    expect(await screen.findByText("page content")).toBeInTheDocument();

    const jobs = screen.getByRole("link", { name: /Jobs/ });
    expect(jobs).toHaveAttribute("aria-current", "page"); // pathname mock = /admin/jobs
    expect(screen.getByRole("link", { name: /Dashboard/ })).not.toHaveAttribute(
      "aria-current",
    );
    await waitFor(() => expect(jobs).toHaveTextContent("4")); // 3 published + 1 draft
    const applicants = screen.getByRole("link", { name: /Applicants/ });
    expect(applicants).toHaveTextContent("7 new");
    expect(applicants).toHaveAccessibleName("Applicants, 7 new applicants");
    expect(screen.getByText("grumpy@acme.dev")).toBeInTheDocument();
  });

  it.each([
    ["/admin/branding", "Settings"],
    ["/admin/hiring", "Settings"],
    ["/admin/privacy", "Settings"],
    ["/admin/emails", "Settings"],
    ["/admin/account", "Settings"],
    ["/admin/developers", "Settings"],
    ["/admin/billing", "Settings"],
    ["/admin/team", "Team"],
  ])("marks exactly one sidebar item active on %s: %s", async (route, name) => {
    pathname = route;
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByText("page content");
    const nav = screen.getByRole("navigation");
    const active = within(nav)
      .getAllByRole("link")
      .filter((link) => link.getAttribute("aria-current") === "page");
    expect(active).toHaveLength(1);
    expect(active[0]).toHaveTextContent(name);
  });

  it("shows the operator banner only while the session is impersonated", async () => {
    const { unmount } = render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByText("page content");
    expect(screen.queryByTestId("impersonation-banner")).not.toBeInTheDocument();
    unmount();

    mockedApi.me.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy@acme.dev",
      has_password: true,
      role: "admin",
      impersonation_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    });
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    expect(await screen.findByTestId("impersonation-banner")).toHaveTextContent(
      "Viewing as grumpy@acme.dev.",
    );
  });

  it("shows the company switcher in the sidebar only for a multi-seat user", async () => {
    const { unmount } = render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByText("page content");
    expect(screen.queryByRole("combobox", { name: "Company" })).not.toBeInTheDocument();
    unmount();

    mockedApi.companies.mockResolvedValue([
      { company_id: "c1", name: "Acme", slug: "acme", role: "admin", active: true },
      { company_id: "c2", name: "Globex", slug: "globex", role: "member", active: false },
    ]);
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    const nav = await screen.findByRole("complementary", { name: "Admin navigation" });
    const select = await within(nav).findByRole("combobox", { name: "Company" });
    expect(select).toHaveValue("c1");
  });

  it("lists Reports directly after Applicants", async () => {
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByText("page content");
    const reports = screen.getByRole("link", { name: /Reports/ });
    expect(reports).toHaveAttribute("href", "/admin/reports");
    const links = screen.getAllByRole("link").map((l) => l.getAttribute("href"));
    expect(links.indexOf("/admin/reports")).toBe(links.indexOf("/admin/applicants") + 1);
  });

  it("sends a reviewer session to /review and fires no staff calls", async () => {
    mockedApi.me.mockResolvedValue({
      id: "u2",
      company_id: "c1",
      email: "max@acme.example",
      has_password: true,
      role: "reviewer",
    });
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/review"));
    expect(screen.queryByText("page content")).not.toBeInTheDocument();
    expect(mockedStats.overview).not.toHaveBeenCalled();
    expect(mockedCompany.get).not.toHaveBeenCalled();
  });

  it("warns admins when SMTP is unconfigured, and only then", async () => {
    const company = {
      slug: "acme",
      name: "Acme",
      description: "",
      mode: "single",
      smtp_configured: false,
      logo_url: null,
      website: null,
      socials: {},
      theme: {},
      settings: {},
    } as CompanyAdmin;
    mockedCompany.get.mockResolvedValue(company);
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent(/candidates are/i);
    expect(banner).toHaveTextContent(/not receiving/i);
  });

  it("shows a soft usage banner when a quota warning is reported", async () => {
    mockedCompany.usage.mockResolvedValue({
      emails_today: 420,
      emails_per_day_limit: 500,
      applications_this_hour: 3,
      applications_per_hour_limit: 100,
      active_jobs: 2,
      active_jobs_limit: 50,
      warnings: ["420 of 500 emails today"],
    });
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    const banner = await screen.findByRole("status");
    expect(banner).toHaveTextContent("420 of 500 emails today");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("tells an admin over the plan limit that nothing was closed, with the upgrade link", async () => {
    mockedCompany.plan.mockResolvedValue({
      plan: "free",
      billing_enabled: true,
      limits: { max_live_jobs: 1 },
      live_jobs: 3,
      over_limit: true,
      upgrade_url: "https://billing.example/upgrade",
    });
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    const banner = await screen.findByTestId("plan-over-limit");
    expect(banner).toHaveTextContent("3 jobs are live and your plan allows 1.");
    expect(banner).toHaveTextContent("Nothing was closed");
    expect(screen.getByRole("link", { name: "Upgrade plan" })).toHaveAttribute(
      "href",
      "https://billing.example/upgrade",
    );
  });

  it("shows the Team trial banner with the days left and the plan link for admins", async () => {
    const ends = new Date(Date.now() + 5 * 86_400_000 - 60_000).toISOString();
    mockedCompany.plan.mockResolvedValue({
      plan: "free",
      billing_enabled: true,
      limits: { max_live_jobs: null },
      live_jobs: 3,
      over_limit: false,
      upgrade_url: "https://billing.example/upgrade",
      trial_ends_at: ends,
    });
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    const banner = await screen.findByTestId("plan-trial");
    expect(banner).toHaveTextContent("Team trial: 5 days left");
    expect(banner).toHaveTextContent("no job is closed");
    expect(screen.getByRole("link", { name: "Choose a plan" })).toHaveAttribute(
      "href",
      "/admin/billing",
    );
    expect(screen.queryByTestId("plan-over-limit")).not.toBeInTheDocument();
  });

  it("shows no trial banner without a running trial", async () => {
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByText("page content");
    await waitFor(() => expect(mockedCompany.plan).toHaveBeenCalled());
    expect(screen.queryByTestId("plan-trial")).not.toBeInTheDocument();
  });

  it("shows no banner when SMTP is configured or for members", async () => {
    const admin = render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByText("page content");
    // the admin company fetch runs in a later effect - let it land and
    // unmount before clearing, or it can count against the member render
    await waitFor(() => expect(mockedCompany.get).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    admin.unmount();

    // members never even fetch the admin-only company payload
    mockedCompany.get.mockClear();
    mockedApi.me.mockResolvedValue({
      id: "u2",
      company_id: "c1",
      email: "member@acme.dev",
      has_password: true,
      role: "member",
    });
    render(
      <AdminLayout>
        <p>member content</p>
      </AdminLayout>,
    );
    await screen.findByText("member content");
    expect(mockedCompany.get).not.toHaveBeenCalled();
  });

  it("shows Team and Settings to admins and hides them from members", async () => {
    const admin = render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByText("page content");
    expect(screen.getByRole("link", { name: /Team/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Settings/ })).toBeInTheDocument();
    admin.unmount();

    mockedApi.me.mockResolvedValue({
      id: "u2",
      company_id: "c1",
      email: "member@acme.dev",
      has_password: true,
      role: "member",
    });
    render(
      <AdminLayout>
        <p>member content</p>
      </AdminLayout>,
    );
    await screen.findByText("member content");
    expect(screen.getByRole("link", { name: /Jobs/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Team/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Settings/ })).not.toBeInTheDocument();
  });

  it("shows a retryable error when the backend is unreachable", async () => {
    mockedApi.me.mockRejectedValueOnce(new TypeError("fetch failed"));
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    expect(await screen.findByText(/Can't reach the backend/)).toBeInTheDocument();
    expect(screen.queryByText("page content")).not.toBeInTheDocument();

    // retry re-arms the fetch; the default mock then succeeds
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("page content")).toBeInTheDocument();
  });

  it("signs out via the footer button", async () => {
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByText("page content");
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(mockedApi.logout).toHaveBeenCalled());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  });

  it("shows the demo strip and drops the SMTP warning on a demo instance", async () => {
    mockedApi.providers.mockResolvedValue({ google: false, mode: "single", demo: true });
    mockedCompany.get.mockResolvedValue({
      slug: "acme",
      name: "ACME Ganek",
      description: "",
      mode: "single",
      smtp_configured: false,
      logo_url: null,
      website: null,
      socials: {},
      theme: {},
      settings: {},
    } as CompanyAdmin);
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    expect(await screen.findByTestId("demo-banner")).toHaveTextContent("Demo workspace.");
    await waitFor(() => expect(mockedCompany.get).toHaveBeenCalled());
    expect(screen.queryByText(/Email is not configured on this instance/)).toBeNull();
  });

  describe("mobile top bar", () => {
    async function renderShell() {
      const view = render(
        <AdminLayout>
          <p>page content</p>
        </AdminLayout>,
      );
      await screen.findByText("page content");
      return view;
    }

    it("shows the menu button, wordmark and avatar, with the drawer closed", async () => {
      await renderShell();
      const open = screen.getByRole("button", { name: "Open navigation" });
      expect(open).toHaveAttribute("aria-expanded", "false");
      expect(open).toHaveAttribute("aria-controls", "admin-nav");
      const banner = screen.getByRole("banner");
      expect(banner).toHaveTextContent("Ganek.");
      expect(banner).toHaveTextContent("GR"); // initials of grumpy@acme.dev
      const drawer = document.getElementById("admin-nav");
      expect(drawer).toHaveClass("-translate-x-full", "max-md:invisible", "md:translate-x-0");
      expect(screen.queryByTestId("nav-backdrop")).not.toBeInTheDocument();
    });

    it("opens the drawer, focuses the first link and closes on Escape", async () => {
      const user = userEvent.setup();
      await renderShell();
      const open = screen.getByRole("button", { name: "Open navigation" });
      await user.click(open);
      expect(open).toHaveAttribute("aria-expanded", "true");
      const drawer = document.getElementById("admin-nav");
      expect(drawer).toHaveClass("translate-x-0");
      expect(drawer).not.toHaveClass("max-md:invisible");
      expect(screen.getByRole("link", { name: /Dashboard/ })).toHaveFocus();
      expect(document.body.style.overflow).toBe("hidden");

      await user.keyboard("{Escape}");
      expect(open).toHaveAttribute("aria-expanded", "false");
      expect(open).toHaveFocus();
      expect(document.body.style.overflow).toBe("");
    });

    it("closes from the close button, the backdrop and a nav link", async () => {
      const user = userEvent.setup();
      await renderShell();
      const open = screen.getByRole("button", { name: "Open navigation" });

      await user.click(open);
      await user.click(screen.getByRole("button", { name: "Close navigation" }));
      expect(open).toHaveAttribute("aria-expanded", "false");
      expect(open).toHaveFocus();

      await user.click(open);
      fireEvent.click(screen.getByTestId("nav-backdrop"));
      expect(open).toHaveAttribute("aria-expanded", "false");

      await user.click(open);
      fireEvent.click(screen.getByRole("link", { name: /Jobs/ }));
      expect(open).toHaveAttribute("aria-expanded", "false");
    });

    it("closes when the route changes", async () => {
      const user = userEvent.setup();
      const view = await renderShell();
      const open = screen.getByRole("button", { name: "Open navigation" });
      await user.click(open);
      expect(open).toHaveAttribute("aria-expanded", "true");

      pathname = "/admin/reports";
      view.rerender(
        <AdminLayout>
          <p>page content</p>
        </AdminLayout>,
      );
      expect(open).toHaveAttribute("aria-expanded", "false");
    });
  });
});

describe("AdminLayout in German", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pathname = "/admin/jobs";
    window.localStorage.setItem("ganek.admin.locale", "de");
    mockedApi.me.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy@acme.dev",
      has_password: true,
      role: "admin",
    });
    mockedApi.providers.mockResolvedValue({ google: false, mode: "single" });
    mockedApi.companies.mockResolvedValue([]);
    mockedCompany.get.mockRejectedValue(new Error("skip"));
    mockedCompany.usage.mockRejectedValue(new Error("skip"));
    mockedCompany.plan.mockRejectedValue(new Error("skip"));
    mockedStats.overview.mockResolvedValue({
      jobs: { draft: 0, published: 2, closed: 0 },
      applications: { total: 3, new: 3, last_7_days: 1 },
    } as Awaited<ReturnType<typeof stats.overview>>);
  });
  afterEach(() => {
    window.localStorage.clear();
  });

  it("renders the shell from the stored admin language", async () => {
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByText("page content");
    const nav = screen.getByRole("complementary", { name: "Admin-Navigation" });
    expect(within(nav).getByRole("link", { name: /Stellen/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("link", { name: /Einstellungen/ })).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(nav).getByRole("link", { name: "Bewerbungen, 3 neue Bewerbungen" }),
      ).toHaveTextContent("3 neu"),
    );
    expect(screen.getByRole("button", { name: "Abmelden" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Navigation öffnen" })).toBeInTheDocument();
  });

  it("keeps html lang English on an English page and marks the German shell", async () => {
    document.documentElement.lang = "en";
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    const page = await screen.findByText("page content");
    expect(document.documentElement.lang).toBe("en");
    expect(screen.getByRole("complementary", { name: "Admin-Navigation" })).toHaveAttribute(
      "lang",
      "de",
    );
    expect(screen.getByRole("banner")).toHaveAttribute("lang", "de");
    // the English page body inherits the document language, not the shell's
    expect(page.closest("[lang]")).toBe(document.documentElement);
  });

  it("says once, quietly, that an English page is not translated yet", async () => {
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByText("page content");
    const lines = screen.getAllByText("Diese Seite ist noch nicht übersetzt.");
    expect(lines).toHaveLength(1);
    expect(lines[0].closest("[lang]")).toHaveAttribute("lang", "de");
    expect(lines[0]).not.toHaveAttribute("role");
  });

  it("marks a translated page German and drops the not-translated line", async () => {
    pathname = "/admin/account";
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    const page = await screen.findByText("page content");
    expect(page.closest("[lang]")).toHaveAttribute("lang", "de");
    expect(screen.queryByTestId("not-translated")).not.toBeInTheDocument();
    expect(document.documentElement.lang).not.toBe("de");
  });

  it("puts every shell banner and the switcher through the catalog", async () => {
    mockedApi.me.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy@acme.dev",
      has_password: true,
      role: "admin",
      impersonation_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    });
    mockedCompany.get.mockResolvedValue({
      slug: "acme",
      name: "Acme",
      mode: "single",
      smtp_configured: false,
    } as CompanyAdmin);
    mockedCompany.usage.mockResolvedValue({
      emails_today: 420,
      emails_per_day_limit: 500,
      applications_this_hour: 3,
      applications_per_hour_limit: 100,
      active_jobs: 2,
      active_jobs_limit: 50,
      warnings: ["420/500"],
    });
    mockedCompany.plan.mockResolvedValue({
      plan: "free",
      billing_enabled: true,
      limits: { max_live_jobs: 1 },
      live_jobs: 3,
      over_limit: true,
      upgrade_url: "https://billing.example/upgrade",
      trial_ends_at: new Date(Date.now() + 86_400_000 - 60_000).toISOString(),
    });
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByText("page content");
    const notices = screen.getByTestId("shell-notices");
    expect(notices).toHaveAttribute("lang", "de");
    await waitFor(() => expect(within(notices).getByTestId("plan-trial")).toBeInTheDocument());
    expect(within(notices).getByTestId("impersonation-banner")).toHaveTextContent(
      "Ansicht als grumpy@acme.dev.",
    );
    expect(within(notices).getByRole("button", { name: "Ansicht beenden" })).toBeInTheDocument();
    expect(within(notices).getByRole("alert")).toHaveTextContent(
      /erhalten keine Einladungen.*GANEK_SMTP_\*-Variablen.*Datenschutzseite in den Einstellungen/,
    );
    expect(within(notices).getByTestId("plan-over-limit")).toHaveTextContent(
      "3 Stellen sind online und Ihr Tarif erlaubt 1.",
    );
    expect(within(notices).getByRole("link", { name: "Tarif upgraden" })).toBeInTheDocument();
    expect(within(notices).getByTestId("plan-trial")).toHaveTextContent(
      "Team-Testphase: noch 1 Tag (endet am",
    );
    expect(within(notices).getByRole("link", { name: "Tarif wählen" })).toBeInTheDocument();
    expect(notices).toHaveTextContent("Nahe an einem Nutzungslimit: 420/500.");
    // no English sentence is left in the notice slot
    expect(notices.textContent).not.toMatch(
      /Viewing as|read-only|End impersonation|Email is not|candidates|your plan|Upgrade plan|Team trial|days? left|Choose a plan|usage limit|variables|Demo workspace/,
    );
  });

  it("translates the demo strip and the company switcher inside the shell", async () => {
    mockedApi.providers.mockResolvedValue({ google: false, mode: "single", demo: true });
    mockedApi.companies.mockResolvedValue([
      { company_id: "c1", name: "Acme", slug: "acme", role: "admin", active: true },
      { company_id: "c2", name: "Globex", slug: "globex", role: "member", active: false },
    ]);
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByText("page content");
    expect(await screen.findByTestId("demo-banner")).toHaveTextContent(
      "Demo-Workspace. Fiktive Daten, werden jede Nacht zurückgesetzt.",
    );
    expect(await screen.findByRole("combobox", { name: "Unternehmen" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Globex (Mitglied)" })).toBeInTheDocument();
  });
});
