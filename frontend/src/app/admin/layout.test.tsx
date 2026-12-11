import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
    companyApi: {
      ...original.companyApi,
      get: vi.fn(),
      summary: vi.fn(),
      usage: vi.fn(),
      plan: vi.fn(),
    },
    stats: { overview: vi.fn() },
  };
});

const mockedApi = vi.mocked(api);
const mockedCompany = vi.mocked(companyApi);
const mockedStats = vi.mocked(stats);

describe("AdminLayout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    pathname = "/admin/jobs";
    document.title = "Ganek";
    mockedCompany.summary.mockResolvedValue({
      slug: "acme",
      name: "Acme",
      mode: "single",
      screening_questions: [],
    });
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
    await waitFor(() => expect(jobs).toHaveTextContent("3")); // 3 published; the 1 draft is not counted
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
    // one seat: the shell still names the workspace and links its careers page
    const chip = await screen.findByTestId("shell-company");
    expect(chip).toHaveTextContent("Acme");
    expect(within(chip).getByRole("link", { name: "View careers page" })).toHaveAttribute(
      "href",
      window.location.origin,
    );
    expect(screen.queryByRole("button", { name: /^Company:/ })).not.toBeInTheDocument();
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
    expect(await within(nav).findByRole("button", { name: "Company: Acme" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "View careers page" })).not.toBeInTheDocument();
  });

  it("shows the company logo on the workspace chip and the custom careers domain", async () => {
    mockedCompany.summary.mockResolvedValue({
      slug: "acme",
      name: "Acme",
      logo_url: "https://cdn.test/acme.png",
      mode: "multi",
      careers_domain: "jobs.acme.dev",
      screening_questions: [],
    });
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    const chip = await screen.findByTestId("shell-company");
    expect(chip.querySelector("img")).toHaveAttribute("src", "https://cdn.test/acme.png");
    expect(within(chip).getByRole("link", { name: "View careers page" })).toHaveAttribute(
      "href",
      "https://jobs.acme.dev",
    );
  });

  it("gives a member Account in the user menu, with language, docs and sign out", async () => {
    pathname = "/admin/account";
    mockedApi.me.mockResolvedValue({
      id: "u2",
      company_id: "c1",
      email: "max@acme.dev",
      display_name: "Max Power",
      has_password: true,
      role: "member",
    });
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByText("page content");
    const nav = screen.getByRole("complementary", { name: "Admin navigation" });
    expect(within(nav).queryByRole("link", { name: /Settings/ })).not.toBeInTheDocument();
    const trigger = within(nav).getByRole("button", { name: "Account menu, Max Power" });
    expect(trigger).toHaveTextContent("MP"); // initials from the display name
    expect(trigger).toHaveTextContent("Max Power");
    // no sidebar item covers Account for a member: the shell names it anyway
    expect(screen.getByTestId("top-bar-section")).toHaveTextContent("Account");

    await userEvent.click(trigger);
    const menu = within(await screen.findByRole("menu"));
    expect(menu.getByText("max@acme.dev")).toBeInTheDocument();
    expect(menu.getByRole("menuitem", { name: "Account" })).toHaveAttribute("href", "/admin/account");
    expect(menu.getByRole("menuitemradio", { name: "English" })).toBeChecked();
    expect(menu.getByRole("menuitemradio", { name: "Deutsch" })).not.toBeChecked();
    const docs = menu.getByRole("menuitem", { name: /Docs/ });
    expect(docs).toHaveAttribute("href", "https://ganek.dev");
    expect(docs).toHaveTextContent(/Ganek \d+\.\d+\.\d+/);
    expect(menu.getByRole("menuitem", { name: "Sign out" })).toBeInTheDocument();
  });

  it("switches the admin language from the user menu", async () => {
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByText("page content");
    const nav = screen.getByRole("complementary", { name: "Admin navigation" });
    await userEvent.click(within(nav).getByRole("button", { name: /^Account menu/ }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Deutsch" }));
    expect(await screen.findByRole("complementary", { name: "Admin-Navigation" })).toBeInTheDocument();
    expect(window.localStorage.getItem("ganek.admin.locale")).toBe("de");
    window.localStorage.clear();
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

  it("sends a reviewer opening a staff scorecard link to that candidate", async () => {
    mockedApi.me.mockResolvedValue({
      id: "u2",
      company_id: "c1",
      email: "max@acme.example",
      has_password: true,
      role: "reviewer",
    });
    window.history.pushState({}, "", "/admin/applicants?selected=3f2c9a1e-5b7d-4c2a-9e8f-1a2b3c4d5e6f&scorecard=1");
    try {
      render(
        <AdminLayout>
          <p>page content</p>
        </AdminLayout>,
      );
      await waitFor(() => expect(replace).toHaveBeenCalledWith("/review/3f2c9a1e-5b7d-4c2a-9e8f-1a2b3c4d5e6f"));
    } finally {
      window.history.pushState({}, "", "/");
    }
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
    const banner = await screen.findByTestId("notice-smtp");
    // what happens and who can fix it come first, in plain words
    expect(banner).toHaveTextContent(
      "Candidates are not getting emails. Assessment invites and updates are not sent. Ask whoever runs this Ganek instance to set up email.",
    );
    // a persistent state is announced politely, not again on every page
    expect(banner).toHaveAttribute("role", "status");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // it reaches candidates, so it cannot be put away
    expect(within(banner).queryByRole("button")).not.toBeInTheDocument();
    // self-hosted (the default plan here): env vars sit behind "For the operator"
    await waitFor(() => expect(within(banner).getByText("For the operator")).toBeInTheDocument());
    const operator = within(banner).getByText("For the operator").closest("details");
    expect(operator).not.toHaveAttribute("open");
    expect(operator).toHaveTextContent("Set the GANEK_SMTP_* variables");
    expect(operator?.querySelector("a")).toHaveAttribute("href", "/admin/privacy");
  });

  it("keeps env var names away from a tenant admin on a hosted plan", async () => {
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
      warnings: ["420 of 500 emails today"],
    });
    mockedCompany.plan.mockResolvedValue({
      plan: "team",
      billing_enabled: true,
      limits: { max_live_jobs: null },
      live_jobs: 1,
      over_limit: false,
      upgrade_url: null,
    });
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByTestId("notice-smtp");
    await userEvent.click(await screen.findByTestId("notice-more"));
    await waitFor(() => expect(mockedCompany.plan).toHaveBeenCalled());
    const notices = screen.getByTestId("shell-notices");
    expect(within(notices).getByTestId("notice-usage")).toHaveTextContent(
      "Whoever runs this Ganek instance can raise the limits.",
    );
    expect(notices.textContent).not.toMatch(/GANEK_|For the operator/);
  });

  describe("notice slot", () => {
    const crowded = () => {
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
        warnings: ["420 of 500 emails today"],
      });
      mockedCompany.plan.mockResolvedValue({
        plan: "free",
        billing_enabled: true,
        limits: { max_live_jobs: null },
        live_jobs: 1,
        over_limit: false,
        upgrade_url: null,
        trial_ends_at: new Date(Date.now() + 5 * 86_400_000 - 60_000).toISOString(),
      });
    };

    it("shows one notice, SMTP first, with a count for the hidden ones", async () => {
      crowded();
      render(
        <AdminLayout>
          <p>page content</p>
        </AdminLayout>,
      );
      const more = await screen.findByRole("button", { name: "2 more notices" });
      const notices = screen.getByTestId("shell-notices");
      expect(within(notices).getAllByRole("status")).toHaveLength(1);
      expect(within(notices).getByRole("status")).toHaveTextContent(
        "Candidates are not getting emails.",
      );
      expect(screen.queryByTestId("notice-usage")).not.toBeInTheDocument();
      expect(screen.queryByTestId("plan-trial")).not.toBeInTheDocument();
      expect(more).toHaveAttribute("aria-expanded", "false");

      // the count opens the rest, in priority order, and closes them again
      await userEvent.click(more);
      expect(
        within(notices)
          .getAllByRole("status")
          .map((notice) => notice.getAttribute("data-testid")),
      ).toEqual(["notice-smtp", "notice-usage", "plan-trial"]);
      const fewer = screen.getByRole("button", { name: "Show fewer" });
      expect(fewer).toHaveAttribute("aria-expanded", "true");
      await userEvent.click(fewer);
      expect(within(notices).getAllByRole("status")).toHaveLength(1);
    });

    it("gives the candidate-impacting notice the strong style and the rest the quiet one", async () => {
      crowded();
      render(
        <AdminLayout>
          <p>page content</p>
        </AdminLayout>,
      );
      await userEvent.click(await screen.findByRole("button", { name: "2 more notices" }));
      expect(screen.getByTestId("notice-smtp").className).toMatch(/warn-soft/);
      expect(screen.getByTestId("notice-usage").className).not.toMatch(/warn-soft/);
      expect(screen.getByTestId("plan-trial").className).not.toMatch(/warn-soft/);
    });

    it("lets a lower notice be dismissed for the session, and remembers it", async () => {
      crowded();
      const first = render(
        <AdminLayout>
          <p>page content</p>
        </AdminLayout>,
      );
      await userEvent.click(await screen.findByRole("button", { name: "2 more notices" }));
      await userEvent.click(
        within(screen.getByTestId("notice-usage")).getByRole("button", {
          name: "Dismiss this notice",
        }),
      );
      expect(screen.queryByTestId("notice-usage")).not.toBeInTheDocument();
      expect(screen.getByTestId("notice-slot")).toHaveFocus();
      expect(screen.getByTestId("plan-trial")).toBeInTheDocument();
      first.unmount();

      // the next page load in the same session keeps it away and counts one less
      render(
        <AdminLayout>
          <p>page content</p>
        </AdminLayout>,
      );
      await userEvent.click(await screen.findByRole("button", { name: "1 more notice" }));
      expect(screen.queryByTestId("notice-usage")).not.toBeInTheDocument();
      expect(screen.getByTestId("plan-trial")).toBeInTheDocument();
    });

    it("shows no count when only one notice is active", async () => {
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
      await screen.findByTestId("notice-usage");
      expect(screen.queryByTestId("notice-more")).not.toBeInTheDocument();
    });

    it("puts impersonation first and keeps it in view in the sidebar and the top bar", async () => {
      crowded();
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
      expect(await screen.findByRole("button", { name: "3 more notices" })).toBeInTheDocument();
      const notices = screen.getByTestId("shell-notices");
      expect(within(notices).getAllByRole("status")).toHaveLength(1);
      expect(within(notices).getByTestId("impersonation-banner")).toBeInTheDocument();
      // the banner scrolls with the page; the fixed sidebar and the sticky
      // top bar keep saying whose session this is
      expect(screen.getByTestId("sidebar-impersonation")).toHaveTextContent(
        "Operator view, read-only",
      );
      expect(screen.getByTestId("top-bar-impersonation")).toHaveAccessibleName(
        "Operator view, read-only",
      );
    });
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

  it("signs out from the user menu", async () => {
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByText("page content");
    const nav = screen.getByRole("complementary", { name: "Admin navigation" });
    await userEvent.click(
      within(nav).getByRole("button", { name: "Account menu, grumpy@acme.dev" }),
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));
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
    expect(screen.queryByTestId("notice-smtp")).not.toBeInTheDocument();
    expect(screen.queryByText(/Candidates are not getting emails/)).toBeNull();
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
      // the avatar is the user menu, not decoration
      await userEvent.click(
        within(banner).getByRole("button", { name: "Account menu, grumpy@acme.dev" }),
      );
      const menu = within(await screen.findByRole("menu"));
      expect(menu.getByRole("menuitem", { name: "Account" })).toBeInTheDocument();
      expect(menu.getByRole("menuitem", { name: "Sign out" })).toBeInTheDocument();
      await userEvent.keyboard("{Escape}");
      const drawer = document.getElementById("admin-nav");
      expect(drawer).toHaveClass("-translate-x-full", "max-md:invisible", "md:translate-x-0");
      expect(screen.queryByTestId("nav-backdrop")).not.toBeInTheDocument();
    });

    it("opens the drawer, focuses the link of the current section and closes on Escape", async () => {
      const user = userEvent.setup();
      await renderShell();
      const open = screen.getByRole("button", { name: "Open navigation" });
      await user.click(open);
      expect(open).toHaveAttribute("aria-expanded", "true");
      const drawer = document.getElementById("admin-nav");
      expect(drawer).toHaveClass("translate-x-0");
      expect(drawer).not.toHaveClass("max-md:invisible");
      expect(screen.getByRole("link", { name: /Jobs/ })).toHaveFocus(); // pathname = /admin/jobs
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

    it("names the current section next to the wordmark", async () => {
      await renderShell();
      expect(within(screen.getByRole("banner")).getByTestId("top-bar-section")).toHaveTextContent(
        "Jobs",
      );
    });

    it("focuses Close when no nav item is the current page", async () => {
      pathname = "/admin/somewhere-else";
      const user = userEvent.setup();
      await renderShell();
      expect(screen.queryByTestId("top-bar-section")).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Open navigation" }));
      expect(screen.getByRole("button", { name: "Close navigation" })).toHaveFocus();
    });

    it("is a modal dialog while open and leaves everything behind it inert", async () => {
      const user = userEvent.setup();
      await renderShell();
      const drawer = document.getElementById("admin-nav");
      const content = document.getElementById("content");
      const topBar = screen.getByRole("banner");
      const skip = screen.getByRole("link", { name: "Skip to content" });
      // closed (and on desktop): a plain sidebar next to a live page
      expect(drawer).not.toHaveAttribute("role");
      expect(drawer).not.toHaveAttribute("aria-modal");
      for (const behind of [content, topBar, skip]) expect(behind).not.toHaveAttribute("inert");

      await user.click(screen.getByRole("button", { name: "Open navigation" }));
      expect(drawer).toHaveAttribute("role", "dialog");
      expect(drawer).toHaveAttribute("aria-modal", "true");
      expect(drawer).toHaveAccessibleName("Admin navigation");
      for (const behind of [content, topBar, skip]) expect(behind).toHaveAttribute("inert");
      expect(drawer).not.toHaveAttribute("inert");

      await user.keyboard("{Escape}");
      expect(drawer).not.toHaveAttribute("role");
      for (const behind of [content, topBar, skip]) expect(behind).not.toHaveAttribute("inert");
    });

    it("keeps Tab inside the open drawer, wrapping at both ends", async () => {
      const user = userEvent.setup();
      await renderShell();
      await user.click(screen.getByRole("button", { name: "Open navigation" }));
      const close = screen.getByRole("button", { name: "Close navigation" });
      const drawer = screen.getByRole("dialog", { name: "Admin navigation" });
      const account = within(drawer).getByRole("button", { name: /^Account menu/ });

      account.focus(); // the last stop in the drawer
      await user.tab();
      expect(close).toHaveFocus();
      await user.tab({ shift: true });
      expect(account).toHaveFocus();

      // Escape in the open account menu closes the menu, not the drawer
      await user.click(account);
      await screen.findByRole("menu");
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
      expect(drawer).toHaveAttribute("role", "dialog");
      account.focus();
      await user.tab();
      expect(close).toHaveFocus();
      await user.tab({ shift: true });
      expect(account).toHaveFocus();

      // focus that ended up behind the drawer comes back in on the next Tab
      document.body.focus();
      (document.activeElement as HTMLElement | null)?.blur();
      await user.tab();
      expect(close).toHaveFocus();

      // in between, Tab is the browser's own
      await user.tab();
      expect(screen.getByRole("link", { name: "View careers page" })).toHaveFocus();
      await user.tab();
      expect(screen.getByRole("link", { name: /Dashboard/ })).toHaveFocus();
    });

    it("closes when the viewport grows into the desktop layout", async () => {
      let onChange: ((event: MediaQueryListEvent) => void) | undefined;
      const removeEventListener = vi.fn();
      vi.stubGlobal(
        "matchMedia",
        vi.fn(() => ({
          matches: false,
          addEventListener: (_: string, listener: (event: MediaQueryListEvent) => void) => {
            onChange = listener;
          },
          removeEventListener,
        })),
      );
      try {
        const user = userEvent.setup();
        await renderShell();
        const open = screen.getByRole("button", { name: "Open navigation" });
        await user.click(open);
        expect(window.matchMedia).toHaveBeenCalledWith("(min-width: 768px)");
        act(() => onChange?.({ matches: true } as MediaQueryListEvent));
        expect(open).toHaveAttribute("aria-expanded", "false");
        expect(document.getElementById("content")).not.toHaveAttribute("inert");
        expect(removeEventListener).toHaveBeenCalled();
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  describe("skip link, main landmark and focus", () => {
    function shell(page: React.ReactNode) {
      return <AdminLayout>{page}</AdminLayout>;
    }

    it("has Skip to content as the first stop, pointing at the one main", async () => {
      const user = userEvent.setup();
      render(shell(<p>page content</p>));
      await screen.findByText("page content");

      const main = screen.getByRole("main");
      expect(main).toHaveAttribute("id", "content");
      expect(main).toHaveAttribute("tabindex", "-1");
      expect(main).toContainElement(screen.getByText("page content"));
      expect(main).toContainElement(screen.getByTestId("shell-notices"));

      await user.tab();
      const skip = screen.getByRole("link", { name: "Skip to content" });
      expect(skip).toHaveFocus();
      expect(skip).toHaveAttribute("href", "#content");
      await user.keyboard("{Enter}");
      expect(main).toHaveFocus();
    });

    it("leaves focus alone on the first load", async () => {
      render(shell(<h1>Jobs</h1>));
      await screen.findByRole("heading", { name: "Jobs" });
      expect(document.body).toHaveFocus();
    });

    it("moves focus to the new page's heading on a route change", async () => {
      const view = render(shell(<h1>Jobs</h1>));
      await screen.findByRole("heading", { name: "Jobs" });

      pathname = "/admin/reports";
      view.rerender(shell(<h1>Reports</h1>));
      const heading = screen.getByRole("heading", { name: "Reports" });
      await waitFor(() => expect(heading).toHaveFocus());
      expect(heading).toHaveAttribute("tabindex", "-1");
    });

    it("moves focus to main when the new page has no heading yet", async () => {
      const view = render(shell(<h1>Jobs</h1>));
      await screen.findByRole("heading", { name: "Jobs" });

      pathname = "/admin/reports";
      view.rerender(shell(<p>loading</p>));
      await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
    });
  });

  describe("focus a page took for itself", () => {
    it("is kept on a route change", async () => {
      const view = render(
        <AdminLayout>
          <h1>Jobs</h1>
        </AdminLayout>,
      );
      await screen.findByRole("heading", { name: "Jobs" });

      pathname = "/admin/jobs/new";
      view.rerender(
        <AdminLayout>
          <h1>New job</h1>
          <input aria-label="Title" autoFocus />
        </AdminLayout>,
      );
      await waitFor(() => expect(screen.getByRole("textbox", { name: "Title" })).toHaveFocus());
      expect(screen.getByRole("heading", { name: "New job" })).not.toHaveAttribute("tabindex");
    });
  });

  describe("page titles", () => {
    it.each([
      ["/admin", "Dashboard - Acme"],
      ["/admin/jobs", "Jobs - Acme"],
      ["/admin/jobs/j1/edit", "Jobs - Acme"],
      ["/admin/applicants", "Applicants - Acme"],
      ["/admin/reports", "Reports - Acme"],
      ["/admin/questions", "Questions - Acme"],
      ["/admin/questionnaires", "Questionnaires - Acme"],
      ["/admin/team", "Team - Acme"],
      ["/admin/branding", "Settings - Acme"],
      ["/admin/account", "Settings - Acme"],
      ["/admin/somewhere-else", "Acme"],
    ])("titles %s as %s", async (path, title) => {
      pathname = path;
      render(
        <AdminLayout>
          <p>page content</p>
        </AdminLayout>,
      );
      await screen.findByText("page content");
      await waitFor(() => expect(document.title).toBe(title));
    });

    it("follows the route and gives the title back when the shell goes away", async () => {
      const view = render(
        <AdminLayout>
          <p>page content</p>
        </AdminLayout>,
      );
      await waitFor(() => expect(document.title).toBe("Jobs - Acme"));

      pathname = "/admin/reports";
      view.rerender(
        <AdminLayout>
          <p>page content</p>
        </AdminLayout>,
      );
      await waitFor(() => expect(document.title).toBe("Reports - Acme"));

      view.unmount();
      expect(document.title).toBe("Ganek");
    });

    it("falls back to the product name when the company cannot be read", async () => {
      mockedCompany.summary.mockRejectedValue(new Error("offline"));
      render(
        <AdminLayout>
          <p>page content</p>
        </AdminLayout>,
      );
      await screen.findByText("page content");
      await waitFor(() => expect(document.title).toBe("Jobs - Ganek"));
    });

    it("reads the company for a member too", async () => {
      mockedApi.me.mockResolvedValue({
        id: "u2",
        company_id: "c1",
        email: "member@acme.dev",
        has_password: true,
        role: "member",
      });
      render(
        <AdminLayout>
          <p>page content</p>
        </AdminLayout>,
      );
      await waitFor(() => expect(document.title).toBe("Jobs - Acme"));
      expect(mockedCompany.get).not.toHaveBeenCalled(); // admin-only read stays admin-only
    });
  });
  describe("after joining a company", () => {
    afterEach(() => {
      window.history.replaceState(null, "", "/");
    });

    it("welcomes once on ?joined=1 with the company and role, and drops the flag", async () => {
      pathname = "/admin";
      window.history.replaceState(null, "", "/admin?joined=1");
      mockedApi.me.mockResolvedValue({
        id: "u1",
        company_id: "c1",
        email: "sam@acme.dev",
        has_password: true,
        role: "member",
      });
      render(
        <AdminLayout>
          <p>page content</p>
        </AdminLayout>,
      );
      const welcome = await screen.findByTestId("joined-welcome");
      await waitFor(() => expect(welcome).toHaveTextContent("You joined Acme as Member."));
      expect(within(welcome).getByRole("link", { name: "Jobs" })).toHaveAttribute(
        "href",
        "/admin/jobs",
      );
      expect(window.location.search).toBe("");
      await userEvent.click(within(welcome).getByRole("button", { name: "Dismiss welcome" }));
      expect(screen.queryByTestId("joined-welcome")).not.toBeInTheDocument();
    });

    it("shows no welcome without the flag", async () => {
      pathname = "/admin";
      window.history.replaceState(null, "", "/admin");
      render(
        <AdminLayout>
          <p>page content</p>
        </AdminLayout>,
      );
      expect(await screen.findByText("page content")).toBeInTheDocument();
      expect(screen.queryByTestId("joined-welcome")).not.toBeInTheDocument();
    });
  });

  it("names the active company in the phone top bar for a multi-company account", async () => {
    const { unmount } = render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    expect(await screen.findByText("page content")).toBeInTheDocument();
    await waitFor(() => expect(mockedApi.companies).toHaveBeenCalled());
    expect(screen.queryByTestId("top-bar-company")).not.toBeInTheDocument();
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
    const topBar = await screen.findByTestId("top-bar-company");
    expect(topBar).toHaveTextContent("Acme");
    expect(topBar.closest("header")).not.toBeNull();
  });

});

describe("AdminLayout in German", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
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
    mockedCompany.summary.mockResolvedValue({
      slug: "acme",
      name: "Acme",
      mode: "single",
      screening_questions: [],
    });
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
    await userEvent.click(
      within(nav).getByRole("button", { name: "Kontomenü, grumpy@acme.dev" }),
    );
    const menu = within(await screen.findByRole("menu"));
    expect(menu.getByRole("menuitem", { name: "Konto" })).toBeInTheDocument();
    expect(menu.getByRole("menuitemradio", { name: "Deutsch" })).toBeChecked();
    expect(menu.getByRole("menuitem", { name: /Doku/ })).toBeInTheDocument();
    expect(menu.getByRole("menuitem", { name: "Abmelden" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Navigation öffnen" })).toBeInTheDocument();
    const skip = screen.getByRole("link", { name: "Zum Inhalt springen" });
    expect(skip).toHaveAttribute("lang", "de");
    expect(screen.getByTestId("top-bar-section")).toHaveTextContent("Stellen");
    await waitFor(() => expect(document.title).toBe("Stellen - Acme"));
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

  it("leaves the not-translated line of a settings page to the settings frame", async () => {
    pathname = "/admin/hiring";
    render(
      <AdminLayout>
        <p>page content</p>
      </AdminLayout>,
    );
    await screen.findByText("page content");
    expect(screen.queryByTestId("not-translated")).not.toBeInTheDocument();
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
    // one notice and a count; the count opens the rest
    await userEvent.click(await within(notices).findByRole("button", { name: "4 weitere Hinweise" }));
    expect(within(notices).getByRole("button", { name: "Weniger anzeigen" })).toBeInTheDocument();
    expect(screen.getByTestId("sidebar-impersonation")).toHaveTextContent(
      "Betreiberansicht, nur lesend",
    );
    expect(within(notices).getByTestId("impersonation-banner")).toHaveTextContent(
      "Ansicht als grumpy@acme.dev.",
    );
    expect(within(notices).getByRole("button", { name: "Ansicht beenden" })).toBeInTheDocument();
    expect(within(notices).getByTestId("notice-smtp")).toHaveTextContent(
      /erhalten keine E-Mails\..*den E-Mail-Versand einzurichten\.$/,
    );
    expect(
      within(notices).getAllByRole("button", { name: "Hinweis ausblenden" }).length,
    ).toBeGreaterThan(0);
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
      /Viewing as|read-only|End impersonation|Email is not|candidates|your plan|Upgrade plan|Team trial|days? left|Choose a plan|usage limit|variables|Demo workspace|more notices?|Show fewer|Dismiss|operator/i,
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
    await userEvent.click(await screen.findByRole("button", { name: "Unternehmen: Acme" }));
    const menu = within(await screen.findByRole("menu", { name: "Unternehmen: Acme" }));
    expect(menu.getByRole("menuitemradio", { name: "Globex (Mitglied)" })).toBeInTheDocument();
  });
});
