import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { review, type ReviewApplicationListItem } from "@/lib/api";

import { LOCALE_STORAGE_KEY, LocaleProvider } from "@/lib/i18n/locale";

import ReviewListPage from "./page";

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return { ...original, review: { list: vi.fn(), get: vi.fn() } };
});

const mocked = vi.mocked(review);

function item(over: Partial<ReviewApplicationListItem>): ReviewApplicationListItem {
  return {
    application_id: "a1",
    candidate_name: "Ada Lovelace",
    job_title: "Backend Engineer",
    stage_label: "Interview",
    scorecard_state: "open",
    scorecard_due_from: null,
    scorecard_submitted_at: null,
    scorecard_requested_by: null,
    scorecard_reminded_at: null,
    interview_start: null,
    ...over,
  };
}

describe("ReviewListPage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows skeletons while loading", () => {
    mocked.list.mockReturnValue(new Promise(() => {}));
    render(<ReviewListPage />);
    expect(screen.getAllByTestId("review-skeleton").length).toBeGreaterThan(0);
  });

  it("shows the empty state", async () => {
    mocked.list.mockResolvedValue([]);
    render(<ReviewListPage />);
    expect(await screen.findByText("Nothing waiting on you.")).toBeInTheDocument();
    expect(screen.getByText(/someone on the hiring team asks for your scorecard/)).toBeInTheDocument();
  });

  it("renders open, submitted and interview-only status lines with links", async () => {
    mocked.list.mockResolvedValue([
      item({ application_id: "a1", candidate_name: "Ada Lovelace", scorecard_state: "open" }),
      item({ application_id: "a2", candidate_name: "Grace Hopper", scorecard_state: "submitted" }),
      item({
        application_id: "a3",
        candidate_name: "Alan Turing",
        scorecard_state: null,
        interview_start: new Date(2026, 10, 3, 10, 0).toISOString(),
      }),
    ]);
    render(<ReviewListPage />);
    expect(await screen.findByText("Scorecard due")).toBeInTheDocument();
    expect(screen.getByText("Interview 3 Nov 2026, 10:00")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ada Lovelace/ })).toHaveAttribute(
      "href",
      "/review/a1",
    );
    expect(screen.getAllByText("Backend Engineer")).toHaveLength(3);
  });

  it("shows the submitted date, and Declined for declined rows", async () => {
    mocked.list.mockResolvedValue([
      item({
        scorecard_state: "submitted",
        scorecard_submitted_at: new Date(2026, 9, 31, 12, 0).toISOString(),
      }),
      item({ application_id: "a9", candidate_name: "Linus", scorecard_state: "declined" }),
    ]);
    render(<ReviewListPage />);
    expect(await screen.findByText("Submitted 31 Oct 2026")).toBeInTheDocument();
    expect(screen.getByText("Declined")).toBeInTheDocument();
  });

  it("says who asked, since when and whether a reminder went out", async () => {
    const day = 86_400_000;
    mocked.list.mockResolvedValue([
      item({
        application_id: "a1",
        scorecard_requested_by: "Erika",
        scorecard_due_from: new Date(Date.now() - 4 * day).toISOString(),
        scorecard_reminded_at: new Date(Date.now() - day).toISOString(),
        interview_start: new Date(2026, 10, 3, 10, 0).toISOString(),
      }),
      item({
        application_id: "a2",
        candidate_name: "Grace Hopper",
        scorecard_requested_by: "Erika",
        scorecard_due_from: new Date(Date.now() - 2 * 3_600_000).toISOString(),
      }),
    ]);
    render(<ReviewListPage />);
    expect(
      await screen.findByText("Asked by Erika 4 days ago - reminder sent · Interview 3 Nov 2026, 10:00"),
    ).toBeInTheDocument();
    expect(screen.getByText("Asked by Erika 2 hours ago")).toBeInTheDocument();
    expect(screen.getByText("2 waiting on you")).toBeInTheDocument();
    // only the old request gets the calm emphasis
    expect(screen.getAllByTestId("old-request-dot")).toHaveLength(1);
  });

  it("says when an interview request is due after the interview", async () => {
    mocked.list.mockResolvedValue([
      item({
        scorecard_requested_by: "Erika",
        scorecard_due_from: new Date(Date.now() + 3_600_000).toISOString(),
      }),
    ]);
    render(<ReviewListPage />);
    expect(await screen.findByText("Asked by Erika - due after the interview")).toBeInTheDocument();
  });

  it("puts done rows in a Done group and shows the all-done line", async () => {
    mocked.list.mockResolvedValue([
      item({ application_id: "a1", scorecard_state: "submitted" }),
      item({ application_id: "a2", candidate_name: "Linus", scorecard_state: "declined" }),
    ]);
    render(<ReviewListPage />);
    expect(
      await screen.findByText("You're all caught up - new requests arrive by email."),
    ).toBeInTheDocument();
    const done = screen.getByRole("heading", { name: "Done" }).closest("section");
    expect(done).not.toBeNull();
    expect(within(done as HTMLElement).getAllByRole("link")).toHaveLength(2);
    expect(screen.queryByText(/waiting on you/)).toBeNull();
  });

  it("shows plain copy and a Retry that refetches when the list fails", async () => {
    mocked.list.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce([item({})]);
    const user = userEvent.setup();
    render(<ReviewListPage />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Your candidates could not be loaded. Try again in a moment.");
    expect(alert).not.toHaveTextContent("boom");
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(mocked.list).toHaveBeenCalledTimes(2);
    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("ReviewListPage in German", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "de");
  });
  afterEach(() => window.localStorage.removeItem(LOCALE_STORAGE_KEY));

  it("renders the heading, the count and the request line in German", async () => {
    mocked.list.mockResolvedValue([
      item({
        scorecard_requested_by: "Erika",
        scorecard_due_from: new Date(Date.now() - 4 * 86_400_000).toISOString(),
        scorecard_reminded_at: new Date().toISOString(),
      }),
    ]);
    render(
      <LocaleProvider>
        <ReviewListPage />
      </LocaleProvider>,
    );
    expect(await screen.findByRole("heading", { name: "Ihre Bewerbenden" })).toBeInTheDocument();
    expect(screen.getByText("1 wartet auf Sie")).toBeInTheDocument();
    expect(screen.getByText("Bewertung fällig")).toBeInTheDocument();
    expect(
      screen.getByText("Angefragt von Erika vor 4 Tagen - Erinnerung gesendet"),
    ).toBeInTheDocument();
  });
});
