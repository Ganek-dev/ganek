import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  accessLogApi,
  api,
  companyApi,
  healthApi,
  team,
  type CompanyAdmin,
  type DeepHealth,
} from "@/lib/api";
import { LocaleProvider } from "@/lib/i18n/locale";

import PrivacySettingsPage from "./page";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/privacy",
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: { ...original.api, jobs: { ...original.api.jobs, list: vi.fn() } },
    companyApi: { get: vi.fn(), updateSettings: vi.fn(), testEmail: vi.fn() },
    healthApi: { deep: vi.fn() },
    accessLogApi: { ...original.accessLogApi, list: vi.fn() },
    team: { ...original.team, list: vi.fn() },
  };
});

const mocked = vi.mocked(companyApi);
const mockedHealth = vi.mocked(healthApi);

function makeHealth(lastPurgeAt: string | null): DeepHealth {
  return {
    status: "ok",
    failing: [],
    checks: {
      postgres: { ok: true, latency_ms: 2 },
      redis: { ok: true, latency_ms: 1 },
      s3: { ok: true, latency_ms: 4 },
    },
    smtp_configured: true,
    worker: { seen_at: "2026-10-20T08:00:00+00:00", last_purge_at: lastPurgeAt },
    checked_at: "2026-10-20T08:00:30+00:00",
  };
}

function makeCompany(settings: CompanyAdmin["settings"] = {}): CompanyAdmin {
  return {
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
    settings,
  };
}

describe("PrivacySettingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.get.mockResolvedValue(makeCompany());
    mocked.updateSettings.mockResolvedValue(makeCompany());
    mockedHealth.deep.mockResolvedValue(makeHealth(null));
    vi.mocked(accessLogApi).list.mockResolvedValue({ items: [], total: 0 });
    vi.mocked(team).list.mockResolvedValue([]);
    vi.mocked(api.jobs.list).mockResolvedValue([]);
  });

  it("confirms saves on the shared save row", async () => {
    render(<PrivacySettingsPage />);
    await screen.findByLabelText("Legal entity name");
    expect(screen.getByTestId("save-status")).toBeInTheDocument();
  });

  it("shows empty fields with the display-name fallback hint", async () => {
    render(<PrivacySettingsPage />);
    expect(await screen.findByLabelText("Legal entity name")).toHaveValue("");
    expect(screen.getByLabelText("Privacy contact email")).toHaveValue("");
    expect(screen.getByLabelText("Keep applications for")).toHaveValue("");
    expect(screen.getByText(/Empty = your display name/)).toBeInTheDocument();
  });

  it("heads every card with an h2 card title", async () => {
    render(<PrivacySettingsPage />);
    await screen.findByLabelText("Legal entity name");
    const titles = screen.getAllByRole("heading", { level: 2 });
    expect(titles.length).toBeGreaterThanOrEqual(6);
    for (const heading of titles) expect(heading).toHaveClass("card-title");
  });

  it("hydrates stored settings", async () => {
    mocked.get.mockResolvedValue(
      makeCompany({
        legal_name: "Acme Labs Sp. z o.o.",
        privacy_contact_email: "privacy@acme.dev",
        retention_months: 12,
        privacy_policy_url: "https://acme.dev/privacy",
      }),
    );
    render(<PrivacySettingsPage />);
    expect(await screen.findByLabelText("Legal entity name")).toHaveValue("Acme Labs Sp. z o.o.");
    expect(screen.getByLabelText("Privacy contact email")).toHaveValue("privacy@acme.dev");
    expect(screen.getByLabelText("Keep applications for")).toHaveValue("12");
    expect(screen.getByLabelText("Policy URL")).toHaveValue("https://acme.dev/privacy");
  });

  it("saves trimmed values and nulls for cleared fields", async () => {
    const user = userEvent.setup();
    render(<PrivacySettingsPage />);
    await user.type(await screen.findByLabelText("Legal entity name"), "  Acme Labs GmbH  ");
    await user.type(screen.getByLabelText("Privacy contact email"), "privacy@acme.dev");
    await user.selectOptions(screen.getByLabelText("Keep applications for"), "12");
    await user.click(screen.getByRole("button", { name: "Save privacy settings" }));

    await waitFor(() =>
      expect(mocked.updateSettings).toHaveBeenCalledWith({
        legal_name: "Acme Labs GmbH",
        privacy_contact_email: "privacy@acme.dev",
        retention_months: 12,
        privacy_policy_url: null,
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Privacy settings saved");
  });

  it("resets retention to default as null", async () => {
    mocked.get.mockResolvedValue(makeCompany({ retention_months: 12 }));
    const user = userEvent.setup();
    render(<PrivacySettingsPage />);
    await user.selectOptions(await screen.findByLabelText("Keep applications for"), "");
    await user.click(screen.getByRole("button", { name: "Save privacy settings" }));
    await waitFor(() =>
      expect(mocked.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ retention_months: null }),
      ),
    );
  });

  it("surfaces a save failure and keeps the form", async () => {
    mocked.updateSettings.mockRejectedValue(new Error("Enter a valid email address"));
    const user = userEvent.setup();
    render(<PrivacySettingsPage />);
    await user.type(await screen.findByLabelText("Privacy contact email"), "nope");
    await user.click(screen.getByRole("button", { name: "Save privacy settings" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a valid email address");
    expect(screen.getByLabelText("Privacy contact email")).toHaveValue("nope");
  });

  it("links the public notice for this company", async () => {
    render(<PrivacySettingsPage />);
    expect(await screen.findByRole("link", { name: /View public notice/ })).toHaveAttribute(
      "href",
      "/c/acmelabs/privacy",
    );
  });
});

describe("nightly purge note (G3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.get.mockResolvedValue(makeCompany({ retention_months: 12 }));
    mocked.updateSettings.mockResolvedValue(makeCompany({}));
    mockedHealth.deep.mockResolvedValue(makeHealth(null));
    vi.mocked(api.jobs.list).mockResolvedValue([]);
  });

  it("shows when the last purge ran, from deep health", async () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    mockedHealth.deep.mockResolvedValue(makeHealth(twoHoursAgo));
    render(<PrivacySettingsPage />);
    expect(await screen.findByTestId("last-purge")).toHaveTextContent("Last purge: 2h ago");
  });

  it("says the purge has not run yet when the worker never recorded one", async () => {
    render(<PrivacySettingsPage />);
    expect(await screen.findByTestId("last-purge")).toHaveTextContent("Last purge: not yet run");
  });

  it("degrades to unknown when deep health is unavailable", async () => {
    mockedHealth.deep.mockRejectedValue(new Error("Service Unavailable"));
    render(<PrivacySettingsPage />);
    expect(await screen.findByTestId("last-purge")).toHaveTextContent(
      "Last purge: unknown (health check unavailable)",
    );
    // the settings form itself is unaffected
    expect(screen.getByLabelText("Keep applications for")).toHaveValue("12");
  });

  it("states the automatic deletion window from the current selection", async () => {
    render(<PrivacySettingsPage />);
    expect(
      await screen.findByText(
        /Applications are deleted automatically 12 months after a decision \(hired candidates excluded\)\. The purge runs nightly\./,
      ),
    ).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Keep applications for"), "3");
    expect(
      screen.getByText(/deleted automatically 3 months after a decision/),
    ).toBeInTheDocument();
  });

  it("falls back to the default months when unset", async () => {
    mocked.get.mockResolvedValue(makeCompany({}));
    render(<PrivacySettingsPage />);
    expect(
      await screen.findByText(/deleted automatically 6 months after a decision/),
    ).toBeInTheDocument();
  });

  it("says CV scanning is not configured until the scanner is set up", async () => {
    render(<PrivacySettingsPage />);
    expect(await screen.findByText(/Scanning is not configured/)).toBeInTheDocument();
  });

  it("says CV scanning is on when the scanner is configured", async () => {
    mocked.get.mockResolvedValue({ ...makeCompany(), cv_scanning_configured: true });
    render(<PrivacySettingsPage />);
    expect(await screen.findByText(/Scanning is on/)).toBeInTheDocument();
  });

});

describe("Save, unsaved edits and the contact warning", () => {
  const publishedJob = { status: "published" } as Awaited<ReturnType<typeof api.jobs.list>>[number];

  beforeEach(() => {
    vi.clearAllMocks();
    mocked.get.mockResolvedValue(makeCompany());
    mocked.updateSettings.mockResolvedValue(makeCompany({ legal_name: "Acme Labs GmbH" }));
    mockedHealth.deep.mockResolvedValue(makeHealth(null));
    vi.mocked(accessLogApi).list.mockResolvedValue({ items: [], total: 0 });
    vi.mocked(team).list.mockResolvedValue([]);
    vi.mocked(api.jobs.list).mockResolvedValue([]);
  });

  it("keeps Save disabled until a field changes, and again once it is put back", async () => {
    const user = userEvent.setup();
    render(<PrivacySettingsPage />);
    const name = await screen.findByLabelText("Legal entity name");
    const save = screen.getByRole("button", { name: "Save privacy settings" });
    expect(save).toBeDisabled();
    await user.type(name, "X");
    expect(save).toBeEnabled();
    await user.clear(name);
    expect(save).toBeDisabled();
  });

  it("shows the saved status next to Save and disables it again", async () => {
    const user = userEvent.setup();
    render(<PrivacySettingsPage />);
    await user.type(await screen.findByLabelText("Legal entity name"), "Acme Labs GmbH");
    const save = screen.getByRole("button", { name: "Save privacy settings" });
    await user.click(save);
    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("Privacy settings saved");
    expect(status.closest('[data-testid="save-status"]')?.parentElement).toBe(save.parentElement);
    expect(save).toBeDisabled();
    // a new edit hides the stale confirmation
    await user.type(screen.getByLabelText("Legal entity name"), "!");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("says Saving... with aria-busy while the save runs", async () => {
    let finish: (value: CompanyAdmin) => void = () => {};
    mocked.updateSettings.mockReturnValue(
      new Promise<CompanyAdmin>((resolve) => {
        finish = resolve;
      }),
    );
    const user = userEvent.setup();
    render(<PrivacySettingsPage />);
    await user.type(await screen.findByLabelText("Legal entity name"), "Acme");
    await user.click(screen.getByRole("button", { name: "Save privacy settings" }));
    const busy = await screen.findByRole("button", { name: "Saving..." });
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(busy).toBeDisabled();
    finish(makeCompany({ legal_name: "Acme" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Privacy settings saved");
  });

  it("asks the browser to confirm leaving only while there are unsaved edits", async () => {
    const user = userEvent.setup();
    render(<PrivacySettingsPage />);
    const name = await screen.findByLabelText("Legal entity name");
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    await user.type(name, "X");
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });

  it("warns when jobs are published and the privacy contact is empty", async () => {
    vi.mocked(api.jobs.list).mockResolvedValue([publishedJob]);
    const user = userEvent.setup();
    render(<PrivacySettingsPage />);
    const contact = await screen.findByLabelText("Privacy contact email");
    expect(contact).toHaveAttribute("placeholder", "e.g. privacy@yourcompany.com");
    expect(
      await screen.findByText(/Jobs are published but no privacy contact is set/),
    ).toBeInTheDocument();
    await user.type(contact, "privacy@acme.dev");
    expect(screen.queryByText(/Jobs are published but no privacy contact is set/)).toBeNull();
  });

  it("does not warn about the contact while no job is published", async () => {
    vi.mocked(api.jobs.list).mockResolvedValue([
      { status: "draft" } as Awaited<ReturnType<typeof api.jobs.list>>[number],
    ]);
    render(<PrivacySettingsPage />);
    await screen.findByLabelText("Privacy contact email");
    await waitFor(() => expect(api.jobs.list).toHaveBeenCalled());
    expect(screen.queryByText(/no privacy contact is set/)).toBeNull();
  });

  it("offers a short retention list with no month count twice", async () => {
    render(<PrivacySettingsPage />);
    const retention = await screen.findByLabelText("Keep applications for");
    const labels = within(retention)
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(labels).toEqual(["Default - 6 months", "3 months", "12 months", "24 months"]);
  });

  it("keeps a stored value outside the short list as its own option", async () => {
    mocked.get.mockResolvedValue(makeCompany({ retention_months: 9 }));
    render(<PrivacySettingsPage />);
    const retention = await screen.findByLabelText("Keep applications for");
    expect(retention).toHaveValue("9");
    const values = within(retention)
      .getAllByRole("option")
      .map((option) => option.getAttribute("value"));
    expect(values).toEqual(["", "3", "9", "12", "24"]);
  });

  it("shows a stored 6 months as the default option", async () => {
    mocked.get.mockResolvedValue(makeCompany({ retention_months: 6 }));
    render(<PrivacySettingsPage />);
    expect(await screen.findByLabelText("Keep applications for")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Save privacy settings" })).toBeDisabled();
  });
});

describe("privacy story only (decision 2026-12-08)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.get.mockResolvedValue(makeCompany());
    mockedHealth.deep.mockResolvedValue(makeHealth(null));
    vi.mocked(accessLogApi).list.mockResolvedValue({ items: [], total: 0 });
    vi.mocked(team).list.mockResolvedValue([]);
    vi.mocked(api.jobs.list).mockResolvedValue([]);
  });

  it("no longer shows email delivery or the test send", async () => {
    render(<PrivacySettingsPage />);
    await screen.findByLabelText("Legal entity name");
    expect(screen.queryByRole("heading", { name: "Email delivery" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Send test email to me" })).toBeNull();
    expect(screen.queryByText(/SMTP/)).toBeNull();
  });

  it("orders notice and contact, retention, candidate requests, Security, access log", async () => {
    render(<PrivacySettingsPage />);
    await screen.findByLabelText("Legal entity name");
    const titles = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(titles.slice(0, 5)).toEqual([
      "Data controller",
      "Your own privacy policy",
      "Retention",
      "Candidate requests",
      "CV virus scanning",
    ]);
    expect(titles.at(-1)).toBe("Access log");
    const security = screen.getByText("Security");
    const scan = screen.getByRole("heading", { name: "CV virus scanning" });
    const requests = screen.getByRole("heading", { name: "Candidate requests" });
    expect(requests.compareDocumentPosition(security) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(security.compareDocumentPosition(scan) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("explains export and erasure per applicant and links the compliance guide", async () => {
    render(<PrivacySettingsPage />);
    await screen.findByLabelText("Legal entity name");
    expect(screen.getByText(/Export data \(JSON\)/)).toBeInTheDocument();
    expect(screen.getByText(/Erase candidate/)).toBeInTheDocument();
    const docs = screen.getByRole("link", { name: "Compliance guide on ganek.dev" });
    expect(docs).toHaveAttribute(
      "href",
      "https://ganek.dev/compliance/self-hosting-gdpr-guide/#3-operating-duties",
    );
    expect(docs).toHaveAttribute("target", "_blank");
    expect(document.body.textContent).not.toMatch(/GDPR compliant/i);
  });
});

describe("PrivacySettingsPage in German", () => {
  const renderGerman = () =>
    render(
      <LocaleProvider>
        <PrivacySettingsPage />
      </LocaleProvider>,
    );

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem("ganek.admin.locale", "de");
    mocked.get.mockResolvedValue(makeCompany({ retention_months: 12 }));
    mocked.updateSettings.mockResolvedValue(makeCompany({ retention_months: 12 }));
    mockedHealth.deep.mockResolvedValue(
      makeHealth(new Date(Date.now() - 2 * 3600 * 1000).toISOString()),
    );
    vi.mocked(accessLogApi).list.mockResolvedValue({ items: [], total: 0 });
    vi.mocked(team).list.mockResolvedValue([]);
    vi.mocked(api.jobs.list).mockResolvedValue([]);
  });
  afterEach(() => window.localStorage.clear());

  it("renders the cards, retention options and the purge note in German", async () => {
    renderGerman();
    expect(await screen.findByLabelText("Name des Unternehmens laut Register")).toHaveValue("");
    // the h1 and the tab strip belong to the shared settings frame
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.getByText("Leer = Ihr Anzeigename „Acme Labs“.")).toBeInTheDocument();
    expect(screen.getByLabelText("E-Mail-Adresse für Datenschutzanfragen")).toBeInTheDocument();
    const retention = screen.getByLabelText("Bewerbungen aufbewahren für");
    expect(within(retention).getByRole("option", { name: "Standard - 6 Monate" })).toBeInTheDocument();
    expect(within(retention).getByRole("option", { name: "3 Monate" })).toBeInTheDocument();
    expect(within(retention).getByRole("option", { name: "12 Monate" })).toBeInTheDocument();
    expect(
      screen.getByText(/Bewerbungen werden 12 Monate nach einer Entscheidung automatisch gelöscht/),
    ).toBeInTheDocument();
    expect(await screen.findByTestId("last-purge")).toHaveTextContent("Letzte Löschung: vor 2 Std.");
    expect(screen.getByLabelText("URL der Datenschutzerklärung")).toBeInTheDocument();
    expect(screen.getByText("Virenprüfung von Lebensläufen")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Anfragen von Bewerberinnen und Bewerbern" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Sicherheit")).toBeInTheDocument();
    expect(screen.queryByText(/^SMTP ist/)).toBeNull();
    expect(screen.getByRole("link", { name: "Öffentlichen Hinweis ansehen" })).toHaveAttribute(
      "href",
      "/c/acmelabs/privacy",
    );
    expect(await screen.findByText("Noch hat niemand eine Bewerbung geöffnet.")).toBeInTheDocument();
  });

  it("saves and confirms in German", async () => {
    const user = userEvent.setup();
    renderGerman();
    await user.selectOptions(await screen.findByLabelText("Bewerbungen aufbewahren für"), "24");
    await user.click(screen.getByRole("button", { name: "Datenschutzeinstellungen speichern" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Datenschutzeinstellungen gespeichert",
    );
  });

  it("says the purge has not run yet in German", async () => {
    mockedHealth.deep.mockResolvedValue(makeHealth(null));
    renderGerman();
    expect(await screen.findByTestId("last-purge")).toHaveTextContent(
      "Letzte Löschung: noch nicht gelaufen",
    );
  });
});
