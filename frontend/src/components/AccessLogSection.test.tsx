import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, accessLogApi, team, type AccessLogRow } from "@/lib/api";
import { LocaleProvider } from "@/lib/i18n/locale";

import { AccessLogSection } from "./AccessLogSection";

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    accessLogApi: { ...original.accessLogApi, list: vi.fn() }, // exportUrl stays real
    team: { ...original.team, list: vi.fn() },
  };
});

const mocked = vi.mocked(accessLogApi);
const mockedTeam = vi.mocked(team);
const NOW = new Date("2026-10-24T12:00:00Z");

function row(overrides: Partial<AccessLogRow>): AccessLogRow {
  return {
    id: "r1",
    action: "view",
    actor_email: "erika@acme.example",
    actor_label: "Erika",
    api_key_name: null,
    application_id: "app-1",
    candidate_name: "Tomas Hruby",
    job_title: "Backend Engineer",
    created_at: "2026-10-24T11:00:00Z",
    ...overrides,
  };
}

describe("AccessLogSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedTeam.list.mockResolvedValue([
      { id: "u1", email: "erika@acme.example", display_label: "Erika", role: "admin" },
      { id: "u2", email: "jonas@acme.example", display_label: "Jonas", role: "member" },
    ] as never);
  });

  it("says so while nobody has opened a candidate", async () => {
    mocked.list.mockResolvedValue({ items: [], total: 0 });
    render(<AccessLogSection now={NOW} />);
    expect(await screen.findByText("Nobody has opened a candidate yet.")).toBeInTheDocument();
  });

  it("lists who looked at whom, newest first", async () => {
    mocked.list.mockResolvedValue({
      items: [
        row({ id: "r1", action: "cv_download", created_at: "2026-10-24T11:55:00Z" }),
        row({ id: "r2", actor_label: null, actor_email: null, api_key_name: "ATS sync" }),
      ],
      total: 2,
    });
    render(<AccessLogSection now={NOW} />);
    const rows = await screen.findAllByRole("row");
    expect(rows).toHaveLength(3); // header + 2
    expect(within(rows[1]).getByText("Erika")).toBeInTheDocument();
    expect(within(rows[1]).getByText("opened the CV")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Tomas Hruby")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Backend Engineer")).toBeInTheDocument();
    expect(within(rows[1]).getByText("5m ago")).toBeInTheDocument();
    expect(within(rows[2]).getByText("API key ATS sync")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });

  it("filters by teammate and action and keeps the CSV link in step", async () => {
    mocked.list.mockResolvedValue({ items: [row({})], total: 1 });
    render(<AccessLogSection now={NOW} />);
    await screen.findAllByRole("row");
    await userEvent.selectOptions(await screen.findByLabelText("Teammate"), "u2");
    await waitFor(() =>
      expect(mocked.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ actor_user_id: "u2", offset: 0 }),
      ),
    );
    await userEvent.selectOptions(screen.getByLabelText("Action"), "dsar_export");
    await waitFor(() =>
      expect(mocked.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ actor_user_id: "u2", action: "dsar_export", offset: 0 }),
      ),
    );
    const link = screen.getByRole("link", { name: "Download CSV" });
    expect(link).toHaveAttribute(
      "href",
      "/api/v1/access-log/export?format=csv&actor_user_id=u2&action=dsar_export",
    );
    expect(link).toHaveAttribute("download");
  });

  it("searches by candidate and a day range, and the CSV link carries every filter", async () => {
    mocked.list.mockResolvedValue({ items: [row({})], total: 1 });
    render(<AccessLogSection now={NOW} />);
    await screen.findAllByRole("row");
    await userEvent.type(screen.getByLabelText("Candidate"), "  hruby ");
    await waitFor(() =>
      expect(mocked.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ candidate: "hruby", offset: 0 }),
      ),
    );
    // typing only queries once the text settles, not per keystroke
    expect(mocked.list.mock.calls.filter(([p]) => p?.candidate !== undefined)).toHaveLength(1);
    await waitFor(() => expect(screen.getByLabelText("From")).toBeEnabled());
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-10-01" } });
    await waitFor(() =>
      expect(mocked.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ candidate: "hruby", date_from: "2026-10-01" }),
      ),
    );
    await waitFor(() => expect(screen.getByLabelText("To")).toBeEnabled());
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-10-24" } });
    await waitFor(() =>
      expect(mocked.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ date_from: "2026-10-01", date_to: "2026-10-24" }),
      ),
    );
    expect(screen.getByLabelText("From")).toHaveAttribute("max", "2026-10-24");
    expect(screen.getByLabelText("To")).toHaveAttribute("min", "2026-10-01");
    await waitFor(() => expect(screen.getByLabelText("Teammate")).toBeEnabled());
    await userEvent.selectOptions(screen.getByLabelText("Teammate"), "u2");
    await waitFor(() =>
      expect(screen.getByRole("link", { name: "Download CSV" })).toHaveAttribute(
        "href",
        "/api/v1/access-log/export?format=csv&actor_user_id=u2&candidate=hruby&date_from=2026-10-01&date_to=2026-10-24",
      ),
    );
  });

  it("clears the candidate search and the day range with the other filters", async () => {
    mocked.list.mockImplementation(async (params) =>
      params?.candidate ? { items: [], total: 0 } : { items: [row({})], total: 1 },
    );
    render(<AccessLogSection now={NOW} />);
    await screen.findAllByRole("row");
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-10-24" } });
    await userEvent.type(screen.getByLabelText("Candidate"), "nobody");
    expect(await screen.findByText("No entries match these filters.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findAllByRole("row")).toHaveLength(2);
    expect(screen.getByLabelText("Candidate")).toHaveValue("");
    expect(screen.getByLabelText("To")).toHaveValue("");
    expect(mocked.list).toHaveBeenLastCalledWith({ limit: 50, offset: 0 });
    expect(screen.getByRole("link", { name: "Download CSV" })).toHaveAttribute(
      "href",
      "/api/v1/access-log/export?format=csv",
    );
  });

  it("says no entries match when a filter finds nothing, and clears the filters", async () => {
    mocked.list.mockImplementation(async (params) =>
      params?.action ? { items: [], total: 0 } : { items: [row({})], total: 1 },
    );
    render(<AccessLogSection now={NOW} />);
    await screen.findAllByRole("row");
    await userEvent.selectOptions(screen.getByLabelText("Action"), "dsar_export");
    expect(await screen.findByText("No entries match these filters.")).toBeInTheDocument();
    expect(screen.queryByText("Nobody has opened a candidate yet.")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findAllByRole("row")).toHaveLength(2);
    expect(screen.getByLabelText("Action")).toHaveValue("");
    expect(mocked.list).toHaveBeenLastCalledWith({ limit: 50, offset: 0 });
  });

  it("keeps the filters enabled when the current value is picked again", async () => {
    mocked.list.mockResolvedValue({ items: [row({})], total: 1 });
    render(<AccessLogSection now={NOW} />);
    await screen.findAllByRole("row");
    await waitFor(() => expect(screen.getByLabelText("Teammate")).toBeEnabled());
    await userEvent.selectOptions(screen.getByLabelText("Teammate"), "");
    await userEvent.selectOptions(screen.getByLabelText("Action"), "");
    expect(screen.getByLabelText("Teammate")).toBeEnabled();
    expect(screen.getByLabelText("Action")).toBeEnabled();
    expect(mocked.list).toHaveBeenCalledTimes(1);
  });

  it("shows the exact date and time in a time element beside the age", async () => {
    mocked.list.mockResolvedValue({
      items: [row({ created_at: "2026-10-24T11:55:00Z" })],
      total: 1,
    });
    const { container } = render(<AccessLogSection now={NOW} />);
    await screen.findAllByRole("row");
    const time = container.querySelector("time");
    expect(time).toHaveAttribute("dateTime", "2026-10-24T11:55:00Z");
    expect(time?.textContent).toMatch(/24 Oct 2026, \d{2}:\d{2}/);
    expect(screen.getByText("5m ago")).toBeInTheDocument();
  });

  it("loads the next page on Show more", async () => {
    const firstPage = Array.from({ length: 50 }, (_, i) => row({ id: `r${i}` }));
    mocked.list.mockResolvedValue({ items: firstPage, total: 60 });
    render(<AccessLogSection now={NOW} />);
    expect(await screen.findAllByRole("row")).toHaveLength(51);
    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() =>
      expect(mocked.list).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 50 })),
    );
  });

  it("renders nothing for a member (403)", async () => {
    mocked.list.mockRejectedValue(new ApiError(403, "Admin role required"));
    const { container } = render(<AccessLogSection now={NOW} />);
    await waitFor(() => expect(mocked.list).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

describe("AccessLogSection in German", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem("ganek.admin.locale", "de");
    mockedTeam.list.mockResolvedValue([]);
  });
  afterEach(() => window.localStorage.clear());

  const renderGerman = () =>
    render(
      <LocaleProvider>
        <AccessLogSection now={NOW} />
      </LocaleProvider>,
    );

  it("renders filters, headers, rows and ages in German", async () => {
    mocked.list.mockResolvedValue({
      items: [
        row({ id: "r1", action: "cv_download", created_at: "2026-10-24T11:55:00Z" }),
        row({ id: "r2", actor_label: null, actor_email: null, api_key_name: "ATS sync" }),
        row({ id: "r3", actor_label: null, actor_email: null, created_at: "2026-10-20T12:00:00Z" }),
      ],
      total: 4,
    });
    renderGerman();
    expect(screen.getByText("Zugriffsprotokoll")).toBeInTheDocument();
    expect(screen.getByLabelText("Teammitglied")).toHaveDisplayValue("Alle");
    expect(screen.getByLabelText("Aktion")).toHaveDisplayValue("Jede Aktion");
    expect(screen.getByRole("option", { name: "Lebenslauf geöffnet" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "CSV herunterladen" })).toBeInTheDocument();
    const rows = await screen.findAllByRole("row");
    expect(rows).toHaveLength(4);
    for (const header of ["Wer", "Was", "Person", "Stelle", "Wann"]) {
      expect(within(rows[0]).getByText(header)).toBeInTheDocument();
    }
    expect(within(rows[1]).getByText("hat den Lebenslauf geöffnet")).toBeInTheDocument();
    expect(within(rows[1]).getByText("vor 5 Min.")).toBeInTheDocument();
    expect(within(rows[2]).getByText("API-Schlüssel ATS sync")).toBeInTheDocument();
    expect(within(rows[2]).getByText("hat das Profil geöffnet")).toBeInTheDocument();
    expect(within(rows[2]).getByText("vor 1 Std.")).toBeInTheDocument();
    expect(within(rows[3]).getByText("Entferntes Teammitglied")).toBeInTheDocument();
    expect(within(rows[3]).getByText("vor 4 T.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mehr anzeigen" })).toBeInTheDocument();
  });

  it("shows the German empty state", async () => {
    mocked.list.mockResolvedValue({ items: [], total: 0 });
    renderGerman();
    expect(await screen.findByText("Noch hat niemand eine Bewerbung geöffnet.")).toBeInTheDocument();
  });
});
