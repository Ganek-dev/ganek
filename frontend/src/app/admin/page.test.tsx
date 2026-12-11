import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  api,
  companyApi,
  dashboard,
  stats,
  team,
  type BoardOut,
  type StatsOverview,
} from "@/lib/api";

import AdminDashboard, { summaryLine } from "./page";

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: { ...original.api, me: vi.fn(), jobs: { ...original.api.jobs, list: vi.fn() } },
    companyApi: { ...original.companyApi, get: vi.fn(), usage: vi.fn() },
    team: { ...original.team, list: vi.fn(), listInvites: vi.fn() },
    stats: { overview: vi.fn(), board: vi.fn() },
    dashboard: {
      activity: vi.fn(),
      today: vi.fn(),
      tasks: { list: vi.fn(), create: vi.fn(), toggle: vi.fn(), remove: vi.fn() },
      queue: { list: vi.fn(), dismiss: vi.fn() },
    },
  };
});

const mocked = vi.mocked(stats);
const mockedMe = vi.mocked(api.me);
const mockedDashboard = vi.mocked(dashboard, true);

const overview: StatsOverview = {
  jobs: { draft: 1, published: 3, closed: 2 },
  applications: { total: 25, new: 7, last_7_days: 4 },
  quiz: {
    attempts_total: 10,
    attempts_started: 10,
    attempts_completed: 8,
    completion_rate: 0.8,
    avg_score: 0.65,
    median_score: 0.71,
    avg_duration_seconds: 984,
    score_distribution: [0, 0, 1, 0, 0, 1, 2, 2, 1, 1],
  },
  per_job: [
    {
      job_id: "11111111-1111-1111-1111-111111111111",
      title: "Backend Engineer",
      status: "published",
      applications: 12,
      new: 5, views_30d: 0,
    },
  ],
  weekly: Array.from({ length: 8 }, (_, i) => ({
    week_start: `2026-06-0${i + 1}`,
    count: i * 100, // keep bar labels distinct from the stat-card numbers
  })),
  recent: [
    {
      id: "22222222-2222-2222-2222-222222222222",
      candidate_name: "Ada Lovelace",
      job_id: "11111111-1111-1111-1111-111111111111",
      job_title: "Backend Engineer",
      stage: "new",
      quiz_score: 0.75,
      created_at: "2026-07-20T10:00:00Z",
    },
  ],
};

const board: BoardOut = {
  stage_limit_days: 7,
  totals: { active_jobs: 5, live: 28, waiting_on_team: 12, overdue: 6, new_7d: 9 },
  jobs: [
    {
      job_id: "11111111-1111-1111-1111-111111111111",
      title: "Backend Engineer",
      job_status: "published",
      status: "stalled",
      live_by_stage: { new: 1, screening: 3, interview: 1, offer: 0 },
      waiting_on_team: 3,
      longest_wait_days: 11,
      overdue: 3,
      new_7d: 0,
      moved_7d: 0,
      days_open: 34,
      last_movement_at: null,
      reason: "No candidate moved in the last 7 days. 3 waiting on you.",
    },
    {
      job_id: "33333333-3333-3333-3333-333333333333",
      title: "Product Designer",
      job_status: "closed",
      status: "on_track",
      live_by_stage: { new: 0, screening: 1, interview: 0, offer: 0 },
      waiting_on_team: 0,
      longest_wait_days: null,
      overdue: 0,
      new_7d: 0,
      moved_7d: 1,
      days_open: 60,
      last_movement_at: null,
      reason: "Candidates are moving.",
    },
  ],
};

describe("AdminDashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.overview.mockResolvedValue(overview);
    mocked.board.mockResolvedValue(board);
    mockedDashboard.activity.mockResolvedValue([]);
    mockedDashboard.today.mockResolvedValue({
      events: [
        { start: "2026-08-08T11:00:00+02:00", summary: "Intro call - Marta Vidal", location: "" },
        { start: "2026-08-08T14:00:00+02:00", summary: "Panel - Jonas Weber", location: "" },
      ],
    });
    mockedDashboard.tasks.list.mockResolvedValue([]);
    mockedDashboard.queue.list.mockResolvedValue({ items: [] });
    // the optional cards (checklist, usage) stay out of these tests
    mockedMe.mockRejectedValue(new Error("no session"));
    // a browser that has been here before: both optional cards are known
    window.localStorage.clear();
    window.localStorage.setItem("ganek.reserve.onboarding-checklist.l", "0");
    window.localStorage.setItem("ganek.reserve.usage-card.l", "0");
  });

  it("renders the five signal tiles from the board", async () => {
    render(<AdminDashboard />);

    const tiles = await screen.findByRole("group", { name: "Signals" });
    const t = within(tiles);
    expect(t.getByText("Active jobs")).toBeInTheDocument();
    expect(t.getByText("5")).toBeInTheDocument();
    expect(t.getByText("1 closed, still hiring")).toBeInTheDocument();
    expect(t.getByText("Live candidates")).toBeInTheDocument();
    expect(t.getByText("28")).toBeInTheDocument();
    expect(t.getByText("Waiting on you")).toBeInTheDocument();
    expect(t.getByText("12")).toBeInTheDocument();
    expect(t.getByText("Overdue")).toBeInTheDocument();
    expect(t.getByText("6")).toBeInTheDocument();
    expect(t.getByText("more than 7 days")).toBeInTheDocument();
    expect(t.getByText("New this week")).toBeInTheDocument();
    expect(t.getByText("9")).toBeInTheDocument();
    // tiles that map to a list filter are links to that list
    expect(t.getByRole("link", { name: /^Waiting on you: 12\./ })).toHaveAttribute(
      "href",
      "/admin/applicants?waiting=team",
    );
    expect(t.getByRole("link", { name: /^Overdue: 6\./ })).toHaveAttribute(
      "href",
      "/admin/applicants?sort=stage_age_desc&waiting=team",
    );
    expect(t.getByRole("link", { name: /^New this week: 9\./ })).toHaveAttribute(
      "href",
      "/admin/applicants?days=7",
    );
    // the other two have no matching filter and stay text
    expect(t.getAllByRole("link")).toHaveLength(3);
    // the quiz tiles moved to Reports
    expect(screen.queryByText("Median quiz score")).toBeNull();
    expect(screen.queryByText("Quiz completion")).toBeNull();
  });

  it("sums the day up in one line under the greeting", async () => {
    render(<AdminDashboard />);
    const line = screen.getByTestId("dashboard-summary");
    // one line tall before anything has answered: the answer moves nothing
    expect(line.className).toContain("min-h-5");
    expect(line).toHaveTextContent("");
    await waitFor(() =>
      expect(line).toHaveTextContent("2 interviews today · 12 waiting on you, longest 11 days"),
    );
  });

  it("leaves a failed half out of the summary instead of calling it zero", async () => {
    mockedDashboard.today.mockRejectedValue(new Error("offline"));
    render(<AdminDashboard />);
    await waitFor(() =>
      expect(screen.getByTestId("dashboard-summary")).toHaveTextContent(
        /^12 waiting on you, longest 11 days$/,
      ),
    );
  });

  it("words the summary for one, none and unknown", () => {
    const totals = (waiting_on_team: number): BoardOut => ({
      ...board,
      totals: { ...board.totals, waiting_on_team },
    });
    expect(summaryLine(null, null, 0)).toBe("");
    expect(summaryLine(1, null, 0)).toBe("1 interview today");
    expect(summaryLine(0, totals(0), 0)).toBe("No interviews today · nothing waiting on you");
    expect(summaryLine(null, totals(0), 0)).toBe("Nothing waiting on you");
    expect(summaryLine(3, totals(1), 1)).toBe("3 interviews today · 1 waiting on you, longest 1 day");
    // waited less than a day: no "longest 0 days"
    expect(summaryLine(null, totals(4), 0)).toBe("4 waiting on you");
  });

  it("puts the queue first, with signals and open roles after it", async () => {
    render(<AdminDashboard />);
    const tiles = await screen.findByRole("group", { name: "Signals" });
    const queue = screen.getByRole("heading", { name: /Your queue/ });
    const today = screen.getByRole("heading", { name: "Today" });
    const after = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(after(queue, today)).toBe(true);
    expect(after(queue, tiles)).toBe(true);
    expect(after(tiles, screen.getByRole("table", { name: "Open roles" }))).toBe(true);
    // new applicants per job are counted on the board, not listed in the queue
    expect(screen.queryByText(/Review \d+ new applicant/)).toBeNull();
  });

  it("shows a workspace with no jobs the checklist, Today and the queue only", async () => {
    mocked.overview.mockResolvedValue({
      ...overview,
      jobs: { draft: 0, published: 0, closed: 0 },
      per_job: [],
      recent: [],
    });
    mocked.board.mockResolvedValue({
      stage_limit_days: 7,
      totals: { active_jobs: 0, live: 0, waiting_on_team: 0, overdue: 0, new_7d: 0 },
      jobs: [],
    });
    render(<AdminDashboard />);
    await waitFor(() => expect(screen.queryByText("Recent applicants")).toBeNull());
    await waitFor(() =>
      expect(screen.queryByRole("status", { name: "Loading recent applicants" })).toBeNull(),
    );
    expect(screen.queryByRole("group", { name: "Signals" })).toBeNull();
    expect(screen.queryByText("Open roles")).toBeNull();
    expect(screen.queryByRole("table", { name: "Open roles" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Activity" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Today" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Your queue/ })).toBeInTheDocument();
    expect(screen.getByLabelText("Add a task")).toBeInTheDocument();
  });

  it("keeps the full page for a workspace that has only a draft job", async () => {
    mocked.overview.mockResolvedValue({ ...overview, jobs: { draft: 1, published: 0, closed: 0 } });
    render(<AdminDashboard />);
    expect(await screen.findByText("Recent applicants")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Signals" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Activity" })).toBeInTheDocument();
  });

  it("renders the board and recent applicants", async () => {
    render(<AdminDashboard />);

    const table = await screen.findByRole("table", { name: "Open roles" });
    expect(within(table).getByRole("link", { name: "Backend Engineer" })).toHaveAttribute(
      "href",
      "/admin/applicants?job=11111111-1111-1111-1111-111111111111",
    );
    expect(within(table).getByText("Closed")).toBeInTheDocument();

    // recent applicant with the shared score chip and stage pill
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    const row = screen.getByText("Ada Lovelace").closest("li") as HTMLElement;
    expect(within(row).getByRole("img", { name: "Quiz score 75%" })).toHaveTextContent("75%");
    expect(within(row).queryByText("quiz 75%")).toBeNull();
    // the row opens that applicant
    expect(within(row).getByRole("link", { name: /Ada Lovelace/ })).toHaveAttribute(
      "href",
      "/admin/applicants?selected=22222222-2222-2222-2222-222222222222",
    );
    const stage = within(row).getByText("New");
    expect(stage.getAttribute("style")).toBeNull();
    // the StagePill from the applicant list, not mono text
    expect(stage).toHaveClass("rounded-full", "text-accent-text");

    // charts and the positions list left the dashboard
    expect(screen.queryByRole("img", { name: "Score distribution" })).toBeNull();
    expect(screen.queryByRole("img", { name: "Applications per week" })).toBeNull();
    expect(screen.queryByText("Positions")).toBeNull();
  });

  it("dates the recent list relative or as '6 Dec', never as en-US digits", async () => {
    const old = new Date(2026, 6, 20, 12, 0);
    mocked.overview.mockResolvedValue({
      ...overview,
      recent: [
        { ...overview.recent[0], created_at: old.toISOString() },
        {
          ...overview.recent[0],
          id: "33333333-3333-3333-3333-333333333333",
          candidate_name: "Grace Hopper",
          created_at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
        },
      ],
    });
    render(<AdminDashboard />);
    const ada = (await screen.findByText("Ada Lovelace")).closest("li") as HTMLElement;
    expect(within(ada).getByText(/Backend Engineer · 20 Jul$/)).toBeInTheDocument();
    const grace = screen.getByText("Grace Hopper").closest("li") as HTMLElement;
    expect(within(grace).getByText(/Backend Engineer · 3h ago$/)).toBeInTheDocument();
    expect(screen.queryByText(/\d{1,2}\/\d{1,2}\/\d{4}/)).toBeNull();
  });

  it("writes the header date day first", () => {
    render(<AdminDashboard />);
    const today = new Date().toLocaleDateString("en-GB", {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
    expect(screen.getByText(new RegExp(`^${today} · week \\d+$`))).toBeInTheDocument();
  });

  it("renders the header at once, with a skeleton per section", () => {
    mocked.overview.mockReturnValue(new Promise(() => {}));
    mocked.board.mockReturnValue(new Promise(() => {}));
    render(<AdminDashboard />);
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create job" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading signals" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading open roles" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading recent applicants" })).toBeInTheDocument();
  });

  it("hides the header Create job while the checklist shows, which has its own", async () => {
    mockedMe.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "a@x.dev",
      role: "admin",
      has_password: true,
    });
    vi.mocked(companyApi.get).mockResolvedValue({
      screening_questions: [],
      slug: "acmelabs",
      mode: "single",
      smtp_configured: true,
      name: "Acme Labs",
      description: "",
      logo_url: null,
      website: null,
      socials: {},
      theme: {},
      settings: {},
    });
    vi.mocked(companyApi.usage).mockRejectedValue(new Error("no plan"));
    vi.mocked(api.jobs.list).mockResolvedValue([]);
    vi.mocked(team.list).mockResolvedValue([]);
    vi.mocked(team.listInvites).mockResolvedValue([]);
    render(<AdminDashboard />);
    const checklist = await screen.findByTestId("onboarding-checklist");
    const createJobs = screen.getAllByRole("link", { name: "Create job" });
    expect(createJobs).toHaveLength(1);
    expect(checklist).toContainElement(createJobs[0]);
  });

  it("holds the body on a browser's first visit until the optional cards have settled", async () => {
    window.localStorage.clear();
    let failMe: (reason: Error) => void = () => {};
    mockedMe.mockReturnValue(new Promise((_, reject) => (failMe = reject)));
    render(<AdminDashboard />);
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading dashboard" })).toBeInTheDocument();
    await act(async () => {});
    // loaded underneath, but nothing is shown that a late card could push down
    expect(screen.queryByRole("group", { name: "Signals" })).toBeNull();
    await act(async () => failMe(new Error("no session")));
    expect(await screen.findByRole("group", { name: "Signals" })).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Loading dashboard" })).toBeNull();
  });

  it("stops holding a first visit after a few seconds", async () => {
    window.localStorage.clear();
    mockedMe.mockReturnValue(new Promise(() => {}));
    vi.useFakeTimers();
    try {
      render(<AdminDashboard />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_900);
      });
      expect(screen.getByRole("status", { name: "Loading dashboard" })).toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(screen.queryByRole("status", { name: "Loading dashboard" })).toBeNull();
      expect(screen.getByRole("group", { name: "Signals" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows tiles and board while the overview is still loading", async () => {
    mocked.overview.mockReturnValue(new Promise(() => {}));
    render(<AdminDashboard />);
    expect(await screen.findByRole("group", { name: "Signals" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Open roles" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading recent applicants" })).toBeInTheDocument();
  });

  it("says the board could not load in plain words, never the API's message", async () => {
    mocked.board.mockRejectedValue(new Error("Internal Server Error"));
    render(<AdminDashboard />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the hiring signals.");
    expect(screen.getByText("Couldn't load open roles.")).toBeInTheDocument();
    expect(screen.queryByText(/Internal Server Error/)).toBeNull();
  });

  it("retries a failed board from the page", async () => {
    mocked.board.mockRejectedValueOnce(new Error("board down"));
    render(<AdminDashboard />);
    const alert = await screen.findByRole("alert");
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("group", { name: "Signals" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Open roles" })).toBeInTheDocument();
    expect(mocked.board).toHaveBeenCalledTimes(2);
  });

  it("keeps the rest of the page when the board fails", async () => {
    mocked.board.mockRejectedValue(new Error("board down"));
    render(<AdminDashboard />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the hiring signals.");
    expect(screen.queryByRole("group", { name: "Signals" })).toBeNull();
    expect(screen.queryByRole("table", { name: "Open roles" })).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
  });

  it("keeps tiles and board when the overview fails", async () => {
    mocked.overview.mockRejectedValue(new Error("overview down"));
    render(<AdminDashboard />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load recent applicants.");
    expect(screen.queryByText(/overview down/)).toBeNull();
    expect(await screen.findByRole("group", { name: "Signals" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Open roles" })).toBeInTheDocument();
    expect(screen.queryByText("Ada Lovelace")).toBeNull();
  });
});
