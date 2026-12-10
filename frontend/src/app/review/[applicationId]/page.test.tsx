import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  review,
  scorecards,
  type ReviewApplicationListItem,
  type ReviewApplicationOut,
  type Scorecard,
} from "@/lib/api";

import { LOCALE_STORAGE_KEY, LocaleProvider } from "@/lib/i18n/locale";

import ReviewDetailPage from "./page";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useParams: () => ({ applicationId: "a1" }),
  useRouter: () => ({ push }),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    review: { list: vi.fn(), get: vi.fn(), cv: vi.fn() },
    scorecards: { ...original.scorecards, submit: vi.fn(), decline: vi.fn() },
  };
});

const mockedReview = vi.mocked(review);
const mockedCards = vi.mocked(scorecards);

const criteria = [{ id: "c1", label: "Problem solving", hint: "" }];

function card(over: Partial<Scorecard>): Scorecard {
  return {
    id: "s1",
    application_id: "a1",
    reviewer_user_id: "u1",
    reviewer_label: "Max Berger",
    requested_by_label: null,
    interview_id: null,
    requested_at: "2026-10-30T10:00:00Z",
    due_from: "2026-10-30T10:00:00Z",
    submitted_at: null,
    dismissed_at: null,
    declined_at: null,
    state: "open",
    waiting_days: 1,
    criteria,
    ratings: {},
    recommendation: null,
    comment: null,
    edited: false,
    can_edit: false,
    ...over,
  };
}

function listItem(over: Partial<ReviewApplicationListItem>): ReviewApplicationListItem {
  return {
    application_id: "a9",
    candidate_name: "Someone",
    job_title: "Backend Engineer",
    stage_label: "Interview",
    scorecard_state: "open",
    scorecard_due_from: "2026-10-30T10:00:00Z",
    scorecard_submitted_at: null,
    scorecard_requested_by: null,
    scorecard_reminded_at: null,
    interview_start: null,
    ...over,
  };
}

function detail(over: Partial<ReviewApplicationOut> = {}): ReviewApplicationOut {
  return {
    application_id: "a1",
    candidate_name: "Ada Lovelace",
    job_title: "Backend Engineer",
    job_url: null,
    stage_label: "Offer",
    has_cv: true,
    screening_answers: [{ prompt: "Work permit?", answer: "Needs sponsorship" }],
    quiz: {
      score: 0.75,
      correct: 6,
      total: 8,
      timed_out: 2,
      questions: [
        { prompt: "What is a mutex?", tag: "concurrency", difficulty: 2, outcome: "correct" },
        { prompt: "Explain CAP", tag: "distributed", difficulty: 4, outcome: "wrong" },
        { prompt: "Big-O of sort", tag: null, difficulty: 1, outcome: "timed_out" },
      ],
    },
    interview: {
      scheduled_start: "2026-11-03T09:00:00Z",
      duration_minutes: 45,
      location: "Room 2",
      timezone: "Europe/Berlin",
    },
    mine: card({}),
    scorecard_requested_by: null,
    scorecard_reminded_at: null,
    others: [],
    hidden_until_submitted: true,
    ...over,
  };
}

describe("ReviewDetailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it("shows skeletons while loading", () => {
    mockedReview.get.mockReturnValue(new Promise(() => {}));
    render(<ReviewDetailPage />);
    expect(screen.getAllByTestId("review-skeleton").length).toBeGreaterThan(0);
  });

  it("renders the judging view", async () => {
    mockedReview.get.mockResolvedValue(detail());
    render(<ReviewDetailPage />);
    expect(await screen.findByRole("heading", { name: "Ada Lovelace" })).toBeInTheDocument();
    expect(screen.getByText("Backend Engineer")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Open CV/ })).toBeInTheDocument();
    // the page load never mints a CV link
    expect(mockedReview.cv).not.toHaveBeenCalled();
    expect(screen.getByText("Work permit?")).toBeInTheDocument();
    expect(screen.getByText("Needs sponsorship")).toBeInTheDocument();
    expect(screen.getByText("6 of 8 correct, 2 timed out")).toBeInTheDocument();
    expect(screen.getByText("What is a mutex?")).toBeInTheDocument();
    expect(screen.getByText("Explain CAP")).toBeInTheDocument();
    expect(screen.getByText(/45 min/)).toBeInTheDocument();
    expect(screen.getByText(/3 Nov 2026, 10:00/)).toBeInTheDocument();
    expect(screen.getByText(/Europe\/Berlin/)).toBeInTheDocument();
    expect(screen.getByText(/Room 2/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Submit scorecard" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "I did not assess this candidate" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Colleagues' scorecards appear after you submit yours."),
    ).toBeInTheDocument();
  });

  it("shows topic and difficulty per quiz row and no percentage", async () => {
    mockedReview.get.mockResolvedValue(detail());
    render(<ReviewDetailPage />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });
    expect(screen.getByText("concurrency · Difficulty 2 of 5")).toBeInTheDocument();
    expect(screen.getByText("distributed · Difficulty 4 of 5")).toBeInTheDocument();
    expect(screen.getByText("Difficulty 1 of 5")).toBeInTheDocument();
    expect(screen.queryByText("75%")).not.toBeInTheDocument();
  });

  it("renders backticks in a prompt as inline code", async () => {
    mockedReview.get.mockResolvedValue(
      detail({
        quiz: {
          score: 1,
          correct: 1,
          total: 1,
          timed_out: 0,
          questions: [
            {
              prompt: "What does `-p 8080:80` mean in `docker run`?",
              tag: "docker",
              difficulty: 2,
              outcome: "correct",
            },
          ],
        },
      }),
    );
    const { container } = render(<ReviewDetailPage />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });
    const codes = [...container.querySelectorAll("code")].map((node) => node.textContent);
    expect(codes).toEqual(["-p 8080:80", "docker run"]);
    expect(container.textContent).not.toContain("`");
    expect(screen.getByText(/mean in/)).toHaveTextContent(
      "What does -p 8080:80 mean in docker run?",
    );
  });

  it("links the job title to the public job page in a new tab", async () => {
    mockedReview.get.mockResolvedValue(
      detail({ job_url: "https://careers.acme.example/jobs/backend" }),
    );
    render(<ReviewDetailPage />);
    const link = await screen.findByRole("link", { name: /Backend Engineer/ });
    expect(link).toHaveAttribute("href", "https://careers.acme.example/jobs/backend");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveTextContent("(opens in a new tab)");
  });

  it("shows the job title as plain text without a public page", async () => {
    mockedReview.get.mockResolvedValue(detail());
    render(<ReviewDetailPage />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });
    expect(screen.queryByRole("link", { name: /Backend Engineer/ })).not.toBeInTheDocument();
  });

  it("keeps comment line breaks and drops the own name from the own card", async () => {
    const mine = card({
      state: "submitted",
      submitted_at: "2026-11-01T10:00:00Z",
      recommendation: "yes",
      comment: "Strong on SQL.\nShaky on caching.",
      can_edit: false,
    });
    mockedReview.get.mockResolvedValue(detail({ mine, hidden_until_submitted: false }));
    render(<ReviewDetailPage />);
    expect(await screen.findByText("Recommendation: Yes")).toBeInTheDocument();
    expect(screen.queryByText("Max Berger")).not.toBeInTheDocument();
    const comment = screen.getByText(/Strong on SQL/);
    expect(comment.textContent).toBe("Strong on SQL.\nShaky on caching.");
    expect(comment).toHaveClass("whitespace-pre-line");
  });

  it("names the candidate in the tab title, and the scorecard before the read lands", async () => {
    document.title = "Ganek";
    let resolve: (out: ReturnType<typeof detail>) => void = () => {};
    mockedReview.get.mockReturnValue(new Promise((r) => (resolve = r)));
    const { unmount } = render(<ReviewDetailPage />);
    await waitFor(() => expect(document.title).toBe("Scorecard - Ganek"));
    resolve(detail());
    await waitFor(() => expect(document.title).toBe("Ada Lovelace - Scorecard - Ganek"));
    unmount();
    expect(document.title).toBe("Ganek");
  });

  it("mints a fresh CV link on every click and opens it", async () => {
    const tab = { opener: {}, location: { href: "" }, close: vi.fn() };
    const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    mockedReview.get.mockResolvedValue(detail());
    mockedReview.cv
      .mockResolvedValueOnce({ download_url: "https://files.example/cv-1.pdf" })
      .mockResolvedValueOnce({ download_url: "https://files.example/cv-2.pdf" });
    render(<ReviewDetailPage />);
    const button = await screen.findByRole("button", { name: /Open CV/ });
    await userEvent.click(button);
    await waitFor(() => expect(tab.location.href).toBe("https://files.example/cv-1.pdf"));
    expect(tab.opener).toBeNull();
    await userEvent.click(button);
    await waitFor(() => expect(tab.location.href).toBe("https://files.example/cv-2.pdf"));
    expect(mockedReview.cv).toHaveBeenCalledTimes(2);
    expect(mockedReview.cv).toHaveBeenCalledWith("a1");
    expect(open).toHaveBeenCalledTimes(2);
    open.mockRestore();
  });

  it("shows an inline error with Retry when the CV link fails", async () => {
    const tab = { opener: {}, location: { href: "" }, close: vi.fn() };
    const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    mockedReview.get.mockResolvedValue(detail());
    mockedReview.cv
      .mockRejectedValueOnce(new Error("Network down"))
      .mockResolvedValueOnce({ download_url: "https://files.example/cv.pdf" });
    render(<ReviewDetailPage />);
    await userEvent.click(await screen.findByRole("button", { name: /Open CV/ }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The CV could not be opened. Network down");
    expect(tab.close).toHaveBeenCalledTimes(1);
    await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(tab.location.href).toBe("https://files.example/cv.pdf"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    open.mockRestore();
  });

  it("says who asked and when, with a jump link to the form", async () => {
    mockedReview.get.mockResolvedValue(
      detail({
        mine: card({ due_from: new Date(Date.now() - 4 * 86_400_000).toISOString() }),
        scorecard_requested_by: "Erika",
        scorecard_reminded_at: new Date().toISOString(),
      }),
    );
    render(<ReviewDetailPage />);
    expect(
      await screen.findByText(/Erika asked for your scorecard 4 days ago - reminder sent - Offer stage/),
    ).toBeInTheDocument();
    const jump = screen.getByRole("link", { name: "Go to scorecard" });
    expect(jump).toHaveAttribute("href", "#your-scorecard");
    expect(document.getElementById("your-scorecard")).toHaveTextContent("Your scorecard");
  });

  it("shows no request line once the scorecard is submitted", async () => {
    mockedReview.get.mockResolvedValue(
      detail({
        mine: card({ state: "submitted", submitted_at: "2026-10-31T10:00:00Z" }),
        scorecard_requested_by: "Erika",
      }),
    );
    render(<ReviewDetailPage />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });
    expect(screen.queryByText(/asked for your scorecard/)).toBeNull();
    expect(screen.queryByRole("link", { name: "Go to scorecard" })).toBeNull();
  });

  it("omits the CV link, quiz and interview when absent", async () => {
    mockedReview.get.mockResolvedValue(detail({ has_cv: false, quiz: null, interview: null }));
    render(<ReviewDetailPage />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });
    expect(screen.queryByRole("button", { name: /Open CV/ })).not.toBeInTheDocument();
    expect(screen.getByText("No completed quiz")).toBeInTheDocument();
    expect(screen.queryByText(/min/)).not.toBeInTheDocument();
  });

  it("shows no form or decline link without an own row", async () => {
    mockedReview.get.mockResolvedValue(detail({ mine: null, hidden_until_submitted: true }));
    render(<ReviewDetailPage />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });
    expect(screen.queryByRole("button", { name: "Submit scorecard" })).not.toBeInTheDocument();
    expect(screen.queryByText(/did not assess/)).not.toBeInTheDocument();
    expect(screen.queryByText(/appear after you submit/)).not.toBeInTheDocument();
  });

  it("hides the colleagues line for a declined own row", async () => {
    mockedReview.get.mockResolvedValue(
      detail({ mine: card({ state: "declined" }), hidden_until_submitted: true }),
    );
    render(<ReviewDetailPage />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });
    expect(screen.getByText("You declined to assess this candidate.")).toBeInTheDocument();
    expect(screen.queryByText(/appear after you submit/)).not.toBeInTheDocument();
  });

  it("submits, then reloads from the server and shows colleagues' cards", async () => {
    const user = userEvent.setup();
    const submitted = card({
      state: "submitted",
      submitted_at: "2026-11-01T10:00:00Z",
      ratings: { c1: 3 },
      recommendation: "yes",
      comment: "Solid",
      can_edit: true,
    });
    mockedReview.get
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(
        detail({
          mine: submitted,
          hidden_until_submitted: false,
          others: [
            card({
              id: "s2",
              reviewer_label: "Erika",
              state: "submitted",
              submitted_at: "2026-11-01T09:00:00Z",
              ratings: { c1: 4 },
              recommendation: "strong_yes",
            }),
          ],
        }),
      );
    mockedCards.submit.mockResolvedValue(submitted);
    render(<ReviewDetailPage />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });
    await user.click(screen.getByLabelText("3 of 4"));
    await user.click(screen.getByRole("button", { name: "Yes" }));
    await user.click(screen.getByRole("button", { name: "Submit scorecard" }));
    expect(mockedCards.submit).toHaveBeenCalledWith("a1", {
      ratings: { c1: 3 },
      recommendation: "yes",
      comment: null,
    });
    expect(await screen.findByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(mockedReview.get).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Erika")).toBeInTheDocument();
    expect(screen.getByText("Strong yes")).toBeInTheDocument();
    expect(screen.getByLabelText("4 of 4")).toBeInTheDocument();
    expect(screen.queryByText(/appear after you submit/)).not.toBeInTheDocument();
    expect(screen.queryByText("No colleague scorecards yet.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit scorecard" })).not.toBeInTheDocument();
  });

  it("says no colleague scorecards yet after submitting when there are none", async () => {
    const user = userEvent.setup();
    const submitted = card({
      state: "submitted",
      submitted_at: "2026-11-01T10:00:00Z",
      recommendation: "yes",
      can_edit: true,
    });
    mockedReview.get
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(detail({ mine: submitted, hidden_until_submitted: false }));
    mockedReview.list.mockResolvedValue([]);
    mockedCards.submit.mockResolvedValue(submitted);
    render(<ReviewDetailPage />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });
    expect(screen.queryByText("No colleague scorecards yet.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Yes" }));
    await user.click(screen.getByRole("button", { name: "Submit scorecard" }));
    expect(await screen.findByText("No colleague scorecards yet.")).toBeInTheDocument();
    expect(screen.queryByText(/appear after you submit/)).not.toBeInTheDocument();
  });

  it("after submit focuses the heading, names the edit deadline and offers the next candidate", async () => {
    const user = userEvent.setup();
    const submitted = card({
      state: "submitted",
      submitted_at: "2026-11-01T10:00:00Z",
      recommendation: "yes",
      can_edit: true,
    });
    mockedReview.get
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(detail({ mine: submitted, hidden_until_submitted: false }));
    mockedReview.list.mockResolvedValue([
      listItem({ application_id: "a1", scorecard_state: "submitted" }),
      listItem({ application_id: "a2", candidate_name: "Grace Hopper", scorecard_state: "open" }),
    ]);
    mockedCards.submit.mockResolvedValue(submitted);
    render(<ReviewDetailPage />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });
    await user.click(screen.getByRole("button", { name: "Yes" }));
    await user.click(screen.getByRole("button", { name: "Submit scorecard" }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Your scorecard" })).toHaveFocus(),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      /^Scorecard submitted\. You can edit it until 2 Nov 2026, \d\d:\d\d\.$/,
    );
    expect(screen.getByText(/^Editable until 2 Nov 2026/)).toBeInTheDocument();
    expect(
      await screen.findByRole("link", { name: "Next waiting candidate: Grace Hopper" }),
    ).toHaveAttribute("href", "/review/a2");
  });

  it("says when a submitted scorecard is locked", async () => {
    const mine = card({
      state: "submitted",
      submitted_at: "2026-10-01T10:00:00Z",
      recommendation: "yes",
      can_edit: false,
    });
    mockedReview.get.mockResolvedValue(detail({ mine, hidden_until_submitted: false }));
    render(<ReviewDetailPage />);
    expect(await screen.findByText("Locked 24 hours after submitting")).toBeInTheDocument();
    expect(screen.queryByText(/Editable until/)).not.toBeInTheDocument();
  });

  it("edits a submitted scorecard while can_edit", async () => {
    const user = userEvent.setup();
    const mine = card({
      state: "submitted",
      submitted_at: "2026-11-01T10:00:00Z",
      ratings: { c1: 2 },
      recommendation: "no",
      can_edit: true,
    });
    mockedReview.get.mockResolvedValue(detail({ mine, hidden_until_submitted: false }));
    mockedCards.submit.mockResolvedValue(mine);
    render(<ReviewDetailPage />);
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(mockedCards.submit).toHaveBeenCalledWith("a1", {
      ratings: { c1: 2 },
      recommendation: "no",
      comment: null,
    });
    await waitFor(() => expect(mockedReview.get).toHaveBeenCalledTimes(2));
  });

  it("hides Edit once can_edit is false", async () => {
    const mine = card({ state: "submitted", recommendation: "yes", can_edit: false });
    mockedReview.get.mockResolvedValue(detail({ mine, hidden_until_submitted: false }));
    render(<ReviewDetailPage />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  });

  it("declines and shows the declined state, keeping the view", async () => {
    const user = userEvent.setup();
    mockedReview.get
      .mockResolvedValueOnce(detail({ scorecard_requested_by: "Erika" }))
      .mockResolvedValueOnce(
        detail({ mine: card({ state: "declined", declined_at: "2026-11-01T10:00:00Z" }) }),
      );
    mockedCards.decline.mockResolvedValue(undefined);
    render(<ReviewDetailPage />);
    await user.click(
      await screen.findByRole("button", { name: "I did not assess this candidate" }),
    );
    const ask = screen.getByRole("group", { name: "Tell Erika you can't assess Ada Lovelace?" });
    await user.click(within(ask).getByRole("button", { name: "Confirm" }));
    expect(mockedCards.decline).toHaveBeenCalledWith("a1");
    expect(screen.getByRole("heading", { name: "Your scorecard" })).toHaveFocus();
    expect(await screen.findByText("You declined to assess this candidate.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit scorecard" })).not.toBeInTheDocument();
    expect(screen.getByText("Work permit?")).toBeInTheDocument();
  });

  it("shows a not-available state with a way back on 404", async () => {
    mockedReview.get.mockRejectedValue(new ApiError(404, "Not found"));
    render(<ReviewDetailPage />);
    expect(await screen.findByText("This candidate is not available")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to your candidates/ })).toHaveAttribute(
      "href",
      "/review",
    );
  });

  it("shows the not-available state, without Retry, for a mangled link (422)", async () => {
    mockedReview.get.mockRejectedValue(
      new ApiError(422, "Input should be a valid UUID, invalid character: found `n` at 0"),
    );
    render(<ReviewDetailPage />);
    expect(await screen.findByText("This candidate is not available")).toBeInTheDocument();
    expect(
      screen.getByText(/This request was withdrawn or never sent to you\./),
    ).toBeInTheDocument();
    expect(screen.queryByText(/valid UUID/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it("shows a retryable error on other failures", async () => {
    mockedReview.get.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(detail());
    const user = userEvent.setup();
    render(<ReviewDetailPage />);
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/boom/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Ada Lovelace" })).toBeInTheDocument();
  });

  it("asks before the back link drops a typed scorecard", async () => {
    const user = userEvent.setup();
    mockedReview.get.mockResolvedValue(detail());
    render(<ReviewDetailPage />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });
    await user.type(screen.getByLabelText(/Notes for the hiring team/), "first thoughts");
    const reached = vi.fn((event: MouseEvent) => event.preventDefault());
    document.addEventListener("click", reached);
    try {
      await user.click(screen.getByRole("link", { name: "Your candidates" }));
    } finally {
      document.removeEventListener("click", reached);
    }
    expect(reached).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toHaveTextContent("Leave without saving?");
    await user.click(screen.getByRole("button", { name: "Leave without saving" }));
    expect(push).toHaveBeenCalledWith("/review");
  });

  it("restores a typed scorecard after a reload", async () => {
    const user = userEvent.setup();
    mockedReview.get.mockResolvedValue(detail());
    const first = render(<ReviewDetailPage />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });
    await user.click(screen.getByLabelText("3 of 4"));
    await user.type(screen.getByLabelText(/Notes for the hiring team/), "keep this");
    first.unmount();

    render(<ReviewDetailPage />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });
    expect(screen.getByLabelText("3 of 4")).toBeChecked();
    expect(screen.getByLabelText(/Notes for the hiring team/)).toHaveValue("keep this");
  });

  it("Cancel in edit mode restores the card and sends nothing", async () => {
    const user = userEvent.setup();
    const mine = card({
      state: "submitted",
      submitted_at: "2026-11-01T10:00:00Z",
      ratings: { c1: 2 },
      recommendation: "no",
      can_edit: true,
    });
    mockedReview.get.mockResolvedValue(detail({ mine, hidden_until_submitted: false }));
    render(<ReviewDetailPage />);
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    await user.type(screen.getByLabelText(/Notes for the hiring team/), "second thoughts");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Notes for the hiring team/)).not.toBeInTheDocument();
    expect(mockedCards.submit).not.toHaveBeenCalled();
    expect(window.sessionStorage.length).toBe(0);
  });

  it("reopens the edit form after a reload mid-edit", async () => {
    const user = userEvent.setup();
    const mine = card({
      state: "submitted",
      submitted_at: "2026-11-01T10:00:00Z",
      ratings: { c1: 2 },
      recommendation: "no",
      can_edit: true,
    });
    mockedReview.get.mockResolvedValue(detail({ mine, hidden_until_submitted: false }));
    const first = render(<ReviewDetailPage />);
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    await user.type(screen.getByLabelText(/Notes for the hiring team/), "changed my mind");
    first.unmount();

    render(<ReviewDetailPage />);
    expect(await screen.findByLabelText(/Notes for the hiring team/)).toHaveValue("changed my mind");
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
  });
});

describe("ReviewDetailPage in German", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "de");
  });
  afterEach(() => window.localStorage.removeItem(LOCALE_STORAGE_KEY));

  it("renders the judging view and the form in German", async () => {
    mockedReview.get.mockResolvedValue(
      detail({
        mine: card({ due_from: new Date(Date.now() - 4 * 86_400_000).toISOString() }),
        scorecard_requested_by: "Erika",
      }),
    );
    render(
      <LocaleProvider>
        <ReviewDetailPage />
      </LocaleProvider>,
    );
    expect(await screen.findByRole("heading", { name: "Ada Lovelace" })).toBeInTheDocument();
    expect(
      screen.getByText(/Erika hat Ihre Bewertung vor 4 Tagen angefragt - Phase Offer/),
    ).toBeInTheDocument();
    expect(screen.getByText("6 von 8 richtig, bei 2 Zeit abgelaufen")).toBeInTheDocument();
    expect(screen.getByText(/3\. Nov\. 2026, 10:00/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Bewertung abgeben" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "3 von 4" })).toBeInTheDocument();
    expect(screen.getByText("0 von 1 Kriterien bewertet")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Ich habe diese Person nicht bewertet" }),
    ).toBeInTheDocument();
  });
});
