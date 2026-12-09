import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  companyApi,
  emailTemplates,
  type CompanyAdmin,
  type EmailKindInfo,
  type EmailTemplate,
} from "@/lib/api";
import { LocaleProvider } from "@/lib/i18n/locale";

import EmailsSettingsPage from "./page";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/emails",
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    emailTemplates: {
      list: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
      setDefault: vi.fn(),
      setBuiltinDefault: vi.fn(),
      preview: vi.fn(),
    },
    companyApi: { get: vi.fn(), testEmail: vi.fn() },
  };
});

const mockedCompany = vi.mocked(companyApi);

function company(smtpConfigured: boolean): CompanyAdmin {
  return {
    screening_questions: [],
    slug: "acmelabs",
    mode: "single" as const,
    smtp_configured: smtpConfigured,
    name: "Acme Labs",
    description: "",
    logo_url: null,
    website: null,
    socials: {},
    theme: {},
    settings: {},
  };
}

const mocked = vi.mocked(emailTemplates);

function template(overrides: Partial<EmailTemplate>): EmailTemplate {
  return {
    id: "t-a",
    kind: "rejection",
    name: "A",
    subject: "About {{job_title}}",
    body: "Thanks {{candidate_first_name}}\n\nNot this time.",
    is_default: false,
    created_at: "2026-10-30T10:00:00Z",
    updated_at: "2026-10-30T10:00:00Z",
    ...overrides,
  };
}

const KINDS: EmailKindInfo[] = [
  {
    kind: "application_received",
    label: "Application received",
    placeholders: ["candidate_name", "job_title"],
    builtin: { subject: "Application received - {{job_title}} at {{company_name}}", body: "Hi" },
    templates: [],
  },
  {
    kind: "quiz_invite",
    label: "Assessment invite",
    placeholders: ["candidate_name", "question_count"],
    builtin: { subject: "Your {{company_name}} assessment - one step left", body: "One step left" },
    templates: [],
  },
  {
    kind: "quiz_reminder",
    label: "Assessment reminder",
    placeholders: ["candidate_name", "days_left_phrase"],
    builtin: { subject: "Your assessment link expires {{expires_phrase}}", body: "Still in" },
    templates: [],
  },
  {
    kind: "stage_advance",
    label: "Interview",
    placeholders: ["candidate_name"],
    builtin: { subject: "Next step: interviews at {{company_name}}", body: "Good news" },
    templates: [],
  },
  {
    kind: "rejection",
    label: "Rejection",
    // the backend always lists the common four (email_render._COMMON)
    placeholders: [
      "candidate_name",
      "candidate_first_name",
      "job_title",
      "company_name",
      "assessment_thanks",
    ],
    builtin: { subject: "Your application to {{company_name}}", body: "Thank you, {{candidate_name}}" },
    templates: [template({ id: "t-a", name: "A" }), template({ id: "t-b", name: "B", is_default: true })],
  },
];

function section(name: string) {
  return screen.getByRole("region", { name });
}

describe("EmailsSettingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.list.mockResolvedValue({ kinds: KINDS });
    mocked.setDefault.mockResolvedValue(template({ id: "t-a", is_default: true }));
    mocked.remove.mockResolvedValue(undefined);
    mocked.setBuiltinDefault.mockResolvedValue(undefined);
    mockedCompany.get.mockResolvedValue(company(true));
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it("speaks German on the list and in the editor when the admin language is German", async () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    mocked.preview.mockResolvedValue({
      kind: "rejection",
      subject: "About Backend Engineer",
      text: "Thanks",
      html: "",
      body: "Thanks",
      sample: {},
    });
    const user = userEvent.setup();
    render(
      <LocaleProvider>
        <EmailsSettingsPage />
      </LocaleProvider>,
    );

    const rejection = await screen.findByRole("region", { name: "Absage" });
    expect(within(rejection).getByTestId("sent-when")).toHaveTextContent(
      "Wird gesendet, wenn Sie jemandem absagen.",
    );
    expect(within(rejection).getAllByRole("button", { name: /^Vorschau von / })).toHaveLength(3);
    expect(screen.getByRole("region", { name: "Bewerbung eingegangen" })).toBeInTheDocument();
    expect(within(rejection).getByText("Ganek-Standard")).toBeInTheDocument();
    expect(within(rejection).getByText("Standard")).toBeInTheDocument();
    // template names stay as written
    const rowA = within(rejection).getByText("A").closest("li") as HTMLElement;
    await user.click(within(rowA).getByRole("button", { name: "Löschen" }));
    expect(within(rowA).getByText("A löschen?")).toBeInTheDocument();
    await user.click(within(rowA).getByRole("button", { name: "Behalten" }));

    await user.click(within(rowA).getByRole("button", { name: "Bearbeiten" }));
    const dialog = await screen.findByRole("dialog", { name: "A bearbeiten" });
    expect(within(dialog).getByLabelText("Betreff")).toHaveValue("About {{job_title}}");
    expect(within(dialog).getByText("Was die Platzhalter bedeuten")).toBeInTheDocument();
    expect(
      within(dialog).getByText("Den Link und die Datenschutz-Fußzeile fügt Ganek immer hinzu."),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/^Von Ganek ergänzt: der Kopf/)).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText("Betreff"));
    await user.paste("Hi {{first_name}}");
    expect(within(dialog).getByText("Unbekannter Platzhalter: first_name")).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Meinten Sie {{candidate_first_name}}?" }),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Speichern" })).toBeDisabled();
    expect(screen.queryByText(/Ganek default|Delete|Unknown placeholder|Sent when/)).toBeNull();
  });

  it("Ganek default can be made the default again when a custom one holds it", async () => {
    render(<EmailsSettingsPage />);
    await screen.findByRole("heading", { name: "Application received" });
    const [builtin] = within(section("Rejection")).getAllByRole("listitem");
    await userEvent.click(within(builtin).getByRole("button", { name: "Set as default" }));
    await waitFor(() => expect(mocked.setBuiltinDefault).toHaveBeenCalledWith("rejection"));
    expect(await screen.findByRole("status")).toHaveTextContent("Default updated");
    const [interviewBuiltin] = within(section("Interview")).getAllByRole("listitem");
    expect(
      within(interviewBuiltin).queryByRole("button", { name: "Set as default" }),
    ).not.toBeInTheDocument();
  });

  it("lists every kind with Ganek default first and custom templates after", async () => {
    render(<EmailsSettingsPage />);
    await screen.findByRole("heading", { name: "Application received" });
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Email delivery",
      "Application received",
      "Assessment invite",
      "Assessment reminder",
      "Interview",
      "Rejection",
    ]);
    const rejection = section("Rejection");
    const rows = within(rejection).getAllByRole("listitem");
    expect(rows.map((row) => within(row).getByTestId("template-name").textContent)).toEqual([
      "Ganek default",
      "A",
      "B",
    ]);
    expect(within(rows[2]).getByText("Default")).toBeInTheDocument();
    expect(within(rows[0]).queryByText("Default")).not.toBeInTheDocument();
    const interview = section("Interview");
    const [builtin] = within(interview).getAllByRole("listitem");
    expect(within(builtin).getByText("Default")).toBeInTheDocument();
    expect(within(builtin).queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(within(builtin).queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
    expect(within(builtin).getByRole("button", { name: "Duplicate" })).toBeInTheDocument();
  });

  it("styles every kind heading as a card title", async () => {
    render(<EmailsSettingsPage />);
    await screen.findByRole("heading", { name: "Application received" });
    for (const heading of screen.getAllByRole("heading", { level: 2 })) {
      expect(heading).toHaveClass("card-title");
    }
  });

  it("Set as default calls the endpoint and refetches", async () => {
    render(<EmailsSettingsPage />);
    await screen.findByRole("heading", { name: "Application received" });
    const [, rowA] = within(section("Rejection")).getAllByRole("listitem");
    await userEvent.click(within(rowA).getByRole("button", { name: "Set as default" }));
    await waitFor(() => expect(mocked.setDefault).toHaveBeenCalledWith("t-a"));
    await waitFor(() => expect(mocked.list).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("status")).toHaveTextContent("Default updated");
  });

  it("Delete is two-step and Keep cancels without a call", async () => {
    render(<EmailsSettingsPage />);
    await screen.findByRole("heading", { name: "Application received" });
    const [, , rowB] = within(section("Rejection")).getAllByRole("listitem");
    await userEvent.click(within(rowB).getByRole("button", { name: "Delete" }));
    expect(within(rowB).getByText("Delete B?")).toBeInTheDocument();
    await userEvent.click(within(rowB).getByRole("button", { name: "Keep" }));
    expect(mocked.remove).not.toHaveBeenCalled();
    await userEvent.click(within(rowB).getByRole("button", { name: "Delete" }));
    await userEvent.click(within(rowB).getByRole("button", { name: "Yes, delete" }));
    await waitFor(() => expect(mocked.remove).toHaveBeenCalledWith("t-b"));
    expect(await screen.findByRole("status")).toHaveTextContent("Template deleted");
  });

  it("leaves the explainer to the editor and the title and tabs to the settings frame", async () => {
    mocked.preview.mockResolvedValue({
      kind: "rejection",
      subject: "x",
      text: "y",
      html: "",
      body: "y",
      sample: {},
    });
    render(<EmailsSettingsPage />);
    await screen.findByRole("heading", { name: "Application received" });
    const explainer = "The link and the privacy footer are always added by Ganek.";
    expect(screen.queryByText(explainer)).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
    const [, rowA] = within(section("Rejection")).getAllByRole("listitem");
    await userEvent.click(within(rowA).getByRole("button", { name: "Edit" }));
    await screen.findByRole("dialog", { name: "Edit A" });
    expect(screen.getAllByText(explainer)).toHaveLength(1);
  });

  it("shows each row's subject and when each kind is sent", async () => {
    render(<EmailsSettingsPage />);
    await screen.findByRole("heading", { name: "Application received" });
    expect(within(section("Interview")).getByTestId("sent-when")).toHaveTextContent(
      "Sent when you move an applicant to Interview.",
    );
    expect(within(section("Rejection")).getByTestId("sent-when")).toHaveTextContent(
      "Sent when you reject an applicant.",
    );
    expect(screen.getAllByTestId("sent-when").map((line) => line.textContent)).toEqual([
      "Sent when someone applies to a job without an assessment.",
      "Sent when someone applies to a job with an assessment, or when you send the assessment.",
      "Sent shortly before an assessment link expires, or when you send a reminder.",
      "Sent when you move an applicant to Interview.",
      "Sent when you reject an applicant.",
    ]);
    const rows = within(section("Rejection")).getAllByRole("listitem");
    expect(rows.map((row) => within(row).getByTestId("template-subject").textContent)).toEqual([
      "Subject: Your application to {{company_name}}",
      "Subject: About {{job_title}}",
      "Subject: About {{job_title}}",
    ]);
  });

  it("Preview opens the rendered email read-only without starting a template", async () => {
    mocked.preview.mockResolvedValue({
      kind: "stage_advance",
      subject: "Next step: interviews at Acme Labs",
      text: "Good news, Alex",
      html: "<p>Good news, Alex</p>",
      body: "Good news, Alex",
      sample: {},
    });
    render(<EmailsSettingsPage />);
    await screen.findByRole("heading", { name: "Application received" });
    const [builtin] = within(section("Interview")).getAllByRole("listitem");
    const open = within(builtin).getByRole("button", { name: "Preview Ganek default" });
    await userEvent.click(open);
    const dialog = await screen.findByRole("dialog", { name: "Preview: Ganek default" });
    expect(mocked.preview).toHaveBeenCalledWith({
      kind: "stage_advance",
      subject: "Next step: interviews at {{company_name}}",
      body: "Good news",
    });
    expect(await within(dialog).findByTitle("Email preview")).toBeInTheDocument();
    expect(within(dialog).getByText("Next step: interviews at Acme Labs")).toBeInTheDocument();
    expect(within(dialog).getByText("Sent when you move an applicant to Interview.")).toBeInTheDocument();
    expect(within(dialog).queryByRole("textbox")).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Plain text" }));
    expect(within(dialog).getByTestId("template-preview-text")).toHaveTextContent("Good news, Alex");
    await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(open).toHaveFocus();
    expect(mocked.create).not.toHaveBeenCalled();
    expect(mocked.update).not.toHaveBeenCalled();
  });

  it("Preview on a custom template renders its saved text", async () => {
    mocked.preview.mockRejectedValue(new Error("down"));
    render(<EmailsSettingsPage />);
    await screen.findByRole("heading", { name: "Application received" });
    const [, rowA] = within(section("Rejection")).getAllByRole("listitem");
    await userEvent.click(within(rowA).getByRole("button", { name: "Preview A" }));
    const dialog = await screen.findByRole("dialog", { name: "Preview: A" });
    expect(mocked.preview).toHaveBeenCalledWith({
      kind: "rejection",
      subject: "About {{job_title}}",
      body: "Thanks {{candidate_first_name}}\n\nNot this time.",
    });
    expect(await within(dialog).findByText("Preview unavailable.")).toBeInTheDocument();
    expect(mocked.create).not.toHaveBeenCalled();
  });

  it("Duplicate on Ganek default opens the editor prefilled with the built-in text", async () => {
    mocked.preview.mockResolvedValue({
      kind: "rejection",
      subject: "x",
      text: "y",
      html: "",
      body: "y",
      sample: {},
    });
    render(<EmailsSettingsPage />);
    await screen.findByRole("heading", { name: "Application received" });
    const [builtin] = within(section("Rejection")).getAllByRole("listitem");
    await userEvent.click(within(builtin).getByRole("button", { name: "Duplicate" }));
    const dialog = await screen.findByRole("dialog", { name: "New Rejection template" });
    expect(within(dialog).getByLabelText("Subject")).toHaveValue(
      "Your application to {{company_name}}",
    );
    expect(within(dialog).getByLabelText("Name")).toHaveValue("Ganek default (copy)");
  });

  it("Edit opens the editor on the template and Save refetches with a flash", async () => {
    mocked.preview.mockResolvedValue({
      kind: "rejection",
      subject: "x",
      text: "y",
      html: "",
      body: "y",
      sample: {},
    });
    mocked.update.mockResolvedValue(template({ id: "t-a" }));
    render(<EmailsSettingsPage />);
    await screen.findByRole("heading", { name: "Application received" });
    const [, rowA] = within(section("Rejection")).getAllByRole("listitem");
    await userEvent.click(within(rowA).getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit A" });
    const save = within(dialog).getByRole("button", { name: "Save" });
    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.click(save);
    await waitFor(() => expect(mocked.update).toHaveBeenCalledWith("t-a", expect.anything()));
    await waitFor(() => expect(mocked.list).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("status")).toHaveTextContent("Template saved");
  });

  it("shows the error when the list fails", async () => {
    mocked.list.mockRejectedValue(new Error("boom"));
    render(<EmailsSettingsPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
  });

  it("passes axe", async () => {
    const { container } = render(<EmailsSettingsPage />);
    await screen.findByRole("heading", { name: "Application received" });
    const results = await axe.run(container, {
      // jsdom has no layout engine: contrast needs real rendering (CI e2e territory)
      rules: { "color-contrast": { enabled: false } },
    });
    expect(
      results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
    ).toEqual([]);
  });
});

describe("Email delivery on Emails (moved from Privacy)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.list.mockResolvedValue({ kinds: KINDS });
    mockedCompany.get.mockResolvedValue(company(true));
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it("renders the delivery card above the templates and sends a test email", async () => {
    render(<EmailsSettingsPage />);
    const button = await screen.findByRole("button", { name: "Send test email to me" });
    expect(await screen.findByText(/SMTP is configured/)).toBeInTheDocument();
    const delivery = screen.getByRole("heading", { name: "Email delivery" });
    const first = await screen.findByRole("heading", { name: "Application received" });
    expect(delivery.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    mockedCompany.testEmail.mockResolvedValue({ sent: true });
    await userEvent.click(button);
    expect(await screen.findByRole("status")).toHaveTextContent(/check your inbox/i);

    mockedCompany.testEmail.mockRejectedValueOnce(new Error("SMTP send failed: boom"));
    await userEvent.click(button);
    expect(await screen.findByText(/SMTP send failed: boom/)).toBeInTheDocument();
  });

  it("disables the test send while SMTP is unconfigured", async () => {
    mockedCompany.get.mockResolvedValue(company(false));
    render(<EmailsSettingsPage />);
    expect(await screen.findByText(/SMTP is NOT configured/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send test email to me" })).toBeDisabled();
  });

  it("keeps the templates usable when the delivery status cannot load", async () => {
    mockedCompany.get.mockRejectedValue(new Error("Forbidden"));
    render(<EmailsSettingsPage />);
    await screen.findByRole("heading", { name: "Application received" });
    await waitFor(() => expect(screen.queryByTestId("email-delivery")).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("speaks German on the delivery card", async () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    render(
      <LocaleProvider>
        <EmailsSettingsPage />
      </LocaleProvider>,
    );
    expect(await screen.findByRole("heading", { name: "E-Mail-Zustellung" })).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "Test-E-Mail an mich senden" }),
    ).toBeEnabled();
    expect(screen.getByText(/^SMTP ist eingerichtet/)).toBeInTheDocument();
  });
});
