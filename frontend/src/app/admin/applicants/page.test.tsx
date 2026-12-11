import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  api,
  ApiError,
  applications,
  companyApi,
  notes,
  scorecards,
  type ApplicationOut,
  type ApplicationStage,
  type EmailDelivery,
  type QuizAnswerReview,
  emailTemplates,
  type EmailKindInfo,
} from "@/lib/api";

import ApplicantsPage from "./page";

let search = new URLSearchParams();
const { push, replace } = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/applicants",
  useRouter: () => ({ push, replace }),
  useSearchParams: () => search,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: { ...original.api, jobs: { ...original.api.jobs, list: vi.fn() }, me: vi.fn() },
    applications: {
      ...original.applications, // exportUrl stays real: it only builds a href
      list: vi.fn(),
      get: vi.fn(),
      setStage: vi.fn(),
      cvUrl: vi.fn(),
      quizAnswers: vi.fn(),
      timeline: vi.fn(),
      emails: vi.fn(),
      cancelEmail: vi.fn(),
      accessLog: vi.fn(),
      remind: vi.fn(),
      emailPreview: vi.fn(),
      sendMessage: vi.fn(),
      messagePreview: vi.fn(),
      bulkReject: vi.fn(),
      bulkStage: vi.fn(),
      eraseCandidate: vi.fn(),
      dsarExport: vi.fn(),
      updateCandidateEmail: vi.fn(),
    },
    notes: { list: vi.fn(), add: vi.fn(), remove: vi.fn() },
    companyApi: { ...original.companyApi, summary: vi.fn() },
    scorecards: { list: vi.fn().mockResolvedValue([]) },
    emailTemplates: { ...original.emailTemplates, list: vi.fn() },
  };
});

const mockedApps = vi.mocked(applications);
const mockedJobs = vi.mocked(api.jobs);
const mockedApi = vi.mocked(api);
const mockedNotes = vi.mocked(notes);
const mockedScorecards = vi.mocked(scorecards);
const mockedCompany = vi.mocked(companyApi);
const mockedTemplates = vi.mocked(emailTemplates);

function templateKinds(): { kinds: EmailKindInfo[] } {
  const base = { placeholders: [], builtin: { subject: "s", body: "b" }, templates: [] };
  const row = (id: string, kind: EmailKindInfo["kind"], name: string, is_default: boolean) => ({
    id,
    kind,
    name,
    subject: "s",
    body: "b",
    is_default,
    created_at: "",
    updated_at: "",
  });
  return {
    kinds: [
      { kind: "quiz_invite", label: "Assessment invite", ...base },
      { kind: "quiz_reminder", label: "Assessment reminder", ...base },
      { kind: "stage_advance", label: "Interview", ...base, templates: [row("t-u", "stage_advance", "U", true)] },
      { kind: "rejection", label: "Rejection", ...base, templates: [row("t-a", "rejection", "A", true)] },
    ],
  };
}

const RECENT = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
const OLDER = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();

/** Waits for every promise the mock returned so far to settle. */
async function settled(mock: { mock: { results: { value: unknown }[] } }) {
  await act(async () => {
    await Promise.allSettled(mock.mock.results.map((r) => r.value));
  });
}

function makeDelivery(overrides: Partial<EmailDelivery>): EmailDelivery {
  return {
    id: "mail-1",
    kind: "rejection",
    status: "sent",
    attempts: 1,
    last_error: null,
    created_at: RECENT,
    sent_at: RECENT,
    send_after: null,
    cancelled_at: null,
    subject: null,
    text: null,
    ...overrides,
  };
}

function makeApp(overrides: Partial<ApplicationOut>): ApplicationOut {
  return {
    screening_answers: [],
    id: "app-1",
    job_id: "job-1",
    candidate: {
      id: "cand-1",
      name: "Jane Applicant",
      email: "jane@example.com",
      links: { github: "https://github.com/jane" },
    },
    cv_filename: "jane.pdf",
    cv_size: 250_000,
    message: "Hello!",
    stage: "new",
    source: null,
    stage_changed_at: RECENT, // same instant as created_at: untouched row
    rejection_reason: null,
    rejection_note: null,
    quiz_attempt: {
      status: "completed",
      score: 0.75,
      per_tag_scores: { python: { correct: 3, total: 4 } },
      completed_at: "2026-07-22T10:05:00Z",
      question_ids: ["q1", "q2", "q3", "q4"],
      time_multiplier: 1,
      integrity: {
        blur_count: 2,
        flags: [
          {
            code: "tab_hidden",
            summary: "left the tab 2x (~20s)",
            detail: "The quiz tab was hidden 2 times for about 20s total.",
            question_ids: ["py-gil-1"],
          },
        ],
      },
    },
    created_at: RECENT,
    ...overrides,
  };
}

const ANSWERS: QuizAnswerReview[] = [
  {
    question_id: "q1",
    prompt_md: "What does box-sizing: border-box do?",
    options: { a: "Include padding", b: "Ignore padding", c: "Wraps", d: "Nothing" },
    correct_key: "a",
    explanation_md: "",
    tags: ["css"],
    answer_key: "a",
    is_correct: true,
    response_ms: 11_000,
    time_limit_seconds: 25,
    integrity_events: [],
  },
  {
    question_id: "q2",
    prompt_md: "Which hook memoizes a value?",
    options: { a: "useMemo", b: "useState", c: "useRef", d: "useEffect" },
    correct_key: "a",
    explanation_md: "",
    tags: ["react"],
    answer_key: "b",
    is_correct: false,
    response_ms: 4_200,
    time_limit_seconds: 25,
    integrity_events: [{ type: "blur", duration_ms: 12_000 }],
  },
  {
    question_id: "q3",
    prompt_md: "Correct one",
    options: { a: "Yes", b: "No", c: "?", d: "!" },
    correct_key: "a",
    explanation_md: "",
    tags: ["misc"],
    answer_key: "a",
    is_correct: true,
    response_ms: 5_000,
    time_limit_seconds: 25,
    integrity_events: [],
  },
  {
    question_id: "q4",
    prompt_md: "Timed-out question",
    options: { a: "A", b: "B", c: "C", d: "D" },
    correct_key: "a",
    explanation_md: "",
    tags: ["misc"],
    answer_key: null,
    is_correct: false,
    response_ms: null,
    time_limit_seconds: 25,
    integrity_events: [],
  },
];


function pageOf(items: ApplicationOut[]) {
  const stage_counts: Partial<Record<ApplicationStage, number>> = {};
  for (const app of items) stage_counts[app.stage] = (stage_counts[app.stage] ?? 0) + 1;
  return { items, total: items.length, stage_counts, sources: ["direct", "linkedin"] };
}

describe("ApplicantsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    search = new URLSearchParams();
    mockedApps.list.mockResolvedValue(pageOf([
      makeApp({ id: "app-1", stage: "new" }),
      makeApp({
        id: "app-2",
        stage: "screening",
        created_at: OLDER,
        candidate: {
          id: "cand-2",
          name: "Kenji Sato",
          email: "kenji@example.com",
          links: {},
        },
        quiz_attempt: {
          status: "completed",
          score: 0.35,
          per_tag_scores: {},
          completed_at: null,
          question_ids: ["q1", "q2", "q3", "q4"],
          time_multiplier: 1,
          integrity: { flags: [] },
        },
      }),
    ]));
    mockedApps.setStage.mockImplementation(async (id, stage) =>
      makeApp({ id, stage: stage as ApplicationStage }),
    );
    mockedApps.cvUrl.mockResolvedValue({ download_url: "http://minio.test/cv" });
    mockedApps.emails.mockResolvedValue([]);
    mockedCompany.summary.mockResolvedValue({
      slug: "acme",
      name: "ACME",
      mode: "single",
      screening_questions: [],
      decision_window_days: 14,
    });
    mockedApps.quizAnswers.mockResolvedValue(ANSWERS);
    mockedApps.bulkReject.mockResolvedValue({ rejected: 2, skipped: 0 });
    mockedTemplates.list.mockResolvedValue(templateKinds());
    mockedApps.emailPreview.mockResolvedValue({
      kind: "rejection",
      subject: "Your application to ACME Ganek",
      text: "Thank you, Jane Applicant",
      html: "",
      body: "Thank you, Jane Applicant",
    });
    mockedApps.bulkStage.mockResolvedValue({ updated: 2, skipped: 0 });
    mockedApps.eraseCandidate.mockResolvedValue({ applications: 2, google_event_failures: 0 });
    mockedApps.dsarExport.mockResolvedValue({ candidate: { email: "jane@example.com" } });
    mockedApps.updateCandidateEmail.mockResolvedValue(makeApp({ id: "app-1" }));
    mockedJobs.list.mockResolvedValue([
      { id: "job-1", title: "Backend Engineer" } as never,
    ]);
    mockedApi.me.mockResolvedValue({
      id: "u-1",
      company_id: "co-1",
      email: "recruiter@acme.dev",
      role: "admin",
      has_password: true,
    });
    mockedNotes.list.mockResolvedValue([]);
    mockedScorecards.list.mockResolvedValue([]);
    mockedApps.timeline.mockResolvedValue([]);
    mockedApps.emails.mockResolvedValue([]);
    mockedApps.accessLog.mockResolvedValue([]);
    mockedNotes.add.mockResolvedValue({
      id: "note-1",
      body: "",
      author_email: "recruiter@acme.dev",
      created_at: RECENT,
    });
    mockedNotes.remove.mockResolvedValue(undefined);
  });

  it("renders the list with score chips, flag chip and stage-pill counts", async () => {
    render(<ApplicantsPage />);
    const janeButton = (await screen.findByRole("button", { name: /Jane Applicant/ }))!;
    expect(within(janeButton).getByRole("img", { name: "Quiz score 75%" })).toHaveTextContent("75%");
    expect(within(janeButton).getByText("1 flag")).toBeVisible();
    expect(within(janeButton).getByText(/applied .* · New/)).toBeInTheDocument();

    const kenjiButton = screen.getByRole("button", { name: /Kenji Sato/ });
    expect(within(kenjiButton).getByText("35%")).toBeInTheDocument();

    expect(screen.getByRole("button", { name: /^All · 2/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^New · 1/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Screening · 1/ })).toBeInTheDocument();
  });

  it("pre-filters by the job named in ?job=", async () => {
    search = new URLSearchParams("job=job-2");
    mockedJobs.list.mockResolvedValue([
      { id: "job-1", title: "Backend Engineer" } as never,
      { id: "job-2", title: "Data Engineer" } as never,
    ]);
    render(<ApplicantsPage />);
    await waitFor(() =>
      expect(mockedApps.list).toHaveBeenCalledWith(expect.objectContaining({ job_id: "job-2" })),
    );
    await waitFor(() => expect(screen.getByLabelText("Filter by job")).toHaveValue("job-2"));
  });

  it("shows the score as neutral evidence: no band colours on the row or in the panel", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    // 75 and 35 sat on either side of the old 40/60 bands: same classes now
    const high = screen.getAllByRole("img", { name: "Quiz score 75%" });
    const low = screen.getAllByRole("img", { name: "Quiz score 35%" });
    expect(low[0].className).toBe(
      high.find((node) => node.closest("[data-row]"))!.className,
    );
    for (const node of [...high, ...low]) {
      expect(node.className).not.toMatch(/red|amber|emerald|green/);
    }
    // the panel's big figure carries the same accessible name
    const panelScore = within(document.getElementById("panel-score")!).getByRole("img", {
      name: "Quiz score 75%",
    });
    expect(panelScore).toHaveClass("text-foreground");
  });

  it("draws no score line when the job has none", async () => {
    mockedJobs.list.mockResolvedValue([{ id: "job-1", title: "Backend Engineer" } as never]);
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await settled(mockedJobs.list);
    expect(screen.queryByTestId("score-line-marker")).not.toBeInTheDocument();
    expect(screen.queryByText(/your \d+% line/)).not.toBeInTheDocument();
  });

  it("draws the job's own score line as a labelled marker on the row and in the panel", async () => {
    mockedJobs.list.mockResolvedValue([
      { id: "job-1", title: "Backend Engineer", score_line: 70 } as never,
    ]);
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    const janeButton = screen.getByRole("button", { name: /Jane Applicant/ });
    const chip = await within(janeButton).findByRole("img", {
      name: "Quiz score 75%, above your 70% line",
    });
    expect(chip).toHaveTextContent("line 70%");
    const kenjiButton = screen.getByRole("button", { name: /Kenji Sato/ });
    expect(
      within(kenjiButton).getByRole("img", { name: "Quiz score 35%, below your 70% line" }),
    ).toBeInTheDocument();
    // same neutral classes on both sides of the line
    expect(within(kenjiButton).getByTestId("score-line-marker").className).toBe(
      within(janeButton).getByTestId("score-line-marker").className,
    );
    const panel = document.getElementById("panel-score")!;
    expect(within(panel).getByTestId("score-line-marker")).toHaveTextContent(
      "above your 70% line",
    );
  });

  it("never sends the score line to the list: no filter, sort or bulk action reads it", async () => {
    mockedJobs.list.mockResolvedValue([{ id: "job-1", title: "Backend Engineer" } as never]);
    const first = render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await settled(mockedJobs.list);
    const withoutLine = mockedApps.list.mock.calls.map((call) => JSON.stringify(call));
    const rowsWithout = screen.getAllByRole("button", { name: /Jane Applicant|Kenji Sato/ }).length;
    first.unmount();

    vi.mocked(mockedApps.list).mockClear();
    mockedJobs.list.mockResolvedValue([
      { id: "job-1", title: "Backend Engineer", score_line: 70 } as never,
    ]);
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await screen.findAllByTestId("score-line-marker");
    // identical requests, identical rows in the same order: the line only draws
    expect(mockedApps.list.mock.calls.map((call) => JSON.stringify(call))).toEqual(withoutLine);
    expect(JSON.stringify(mockedApps.list.mock.calls)).not.toMatch(/score_line|scoreLine|70/);
    const rows = screen.getAllByRole("button", { name: /Jane Applicant|Kenji Sato/ });
    expect(rows).toHaveLength(rowsWithout);
    expect(rows[0]).toHaveAccessibleName(/Jane Applicant/);

    // checking a row below the line and rejecting in bulk sends ids and the
    // usual fields only
    await userEvent.click(screen.getByRole("checkbox", { name: /Kenji Sato/ }));
    expect(JSON.stringify(mockedApps.bulkReject.mock.calls)).not.toMatch(/score_line|scoreLine/);
    expect(JSON.stringify(mockedApps.bulkStage.mock.calls)).not.toMatch(/score_line|scoreLine/);
  });

  it("says 'No flags' rather than rating the risk when nothing was flagged", async () => {
    search = new URLSearchParams("selected=app-2");
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Kenji Sato" });
    const integrity = screen.getByRole("region", { name: "Integrity" });
    // the shared FlagChip zero variant, in the list's chip geometry
    expect(within(integrity).getByText("No flags")).toHaveClass("h-[22px]", "rounded-full", "font-mono");
    expect(within(integrity).queryByText(/risk/i)).not.toBeInTheDocument();
    const kenjiButton = screen.getByRole("button", { name: /Kenji Sato/ });
    expect(within(kenjiButton).queryByText(/flag/)).not.toBeInTheDocument();
  });

  it("offers a legend for the chips beside the applicant count", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    const legend = screen.getByRole("button", { name: "What the chips mean" });
    await userEvent.click(legend);
    const panel = screen.getByRole("group", { name: "What the chips mean" });
    expect(panel).toHaveTextContent("Mismatch");
    expect(panel).toHaveTextContent("there is no pass line");
  });

  it("marks and scrolls to the answer an integrity review linked to (?answer=)", async () => {
    search = new URLSearchParams("selected=app-1&answer=2");
    const original = Element.prototype.scrollIntoView;
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    try {
      render(<ApplicantsPage />);
      const section = await screen.findByRole("region", { name: "Answers" });
      const rows = await within(section).findAllByRole("listitem");
      expect(rows[1]).toHaveAttribute("aria-current", "true");
      expect(rows[0]).not.toHaveAttribute("aria-current");
      expect(scrolled).toHaveBeenCalledWith({ block: "center" });
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("preselects the applicant named by ?selected= when it is in the list", async () => {
    search = new URLSearchParams("selected=app-2");
    render(<ApplicantsPage />);
    const kenjiButton = await screen.findByRole("button", { name: /Kenji Sato/ });
    expect(kenjiButton).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("button", { name: /Jane Applicant/ })).not.toHaveAttribute(
      "aria-current",
    );
    expect(mockedApps.get).not.toHaveBeenCalled();
  });

  it("fetches and pins an applicant named by ?selected= that is outside the first page", async () => {
    search = new URLSearchParams("selected=app-9");
    mockedApps.get.mockResolvedValue(
      makeApp({
        id: "app-9",
        stage: "screening",
        candidate: { id: "cand-9", name: "Far Away", email: "far@example.com", links: {} },
      }),
    );
    render(<ApplicantsPage />);
    const farButton = await screen.findByRole("button", { name: /Far Away/ });
    expect(farButton).toHaveAttribute("aria-current", "true");
    expect(mockedApps.get).toHaveBeenCalledWith("app-9");
    // the pinned row sits above the page so the reviewer sees why they landed here
    const names = screen
      .getAllByRole("button", { name: /Far Away|Jane Applicant|Kenji Sato/ })
      .map((button) => button.textContent ?? "");
    expect(names[0]).toMatch(/Far Away/);
  });

  it("loads more pages and keeps whole-set pill counts", async () => {
    mockedApps.list
      .mockResolvedValueOnce({
        items: [makeApp({ id: "app-1", stage: "new" })],
        total: 2,
        stage_counts: { new: 2 },
        sources: [],
      })
      .mockResolvedValueOnce({
        items: [
          makeApp({
            id: "app-9",
            stage: "new",
            candidate: { id: "c9", name: "Nils Late", email: "nils@example.com", links: {} },
          }),
        ],
        total: 2,
        stage_counts: { new: 2 },
        sources: [],
      });
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    // pill counts come from the server, not the loaded slice
    expect(screen.getByRole("button", { name: /^All · 2/ })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Load more (1 of 2)" }));
    expect(await screen.findByRole("button", { name: /Nils Late/ })).toBeInTheDocument();
    expect(
      mockedApps.list.mock.calls[1][0],
    ).toMatchObject({ offset: 1 });
    expect(screen.queryByRole("button", { name: /Load more/ })).not.toBeInTheDocument();
  });

  it("selecting an applicant loads answers and renders per-question rows", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });

    await waitFor(() => expect(mockedApps.quizAnswers).toHaveBeenCalledWith("app-1"));

    const wrongRow = (
      await screen.findByText("Which hook memoizes a value?")
    ).closest("li")!;
    expect(within(wrongRow).getByText("useMemo")).toBeInTheDocument();
    expect(within(wrongRow).getByText("useState")).toBeInTheDocument();
    expect(within(wrongRow).getByText("focus lost 12.0s")).toBeInTheDocument();
    // timed-out row
    expect(screen.getByText("time ran out - no answer")).toBeInTheDocument();
    // score strip totals
    const strip = screen.getByLabelText(/2 correct, 1 wrong, 1 timed out/);
    expect(strip).toBeInTheDocument();
    // each outcome reads without colour: solid, hatched, hollow outline
    const outcomes = [...strip.children] as HTMLElement[];
    expect(outcomes.map((el) => el.dataset.outcome)).toEqual([
      "correct",
      "wrong",
      "correct",
      "timeout",
    ]);
    expect(outcomes[1]).toHaveClass("score-hatch");
    expect(outcomes[0]).not.toHaveClass("score-hatch");
    expect(outcomes[3]).toHaveClass("border", "border-g500");
    // integrity section summary pill
    const integrity = screen.getByRole("region", { name: "Integrity" });
    expect(within(integrity).getByText("1 flag")).toBeInTheDocument();
    // the flag is rendered from its code and counters, not the stored prose
    expect(within(integrity).getByText("Focus lost 2 times")).toBeInTheDocument();
    expect(
      within(integrity).getByText(/The quiz window lost focus 2 times, while a question was open\./),
    ).toBeInTheDocument();
    expect(within(integrity).queryByText(/left the tab|was hidden/)).not.toBeInTheDocument();
  });

  it("orders the panel evidence first: score, integrity, answers, then the team's blocks", async () => {
    mockedApps.list.mockResolvedValue(
      pageOf([
        makeApp({
          screening_answers: [
            {
              question_id: "sq_0000aa01",
              type: "yes_no",
              prompt: "Can you work in Germany?",
              options: null,
              preferred: "yes",
              answer: "no",
              match: false,
            },
          ],
        }),
      ]),
    );
    render(<ApplicantsPage />);
    const heading = await screen.findByRole("heading", { name: "Jane Applicant" });
    const panel = heading.closest(".card") as HTMLElement;
    await within(panel).findByRole("region", { name: "Notes" });
    await within(panel).findByRole("region", { name: "Scorecards" });
    await within(panel).findByRole("region", { name: "Interview" });

    const order = [
      within(panel).getByLabelText(/Per-question outcomes/),
      within(panel).getByRole("region", { name: "Integrity" }),
      within(panel).getByRole("region", { name: "Answers" }),
      within(panel).getByRole("region", { name: "Screening answers" }),
      within(panel).getByRole("region", { name: "From the application" }),
      within(panel).getByRole("region", { name: "Scorecards" }),
      within(panel).getByRole("region", { name: "Notes" }),
      within(panel).getByRole("region", { name: "Interview" }),
      within(panel).getByText(/Decision date shown to the candidate/),
      within(panel).getByRole("region", { name: "Timeline" }),
    ];
    for (let i = 1; i < order.length; i += 1) {
      expect(
        order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    // the panel is the only card: its sections are flat
    expect(panel.querySelectorAll(".card")).toHaveLength(0);
  });

  it("the integrity review link carries the list filters, not the open applicant", async () => {
    search = new URLSearchParams("stage=screening&flagged=true&selected=app-1&answer=2");
    mockedApps.list.mockResolvedValue(pageOf([makeApp({})]));
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    const card = screen.getByRole("region", { name: "Integrity" });
    expect(within(card).getByRole("link", { name: /Review/ })).toHaveAttribute(
      "href",
      "/admin/applicants/app-1/integrity?stage=screening&flagged=true",
    );
  });

  it("the header summary names score, flags and mismatches and jumps to each section", async () => {
    mockedApps.list.mockResolvedValue(
      pageOf([
        makeApp({
          screening_answers: [
            {
              question_id: "sq_0000aa01",
              type: "yes_no",
              prompt: "Can you work in Germany?",
              options: null,
              preferred: "yes",
              answer: "no",
              match: false,
            },
          ],
        }),
      ]),
    );
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    const summary = screen.getByRole("navigation", { name: "Applicant summary" });
    const links = within(summary).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual([
      "Quiz 75%",
      "1 flag",
      "1 screening mismatch",
    ]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "#panel-score",
      "#panel-integrity",
      "#panel-screening",
    ]);
    for (const link of links) {
      expect(document.getElementById(link.getAttribute("href")!.slice(1))).not.toBeNull();
    }
    const scrolled = vi.fn();
    document.getElementById("panel-integrity")!.scrollIntoView = scrolled;
    fireEvent.click(links[1]);
    expect(scrolled).toHaveBeenCalled();
  });

  it("folds each answer's explanation away until it is asked for", async () => {
    mockedApps.quizAnswers.mockResolvedValue([
      { ...ANSWERS[0], explanation_md: "border-box counts padding in the width." },
    ]);
    render(<ApplicantsPage />);
    const explanation = await screen.findByText("border-box counts padding in the width.");
    const fold = explanation.closest("details")!;
    expect(fold).not.toHaveAttribute("open");
    expect(within(fold).getByText("Explanation")).toBeInTheDocument();
  });

  it("renders answer markdown like the quiz: inline code, no literal backticks", async () => {
    mockedApps.quizAnswers.mockResolvedValue([
      {
        ...ANSWERS[1],
        prompt_md: "What is `g = (n for n in range(3))`?",
        options: { a: "A `generator`", b: "A `list`", c: "A tuple", d: "An error" },
        explanation_md: "Parentheses make a `generator expression`.\n\nIt is **lazy**.",
      },
    ]);
    render(<ApplicantsPage />);
    const stem = await screen.findByText("g = (n for n in range(3))");
    expect(stem.tagName).toBe("CODE");
    const row = stem.closest("li")!;
    expect(row.textContent).not.toContain("`");
    const code = Array.from(row.querySelectorAll("code")).map((el) => el.textContent);
    // stem, the candidate's answer, the correct answer, the explanation
    expect(code).toEqual([
      "g = (n for n in range(3))",
      "list",
      "generator",
      "generator expression",
    ]);
    for (const el of row.querySelectorAll("code")) expect(el).toHaveClass("font-mono");
    expect(within(row).getByText("lazy").tagName).toBe("STRONG");
    // two explanation paragraphs stay two paragraphs
    expect(row.querySelectorAll("details p")).toHaveLength(2);
  });

  it("answer markdown drops raw HTML instead of rendering it", async () => {
    mockedApps.quizAnswers.mockResolvedValue([
      { ...ANSWERS[0], prompt_md: 'Pick one <img src="x" onerror="alert(1)">' },
    ]);
    render(<ApplicantsPage />);
    const stem = await screen.findByText(/Pick one/);
    expect(stem.closest("li")!.querySelector("img")).toBeNull();
  });

  it("the summary leaves out what does not exist: no quiz, no screening questions", async () => {
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ quiz_attempt: null })]));
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    expect(screen.queryByRole("navigation", { name: "Applicant summary" })).toBeNull();
  });

  it("shows No CV instead of a download link for an application without a CV", async () => {
    mockedApps.list.mockResolvedValue(
      pageOf([makeApp({ id: "app-1", cv_filename: null, cv_size: null })]),
    );
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });

    expect(screen.getByText("No CV")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /jane\.pdf/ })).not.toBeInTheDocument();
    expect(mockedApps.cvUrl).not.toHaveBeenCalled();
  });

  it("blocks the download of a CV the virus scanner flagged", async () => {
    mockedApps.list.mockResolvedValue(
      pageOf([
        makeApp({
          id: "app-1",
          cv_scan_status: "infected",
          cv_scan_signature: "Eicar-Test-Signature",
        }),
      ]),
    );
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });

    const button = screen.getByRole("button", { name: /jane\.pdf/ });
    expect(button).toBeDisabled();
    expect(screen.getByText(/virus scanner flagged this CV/)).toBeInTheDocument();
    await userEvent.click(button);
    expect(mockedApps.cvUrl).not.toHaveBeenCalled();
  });

  it("mounts the scorecards card for the selected applicant and opens the form on ?scorecard=1", async () => {
    search = new URLSearchParams("selected=app-2&scorecard=1");
    mockedScorecards.list.mockResolvedValue([
      {
        id: "sc-1",
        application_id: "app-2",
        reviewer_user_id: "u-1",
        reviewer_label: "recruiter",
        requested_by_label: null,
        interview_id: null,
        requested_at: OLDER,
        due_from: OLDER,
        submitted_at: null,
        dismissed_at: null,
        declined_at: null,
        state: "open",
        waiting_days: 1,
        criteria: [{ id: "c1", label: "Communication", hint: "" }],
        ratings: {},
        recommendation: null,
        comment: null,
        edited: false,
        can_edit: false,
      },
    ]);
    render(<ApplicantsPage />);
    expect(await screen.findByRole("radiogroup", { name: "Communication" })).toBeInTheDocument();
    expect(mockedScorecards.list).toHaveBeenCalledWith("app-2");
  });

  it("asks for the timeline of the selected applicant", async () => {
    mockedApps.timeline.mockResolvedValue([
      {
        id: "t1",
        kind: "stage.changed",
        at: RECENT,
        actor_label: "Erika",
        actor_email: "erika@acme.example",
        payload: { from: "new", to: "screening" },
      },
    ]);
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await waitFor(() => expect(mockedApps.timeline).toHaveBeenCalledWith("app-1"));
    const timeline = await screen.findByRole("region", { name: "Timeline" });
    expect(within(timeline).getByText("Erika moved to Screening")).toBeInTheDocument();
  });

  it("refetches the timeline after a stage change from the panel", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await waitFor(() => expect(mockedApps.timeline).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole("button", { name: "Move to Screening" }));
    await waitFor(() => expect(mockedApps.timeline).toHaveBeenCalledTimes(2));
  });

  it("brings Send rejection email back after the scheduled one is cancelled from the timeline", async () => {
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ stage: "rejected" })]));
    mockedApps.timeline.mockResolvedValue([
      {
        id: "email-mail-1",
        kind: "email",
        at: RECENT,
        actor_label: null,
        actor_email: null,
        payload: { template: "rejection", status: "scheduled", attempts: 0, last_error: null, send_after: "2026-11-05T09:00:00", cancelled_at: null },
      },
    ]);
    mockedApps.emails.mockResolvedValue([makeDelivery({ status: "scheduled" })]);
    mockedApps.cancelEmail.mockResolvedValue({} as never);
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    const cancel = await screen.findByRole("button", { name: "Cancel the scheduled rejection email" });
    await waitFor(() => expect(mockedApps.emails).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Send rejection email" })).toBeNull();

    mockedApps.emails.mockResolvedValue([makeDelivery({ status: "cancelled" })]);
    await userEvent.click(cancel);
    await waitFor(() => expect(mockedApps.cancelEmail).toHaveBeenCalledWith("app-1", "mail-1"));
    expect(await screen.findByRole("button", { name: "Send rejection email" })).toBeInTheDocument();
  });

  it("asks for the access trail of the selected applicant", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await waitFor(() => expect(mockedApps.accessLog).toHaveBeenCalledWith("app-1"));
  });

  it("notes a granted extra-time accommodation on the integrity card", async () => {
    const base = makeApp({});
    mockedApps.list.mockResolvedValue(
      pageOf([
        {
          ...base,
          quiz_attempt: {
            ...base.quiz_attempt!,
            time_multiplier: 2,
            integrity: {
              ...base.quiz_attempt!.integrity,
              accommodation: { time_multiplier: 2, by_user_id: "u1", at: RECENT },
            },
          },
        },
      ]),
    );
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    expect(
      await screen.findByText("Extra time granted: 2x the usual limit per question."),
    ).toBeInTheDocument();
  });

  it("keyboard navigation through the stage menu moves nobody until an item is picked", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    const trigger = screen.getByRole("button", { name: "Stage: New" });
    trigger.focus();
    // open with the keyboard and arrow through every option
    await userEvent.keyboard("{ArrowDown}");
    const menu = await screen.findByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["Move to Screening", "Move to Interview", "Move to Offer", "Move to Hired", "Reject…"]);
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowUp}{End}{Home}");
    expect(mockedApps.setStage).not.toHaveBeenCalled();
    // Escape backs out without a move
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(mockedApps.setStage).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // only an explicit pick commits
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("menu");
    await userEvent.keyboard("{Home}{Enter}");
    await waitFor(() =>
      expect(mockedApps.setStage).toHaveBeenCalledWith("app-1", "screening", false),
    );
    expect(mockedApps.setStage).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["new", "Move to Screening"],
    ["screening", "Move to Interview"],
    ["interview", "Move to Offer"],
    ["offer", "Move to Hired"],
  ] as const)("the primary action on a %s applicant reads %s", async (stage, label) => {
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ stage })]));
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Advance" })).not.toBeInTheDocument();
  });

  it.each(["offer", "hired"] as const)(
    "a %s applicant has no Reject in the header, it stays in the stage menu",
    async (stage) => {
      mockedApps.list.mockResolvedValue(pageOf([makeApp({ stage })]));
      render(<ApplicantsPage />);
      await screen.findByRole("heading", { name: "Jane Applicant" });
      expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
      if (stage === "hired") {
        expect(screen.queryByRole("button", { name: /^Move to/ })).not.toBeInTheDocument();
      }
      await userEvent.click(screen.getByRole("button", { name: /^Stage: / }));
      await userEvent.click(await screen.findByRole("menuitem", { name: "Reject…" }));
      // the reject dialog still asks before anything happens
      expect(await screen.findByRole("dialog")).toBeInTheDocument();
      expect(mockedApps.setStage).not.toHaveBeenCalled();
    },
  );

  it("Advance advances to the next stage", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });

    await userEvent.click(screen.getByRole("button", { name: "Move to Screening" }));
    await waitFor(() =>
      expect(mockedApps.setStage).toHaveBeenCalledWith("app-1", "screening", false),
    );
  });

  it("confirms a stage move with a toast whose Undo moves the row back quietly", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: "Move to Screening" }));
    const status = await screen.findByRole("status");
    await waitFor(() => expect(status).toHaveTextContent("Moved Jane Applicant to Screening."));
    expect(status).not.toHaveTextContent("Email sent");
    await userEvent.click(within(status).getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(mockedApps.setStage).toHaveBeenLastCalledWith("app-1", "new", false),
    );
    await waitFor(() => expect(status).toHaveTextContent("Moved Jane Applicant back to New."));
  });

  it("the toast stays quiet about email on a move that sends none", async () => {
    // only interview and rejection carry a mail: a move to screening must
    // not claim one went out (QA pass 2026-10-31)
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: "Move to Screening" }));
    const status = await screen.findByRole("status");
    await waitFor(() => expect(status).toHaveTextContent("Moved Jane Applicant to Screening."));
    expect(status).not.toHaveTextContent("Email sent");
  });

  it("shows how long the applicant has sat in the current stage", async () => {
    const moved = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString();
    mockedApps.list.mockResolvedValue(
      pageOf([{ ...makeApp({}), stage: "screening", stage_changed_at: moved }]),
    );
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    expect(screen.getByText(/in Screening for 4d/)).toBeInTheDocument();
  });

  const PENDING_ATTEMPT: ApplicationOut["quiz_attempt"] = {
    status: "pending",
    score: null,
    per_tag_scores: {},
    completed_at: null,
    question_ids: ["q1", "q2"],
    time_multiplier: 1,
    integrity: { blur_count: 0, flags: [] },
  };

  it("Send reminder opens the reminder preview and sends with the chosen template", async () => {
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ quiz_attempt: PENDING_ATTEMPT })]));
    const kinds = templateKinds();
    kinds.kinds[1] = {
      ...kinds.kinds[1],
      templates: [
        {
          id: "t-r",
          kind: "quiz_reminder",
          name: "Friendly nudge",
          subject: "s",
          body: "b",
          is_default: false,
          created_at: "",
          updated_at: "",
        },
      ],
    };
    mockedTemplates.list.mockResolvedValue(kinds);
    mockedApps.emailPreview.mockResolvedValue({
      kind: "quiz_reminder",
      subject: "Reminder: your assessment for Backend Engineer",
      text: "Hi Jane Applicant, your assessment is waiting",
      html: "",
      body: "Hi Jane Applicant, your assessment is waiting",
    });
    mockedApps.remind.mockResolvedValue({ sent: true });
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });

    await userEvent.click(screen.getByRole("button", { name: /send reminder/i }));
    const dialog = await screen.findByRole("dialog", { name: "Send reminder to Jane Applicant" });
    await within(dialog).findByText("Reminder: your assessment for Backend Engineer");
    expect(mockedApps.emailPreview).toHaveBeenCalledWith("app-1", "quiz_reminder", "builtin");
    // nothing goes out before the confirm
    expect(mockedApps.remind).not.toHaveBeenCalled();
    await userEvent.selectOptions(
      within(dialog).getByRole("combobox", { name: "Template" }),
      "Friendly nudge",
    );
    await waitFor(() =>
      expect(mockedApps.emailPreview).toHaveBeenCalledWith("app-1", "quiz_reminder", "t-r"),
    );
    const send = within(dialog).getByRole("button", { name: "Send reminder" });
    await waitFor(() => expect(send).toBeEnabled());
    await userEvent.click(send);
    await waitFor(() =>
      expect(mockedApps.remind).toHaveBeenCalledWith("app-1", {
        templateId: "t-r",
        subject: undefined,
        body: undefined,
      }),
    );
    expect(await screen.findByText(/reminder sent/i)).toBeInTheDocument();
  });

  it("Cancel in the reminder dialog sends nothing", async () => {
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ quiz_attempt: PENDING_ATTEMPT })]));
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: /send reminder/i }));
    const dialog = await screen.findByRole("dialog", { name: "Send reminder to Jane Applicant" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mockedApps.remind).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /send reminder/i })).toBeInTheDocument();
  });

  it.each(["rejected", "withdrawn"] as const)(
    "Send reminder is absent on a %s applicant with a pending assessment",
    async (stage) => {
      mockedApps.list.mockResolvedValue(
        pageOf([makeApp({ stage, quiz_attempt: PENDING_ATTEMPT })]),
      );
      mockedApps.emails.mockResolvedValue([]);
      render(<ApplicantsPage />);
      await screen.findByRole("heading", { name: "Jane Applicant" });
      expect(screen.queryByRole("button", { name: /send reminder/i })).not.toBeInTheDocument();
    },
  );

  it("Send reminder is absent for completed attempts", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    expect(screen.queryByRole("button", { name: /send reminder/i })).not.toBeInTheDocument();
  });

  it("the header has no Email the candidate checkbox: the dialog decides", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    expect(screen.queryByRole("checkbox", { name: /email the candidate/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: /email the candidate/i })).not.toBeInTheDocument();
    expect(screen.queryByText("interview · rejection")).not.toBeInTheDocument();
  });

  it("Reject opens the dialog with the email switch on and Tomorrow morning preselected", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    const dialog = await screen.findByRole("dialog", { name: "Reject Jane Applicant" });
    expect(within(dialog).getByRole("switch", { name: "Email the candidate" })).toBeChecked();
    expect(within(dialog).getByRole("radio", { name: /^Tomorrow morning/ })).toBeChecked();
    await within(dialog).findByText("Your application to ACME Ganek");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Reject and email tomorrow morning" }),
    );
    await waitFor(() =>
      expect(mockedApps.setStage).toHaveBeenCalledWith(
        "app-1",
        "rejected",
        true,
        expect.objectContaining({ sendAfter: expect.stringMatching(/T09:00:00/) }),
      ),
    );
  });

  it("Move to Interview opens the dialog; with the switch on it emails, off it moves quietly", async () => {
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ stage: "screening" })]));
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: "Move to Interview" }));
    let dialog = await screen.findByRole("dialog", { name: "Move Jane Applicant to Interview" });
    expect(mockedApps.setStage).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("switch", { name: "Email the candidate" }));
    expect(within(dialog).getByText("No email will be sent.")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Move to Interview" }));
    await waitFor(() =>
      expect(mockedApps.setStage).toHaveBeenCalledWith("app-1", "interview", false, {
        rejectionReason: null,
        rejectionNote: null,
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Moved Jane Applicant to Interview."),
    );
    expect(screen.getByRole("status")).not.toHaveTextContent("Email sent");

    mockedApps.setStage.mockClear();
    await userEvent.click(screen.getByRole("button", { name: "Move to Interview" }));
    dialog = await screen.findByRole("dialog", { name: "Move Jane Applicant to Interview" });
    // every opening starts with the email on
    expect(within(dialog).getByRole("switch", { name: "Email the candidate" })).toBeChecked();
    await within(dialog).findByText("Your application to ACME Ganek");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Move to Interview and send email" }),
    );
    await waitFor(() =>
      expect(mockedApps.setStage).toHaveBeenCalledWith(
        "app-1",
        "interview",
        true,
        expect.anything(),
      ),
    );
  });

  it("Reject previews the rejection before sending", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });

    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(await screen.findByText("Your application to ACME Ganek")).toBeInTheDocument();
    expect(mockedApps.setStage).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("radio", { name: "Send now" }));
    await userEvent.click(screen.getByRole("button", { name: "Reject and send email" }));
    await waitFor(() =>
      expect(mockedApps.setStage).toHaveBeenCalledWith("app-1", "rejected", true, {
        rejectionReason: null,
        rejectionNote: null,
        templateId: "t-a",
        sendAfter: null,
      }),
    );
    // a rejection with the email on does send one, and the toast says so
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Moved Jane Applicant to Rejected. Email sent.",
      ),
    );
  });

  it("Cancel in the preview keeps the stage", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    await screen.findByText("Your application to ACME Ganek");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByText("Your application to ACME Ganek")).not.toBeInTheDocument(),
    );
    expect(mockedApps.setStage).not.toHaveBeenCalled();
  });

  it("Advance to a stage without an email moves immediately, without a dialog", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: "Move to Screening" }));
    await waitFor(() =>
      expect(mockedApps.setStage).toHaveBeenCalledWith("app-1", "screening", false),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Your application to ACME Ganek")).not.toBeInTheDocument();
    expect(mockedApps.emailPreview).not.toHaveBeenCalled();
  });

  it("Reject always opens the dialog; with the switch off it rejects without an email", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    const dialog = await screen.findByRole("dialog", { name: "Reject Jane Applicant" });
    await userEvent.click(within(dialog).getByRole("switch", { name: "Email the candidate" }));
    expect(within(dialog).getByText("No email will be sent.")).toBeInTheDocument();
    expect(mockedApps.setStage).not.toHaveBeenCalled();
    await userEvent.selectOptions(
      within(dialog).getByRole("combobox", { name: "Reason (internal, optional)" }),
      "Another candidate preferred",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Reject" }));
    await waitFor(() =>
      expect(mockedApps.setStage).toHaveBeenCalledWith("app-1", "rejected", false, {
        rejectionReason: "another_candidate",
        rejectionNote: null,
      }),
    );
  });

  it("Cancel in the reject dialog sends nothing", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    const dialog = await screen.findByRole("dialog", { name: "Reject Jane Applicant" });
    await userEvent.type(within(dialog).getByLabelText("Internal note"), "Not a fit");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Reject Jane Applicant" })).not.toBeInTheDocument(),
    );
    expect(mockedApps.setStage).not.toHaveBeenCalled();
  });

  it("an edited rejection email reaches setStage as subject and body", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    const dialog = await screen.findByRole("dialog", { name: "Reject Jane Applicant" });
    await within(dialog).findByText("Your application to ACME Ganek");
    await userEvent.click(within(dialog).getByRole("button", { name: "Edit this email" }));
    const subject = within(dialog).getByRole("textbox", { name: "Subject" });
    await userEvent.clear(subject);
    await userEvent.type(subject, "About your application");
    await userEvent.click(within(dialog).getByRole("radio", { name: "Send now" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Reject and send email" }));
    await waitFor(() =>
      expect(mockedApps.setStage).toHaveBeenCalledWith(
        "app-1",
        "rejected",
        true,
        expect.objectContaining({ subject: "About your application", body: "Thank you, Jane Applicant" }),
      ),
    );
  });

  it("Send a message opens the dialog, sends, toasts and refetches the timeline", async () => {
    mockedApps.sendMessage.mockResolvedValue({ queued: true });
    mockedApps.messagePreview.mockResolvedValue({
      kind: "message",
      subject: "Quick question",
      body: "Hi Jane",
      text: "Hi Jane\n\n- ACME Ganek\n",
      html: "",
    });
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    const timelineCalls = mockedApps.timeline.mock.calls.length;
    await userEvent.click(screen.getByRole("button", { name: "Send a message" }));
    const dialog = await screen.findByRole("dialog", { name: "Message to Jane Applicant" });
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Subject" }), "Quick question");
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Body" }), "Hi Jane");
    await userEvent.click(within(dialog).getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(mockedApps.sendMessage).toHaveBeenCalledWith("app-1", {
        subject: "Quick question",
        body: "Hi Jane",
      }),
    );
    expect(await screen.findByText("Message sent.")).toBeInTheDocument();
    await waitFor(() => expect(mockedApps.timeline.mock.calls.length).toBeGreaterThan(timelineCalls));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Message to Jane Applicant" })).not.toBeInTheDocument(),
    );
  });

  it("Reject with the email on sends the reason with the email", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    const dialog = await screen.findByRole("dialog", { name: "Reject Jane Applicant" });
    await within(dialog).findByText("Your application to ACME Ganek");
    await userEvent.selectOptions(
      within(dialog).getByRole("combobox", { name: "Reason (internal, optional)" }),
      "Skills below the bar",
    );
    await userEvent.click(within(dialog).getByRole("radio", { name: "Send now" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Reject and send email" }));
    await waitFor(() =>
      expect(mockedApps.setStage).toHaveBeenCalledWith("app-1", "rejected", true, {
        rejectionReason: "skills_gap",
        rejectionNote: null,
        templateId: "t-a",
        sendAfter: null,
      }),
    );
  });

  it("a rejected row without a rejection mail offers Send rejection email", async () => {
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ stage: "rejected" })]));
    mockedApps.emails.mockResolvedValueOnce([]);
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    const button = await screen.findByRole("button", { name: "Send rejection email" });
    expect(mockedApps.emails).toHaveBeenCalledWith("app-1");

    mockedApps.emails.mockResolvedValue([makeDelivery({ status: "scheduled" })]);
    await userEvent.click(button);
    const dialog = await screen.findByRole("dialog", { name: "Send rejection email to Jane Applicant" });
    await within(dialog).findByText("Your application to ACME Ganek");
    await userEvent.click(within(dialog).getByRole("button", { name: "Send email" }));
    await waitFor(() =>
      expect(mockedApps.setStage).toHaveBeenCalledWith(
        "app-1",
        "rejected",
        true,
        expect.objectContaining({ sendAfter: null }),
      ),
    );
    // the trail reloads and the button goes away
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Send rejection email" })).not.toBeInTheDocument(),
    );
  });

  it.each(["scheduled", "queued", "sent"])(
    "no Send rejection email while a rejection mail is %s",
    async (status) => {
      mockedApps.list.mockResolvedValue(pageOf([makeApp({ stage: "rejected" })]));
      mockedApps.emails.mockResolvedValue([makeDelivery({ status })]);
      render(<ApplicantsPage />);
      await screen.findByRole("heading", { name: "Jane Applicant" });
      await waitFor(() => expect(mockedApps.emails).toHaveBeenCalled());
      await settled(mockedApps.emails);
      expect(screen.queryByRole("button", { name: "Send rejection email" })).not.toBeInTheDocument();
    },
  );

  it("a cancelled rejection mail brings the button back; other mail kinds do not hide it", async () => {
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ stage: "rejected" })]));
    mockedApps.emails.mockResolvedValue([
      makeDelivery({ id: "m2", status: "cancelled", cancelled_at: RECENT }),
      makeDelivery({ id: "m3", kind: "quiz_invite", status: "sent" }),
    ]);
    render(<ApplicantsPage />);
    expect(await screen.findByRole("button", { name: "Send rejection email" })).toBeInTheDocument();
  });

  it("no Send rejection email when the trail fails to load or the row is not rejected", async () => {
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ stage: "rejected" })]));
    mockedApps.emails.mockRejectedValue(new Error("boom"));
    const { unmount } = render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await waitFor(() => expect(mockedApps.emails).toHaveBeenCalled());
    await settled(mockedApps.emails);
    expect(screen.queryByRole("button", { name: "Send rejection email" })).not.toBeInTheDocument();
    unmount();

    mockedApps.emails.mockClear();
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ stage: "screening" })]));
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    expect(screen.queryByRole("button", { name: "Send rejection email" })).not.toBeInTheDocument();
    expect(mockedApps.emails).not.toHaveBeenCalled();
  });

  it("a 409 from mail-again shows the server detail", async () => {
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ stage: "rejected" })]));
    mockedApps.setStage.mockRejectedValue(new ApiError(409, "A rejection email is already scheduled."));
    render(<ApplicantsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Send rejection email" }));
    const dialog = await screen.findByRole("dialog", { name: "Send rejection email to Jane Applicant" });
    await within(dialog).findByText("Your application to ACME Ganek");
    await userEvent.click(within(dialog).getByRole("button", { name: "Send email" }));
    expect(await screen.findByText("A rejection email is already scheduled.")).toBeInTheDocument();
  });

  it("the toast names the scheduled time after a delayed reject, and undo says it was cancelled", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    const dialog = await screen.findByRole("dialog", { name: "Reject Jane Applicant" });
    await within(dialog).findByText("Your application to ACME Ganek");
    await userEvent.click(within(dialog).getByRole("radio", { name: /Tomorrow morning/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Reject and email tomorrow morning" }));
    const status = await screen.findByRole("status");
    await waitFor(() =>
      expect(status).toHaveTextContent(
        /Moved Jane Applicant to Rejected\. Email scheduled for [A-Z][a-z]{2} (\d{1,2} [A-Z][a-z]{2} )?09:00\./,
      ),
    );
    expect(status).not.toHaveTextContent("Email sent");
    await userEvent.click(within(status).getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(status).toHaveTextContent("Moved Jane Applicant back to New. Scheduled email cancelled."),
    );
  });

  it("a mail-only success toasts the schedule without an Undo", async () => {
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ stage: "rejected" })]));
    mockedApps.emails.mockResolvedValue([]);
    render(<ApplicantsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Send rejection email" }));
    const dialog = await screen.findByRole("dialog", { name: "Send rejection email to Jane Applicant" });
    await within(dialog).findByText("Your application to ACME Ganek");
    await userEvent.click(within(dialog).getByRole("radio", { name: /Tomorrow morning/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: /^Send email/ }));
    const status = await screen.findByRole("status");
    await waitFor(() =>
      expect(status).toHaveTextContent(/Rejection email scheduled for [A-Z][a-z]{2} (\d{1,2} [A-Z][a-z]{2} )?09:00\./),
    );
    expect(within(status).queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("a mail-only send-now success toasts that it was sent, without an Undo", async () => {
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ stage: "rejected" })]));
    mockedApps.emails.mockResolvedValue([]);
    render(<ApplicantsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Send rejection email" }));
    const dialog = await screen.findByRole("dialog", { name: "Send rejection email to Jane Applicant" });
    await within(dialog).findByText("Your application to ACME Ganek");
    await userEvent.click(within(dialog).getByRole("button", { name: "Send email" }));
    const status = await screen.findByRole("status");
    await waitFor(() => expect(status).toHaveTextContent("Rejection email sent."));
    expect(within(status).queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("undo back to Rejected says the cancelled email stays cancelled", async () => {
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ stage: "rejected" })]));
    mockedApps.emails.mockResolvedValue([makeDelivery({ status: "cancelled", cancelled_at: RECENT })]);
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: "Stage: Rejected" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Move to Screening" }));
    const status = await screen.findByRole("status");
    await userEvent.click(await within(status).findByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(status).toHaveTextContent(
        "Moved Jane Applicant back to Rejected. The scheduled rejection email stays cancelled - send it again from the panel if needed.",
      ),
    );
  });

  it("undo back to Rejected keeps the plain text when the trail fails to load", async () => {
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ stage: "rejected" })]));
    mockedApps.emails.mockRejectedValue(new Error("boom"));
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: "Stage: Rejected" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Move to Screening" }));
    const status = await screen.findByRole("status");
    await userEvent.click(await within(status).findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(status).toHaveTextContent("Moved Jane Applicant back to Rejected."));
    expect(status).not.toHaveTextContent("stays cancelled");
  });

  it("a bulk reject refetches the open panel's timeline", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await waitFor(() => expect(mockedApps.timeline).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    await userEvent.click(screen.getByRole("checkbox", { name: /select kenji sato/i }));
    await userEvent.click(screen.getByRole("button", { name: "Reject…" }));
    await userEvent.click(await screen.findByRole("button", { name: "Yes, reject" }));
    await waitFor(() => expect(mockedApps.bulkReject).toHaveBeenCalled());
    await waitFor(() => expect(mockedApps.timeline.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it("withdrawn applications get a chip, a count and a filter", async () => {
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ stage: "withdrawn" })]));
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    expect(screen.getByRole("button", { name: /^Withdrawn · 1/ })).toBeInTheDocument();
    // a withdrawn application offers no move/Reject actions in the header
    expect(screen.queryByRole("button", { name: /^Move to/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
    // and the recruiter stage menu never offers withdrawn (candidate-only)
    await userEvent.click(screen.getByRole("button", { name: "Stage: Withdrawn" }));
    await screen.findByRole("menu");
    expect(screen.queryByRole("menuitem", { name: /withdrawn/i })).not.toBeInTheDocument();
  });

  it("stage-pill filter narrows the list and shows the empty state", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });

    mockedApps.list.mockResolvedValueOnce(pageOf([]));
    await userEvent.click(screen.getByRole("button", { name: /^Rejected · 0/ }));
    await waitFor(() =>
      expect(mockedApps.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ stage: "rejected" }),
      ),
    );
    expect(await screen.findByText("No applications match.")).toBeInTheDocument();
  });

  it("shows where the selected applicant came from", async () => {
    mockedApps.list.mockResolvedValue(
      pageOf([makeApp({ id: "app-1", stage: "new", source: "linkedin" })]),
    );
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    expect(screen.getByText(/applied .* · via linkedin$/)).toBeInTheDocument();
  });

  it("says nothing about the source when none was recorded", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    expect(screen.queryByText(/· via /)).not.toBeInTheDocument();
  });

  it("opens the CV in a new tab from the detail panel", async () => {
    const spy = vi.spyOn(window, "open").mockImplementation(() => null);
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });

    await userEvent.click(screen.getByRole("button", { name: /jane\.pdf/ }));
    expect(mockedApps.cvUrl).toHaveBeenCalledWith("app-1");
    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith("http://minio.test/cv", "_blank", "noopener"),
    );
    spy.mockRestore();
  });

  it("shows the action bar when rows are checked", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });

    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    expect(await screen.findByText("1 selected")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("checkbox", { name: /select kenji sato/i }));
    expect(await screen.findByText("2 selected")).toBeInTheDocument();
  });

  it("checking a row does not open its detail panel", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });

    await userEvent.click(screen.getByRole("checkbox", { name: /select kenji sato/i }));
    expect(screen.getByRole("heading", { name: "Jane Applicant" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Kenji Sato" })).not.toBeInTheDocument();
  });

  it("two-step confirms and calls bulkReject with the ids and email toggle", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });

    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    await userEvent.click(screen.getByRole("checkbox", { name: /select kenji sato/i }));

    await userEvent.click(screen.getByRole("checkbox", { name: /also email candidates/i }));
    await userEvent.click(screen.getByRole("button", { name: "Reject…" }));
    expect(await screen.findByText("Reject 2 applicants?")).toBeInTheDocument();

    mockedApps.list.mockResolvedValueOnce(pageOf([]));
    await userEvent.click(screen.getByRole("button", { name: "Yes, reject" }));

    await waitFor(() =>
      expect(mockedApps.bulkReject).toHaveBeenCalledWith(["app-1", "app-2"], true, {
        rejectionReason: null,
        rejectionNote: null,
        templateId: "t-a",
        sendAfter: expect.stringMatching(/T09:00:00/),
      }),
    );
    await waitFor(() => expect(mockedApps.list).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/^Rejected 2\. Emails scheduled for /)).toBeInTheDocument();
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument();
  });

  it("bulk reject passes the reason and note", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    await userEvent.click(screen.getByRole("checkbox", { name: /select kenji sato/i }));
    await userEvent.click(screen.getByRole("button", { name: "Reject…" }));
    expect(await screen.findByText("Reject 2 applicants?")).toBeInTheDocument();
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Reason (internal, optional)" }),
      "No response from the candidate",
    );
    await userEvent.type(screen.getByLabelText("Internal note"), " Two reminders, no reply ");
    mockedApps.list.mockResolvedValueOnce(pageOf([]));
    await userEvent.click(screen.getByRole("button", { name: "Yes, reject" }));
    await waitFor(() =>
      expect(mockedApps.bulkReject).toHaveBeenCalledWith(["app-1", "app-2"], false, {
        rejectionReason: "no_response",
        rejectionNote: "Two reminders, no reply",
      }),
    );
  });

  it("Keep them discards a typed reason and note", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    await userEvent.click(screen.getByRole("button", { name: "Reject…" }));
    await screen.findByText("Reject 1 applicant?");
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Reason (internal, optional)" }),
      "Skills below the bar",
    );
    await userEvent.type(screen.getByLabelText("Internal note"), "About Jane only");
    await userEvent.click(screen.getByRole("button", { name: "Keep them" }));

    await userEvent.click(screen.getByRole("button", { name: "Reject…" }));
    await screen.findByText("Reject 1 applicant?");
    expect(screen.getByRole("combobox", { name: "Reason (internal, optional)" })).toHaveValue("");
    expect(screen.getByLabelText("Internal note")).toHaveValue("");
  });

  it("bulk bar shows the template selects and a labelled preview per mail kind when emailing", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    await userEvent.click(screen.getByRole("checkbox", { name: /select kenji sato/i }));
    expect(screen.queryByRole("combobox", { name: "Rejection template" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: /also email candidates/i }));
    const select = await screen.findByRole("combobox", { name: "Rejection template" });
    expect(select).toHaveValue("t-a");
    expect(Array.from(select.querySelectorAll("option")).map((o) => o.textContent)).toEqual([
      "Ganek default",
      "A",
    ]);
    expect(await screen.findByText("Rejection email:")).toBeInTheDocument();
    expect(screen.getByText("Interview email:")).toBeInTheDocument();
    await waitFor(() =>
      expect(mockedApps.emailPreview).toHaveBeenCalledWith("app-1", "rejection", "t-a"),
    );
    await waitFor(() =>
      expect(mockedApps.emailPreview).toHaveBeenCalledWith("app-1", "stage_advance", "t-u"),
    );
    await userEvent.selectOptions(select, "Ganek default");
    await waitFor(() =>
      expect(mockedApps.emailPreview).toHaveBeenCalledWith("app-1", "rejection", "builtin"),
    );
    await userEvent.click(screen.getByRole("button", { name: "Reject…" }));
    expect(await screen.findByText("Email: Ganek default")).toBeInTheDocument();
    mockedApps.list.mockResolvedValueOnce(pageOf([]));
    await userEvent.click(screen.getByRole("button", { name: "Yes, reject" }));
    await waitFor(() =>
      expect(mockedApps.bulkReject).toHaveBeenCalledWith(["app-1", "app-2"], true, {
        rejectionReason: null,
        rejectionNote: null,
        templateId: "builtin",
        sendAfter: expect.stringMatching(/T09:00:00/),
      }),
    );
  });

  it("bulk bar keeps each email preview to one line until Show, the confirm step shows it in full", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    await userEvent.click(screen.getByRole("checkbox", { name: /also email candidates/i }));
    const showReject = await screen.findByRole("button", { name: "Show rejection email" });
    expect(screen.getByRole("button", { name: "Show interview email" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    // collapsed: subject lines only, no mail body in the sticky bar (#368)
    expect(screen.getAllByText("Your application to ACME Ganek")).toHaveLength(2);
    expect(screen.queryByTestId("bulk-email-text")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Shown for Jane Applicant; each candidate gets their own values."),
    ).not.toBeInTheDocument();

    await userEvent.click(showReject);
    expect(screen.getByRole("button", { name: "Hide rejection email" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getAllByTestId("bulk-email-text")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Hide rejection email" }));
    expect(screen.queryByTestId("bulk-email-text")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Reject…" }));
    await screen.findByText("Reject 1 applicant?");
    const body = await screen.findByTestId("bulk-email-text");
    expect(body).toHaveTextContent("Thank you, Jane Applicant");
    expect(
      screen.getByText("Shown for Jane Applicant; each candidate gets their own values."),
    ).toBeInTheDocument();
  });

  it("bulk reject with email defaults to tomorrow morning and passes send_after", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    await userEvent.click(screen.getByRole("checkbox", { name: /also email candidates/i }));
    await userEvent.click(screen.getByRole("button", { name: "Reject…" }));
    await screen.findByText("Reject 1 applicant?");
    expect(screen.getByRole("radio", { name: /Tomorrow morning/ })).toBeChecked();
    mockedApps.list.mockResolvedValueOnce(pageOf([]));
    await userEvent.click(screen.getByRole("button", { name: "Yes, reject" }));
    await waitFor(() => expect(mockedApps.bulkReject).toHaveBeenCalled());
    const fields = mockedApps.bulkReject.mock.calls[0][2];
    expect(fields?.sendAfter).toMatch(/T09:00:00/);
  });

  it("send now in the bulk bar passes sendAfter null", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    await userEvent.click(screen.getByRole("checkbox", { name: /also email candidates/i }));
    await userEvent.click(screen.getByRole("button", { name: "Reject…" }));
    await screen.findByText("Reject 1 applicant?");
    await userEvent.click(screen.getByRole("radio", { name: /Send now/ }));
    mockedApps.list.mockResolvedValueOnce(pageOf([]));
    await userEvent.click(screen.getByRole("button", { name: "Yes, reject" }));
    await waitFor(() => expect(mockedApps.bulkReject).toHaveBeenCalled());
    expect(mockedApps.bulkReject.mock.calls[0][2]).toHaveProperty("sendAfter", null);
  });

  it("the bulk When choice resets to tomorrow each time the confirm step opens, and is absent without email", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    await userEvent.click(screen.getByRole("button", { name: "Reject…" }));
    await screen.findByText("Reject 1 applicant?");
    expect(screen.queryByRole("radio", { name: /Send now/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Keep them" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /also email candidates/i }));
    await userEvent.click(screen.getByRole("button", { name: "Reject…" }));
    await userEvent.click(await screen.findByRole("radio", { name: /Send now/ }));
    await userEvent.click(screen.getByRole("button", { name: "Keep them" }));
    await userEvent.click(screen.getByRole("button", { name: "Reject…" }));
    expect(await screen.findByRole("radio", { name: /Tomorrow morning/ })).toBeChecked();
  });

  it("bulk move to interview carries the stage_advance template", async () => {
    mockedApps.bulkStage.mockResolvedValue({ updated: 2, skipped: 0 });
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByLabelText("Select Jane Applicant"));
    await userEvent.click(screen.getByLabelText("Select Kenji Sato"));
    await userEvent.click(screen.getByLabelText("Also email candidates"));
    const select = await screen.findByRole("combobox", { name: "Interview template" });
    expect(select).toHaveValue("t-u");
    await userEvent.selectOptions(screen.getByLabelText("Move selected to stage"), "interview");
    expect(screen.getByText("will email 2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Move 2 to Interview" }));
    await waitFor(() =>
      expect(mockedApps.bulkStage).toHaveBeenCalledWith(["app-1", "app-2"], "interview", true, {
        templateId: "t-u",
      }),
    );
  });

  it("Keep them cancels the confirm step without calling bulkReject", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });

    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    await userEvent.click(screen.getByRole("button", { name: "Reject…" }));
    expect(await screen.findByText("Reject 1 applicant?")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Keep them" }));
    expect(screen.queryByText(/Reject 1 applicant\?/)).not.toBeInTheDocument();
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    expect(mockedApps.bulkReject).not.toHaveBeenCalled();
  });

  it("clears selection on job-filter change but keeps it across stage pills", async () => {
    mockedJobs.list.mockResolvedValue([
      { id: "job-1", title: "Backend Engineer" } as never,
      { id: "job-2", title: "Frontend Engineer" } as never,
    ]);
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });

    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    expect(await screen.findByText("1 selected")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /^New · 1/ }));
    expect(screen.getByText("1 selected")).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Filter by job"), "job-2");
    await waitFor(() => expect(screen.queryByText(/selected/)).not.toBeInTheDocument());
  });

  it("shows the selected candidates' names at confirm time even after their rows are filtered out by a different stage pill", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });

    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    await userEvent.click(screen.getByRole("checkbox", { name: /select kenji sato/i }));
    expect(await screen.findByText("2 selected")).toBeInTheDocument();

    mockedApps.list.mockResolvedValueOnce(pageOf([]));
    await userEvent.click(screen.getByRole("button", { name: /^Rejected · 0/ }));
    await waitFor(() => expect(screen.getByText("No applications match.")).toBeInTheDocument());

    // both rows are gone from the list, but the bar (and its selection)
    // survives the refetch, so the confirm step must still say who is
    // affected.
    await userEvent.click(screen.getByRole("button", { name: "Reject…" }));
    expect(await screen.findByText("Reject 2 applicants?")).toBeInTheDocument();
    const named = within(screen.getByRole("list", { name: "Applicants to reject" }));
    expect(named.getByText("Jane Applicant - New (not in this view)")).toBeInTheDocument();
    expect(named.getByText("Kenji Sato - Screening (not in this view)")).toBeInTheDocument();
  });

  it("after a stage-pill change the bar says how many selected rows the view hides, before any action", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    await userEvent.click(screen.getByRole("checkbox", { name: /select kenji sato/i }));
    expect(screen.queryByText(/not in this view/)).not.toBeInTheDocument();

    // the New pill keeps Jane and hides Kenji
    mockedApps.list.mockResolvedValueOnce(pageOf([makeApp({ id: "app-1", stage: "new" })]));
    await userEvent.click(screen.getByRole("button", { name: /^New · 1/ }));
    expect(await screen.findByText("(1 not in this view)")).toBeInTheDocument();
    expect(screen.getByText("2 selected")).toBeInTheDocument();
    expect(mockedApps.bulkStage).not.toHaveBeenCalled();
    expect(mockedApps.bulkReject).not.toHaveBeenCalled();

    // the commit button and the reject list still count and name the hidden row
    await userEvent.selectOptions(screen.getByLabelText("Move selected to stage"), "offer");
    expect(screen.getByRole("button", { name: "Move 2 to Offer" })).toBeInTheDocument();
    expect(screen.getByText("(1 not in this view)")).toBeInTheDocument();
  });

  it("the email opt-in is off again after Clear and a reselect", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    await userEvent.click(screen.getByLabelText("Also email candidates"));
    expect(screen.getByLabelText("Also email candidates")).toBeChecked();

    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    expect(screen.getByLabelText("Also email candidates")).not.toBeChecked();

    // unchecking the last row empties the selection too
    await userEvent.click(screen.getByLabelText("Also email candidates"));
    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    expect(screen.getByLabelText("Also email candidates")).not.toBeChecked();
  });

  it("Reject is disabled when everyone selected is already rejected or withdrawn", async () => {
    mockedApps.list.mockResolvedValue(
      pageOf([
        makeApp({ id: "app-1", stage: "rejected" }),
        makeApp({
          id: "app-2",
          stage: "withdrawn",
          candidate: { id: "cand-2", name: "Kenji Sato", email: "kenji@example.com", links: {} },
        }),
      ]),
    );
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByLabelText("Select all on this page"));
    expect(screen.getByRole("button", { name: "Reject…" })).toBeDisabled();
  });

  it("a bulk reject toast names skipped rows and Undo moves the rest back, cancelling scheduled mail", async () => {
    mockedApps.list.mockResolvedValue(
      pageOf([
        makeApp({ id: "app-1", stage: "new" }),
        makeApp({
          id: "app-2",
          stage: "rejected",
          candidate: { id: "cand-2", name: "Kenji Sato", email: "kenji@example.com", links: {} },
        }),
      ]),
    );
    mockedApps.bulkReject.mockResolvedValue({ rejected: 1, skipped: 1 });
    mockedApps.bulkStage.mockResolvedValue({ updated: 1, skipped: 0 });
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByLabelText("Select all on this page"));
    await userEvent.click(screen.getByLabelText("Also email candidates"));
    await userEvent.click(screen.getByRole("button", { name: "Reject…" }));
    expect(await screen.findByText("Reject 1 applicant?")).toBeInTheDocument();
    expect(screen.getByText("Kenji Sato - Rejected (skipped)")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Yes, reject" }));

    const toast = await screen.findByText(
      /^Rejected 1\. Emails scheduled for .*\. Skipped Kenji Sato \(already rejected\)\.$/,
    );
    await userEvent.click(
      within(toast.parentElement as HTMLElement).getByRole("button", { name: "Undo" }),
    );
    await waitFor(() =>
      expect(mockedApps.bulkStage).toHaveBeenCalledWith(["app-1"], "new", false),
    );
    expect(await screen.findByText("Moved 1 back. Scheduled emails cancelled.")).toBeInTheDocument();
  });

  it("Clear empties the selection and hides the bar", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });

    await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
    expect(await screen.findByText("1 selected")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", { name: /select jane applicant/i }),
    ).not.toBeChecked();
  });

  async function openMoreActions() {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: "More actions" }));
    return within(await screen.findByRole("menu"));
  }

  it("⋯ menu exports the DSAR bundle as a JSON download", async () => {
    const downloads: string[] = [];
    Object.defineProperty(URL, "createObjectURL", {
      value: vi.fn(() => "blob:mock"),
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", { value: vi.fn(), configurable: true });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        downloads.push(this.download);
      });

    const menu = await openMoreActions();
    await userEvent.click(menu.getByRole("menuitem", { name: "Export data (JSON)" }));

    await waitFor(() => expect(mockedApps.dsarExport).toHaveBeenCalledWith("app-1"));
    await waitFor(() => expect(downloads).toEqual(["dsar-jane@example.com.json"]));
    clickSpy.mockRestore();
  });

  it("erase is two-step: confirm copy first, then the call and a flash", async () => {
    const menu = await openMoreActions();
    await userEvent.click(menu.getByRole("menuitem", { name: "Erase candidate…" }));

    expect(
      await screen.findByText(/Erase Jane Applicant's data\? This permanently removes/),
    ).toBeInTheDocument();
    expect(mockedApps.eraseCandidate).not.toHaveBeenCalled();

    mockedApps.list.mockResolvedValueOnce(pageOf([]));
    await userEvent.click(screen.getByRole("button", { name: "Yes, erase" }));
    await waitFor(() => expect(mockedApps.eraseCandidate).toHaveBeenCalledWith("app-1"));
    expect(await screen.findByText("Candidate data erased")).toBeInTheDocument();
  });

  it("erase flash reports google event failures", async () => {
    mockedApps.eraseCandidate.mockResolvedValue({
      applications: 1,
      google_event_failures: 1,
    });
    const menu = await openMoreActions();
    await userEvent.click(menu.getByRole("menuitem", { name: "Erase candidate…" }));
    mockedApps.list.mockResolvedValueOnce(pageOf([]));
    await userEvent.click(screen.getByRole("button", { name: "Yes, erase" }));
    expect(
      await screen.findByText(
        "Candidate data erased - 1 calendar event(s) could not be removed",
      ),
    ).toBeInTheDocument();
  });

  it("Keep cancels the erase confirm without calling the endpoint", async () => {
    const menu = await openMoreActions();
    await userEvent.click(menu.getByRole("menuitem", { name: "Erase candidate…" }));
    await userEvent.click(await screen.findByRole("button", { name: "Keep" }));
    expect(mockedApps.eraseCandidate).not.toHaveBeenCalled();
    expect(screen.queryByText(/permanently removes/)).not.toBeInTheDocument();
  });

  it("edit-email dialog saves the corrected address", async () => {
    const menu = await openMoreActions();
    await userEvent.click(menu.getByRole("menuitem", { name: "Edit candidate email…" }));

    const input = await screen.findByLabelText("Candidate email");
    expect(input).toHaveValue("jane@example.com");
    await userEvent.clear(input);
    await userEvent.type(input, "fixed@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Save email" }));

    await waitFor(() =>
      expect(mockedApps.updateCandidateEmail).toHaveBeenCalledWith(
        "app-1",
        "fixed@example.com",
      ),
    );
  });

  it("edit-email dialog surfaces the 409 detail", async () => {
    mockedApps.updateCandidateEmail.mockRejectedValue(
      new ApiError(409, "Another candidate already uses this email"),
    );
    const menu = await openMoreActions();
    await userEvent.click(menu.getByRole("menuitem", { name: "Edit candidate email…" }));
    await userEvent.click(screen.getByRole("button", { name: "Save email" }));
    expect(
      await screen.findByText("Another candidate already uses this email"),
    ).toBeInTheDocument();
  });

  describe("focus returns to the opener", () => {
    async function openPanel() {
      render(<ApplicantsPage />);
      await screen.findByRole("heading", { name: "Jane Applicant" });
    }
    async function closed() {
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }

    it("Reject: Cancel and Escape both hand focus back to the Reject button", async () => {
      await openPanel();
      const opener = screen.getByRole("button", { name: "Reject" });
      await userEvent.click(opener);
      const dialog = await screen.findByRole("dialog", { name: "Reject Jane Applicant" });
      await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await closed();
      await waitFor(() => expect(document.activeElement).toBe(opener));

      await userEvent.click(opener);
      await screen.findByRole("dialog", { name: "Reject Jane Applicant" });
      await userEvent.keyboard("{Escape}");
      await closed();
      await waitFor(() => expect(document.activeElement).toBe(opener));
    });

    it("Reject from the stage menu hands focus back to the menu trigger", async () => {
      await openPanel();
      const trigger = screen.getByRole("button", { name: /^Stage: / });
      await userEvent.click(trigger);
      await userEvent.click(await screen.findByRole("menuitem", { name: "Reject…" }));
      await screen.findByRole("dialog", { name: "Reject Jane Applicant" });
      await userEvent.keyboard("{Escape}");
      await closed();
      await waitFor(() => expect(document.activeElement).toBe(trigger));
    });

    it("a confirmed rejection removes the Reject button: focus goes to the heading", async () => {
      await openPanel();
      await userEvent.click(screen.getByRole("button", { name: "Reject" }));
      const dialog = await screen.findByRole("dialog", { name: "Reject Jane Applicant" });
      await userEvent.click(within(dialog).getByRole("switch", { name: "Email the candidate" }));
      // the reload after the move shows her rejected: no Reject button any more
      mockedApps.list.mockResolvedValue(pageOf([makeApp({ id: "app-1", stage: "rejected" })]));
      await userEvent.click(within(dialog).getByRole("button", { name: "Reject" }));
      await closed();
      await waitFor(() =>
        expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument(),
      );
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole("heading", { name: "Jane Applicant" }),
        ),
      );
    });

    it("Send a message hands focus back to its link button", async () => {
      await openPanel();
      const opener = screen.getByRole("button", { name: "Send a message" });
      await userEvent.click(opener);
      const dialog = await screen.findByRole("dialog", { name: "Message to Jane Applicant" });
      await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await closed();
      await waitFor(() => expect(document.activeElement).toBe(opener));
    });

    it("Edit candidate email has a Cancel that hands focus back to More actions", async () => {
      await openPanel();
      const trigger = screen.getByRole("button", { name: "More actions" });
      await userEvent.click(trigger);
      await userEvent.click(await screen.findByRole("menuitem", { name: "Edit candidate email…" }));
      const dialog = await screen.findByRole("dialog", { name: "Edit candidate email" });
      await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await closed();
      expect(mockedApps.updateCandidateEmail).not.toHaveBeenCalled();
      await waitFor(() => expect(document.activeElement).toBe(trigger));
    });

    it("erase confirm is an alertdialog: focus on Keep, the count, Escape keeps", async () => {
      // the candidate's rows with this company: two of the three hits
      mockedApps.list.mockImplementation(async (filters) =>
        filters?.q === "jane@example.com"
          ? pageOf([
              makeApp({ id: "app-1" }),
              makeApp({ id: "app-9", job_id: "job-2" }),
              makeApp({
                id: "app-8",
                candidate: { id: "cand-8", name: "Jane Other", email: "jane@example.com.pl", links: {} },
              }),
            ])
          : pageOf([makeApp({ id: "app-1" })]),
      );
      await openPanel();
      const trigger = screen.getByRole("button", { name: "More actions" });
      await userEvent.click(trigger);
      await userEvent.click(await screen.findByRole("menuitem", { name: "Erase candidate…" }));

      const confirm = await screen.findByRole("alertdialog", { name: "Erase candidate" });
      const keep = within(confirm).getByRole("button", { name: "Keep" });
      await waitFor(() => expect(document.activeElement).toBe(keep));
      await waitFor(() =>
        expect(confirm).toHaveAccessibleDescription(
          /permanently removes all 2 of their applications with your company/,
        ),
      );
      // the closing menu must not pull focus back off the confirm
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(document.activeElement).toBe(keep);

      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(mockedApps.eraseCandidate).not.toHaveBeenCalled();
      await waitFor(() => expect(document.activeElement).toBe(trigger));
    });

    it("erase confirm names a single application and survives a failed count", async () => {
      await openPanel();
      await userEvent.click(screen.getByRole("button", { name: "More actions" }));
      await userEvent.click(await screen.findByRole("menuitem", { name: "Erase candidate…" }));
      const confirm = await screen.findByRole("alertdialog", { name: "Erase candidate" });
      await waitFor(() =>
        expect(confirm).toHaveAccessibleDescription(/permanently removes their 1 application with/),
      );
      await userEvent.click(within(confirm).getByRole("button", { name: "Keep" }));

      mockedApps.list.mockRejectedValueOnce(new Error("offline"));
      await userEvent.click(screen.getByRole("button", { name: "More actions" }));
      await userEvent.click(await screen.findByRole("menuitem", { name: "Erase candidate…" }));
      const again = await screen.findByRole("alertdialog", { name: "Erase candidate" });
      await settled(mockedApps.list);
      expect(again).toHaveAccessibleDescription(/permanently removes all their applications with/);
    });

    it("bulk reject confirm: focus moves in, Escape is Keep them, focus returns", async () => {
      await openPanel();
      await userEvent.click(screen.getByRole("checkbox", { name: /select jane applicant/i }));
      await userEvent.click(screen.getByRole("button", { name: "Reject…" }));
      await screen.findByText("Reject 1 applicant?");
      const reason = screen.getByLabelText("Reason (internal, optional)");
      expect(document.activeElement).toBe(reason);
      await userEvent.type(screen.getByLabelText("Internal note"), "Not a fit");

      await userEvent.keyboard("{Escape}");
      expect(screen.queryByText("Reject 1 applicant?")).not.toBeInTheDocument();
      expect(mockedApps.bulkReject).not.toHaveBeenCalled();
      const opener = screen.getByRole("button", { name: "Reject…" });
      expect(document.activeElement).toBe(opener);

      // Escape discarded the note, exactly like the Keep them button
      await userEvent.click(opener);
      expect(screen.getByLabelText("Internal note")).toHaveValue("");
      await userEvent.click(screen.getByRole("button", { name: "Keep them" }));
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Reject…" }));
    });
  });

describe("filters, sort and URL state", () => {
  it("sends every URL filter to the API", async () => {
    search = new URLSearchParams(
      "job=job-1&stage=screening&q=erika&score=60&quiz=completed&source=linkedin&flagged=true&days=30&sort=score_desc",
    );
    render(<ApplicantsPage />);
    await waitFor(() =>
      expect(mockedApps.list).toHaveBeenCalledWith({
        job_id: "job-1",
        stage: "screening",
        q: "erika",
        score_min: 60,
        quiz: "completed",
        source: "linkedin",
        flagged: true,
        since_days: 30,
        sort: "score_desc",
        limit: 50,
      }),
    );
    expect(screen.getByRole("button", { name: /^Screening · / })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByLabelText("Sort applicants")).toHaveValue("score_desc");
    expect(screen.getByLabelText("Score")).toHaveValue("60");
    expect(screen.getByLabelText("Search applicants")).toHaveValue("erika");
  });

  it("offers the stage-age sort and writes it to the URL", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.selectOptions(screen.getByLabelText("Sort applicants"), "Longest in stage");
    await waitFor(() => expect(push).toHaveBeenLastCalledWith(
      "/admin/applicants?sort=stage_age_desc",
      { scroll: false },
    ));
    await waitFor(() =>
      expect(mockedApps.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ sort: "stage_age_desc" }),
      ),
    );
  });

  it("changing the sort writes the URL and refetches", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.selectOptions(screen.getByLabelText("Sort applicants"), "name_asc");
    expect(push).toHaveBeenLastCalledWith("/admin/applicants?sort=name_asc", { scroll: false });
    await waitFor(() =>
      expect(mockedApps.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ sort: "name_asc" }),
      ),
    );
  });

  it("a filter from the bar narrows the request and lights the count line", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    expect(screen.getByText("2 applicants")).toBeInTheDocument();
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ id: "app-1", stage: "new" })]));
    await userEvent.selectOptions(screen.getByLabelText("Quiz"), "completed");
    expect(push).toHaveBeenLastCalledWith("/admin/applicants?quiz=completed", {
      scroll: false,
    });
    await waitFor(() =>
      expect(mockedApps.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ quiz: "completed" }),
      ),
    );
    expect(await screen.findByText("1 match")).toBeInTheDocument();
  });

  it("clicking a waiting chip writes ?waiting=team and refetches", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByRole("button", { name: "Waiting on you" }));
    expect(push).toHaveBeenLastCalledWith("/admin/applicants?waiting=team", {
      scroll: false,
    });
    await waitFor(() =>
      expect(mockedApps.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ waiting: "team" }),
      ),
    );
  });

  it("lights the chip from ?waiting= and shows the empty state on zero matches", async () => {
    search = new URLSearchParams("waiting=candidate");
    mockedApps.list.mockResolvedValue(pageOf([]));
    render(<ApplicantsPage />);
    expect(await screen.findByText("No applicants match these filters.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Waiting on candidate" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(mockedApps.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ waiting: "candidate" }),
    );
    const clear = screen.getAllByRole("button", { name: "Clear filters" });
    await userEvent.click(clear[clear.length - 1]);
    expect(push).toHaveBeenLastCalledWith("/admin/applicants", { scroll: false });
  });

  it("offers the sources the server knows in the Source filter", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    const options = Array.from(
      (screen.getByLabelText("Source") as HTMLSelectElement).options,
      (option) => option.value,
    );
    expect(options).toEqual(["", "direct", "linkedin"]);
  });

  it("shows the job on each row in the all-jobs view and not in a single-job view", async () => {
    render(<ApplicantsPage />);
    const jane = await screen.findByRole("button", { name: /Jane Applicant/ });
    await waitFor(() => expect(within(jane).getByText("Backend Engineer")).toBeInTheDocument());
    expect(within(jane).getByText(/applied .* · New/)).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Filter by job"), "job-1");
    const janeAgain = await screen.findByRole("button", { name: /Jane Applicant/ });
    expect(within(janeAgain).queryByText(/Backend Engineer/)).not.toBeInTheDocument();
    expect(push).toHaveBeenLastCalledWith("/admin/applicants?job=job-1", { scroll: false });
  });

  it("shows a clearable empty state when filters match nothing", async () => {
    search = new URLSearchParams("q=nobody&flagged=true");
    mockedApps.list.mockResolvedValue(pageOf([]));
    render(<ApplicantsPage />);
    expect(await screen.findByText("No applicants match these filters.")).toBeInTheDocument();
    const clear = screen.getAllByRole("button", { name: "Clear filters" });
    await userEvent.click(clear[clear.length - 1]);
    expect(push).toHaveBeenLastCalledWith("/admin/applicants", { scroll: false });
    await waitFor(() =>
      expect(mockedApps.list).toHaveBeenLastCalledWith({ limit: 50 }),
    );
  });

  it("keeps the plain empty state when only the stage pill narrows", async () => {
    mockedApps.list.mockResolvedValue(pageOf([]));
    render(<ApplicantsPage />);
    expect(await screen.findByText("No applications match.")).toBeInTheDocument();
  });

  it("opening an applicant writes ?selected= so the back button returns to them", async () => {
    render(<ApplicantsPage />);
    const kenji = await screen.findByRole("button", { name: /Kenji Sato/ });
    await userEvent.click(kenji);
    expect(replace).toHaveBeenLastCalledWith("/admin/applicants?selected=app-2", {
      scroll: false,
    });
    expect(kenji).toHaveAttribute("aria-current", "true");
    // the deep-link pin is a first-load affair; a row click never refetches
    expect(mockedApps.list).toHaveBeenCalledTimes(1);
  });

  it("picking a row moves focus to the heading of a sticky, scrollable panel", async () => {
    render(<ApplicantsPage />);
    const jane = await screen.findByRole("heading", { level: 2, name: "Jane Applicant" });
    // a first load never takes focus away from where the reviewer is
    expect(jane).not.toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: /Kenji Sato/ }));
    const heading = await screen.findByRole("heading", { level: 2, name: "Kenji Sato" });
    expect(heading).toHaveFocus();
    expect(heading).toHaveAttribute("tabindex", "-1");
    const panel = heading.closest("div.card")!;
    expect(panel).toHaveClass("lg:sticky", "lg:overflow-y-auto", "lg:max-h-[calc(100vh-2rem)]");
  });

  it("keeps the open row in view after a sort change", async () => {
    const scrolled: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      render(<ApplicantsPage />);
      await userEvent.click(await screen.findByRole("button", { name: /Kenji Sato/ }));
      // opening a row is not a view change: nothing scrolls
      expect(scrolled).toHaveLength(0);
      const first = await mockedApps.list.mock.results[0].value;
      mockedApps.list.mockResolvedValueOnce({ ...first, items: [...first.items].reverse() });
      await userEvent.selectOptions(screen.getByLabelText("Sort applicants"), "name_asc");
      await waitFor(() => expect(scrolled).toHaveLength(1));
      const row = screen.getByRole("button", { name: /Kenji Sato/ });
      expect(row).toHaveAttribute("aria-current", "true");
      expect(scrolled[0]).toBe(row.closest("li"));
      // the sort control keeps focus: a reload never moves it to the panel
      expect(screen.getByRole("heading", { level: 2, name: "Kenji Sato" })).not.toHaveFocus();
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("a stage pill, a filter and the sort each add a history entry", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByRole("button", { name: /^New · 1/ }));
    expect(push).toHaveBeenLastCalledWith("/admin/applicants?stage=new", { scroll: false });
    await userEvent.selectOptions(screen.getByLabelText("Flags"), "true");
    expect(push).toHaveBeenLastCalledWith("/admin/applicants?stage=new&flagged=true", {
      scroll: false,
    });
    await userEvent.selectOptions(screen.getByLabelText("Sort applicants"), "name_asc");
    expect(push).toHaveBeenCalledTimes(3);
    expect(replace).not.toHaveBeenCalled();
  });

  it("typing in the search rewrites the current entry instead of adding one", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.type(screen.getByLabelText("Search applicants"), "kenji");
    await waitFor(() =>
      expect(replace).toHaveBeenLastCalledWith("/admin/applicants?q=kenji", { scroll: false }),
    );
    expect(push).not.toHaveBeenCalled();
  });

  it("picking the pill that is already on adds no history entry", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByRole("button", { name: /^All · 2/ }));
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows no stage counts until the first response, never a made-up 0", async () => {
    let resolveList: (page: ReturnType<typeof pageOf>) => void = () => {};
    mockedApps.list.mockReturnValue(
      new Promise((resolve) => {
        resolveList = resolve;
      }),
    );
    render(<ApplicantsPage />);
    const all = screen.getByRole("button", { name: "All" });
    expect(all).not.toHaveTextContent("0");
    expect(screen.getByRole("button", { name: "Rejected" })).toBeInTheDocument();
    resolveList(pageOf([makeApp({ id: "app-1", stage: "new" })]));
    expect(await screen.findByRole("button", { name: /^All · 1/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Rejected · 0/ })).toBeInTheDocument();
  });

  it("holds the rows back until the job list settles, so no row is laid out twice", async () => {
    let resolveJobs: (jobs: never[]) => void = () => {};
    mockedJobs.list.mockReturnValue(
      new Promise((resolve) => {
        resolveJobs = resolve;
      }),
    );
    render(<ApplicantsPage />);
    expect(await screen.findByRole("button", { name: /^All · 2/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Jane Applicant/ })).not.toBeInTheDocument();
    resolveJobs([{ id: "job-1", title: "Backend Engineer" } as never]);
    const jane = await screen.findByRole("button", { name: /Jane Applicant/ });
    expect(within(jane).getByText("Backend Engineer")).toBeInTheDocument();
  });

  it("still shows the rows when the job list fails", async () => {
    mockedJobs.list.mockRejectedValue(new Error("down"));
    render(<ApplicantsPage />);
    expect(await screen.findByRole("button", { name: /Jane Applicant/ })).toBeInTheDocument();
  });

  it("holds the place of the answer timing until the answers load", async () => {
    let resolveAnswers: (rows: typeof ANSWERS) => void = () => {};
    mockedApps.quizAnswers.mockReturnValue(
      new Promise((resolve) => {
        resolveAnswers = resolve;
      }),
    );
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    const slot = await screen.findByText("total 0:00 · avg 0:00/q");
    expect(slot).toHaveClass("invisible");
    expect(slot).toHaveAttribute("aria-hidden", "true");
    resolveAnswers(ANSWERS);
    await waitFor(() =>
      expect(screen.queryByText("total 0:00 · avg 0:00/q")).not.toBeInTheDocument(),
    );
  });

  it("Back to an entry that had an applicant open reopens that applicant", async () => {
    const { rerender } = render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    search = new URLSearchParams("selected=app-2");
    rerender(<ApplicantsPage />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Kenji Sato/ })).toHaveAttribute(
        "aria-current",
        "true",
      ),
    );
  });

  it("still pins a ?selected= applicant from outside the page when a search is set", async () => {
    search = new URLSearchParams("q=jane&selected=app-9");
    mockedApps.get.mockResolvedValue(
      makeApp({
        id: "app-9",
        candidate: { id: "cand-9", name: "Far Away", email: "far@example.com", links: {} },
      }),
    );
    render(<ApplicantsPage />);
    expect(await screen.findByRole("button", { name: /Far Away/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(mockedApps.list).toHaveBeenCalledWith(expect.objectContaining({ q: "jane" }));
  });

  it("follows a query string the browser restores (back button)", async () => {
    const { rerender } = render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    search = new URLSearchParams("stage=rejected");
    rerender(<ApplicantsPage />);
    await waitFor(() =>
      expect(mockedApps.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ stage: "rejected" }),
      ),
    );
    expect(screen.getByRole("button", { name: /^Rejected · / })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

describe("bulk bar", () => {
  it("the header checkbox selects every loaded row and clears them again", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    const all = screen.getByLabelText("Select all on this page");
    await userEvent.click(all);
    expect(screen.getByLabelText("Select Jane Applicant")).toBeChecked();
    expect(screen.getByLabelText("Select Kenji Sato")).toBeChecked();
    expect(screen.getByText("2 selected")).toBeInTheDocument();
    await userEvent.click(all);
    expect(screen.getByLabelText("Select Jane Applicant")).not.toBeChecked();
    expect(screen.queryByText(/selected$/)).not.toBeInTheDocument();
  });

  it("Move to calls bulkStage with the ids, the stage and the email toggle, then reloads", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByLabelText("Select Jane Applicant"));
    await userEvent.click(screen.getByLabelText("Select Kenji Sato"));
    await userEvent.click(screen.getByLabelText("Also email candidates"));
    await userEvent.selectOptions(screen.getByLabelText("Move selected to stage"), "offer");
    // picking a stage only arms the button: nothing moves, nobody is mailed
    expect(mockedApps.bulkStage).not.toHaveBeenCalled();
    expect(screen.getByText("no email for this stage")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Move 2 to Offer" }));
    await waitFor(() =>
      expect(mockedApps.bulkStage).toHaveBeenCalledWith(["app-1", "app-2"], "offer", true),
    );
    expect(await screen.findByText("Moved 2 to Offer.")).toBeInTheDocument();
    expect(mockedApps.list).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("2 selected")).not.toBeInTheDocument();
  });

  it("the bulk move toast has Undo, which moves each row back to its own stage", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByLabelText("Select all on this page"));
    await userEvent.selectOptions(screen.getByLabelText("Move selected to stage"), "offer");
    await userEvent.click(screen.getByRole("button", { name: "Move 2 to Offer" }));
    const toast = await screen.findByText("Moved 2 to Offer.");
    mockedApps.bulkStage.mockClear();
    mockedApps.bulkStage.mockResolvedValue({ updated: 1, skipped: 0 });
    await userEvent.click(
      within(toast.parentElement as HTMLElement).getByRole("button", { name: "Undo" }),
    );
    await waitFor(() => expect(mockedApps.bulkStage).toHaveBeenCalledTimes(2));
    expect(mockedApps.bulkStage).toHaveBeenCalledWith(["app-1"], "new", false);
    expect(mockedApps.bulkStage).toHaveBeenCalledWith(["app-2"], "screening", false);
    expect(await screen.findByText("Moved 2 back.")).toBeInTheDocument();
  });

  it("reports skipped rows after a move", async () => {
    mockedApps.bulkStage.mockResolvedValue({ updated: 1, skipped: 1 });
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByLabelText("Select all on this page"));
    // Kenji is already in screening: the button counts only Jane
    await userEvent.selectOptions(screen.getByLabelText("Move selected to stage"), "screening");
    await userEvent.click(screen.getByRole("button", { name: "Move 1 to Screening" }));
    expect(
      await screen.findByText("Moved 1 to Screening. Skipped Kenji Sato (already in Screening)."),
    ).toBeInTheDocument();
  });

  it("offers no Undo when the server moved other rows than the bar expected", async () => {
    mockedApps.bulkStage.mockResolvedValue({ updated: 1, skipped: 1 });
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByLabelText("Select all on this page"));
    await userEvent.selectOptions(screen.getByLabelText("Move selected to stage"), "offer");
    await userEvent.click(screen.getByRole("button", { name: "Move 2 to Offer" }));
    const toast = await screen.findByText(
      "Moved 1 to Offer. Skipped 1 more that changed since the list loaded.",
    );
    expect(
      within(toast.parentElement as HTMLElement).queryByRole("button", { name: "Undo" }),
    ).not.toBeInTheDocument();
  });

  it("Export CSV in the bar downloads just the selection", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByLabelText("Select all on this page"));
    const link = screen.getByRole("link", { name: "Export selected (CSV)" });
    expect(link).toHaveAttribute(
      "href",
      "/api/v1/applications/export?format=csv&ids=app-1%2Capp-2",
    );
  });

  it("the bar sticks to the bottom of the list while rows are checked", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    await userEvent.click(screen.getByLabelText("Select Jane Applicant"));
    expect(screen.getByText("1 selected").closest(".sticky")).not.toBeNull();
  });
});
});

describe("export", () => {
  beforeEach(() => {
    search = new URLSearchParams();
    mockedApi.me.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "admin@acme.dev",
      role: "admin",
      has_password: true,
    });
    mockedJobs.list.mockResolvedValue([
      { id: "job-1", title: "Backend Engineer" } as never,
      { id: "job-2", title: "Designer" } as never,
    ]);
    mockedApps.list.mockResolvedValue({
      items: [makeApp({})],
      total: 1,
      stage_counts: { new: 1 },
      sources: [],
    });
  });

  it("offers CSV and JSON downloads of the current filter", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    const csv = screen.getByRole("link", { name: "Export CSV" });
    const json = screen.getByRole("link", { name: "Export JSON" });
    expect(csv).toHaveAttribute("href", "/api/v1/applications/export?format=csv");
    expect(json).toHaveAttribute("href", "/api/v1/applications/export?format=json");
    expect(csv).toHaveAttribute("download");

    await userEvent.selectOptions(screen.getByLabelText("Filter by job"), "job-2");
    expect(screen.getByRole("link", { name: "Export CSV" })).toHaveAttribute(
      "href",
      "/api/v1/applications/export?format=csv&job_id=job-2",
    );

    const pill = screen.getAllByRole("button", { pressed: false })[0];
    await userEvent.click(pill);
    expect(screen.getByRole("link", { name: "Export JSON" }).getAttribute("href")).toMatch(
      /format=json&job_id=job-2&stage=[a-z_]+$/,
    );
  });
});

describe("ApplicantsPage on a narrow screen", () => {
  // jsdom applies no stylesheet, so these pin the classes and the state
  // behind them: below lg the list and the panel are one screen at a time
  function narrowViewport() {
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({ matches: query.includes("max-width"), media: query })),
    );
    return scrollTo;
  }

  beforeEach(() => {
    search = new URLSearchParams();
    mockedApps.list.mockResolvedValue(
      pageOf([
        makeApp({ id: "app-1", stage: "new" }),
        makeApp({
          id: "app-2",
          stage: "screening",
          candidate: { id: "cand-2", name: "Kenji Sato", email: "kenji@example.com", links: {} },
        }),
      ]),
    );
    mockedJobs.list.mockResolvedValue([{ id: "job-1", title: "Backend Engineer" } as never]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows the list alone until a row is tapped, then the applicant alone", async () => {
    const scrollTo = narrowViewport();
    render(<ApplicantsPage />);
    const row = await screen.findByRole("button", { name: /Kenji Sato/ });
    const listCard = row.closest("div.card")!;
    const panel = () => screen.getByRole("heading", { level: 2 }).closest("div.card")!;
    // first load: the panel exists for lg and up but a phone sees the list
    await screen.findByRole("heading", { level: 2, name: "Jane Applicant" });
    expect(panel()).toHaveClass("hidden", "lg:block");
    expect(listCard).not.toHaveClass("hidden");
    expect(screen.queryByRole("button", { name: "Back to list" })).not.toBeInTheDocument();

    Object.defineProperty(window, "scrollY", { value: 1840, configurable: true });
    await userEvent.click(row);
    const heading = await screen.findByRole("heading", { level: 2, name: "Kenji Sato" });
    expect(heading).toHaveFocus();
    expect(panel()).not.toHaveClass("hidden");
    expect(listCard).toHaveClass("hidden", "lg:block");
    // the title row, stage pills and filter bar step aside as well
    expect(screen.getByRole("heading", { level: 1, name: "Applicants" }).parentElement).toHaveClass(
      "hidden",
      "lg:flex",
    );
    expect(screen.getByRole("button", { name: /^All · 2/ }).parentElement).toHaveClass("hidden");
    // the applicant opens from its top, not from the old list offset
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);

    const back = screen.getByRole("button", { name: "Back to list" });
    expect(back).toHaveClass("lg:hidden");
    await userEvent.click(back);
    expect(listCard).not.toHaveClass("hidden");
    expect(panel()).toHaveClass("hidden");
    expect(screen.queryByRole("button", { name: "Back to list" })).not.toBeInTheDocument();
    // same list position, and focus is back on the row that was opened
    expect(scrollTo).toHaveBeenLastCalledWith(0, 1840);
    expect(screen.getByRole("button", { name: /Kenji Sato/ })).toHaveFocus();

    // the same row opens again and takes focus again
    await userEvent.click(screen.getByRole("button", { name: /Kenji Sato/ }));
    expect(screen.getByRole("heading", { level: 2, name: "Kenji Sato" })).toHaveFocus();
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
  });

  it("does not move the page when a row is picked at lg and up", async () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({ matches: false, media: query })));
    render(<ApplicantsPage />);
    await userEvent.click(await screen.findByRole("button", { name: /Kenji Sato/ }));
    await screen.findByRole("heading", { level: 2, name: "Kenji Sato" });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("opens a ?selected= deep link on the applicant with a way back", async () => {
    narrowViewport();
    search = new URLSearchParams("selected=app-2");
    render(<ApplicantsPage />);
    const heading = await screen.findByRole("heading", { level: 2, name: "Kenji Sato" });
    expect(heading.closest("div.card")).not.toHaveClass("hidden");
    await userEvent.click(screen.getByRole("button", { name: "Back to list" }));
    expect(screen.getByRole("button", { name: /Kenji Sato/ }).closest("div.card")).not.toHaveClass(
      "hidden",
    );
  });

  it("keeps the list when a deep link has no applicant to show", async () => {
    narrowViewport();
    search = new URLSearchParams("selected=app-gone");
    mockedApps.list.mockResolvedValue(pageOf([]));
    mockedApps.get.mockRejectedValue(new ApiError(404, "Not found"));
    render(<ApplicantsPage />);
    const empty = await screen.findByText("No applications match.");
    expect(empty.closest("div.card")).not.toHaveClass("hidden");
    expect(screen.queryByRole("button", { name: "Back to list" })).not.toBeInTheDocument();
  });

  it("folds the two exports into one menu and gives the job select its own row", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    expect(screen.getByRole("link", { name: "Export CSV" }).parentElement).toHaveClass(
      "hidden",
      "lg:flex",
    );
    const jobs = screen.getByLabelText("Filter by job");
    expect(jobs).toHaveClass("w-full", "lg:w-auto");
    expect(jobs.parentElement).toHaveClass("w-full", "lg:w-auto");
    await userEvent.selectOptions(jobs, "job-1");
    const trigger = screen.getByRole("button", { name: "Export" });
    expect(trigger).toHaveClass("lg:hidden");
    await userEvent.click(trigger);
    const menu = within(await screen.findByRole("menu"));
    expect(menu.getByRole("menuitem", { name: "Export CSV" })).toHaveAttribute(
      "href",
      "/api/v1/applications/export?format=csv&job_id=job-1",
    );
    expect(menu.getByRole("menuitem", { name: "Export JSON" })).toHaveAttribute("download");
  });

  it("stacks the panel header and lets the actions wrap", async () => {
    render(<ApplicantsPage />);
    const heading = await screen.findByRole("heading", { level: 2, name: "Jane Applicant" });
    const header = heading.parentElement!.parentElement!.parentElement!;
    expect(header).toHaveClass("flex-col", "sm:flex-row");
    expect(screen.getByRole("button", { name: "Move to Screening" }).parentElement).toHaveClass("flex-wrap");
    expect(screen.getByRole("button", { name: "Send a message" }).parentElement).toHaveClass(
      "flex-wrap",
    );
  });
});

describe("ApplicantsPage screening answers", () => {
  const MISMATCH = {
    question_id: "sq_0000aa01",
    type: "yes_no" as const,
    prompt: "Can you work in Germany?",
    options: null,
    preferred: "yes",
    answer: "no",
    match: false,
  };

  it("shows the mismatch chip in the list and the answers block in the panel", async () => {
    mockedApps.list.mockResolvedValue(
      pageOf([makeApp({ id: "app-1", stage: "new", screening_answers: [MISMATCH] })]),
    );
    render(<ApplicantsPage />);
    const janeButton = await screen.findByRole("button", { name: /Jane Applicant/ });
    expect(within(janeButton).getByText("1 mismatch")).toBeInTheDocument();
    await screen.findByRole("heading", { name: "Jane Applicant" });
    expect(await screen.findByText("Screening answers")).toBeInTheDocument();
    expect(screen.getByText("Can you work in Germany?")).toBeInTheDocument();
    expect(screen.getByText(/Preferred: Yes/)).toBeInTheDocument();
  });
});

describe("ApplicantsPage: the panel says what is actually happening", () => {
  const PENDING: ApplicationOut["quiz_attempt"] = {
    status: "pending",
    score: null,
    per_tag_scores: {},
    completed_at: null,
    question_ids: ["q1", "q2"],
    time_multiplier: 1,
    integrity: { blur_count: 0, flags: [] },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    search = new URLSearchParams();
    mockedApps.list.mockResolvedValue(pageOf([makeApp({ quiz_attempt: PENDING })]));
    mockedApps.emails.mockResolvedValue([]);
    mockedApps.quizAnswers.mockResolvedValue(ANSWERS);
    mockedTemplates.list.mockResolvedValue(templateKinds());
    mockedApps.emailPreview.mockResolvedValue({
      kind: "quiz_reminder",
      subject: "Reminder",
      text: "Your assessment is waiting",
      html: "",
      body: "Your assessment is waiting",
    });
    mockedCompany.summary.mockResolvedValue({
      slug: "acme",
      name: "ACME",
      mode: "single",
      screening_questions: [],
      decision_window_days: 21,
    });
  });

  it("a failed assessment invite is said in the quiz block with resend and a settings link", async () => {
    mockedApps.emails.mockResolvedValue([
      makeDelivery({ kind: "quiz_invite", status: "failed", attempts: 5, sent_at: null }),
    ]);
    mockedApps.remind.mockResolvedValue({ sent: true });
    render(<ApplicantsPage />);
    const warning = await screen.findByRole("group", { name: "Assessment invite not delivered" });
    expect(warning).toHaveTextContent(
      "The assessment invite was not delivered after retries, so the candidate has no link to the quiz.",
    );
    expect(within(warning).getByRole("link", { name: "Check email settings" })).toHaveAttribute(
      "href",
      "/admin/privacy",
    );
    await userEvent.click(within(warning).getByRole("button", { name: "Send the link again" }));
    const dialog = await screen.findByRole("dialog", { name: "Send reminder to Jane Applicant" });
    await within(dialog).findByText("Reminder");
    // the resent link is a newer mail: the trail refetch clears the warning
    mockedApps.emails.mockResolvedValue([
      makeDelivery({ id: "mail-2", kind: "quiz_reminder", status: "queued", created_at: new Date().toISOString() }),
      makeDelivery({ kind: "quiz_invite", status: "failed", sent_at: null }),
    ]);
    await userEvent.click(within(dialog).getByRole("button", { name: "Send reminder" }));
    await waitFor(() => expect(mockedApps.remind).toHaveBeenCalledWith("app-1", expect.anything()));
    await waitFor(() =>
      expect(screen.queryByRole("group", { name: "Assessment invite not delivered" })).toBeNull(),
    );
  });

  it("names the cause: email not configured, or an address the provider now skips", async () => {
    mockedApps.emails.mockResolvedValue([
      makeDelivery({ kind: "quiz_invite", status: "failed", last_error: "Email not configured" }),
    ]);
    const first = render(<ApplicantsPage />);
    expect(
      await screen.findByRole("group", { name: "Assessment invite not delivered" }),
    ).toHaveTextContent("email is not configured on this instance");
    first.unmount();

    mockedApps.emails.mockResolvedValue([makeDelivery({ kind: "quiz_invite", status: "bounced" })]);
    render(<ApplicantsPage />);
    const warning = await screen.findByRole("group", { name: "Assessment invite not delivered" });
    expect(warning).toHaveTextContent("that address is now skipped");
    // resending to a skipped address would go nowhere
    expect(within(warning).queryByRole("button", { name: "Send the link again" })).toBeNull();
  });

  it("no warning while the invite went out, or once a later reminder did", async () => {
    mockedApps.emails.mockResolvedValue([makeDelivery({ kind: "quiz_invite", status: "sent" })]);
    const first = render(<ApplicantsPage />);
    await screen.findByText("Quiz not started.");
    await settled(mockedApps.emails);
    expect(screen.queryByRole("group", { name: "Assessment invite not delivered" })).toBeNull();
    first.unmount();

    mockedApps.emails.mockResolvedValue([
      makeDelivery({ id: "m2", kind: "quiz_reminder", status: "sent", created_at: RECENT }),
      makeDelivery({ kind: "quiz_invite", status: "failed", created_at: OLDER }),
    ]);
    render(<ApplicantsPage />);
    await screen.findByText("Quiz not started.");
    await settled(mockedApps.emails);
    expect(screen.queryByRole("group", { name: "Assessment invite not delivered" })).toBeNull();
  });

  it("a failed panel action is said inside the panel, beside the actions", async () => {
    mockedApps.setStage.mockRejectedValue(new ApiError(409, "Stage changed elsewhere."));
    render(<ApplicantsPage />);
    const heading = await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: "Move to Screening" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Stage changed elsewhere.");
    // inside the panel card, not above the list
    expect(heading.closest(".card")).toContainElement(alert);
    expect(screen.getAllByText("Stage changed elsewhere.")).toHaveLength(1);
  });

  it("a failed reminder is said inside the panel too, and the next action clears it", async () => {
    mockedApps.remind.mockRejectedValue(new ApiError(409, "The assessment was already started."));
    mockedApps.setStage.mockImplementation(async (id, stage) =>
      makeApp({ id, stage: stage as ApplicationStage }),
    );
    render(<ApplicantsPage />);
    const heading = await screen.findByRole("heading", { name: "Jane Applicant" });
    await userEvent.click(screen.getByRole("button", { name: /send reminder/i }));
    const dialog = await screen.findByRole("dialog", { name: "Send reminder to Jane Applicant" });
    await within(dialog).findByText("Reminder");
    await userEvent.click(within(dialog).getByRole("button", { name: "Send reminder" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The assessment was already started.");
    expect(heading.closest(".card")).toContainElement(alert);
    await userEvent.click(screen.getByRole("button", { name: "Move to Screening" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("the decision date is the date the candidate sees, with its source", async () => {
    mockedApps.list.mockResolvedValue(
      pageOf([makeApp({ quiz_attempt: PENDING, created_at: "2026-10-28T09:30:00Z" })]),
    );
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    // Oct 28 + the company's 21 days
    expect(await screen.findByText(/Nov 18, 2026/)).toBeInTheDocument();
    expect(
      screen.getByText("(Hiring settings default: 21 days after applying)"),
    ).toBeInTheDocument();
  });

  it("?scorecard=1 with nothing waiting says so in Scorecards", async () => {
    search = new URLSearchParams("selected=app-1&scorecard=1");
    mockedScorecards.list.mockResolvedValue([]);
    mockedApi.me.mockResolvedValue({
      id: "u-1",
      company_id: "c-1",
      email: "r@example.com",
      role: "member",
      has_password: true,
    });
    render(<ApplicantsPage />);
    const section = await screen.findByRole("region", { name: "Scorecards" });
    expect(await within(section).findByRole("status")).toHaveTextContent(
      "No scorecard is waiting for you on this application.",
    );
  });
});

describe("keyboard triage", () => {
  // hidden: true so a row is still found behind an open dialog
  function row(name: RegExp) {
    return screen.getByRole("button", { name, hidden: true });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    search = new URLSearchParams();
    mockedApps.list.mockResolvedValue(
      pageOf([
        makeApp({ id: "app-1", stage: "new" }),
        makeApp({
          id: "app-2",
          stage: "screening",
          candidate: { id: "cand-2", name: "Kenji Sato", email: "kenji@example.com", links: {} },
        }),
      ]),
    );
    mockedApps.emails.mockResolvedValue([]);
    mockedApps.quizAnswers.mockResolvedValue(ANSWERS);
    mockedApps.timeline.mockResolvedValue([]);
    mockedApps.accessLog.mockResolvedValue([]);
    mockedTemplates.list.mockResolvedValue(templateKinds());
    mockedApps.emailPreview.mockResolvedValue({
      kind: "rejection",
      subject: "Your application",
      text: "Thank you",
      html: "",
      body: "Thank you",
    });
    mockedCompany.summary.mockResolvedValue({
      slug: "acme",
      name: "ACME",
      mode: "single",
      screening_questions: [],
      decision_window_days: 14,
    });
    mockedJobs.list.mockResolvedValue([{ id: "job-1", title: "Backend Engineer" } as never]);
    mockedApi.me.mockResolvedValue({
      id: "u-1",
      company_id: "co-1",
      email: "recruiter@acme.dev",
      role: "admin",
      has_password: true,
    });
    mockedNotes.list.mockResolvedValue([]);
    mockedScorecards.list.mockResolvedValue([]);
  });

  it("the list is one tab stop and the arrow keys move between rows", async () => {
    render(<ApplicantsPage />);
    const jane = await screen.findByRole("button", { name: /Jane Applicant/ });
    const kenji = row(/Kenji Sato/);
    // the open applicant is the tab stop; row checkboxes are not
    expect(jane).toHaveAttribute("tabindex", "0");
    expect(kenji).toHaveAttribute("tabindex", "-1");
    expect(screen.getByLabelText("Select Jane Applicant")).toHaveAttribute("tabindex", "-1");

    jane.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(kenji).toHaveFocus();
    expect(kenji).toHaveAttribute("tabindex", "0");
    expect(jane).toHaveAttribute("tabindex", "-1");
    // moving focus does not open anyone
    expect(jane).toHaveAttribute("aria-current", "true");
    await userEvent.keyboard("{ArrowDown}");
    expect(kenji).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    expect(jane).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(kenji).toHaveFocus();
    await userEvent.keyboard("{Home}");
    expect(jane).toHaveFocus();
  });

  it("Space checks the focused row without opening it, Enter opens it", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    const kenji = row(/Kenji Sato/);
    kenji.focus();
    await userEvent.keyboard(" ");
    expect(screen.getByLabelText("Select Kenji Sato")).toBeChecked();
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    expect(kenji).not.toHaveAttribute("aria-current");
    await userEvent.keyboard(" ");
    expect(screen.getByLabelText("Select Kenji Sato")).not.toBeChecked();

    await userEvent.keyboard("{Enter}");
    expect(kenji).toHaveAttribute("aria-current", "true");
    expect(await screen.findByRole("heading", { name: "Kenji Sato" })).toHaveFocus();
  });

  it("j and k open the next and previous applicant and write ?selected=", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    replace.mockClear();
    await userEvent.keyboard("j");
    expect(await screen.findByRole("heading", { name: "Kenji Sato" })).toBeInTheDocument();
    expect(replace).toHaveBeenLastCalledWith("/admin/applicants?selected=app-2", {
      scroll: false,
    });
    // the last row: j stays put
    replace.mockClear();
    await userEvent.keyboard("j");
    expect(replace).not.toHaveBeenCalled();
    await userEvent.keyboard("k");
    expect(await screen.findByRole("heading", { name: "Jane Applicant" })).toBeInTheDocument();
    expect(replace).toHaveBeenLastCalledWith("/admin/applicants?selected=app-1", {
      scroll: false,
    });
  });

  it("j keeps focus in the list when it was there", async () => {
    render(<ApplicantsPage />);
    const jane = await screen.findByRole("button", { name: /Jane Applicant/ });
    jane.focus();
    await userEvent.keyboard("j");
    expect(row(/Kenji Sato/)).toHaveFocus();
    expect(row(/Kenji Sato/)).toHaveAttribute("aria-current", "true");
  });

  it("shortcuts do nothing while typing in an input", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    replace.mockClear();
    const box = screen.getByLabelText("Search applicants");
    await userEvent.type(box, "jkn/");
    expect(box).toHaveValue("jkn/");
    expect(box).toHaveFocus();
    expect(screen.getByRole("heading", { name: "Jane Applicant" })).toBeInTheDocument();
    expect(row(/Jane Applicant/)).toHaveAttribute("aria-current", "true");
    for (const call of replace.mock.calls) expect(String(call[0])).not.toContain("selected=");
  });

  it("shortcuts leave modified keys and open dialogs alone", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    replace.mockClear();
    await userEvent.keyboard("{Control>}j{/Control}");
    expect(replace).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    await screen.findByRole("dialog");
    fireEvent.keyDown(document.body, { key: "j" });
    expect(replace).not.toHaveBeenCalled();
    expect(row(/Jane Applicant/)).toHaveAttribute("aria-current", "true");
  });

  it("/ focuses the search and n the note input", async () => {
    render(<ApplicantsPage />);
    await screen.findByRole("heading", { name: "Jane Applicant" });
    const note = await screen.findByPlaceholderText("Add a note for the team…");
    await userEvent.keyboard("n");
    expect(note).toHaveFocus();
    expect(note).toHaveValue("");
    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard("/");
    const box = screen.getByLabelText("Search applicants");
    expect(box).toHaveFocus();
    expect(box).toHaveValue("");
  });

  it("shows the shortcut hint and a skip link to the list", async () => {
    render(<ApplicantsPage />);
    const jane = await screen.findByRole("button", { name: /Jane Applicant/ });
    const hint = screen.getByTestId("shortcut-hint");
    expect(hint).toHaveTextContent("/ search");
    expect(hint).toHaveTextContent("j k next, previous");
    expect(hint).toHaveTextContent("n note");
    await userEvent.click(screen.getByRole("link", { name: "Skip to applicants" }));
    expect(jane).toHaveFocus();
  });

  it("after select-all offers 'Select all N matching' and loads and checks the rest", async () => {
    const first = makeApp({ id: "app-1" });
    const rest = [2, 3].map((n) =>
      makeApp({
        id: `app-${n}`,
        candidate: { id: `cand-${n}`, name: `Person ${n}`, email: `p${n}@example.com`, links: {} },
      }),
    );
    mockedApps.list.mockResolvedValue({ ...pageOf([first]), total: 3 });
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Jane Applicant/ });
    expect(screen.queryByRole("button", { name: /matching/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Select all on this page"));
    expect(screen.getByText("1 selected")).toBeInTheDocument();

    mockedApps.list.mockResolvedValue({ ...pageOf([first, ...rest]), total: 3 });
    await userEvent.click(screen.getByRole("button", { name: "Select all 3 matching" }));
    expect(await screen.findByText("3 selected")).toBeInTheDocument();
    expect(mockedApps.list).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 100 }));
    // the fetched rows are in the list, not hidden picks
    expect(screen.getByLabelText("Select Person 3")).toBeChecked();
    expect(screen.queryByText(/not in this view/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /matching/ })).not.toBeInTheDocument();
  });

  it("caps 'select all matching' at the bulk limit and says why", async () => {
    const many = Array.from({ length: 100 }, (_, i) =>
      makeApp({
        id: `app-${i + 1}`,
        candidate: {
          id: `cand-${i + 1}`,
          name: `Person ${i + 1}`,
          email: `p${i + 1}@example.com`,
          links: {},
        },
      }),
    );
    mockedApps.list.mockResolvedValue({ ...pageOf(many.slice(0, 2)), total: 250 });
    render(<ApplicantsPage />);
    await screen.findByRole("button", { name: /Person 1\b/ });
    await userEvent.click(screen.getByLabelText("Select all on this page"));
    const offer = screen.getByRole("button", { name: "Select the first 100 of 250 matching" });
    expect(screen.getByText("Bulk actions take up to 100 at a time.")).toBeInTheDocument();

    mockedApps.list.mockResolvedValue({ ...pageOf(many), total: 250 });
    await userEvent.click(offer);
    expect(await screen.findByText("100 selected")).toBeInTheDocument();
    expect(
      screen.getByText("100 of 250 matching selected. Bulk actions take up to 100 at a time."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /matching$/ })).not.toBeInTheDocument();
    // still within the cap: the bulk actions stay enabled
    expect(screen.getByLabelText("Move selected to stage")).toBeEnabled();
  });
});
