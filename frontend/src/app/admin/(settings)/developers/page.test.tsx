import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  apiKeys,
  companyApi,
  publicJobsFeed,
  webhooks,
  type ApiKey,
  type JobsFeed,
} from "@/lib/api";
import { contrastRatio, readableOn, SURFACE_DARK, SURFACE_LIGHT } from "@/lib/brand";
import { LocaleProvider } from "@/lib/i18n/locale";

import DevelopersPage from "./page";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/developers",
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    companyApi: { get: vi.fn(), updateBranding: vi.fn(), updateSettings: vi.fn() },
    publicJobsFeed: vi.fn(),
    apiKeys: { list: vi.fn(), create: vi.fn(), revoke: vi.fn() },
    webhooks: { list: vi.fn(), create: vi.fn(), remove: vi.fn(), test: vi.fn() },
  };
});

const mockedCompany = vi.mocked(companyApi);
const mockedFeed = vi.mocked(publicJobsFeed);
const mockedKeys = vi.mocked(apiKeys);
const mockedHooks = vi.mocked(webhooks);

const feed: JobsFeed = {
  company: "Acme Labs",
  brand_primary: "#7E14FF",
  jobs: [
    {
      title: "Senior Frontend Engineer",
      slug: "senior-frontend-engineer",
      location: "Remote - Europe",
      remote_policy: "remote",
      employment_type: "full_time",
      tags: ["react", "typescript"],
      apply_url: "http://localhost/c/acmelabs/jobs/senior-frontend-engineer",
      posted_at: "2026-07-10T09:00:00Z",
    },
  ],
};

describe("DevelopersPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedCompany.get.mockResolvedValue({
      screening_questions: [],
      slug: "acmelabs",
    mode: "single" as const,
    smtp_configured: true,
      name: "Acme Labs",
      description: "",
      logo_url: null,
      website: null,
      socials: {},
      theme: {},
      settings: {},
    });
    mockedFeed.mockResolvedValue(feed);
    mockedKeys.list.mockResolvedValue([]);
    mockedHooks.list.mockResolvedValue([]);
  });

  it("shows the feed URL, sample JSON, and live preview", async () => {
    render(<DevelopersPage />);
    expect(
      await screen.findByText(/\/api\/v1\/public\/companies\/acmelabs\/jobs-feed/),
    ).toBeInTheDocument();
    expect(screen.getByText("GET")).toBeInTheDocument();
    expect(screen.getByText(/Public, no auth, CORS enabled, cached 60s/)).toBeInTheDocument();
    const preview = await screen.findByTestId("widget-preview");
    expect(preview).toHaveTextContent("Senior Frontend Engineer");
    expect(preview).toHaveTextContent("1 role");
    expect(preview).toHaveTextContent("react");
    expect(preview).toHaveTextContent("Careers powered by Ganek");
  });

  it("draws the preview footer with the roles, not under the loading rows", async () => {
    let resolveFeed: (value: JobsFeed) => void = () => {};
    mockedFeed.mockReturnValue(
      new Promise<JobsFeed>((resolve) => {
        resolveFeed = resolve;
      }),
    );
    render(<DevelopersPage />);
    const preview = await screen.findByTestId("widget-preview");
    expect(preview.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(preview).not.toHaveTextContent("Careers powered by Ganek");

    resolveFeed(feed);
    expect(await within(preview).findByText("Careers powered by Ganek")).toBeInTheDocument();
    expect(preview).toHaveTextContent("Senior Frontend Engineer");
  });

  it("builds the snippet from theme and tags choices", async () => {
    render(<DevelopersPage />);
    const snippet = await screen.findByText(/data-workspace="acmelabs"/);
    expect(snippet.textContent).toContain('src="http://localhost:3000/embed/jobs.js"');
    expect(snippet.textContent).not.toContain("data-theme");
    expect(snippet.textContent).not.toContain("data-tags");

    await userEvent.click(screen.getByRole("radio", { name: "dark" }));
    expect(screen.getByText(/data-workspace/).textContent).toContain('data-theme="dark"');

    await userEvent.click(screen.getByRole("checkbox", { name: "Show tags" }));
    expect(screen.getByText(/data-workspace/).textContent).toContain('data-tags="false"');
    // hiding tags also hides them in the preview
    expect(screen.getByTestId("widget-preview")).not.toHaveTextContent("react");
  });

  it("moves the widget theme with the arrow keys from one tab stop", async () => {
    const user = userEvent.setup();
    render(<DevelopersPage />);
    const auto = await screen.findByRole("radio", { name: "auto" });
    const light = screen.getByRole("radio", { name: "light" });
    expect(auto).toBeChecked();
    expect(auto).toHaveAttribute("type", "radio");
    expect(light.getAttribute("name")).toBe(auto.getAttribute("name"));
    auto.focus();
    await user.keyboard("{ArrowDown}");
    expect(light).toBeChecked();
    expect(light).toHaveFocus();
    expect(screen.getByText(/data-workspace/).textContent).toContain('data-theme="light"');
  });

  it("heads every card with an h2 card title", async () => {
    render(<DevelopersPage />);
    await screen.findByText(/data-workspace="acmelabs"/);
    const titles = screen.getAllByRole("heading", { level: 2 });
    expect(titles.length).toBeGreaterThanOrEqual(4);
    for (const heading of titles) expect(heading).toHaveClass("card-title");
  });

  /** jsdom reports inline colors as rgb(); compare against a hex. */
  const rgb = (hex: string) => {
    const n = Number.parseInt(hex.slice(1), 16);
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
  };

  it("keeps the brand title readable on the dark preview and scopes the theme", async () => {
    mockedFeed.mockResolvedValue({ ...feed, brand_primary: "#6d28d9" });
    render(<DevelopersPage />);
    const preview = await screen.findByTestId("widget-preview");
    expect(preview.className).not.toMatch(/theme-(light|dark)/);

    await userEvent.click(screen.getByRole("radio", { name: "dark" }));
    expect(preview).toHaveClass("theme-dark");
    const expected = readableOn("#6d28d9", SURFACE_DARK);
    expect(contrastRatio(expected, SURFACE_DARK)).toBeGreaterThanOrEqual(4.5);
    const title = within(preview).getByText("Senior Frontend Engineer");
    expect(title.style.color).toBe(rgb(expected));
  });

  it("darkens a pale brand on the light preview", async () => {
    mockedFeed.mockResolvedValue({ ...feed, brand_primary: "#fde047" });
    render(<DevelopersPage />);
    const preview = await screen.findByTestId("widget-preview");
    await userEvent.click(screen.getByRole("radio", { name: "light" }));
    expect(preview).toHaveClass("theme-light");
    const expected = readableOn("#fde047", SURFACE_LIGHT);
    expect(expected).not.toBe("#fde047");
    expect(within(preview).getByText("Senior Frontend Engineer").style.color).toBe(
      rgb(expected),
    );
  });

  it("folds the sample response, built from the first real job", async () => {
    render(<DevelopersPage />);
    const summary = await screen.findByText("Show sample response");
    const details = summary.closest("details");
    expect(details).not.toBeNull();
    expect(details).not.toHaveAttribute("open");
    expect(details).toHaveTextContent('"company": "Acme Labs"');
    expect(details).toHaveTextContent(
      '"apply_url": "http://localhost/c/acmelabs/jobs/senior-frontend-engineer"',
    );
    expect(details).not.toHaveTextContent("Your Company");
  });

  it("puts API keys first and the preview right after the widget controls", async () => {
    render(<DevelopersPage />);
    const preview = await screen.findByTestId("widget-preview");
    const keys = await screen.findByText("New key");
    const api = screen.getByText("Jobs API");
    const radios = screen.getByRole("radiogroup", { name: "Widget theme" });
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(keys, api)).toBe(true);
    expect(follows(radios, preview)).toBe(true);
    expect(
      screen.getByText(
        "Your Ganek careers page already shows up in Google Jobs. Use the widget on your own site.",
      ),
    ).toBeInTheDocument();
  });

  it("shows the empty state when there are no published roles", async () => {
    mockedFeed.mockResolvedValue({ ...feed, jobs: [] });
    render(<DevelopersPage />);
    expect(await screen.findByText("No open positions right now.")).toBeInTheDocument();
    expect(screen.getByTestId("widget-preview")).toHaveTextContent("0 roles");
  });
});

describe("API keys card", () => {
  const key: ApiKey = {
    id: "k1",
    name: "Zapier",
    prefix: "gk_abcdefghi",
    scope: "read",
    created_at: "2026-10-20T10:00:00Z",
    last_used_at: null,
    revoked_at: null,
  };

  beforeEach(() => {
    mockedKeys.list.mockResolvedValue([key]);
  });

  it("lists keys by prefix and scope and revokes with confirmation", async () => {
    mockedKeys.revoke.mockResolvedValue(undefined);
    render(<DevelopersPage />);
    const row = (await screen.findByText("Zapier")).closest("li");
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByText("gk_abcdefghi")).toBeInTheDocument();
    expect(within(row as HTMLElement).getByText("read")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Revoke Zapier" }));
    await userEvent.click(screen.getByRole("button", { name: "Revoke key" }));
    expect(mockedKeys.revoke).toHaveBeenCalledWith("k1");
  });

  it("creates a key and shows the secret exactly once", async () => {
    mockedKeys.create.mockResolvedValue({
      ...key,
      id: "k2",
      name: "ATS sync",
      prefix: "gk_zzzzzzzzz",
      scope: "write",
      secret: "gk_zzzzzzzzzSECRETSECRETSECRET",
    });
    render(<DevelopersPage />);
    await screen.findByText("Zapier");
    await userEvent.click(screen.getByRole("button", { name: "New key" }));
    await userEvent.type(screen.getByLabelText("Key name"), "ATS sync");
    await userEvent.selectOptions(screen.getByLabelText("Scope"), "write");
    await userEvent.click(screen.getByRole("button", { name: "Create key" }));

    expect(mockedKeys.create).toHaveBeenCalledWith({ name: "ATS sync", scope: "write" });
    expect(await screen.findByText("gk_zzzzzzzzzSECRETSECRETSECRET")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy API key" })).toBeInTheDocument();
    expect(screen.getByText(/won't be shown again/i)).toBeInTheDocument();
  });
});

describe("DevelopersPage in German", () => {
  const company = {
    screening_questions: [],
    slug: "acmelabs",
    mode: "single" as const,
    smtp_configured: true,
    name: "Acme Labs",
    description: "",
    logo_url: null,
    website: null,
    socials: {},
    theme: {},
    settings: {},
  };

  const renderGerman = () =>
    render(
      <LocaleProvider>
        <DevelopersPage />
      </LocaleProvider>,
    );

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem("ganek.admin.locale", "de");
    mockedCompany.get.mockResolvedValue(company);
    mockedFeed.mockResolvedValue(feed);
    mockedKeys.list.mockResolvedValue([]);
    mockedHooks.list.mockResolvedValue([]);
  });
  afterEach(() => window.localStorage.clear());

  it("renders the jobs API, the widget and the preview in German", async () => {
    renderGerman();
    expect(await screen.findByText("Jobs-API")).toBeInTheDocument();
    // the h1 and the tab strip belong to the shared settings frame
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.getByText("Feed öffnen")).toBeInTheDocument();
    expect(screen.getByText(/^Öffentlich, ohne Anmeldung/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Feed-URL kopieren" })).toHaveTextContent(
      "Kopieren",
    );
    expect(screen.getByText("Einbettungs-Widget")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Einbettungscode kopieren" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Widget-Design" })).toBeInTheDocument();
    const preview = await screen.findByTestId("widget-preview");
    expect(screen.getByRole("complementary", { name: "Widget-Vorschau" })).toBeInTheDocument();
    expect(preview).toHaveTextContent("Offene Stellen");
    expect(preview).toHaveTextContent("1 Stelle");
  });

  it("keeps the snippet in sync with the German theme and tag controls", async () => {
    renderGerman();
    await screen.findByText(/data-workspace="acmelabs"/);
    await userEvent.click(screen.getByRole("radio", { name: "Dunkel" }));
    expect(screen.getByText(/data-workspace/).textContent).toContain('data-theme="dark"');
    await userEvent.click(screen.getByRole("checkbox", { name: "Tags anzeigen" }));
    expect(screen.getByText(/data-workspace/).textContent).toContain('data-tags="false"');
  });

  it("shows the German empty state and the load error", async () => {
    mockedFeed.mockResolvedValue({ ...feed, jobs: [] });
    const { unmount } = renderGerman();
    expect(await screen.findByText("Derzeit keine offenen Stellen.")).toBeInTheDocument();
    expect(screen.getByTestId("widget-preview")).toHaveTextContent("0 Stellen");
    unmount();

    mockedCompany.get.mockRejectedValue("offline");
    renderGerman();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Unternehmen konnte nicht geladen werden",
    );
  });
});
