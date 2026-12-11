import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, stats, type JobOut, type StatsOverview } from "@/lib/api";

import JobsPage, { defaultFilter, filterFromParam, paramFromFilter } from "./page";

let search = new URLSearchParams();
const replace = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/jobs",
  useRouter: () => ({ push, replace }),
  useSearchParams: () => search,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: {
      ...original.api,
      jobs: { ...original.api.jobs, list: vi.fn(), publish: vi.fn(), close: vi.fn(), delete: vi.fn(), duplicate: vi.fn() },
    },
    stats: { overview: vi.fn() },
  };
});

const mockedJobs = vi.mocked(api.jobs);
const mockedStats = vi.mocked(stats);

const LIVE_ID = "11111111-1111-1111-1111-111111111111";
const DRAFT_ID = "22222222-2222-2222-2222-222222222222";
const CLOSED_ID = "33333333-3333-3333-3333-333333333333";

function makeJob(overrides: Partial<JobOut>): JobOut {
  return {
    screening_questions: [],
    id: LIVE_ID,
    slug: "job",
    title: "Job",
    description_md: "",
    location: "",
    remote_policy: "remote",
    employment_type: "full_time",
    salary_min: null,
    salary_max: null,
    salary_currency: null,
    salary_period: "year",
    closes_at: null,
    tags: [],
    status: "published",
    quiz_config: {
      enabled: false,
      tags: null,
      question_count: 6,
      include_company_questions: true,
      time_limit_seconds: 20,
      difficulties: null,
      exclude_ids: [],
      questionnaire_id: null,
    },
    published_at: null,
    closed_at: null,
    created_at: "2026-07-01T00:00:00Z",
    updated_at: "2026-07-01T00:00:00Z",
    ...overrides,
  };
}

/** Midnight UTC of the day `days` from the viewer's today, as the job form stores it. */
function inDays(days: number): string {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + days)).toISOString();
}

/** Job titles in table order. */
function titles(): string[] {
  return screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("link")[0].textContent ?? "");
}

function makeOverview(perJob: StatsOverview["per_job"]): StatsOverview {
  return {
    jobs: { draft: 1, published: 1, closed: 1 },
    applications: { total: 0, new: 0, last_7_days: 0 },
    quiz: {
      attempts_total: 0,
      attempts_started: 0,
      attempts_completed: 0,
      completion_rate: null,
      avg_score: null,
      median_score: null,
      avg_duration_seconds: null,
      score_distribution: Array(10).fill(0),
    },
    per_job: perJob,
    weekly: [],
    recent: [],
  };
}

describe("JobsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    search = new URLSearchParams();
    mockedJobs.list.mockResolvedValue([
      makeJob({
        id: LIVE_ID,
        title: "Live role",
        status: "published",
        tags: ["python", "fastapi", "sql", "docker"],
        quiz_config: {
          enabled: true,
          tags: null,
          question_count: 12,
          include_company_questions: true,
          time_limit_seconds: 25,
          difficulties: null,
          exclude_ids: [],
          questionnaire_id: null,
        },
        published_at: "2026-07-12T00:00:00Z",
      }),
      makeJob({ id: DRAFT_ID, title: "Draft role", status: "draft" }),
      makeJob({ id: CLOSED_ID, title: "Old role", status: "closed" }),
    ]);
    mockedStats.overview.mockResolvedValue(
      makeOverview([
        { job_id: LIVE_ID, title: "Live role", status: "published", applications: 12, new: 7, views_30d: 1340 },
        { job_id: DRAFT_ID, title: "Draft role", status: "draft", applications: 0, new: 0, views_30d: 0 },
        { job_id: CLOSED_ID, title: "Old role", status: "closed", applications: 3, new: 0, views_30d: 25 },
      ]),
    );
  });

  it("defaults to Open when a published job exists and keeps counts for the whole list", async () => {
    render(<JobsPage />);
    expect(await screen.findByText("Live role")).toBeInTheDocument();
    expect(screen.queryByText("Draft role")).not.toBeInTheDocument();
    expect(screen.queryByText("Old role")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open · 1" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "All · 3" })).toHaveAttribute("aria-pressed", "false");
    expect(replace).not.toHaveBeenCalled();
  });

  it("defaults to All when nothing is published", async () => {
    mockedJobs.list.mockResolvedValue([
      makeJob({ id: DRAFT_ID, title: "Draft role", status: "draft" }),
    ]);
    render(<JobsPage />);
    expect(await screen.findByText("Draft role")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "All · 1" })).toHaveAttribute("aria-pressed", "true");
  });

  it("reads the pill from ?status= on load", async () => {
    search = new URLSearchParams("status=closed");
    render(<JobsPage />);
    expect(await screen.findByText("Old role")).toBeInTheDocument();
    expect(screen.queryByText("Live role")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Closed · 1" })).toHaveAttribute("aria-pressed", "true");
  });

  it("falls back to the default for an unknown ?status= value", async () => {
    search = new URLSearchParams("status=bogus");
    render(<JobsPage />);
    expect(await screen.findByText("Live role")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open · 1" })).toHaveAttribute("aria-pressed", "true");
  });

  it("writes the clicked pill to the URL and keeps it across a reload of the jobs", async () => {
    mockedJobs.publish.mockResolvedValue(makeJob({ id: DRAFT_ID, status: "published" }));
    render(<JobsPage />);
    await screen.findByText("Live role");
    await userEvent.click(screen.getByRole("button", { name: "Draft · 1" }));
    expect(replace).toHaveBeenCalledWith("/admin/jobs?status=draft", { scroll: false });
    expect(screen.getByText("Draft role")).toBeInTheDocument();
    expect(screen.queryByText("Live role")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Actions for Draft role" }));
    await userEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Publish" }));
    expect(mockedJobs.list).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: /^Draft/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps the latched default after publishing the first draft in a drafts-only workspace", async () => {
    const DRAFT_B = "44444444-4444-4444-4444-444444444444";
    mockedJobs.list.mockResolvedValueOnce([
      makeJob({ id: DRAFT_ID, title: "Draft role", status: "draft" }),
      makeJob({ id: DRAFT_B, title: "Second draft", status: "draft" }),
    ]);
    mockedJobs.list.mockResolvedValueOnce([
      makeJob({ id: DRAFT_ID, title: "Draft role", status: "published" }),
      makeJob({ id: DRAFT_B, title: "Second draft", status: "draft" }),
    ]);
    mockedJobs.publish.mockResolvedValue(makeJob({ id: DRAFT_ID, status: "published" }));
    render(<JobsPage />);
    await screen.findByText("Second draft");
    expect(screen.getByRole("button", { name: "All · 2" })).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(screen.getByRole("button", { name: "Actions for Draft role" }));
    await userEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Publish" }));
    expect(await screen.findByRole("button", { name: "Open · 1" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "All · 2" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Second draft")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("maps filters to and from the URL vocabulary", () => {
    expect(filterFromParam("open")).toBe("published");
    expect(filterFromParam("all")).toBe("all");
    expect(filterFromParam("")).toBeNull();
    expect(filterFromParam(null)).toBeNull();
    expect(filterFromParam("bogus")).toBeNull();
    expect(paramFromFilter("published")).toBe("open");
    expect(defaultFilter([makeJob({ status: "draft" })])).toBe("all");
    expect(
      defaultFilter([makeJob({ status: "draft" }), makeJob({ status: "published" })]),
    ).toBe("published");
  });

  it("filters by search query across title and tags", async () => {
    search = new URLSearchParams("status=all");
    render(<JobsPage />);
    await screen.findByText("Live role");

    await userEvent.type(screen.getByRole("textbox", { name: "Search jobs" }), "draft ro");
    expect(screen.getByText("Draft role")).toBeInTheDocument();
    expect(screen.queryByText("Live role")).not.toBeInTheDocument();

    await userEvent.clear(screen.getByRole("textbox", { name: "Search jobs" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Search jobs" }), "python");
    expect(screen.getByText("Live role")).toBeInTheDocument();
    expect(screen.queryByText("Draft role")).not.toBeInTheDocument();
  });

  it("links the applicant count and the New count into the applicants list", async () => {
    search = new URLSearchParams("status=all");
    render(<JobsPage />);
    const row = (await screen.findByText("Live role")).closest("tr")!;
    expect(await within(row).findByRole("link", { name: "12 applicants for Live role" })).toHaveAttribute(
      "href",
      `/admin/applicants?job=${LIVE_ID}`,
    );
    const inNew = within(row).getByRole("link", { name: "7 in New for Live role" });
    expect(inNew).toHaveTextContent("7 in New");
    expect(inNew).toHaveAttribute("href", `/admin/applicants?job=${LIVE_ID}&stage=new`);
    expect(inNew.className).not.toMatch(/(^|\s)text-accent-text|font-semibold/);
    expect(within(row).queryByText(/\+7/)).not.toBeInTheDocument();

    // nothing to open behind a zero
    const draftRow = screen.getByText("Draft role").closest("tr")!;
    expect(within(draftRow).getAllByRole("cell")[2]).toHaveTextContent(/^0$/);
    expect(within(draftRow).queryByRole("link", { name: /applicant/ })).not.toBeInTheDocument();

    const closedRow = screen.getByText("Old role").closest("tr")!;
    expect(within(closedRow).getByText("3")).toBeInTheDocument();
    expect(within(closedRow).queryByText(/in New/)).not.toBeInTheDocument();
  });

  it("shows when a live role closes and nothing for roles that are not live", async () => {
    mockedJobs.list.mockResolvedValue([
      makeJob({ id: LIVE_ID, title: "Live role", closes_at: inDays(3) }),
      makeJob({ id: DRAFT_ID, title: "Draft role", status: "draft", closes_at: inDays(3) }),
    ]);
    search = new URLSearchParams("status=all");
    render(<JobsPage />);
    const row = (await screen.findByText("Live role")).closest("tr")!;
    expect(within(row).getByText("in 3 days")).toBeInTheDocument();
    const draftRow = screen.getByText("Draft role").closest("tr")!;
    expect(within(draftRow).queryByText("in 3 days")).not.toBeInTheDocument();
  });

  it("orders live roles first, closing soonest on top, until a header is clicked", async () => {
    const LIVE_B = "44444444-4444-4444-4444-444444444444";
    mockedJobs.list.mockResolvedValue([
      makeJob({ id: CLOSED_ID, title: "Old role", status: "closed" }),
      makeJob({ id: LIVE_ID, title: "Live role", published_at: "2026-07-12T00:00:00Z" }),
      makeJob({ id: DRAFT_ID, title: "Draft role", status: "draft" }),
      makeJob({
        id: LIVE_B,
        title: "Closing role",
        closes_at: inDays(2),
        published_at: "2026-07-01T00:00:00Z",
      }),
    ]);
    mockedStats.overview.mockResolvedValue(
      makeOverview([
        { job_id: LIVE_ID, title: "Live role", status: "published", applications: 12, new: 7, views_30d: 1 },
        { job_id: LIVE_B, title: "Closing role", status: "published", applications: 40, new: 0, views_30d: 1 },
        { job_id: CLOSED_ID, title: "Old role", status: "closed", applications: 3, new: 0, views_30d: 1 },
        { job_id: DRAFT_ID, title: "Draft role", status: "draft", applications: 0, new: 0, views_30d: 0 },
      ]),
    );
    search = new URLSearchParams("status=all");
    render(<JobsPage />);
    await screen.findByText("Live role");
    expect(titles()).toEqual(["Closing role", "Live role", "Draft role", "Old role"]);

    const applicantsHeader = screen.getByRole("columnheader", { name: "Applicants" });
    expect(applicantsHeader).not.toHaveAttribute("aria-sort");
    await within(applicantsHeader).findByRole("button");
    await screen.findByRole("link", { name: "40 applicants for Closing role" });

    await userEvent.click(within(applicantsHeader).getByRole("button", { name: "Applicants" }));
    expect(applicantsHeader).toHaveAttribute("aria-sort", "descending");
    expect(titles()).toEqual(["Closing role", "Live role", "Old role", "Draft role"]);

    await userEvent.click(within(applicantsHeader).getByRole("button", { name: "Applicants" }));
    expect(applicantsHeader).toHaveAttribute("aria-sort", "ascending");
    expect(titles()).toEqual(["Draft role", "Old role", "Live role", "Closing role"]);

    const postedHeader = screen.getByRole("columnheader", { name: "Posted" });
    await userEvent.click(within(postedHeader).getByRole("button", { name: "Posted" }));
    expect(postedHeader).toHaveAttribute("aria-sort", "descending");
    expect(applicantsHeader).not.toHaveAttribute("aria-sort");
    // never posted goes last
    expect(titles().slice(0, 2)).toEqual(["Live role", "Closing role"]);

    const closesHeader = screen.getByRole("columnheader", { name: "Closes" });
    await userEvent.click(within(closesHeader).getByRole("button", { name: "Closes" }));
    expect(closesHeader).toHaveAttribute("aria-sort", "ascending");
    expect(titles()[0]).toBe("Closing role");
  });

  it("sums up live roles in a line whose counts filter the list", async () => {
    const LIVE_B = "44444444-4444-4444-4444-444444444444";
    mockedJobs.list.mockResolvedValue([
      makeJob({ id: LIVE_ID, title: "Live role" }),
      makeJob({
        id: LIVE_B,
        title: "Closing role",
        closes_at: inDays(5),
        quiz_config: { ...makeJob({}).quiz_config, enabled: true },
      }),
      makeJob({ id: DRAFT_ID, title: "Draft role", status: "draft", closes_at: inDays(1) }),
    ]);
    search = new URLSearchParams("status=all");
    render(<JobsPage />);
    await screen.findByText("Live role");

    const noQuiz = screen.getByRole("button", { name: "1 live role has no quiz" });
    const closing = screen.getByRole("button", { name: "1 closes this week" });
    expect(noQuiz).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(closing);
    expect(closing).toHaveAttribute("aria-pressed", "true");
    expect(titles()).toEqual(["Closing role"]);
    expect(screen.getByRole("button", { name: /^Open/ })).toHaveAttribute("aria-pressed", "true");
    expect(replace).toHaveBeenLastCalledWith("/admin/jobs?status=open", { scroll: false });

    await userEvent.click(noQuiz);
    expect(titles()).toEqual(["Live role"]);

    await userEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(titles()).toEqual(["Closing role", "Live role"]);
    expect(screen.queryByRole("button", { name: "Show all" })).not.toBeInTheDocument();
  });

  it("keeps the skeleton until the applicant counts arrive, then shows rows and summary together", async () => {
    let resolveCounts: (value: StatsOverview) => void = () => {};
    mockedStats.overview.mockReturnValue(
      new Promise<StatsOverview>((resolve) => {
        resolveCounts = resolve;
      }),
    );
    mockedJobs.list.mockResolvedValue([makeJob({ id: LIVE_ID, title: "Live role" })]);
    render(<JobsPage />);
    // the pills count the jobs already, the rows and the summary wait
    expect(await screen.findByRole("button", { name: "All · 1" })).toBeInTheDocument();
    expect(screen.queryByText("Live role")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /no quiz/ })).not.toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();

    resolveCounts(makeOverview([]));
    expect(await screen.findByText("Live role")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "1 live role has no quiz" })).toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it("shows the rows without counts when the counts fail", async () => {
    mockedStats.overview.mockRejectedValue(new Error("down"));
    render(<JobsPage />);
    expect(await screen.findByText("Live role")).toBeInTheDocument();
    expect(screen.getByText(/Counts unavailable/)).toBeInTheDocument();
  });

  it("has no summary line when nothing needs saying", async () => {
    render(<JobsPage />);
    await screen.findByText("Live role");
    expect(screen.queryByRole("button", { name: /no quiz|this week/ })).not.toBeInTheDocument();
  });

  it("reads the search from ?q= and keeps it in the URL next to the status", async () => {
    search = new URLSearchParams("status=all&q=draft");
    render(<JobsPage />);
    expect(await screen.findByText("Draft role")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Search jobs" })).toHaveValue("draft");
    expect(screen.queryByText("Live role")).not.toBeInTheDocument();

    await userEvent.type(screen.getByRole("textbox", { name: "Search jobs" }), " r");
    expect(replace).toHaveBeenLastCalledWith("/admin/jobs?status=all&q=draft+r", { scroll: false });

    await userEvent.click(screen.getByRole("button", { name: /^Closed/ }));
    expect(replace).toHaveBeenLastCalledWith("/admin/jobs?status=closed&q=draft+r", {
      scroll: false,
    });

    await userEvent.clear(screen.getByRole("textbox", { name: "Search jobs" }));
    expect(replace).toHaveBeenLastCalledWith("/admin/jobs?status=closed", { scroll: false });
  });

  it("does not write a status the user never chose when they search", async () => {
    render(<JobsPage />);
    await screen.findByText("Live role");
    await userEvent.type(screen.getByRole("textbox", { name: "Search jobs" }), "l");
    expect(replace).toHaveBeenLastCalledWith("/admin/jobs?q=l", { scroll: false });
  });

  it("labels each row Open, Draft or Closed instead of the raw status", async () => {
    search = new URLSearchParams("status=all");
    render(<JobsPage />);
    const live = (await screen.findByText("Live role")).closest("tr")!;
    expect(within(live).getByText("Open")).toBeInTheDocument();
    expect(within(live).queryByText("published")).not.toBeInTheDocument();
    expect(within(screen.getByText("Draft role").closest("tr")!).getByText("Draft")).toBeInTheDocument();
    const closed = within(screen.getByText("Old role").closest("tr")!).getByText("Closed");
    expect(closed.className).not.toMatch(/amber/);
  });

  it("shows assessment chips: config summary, no-quiz nudge, off", async () => {
    search = new URLSearchParams("status=all");
    render(<JobsPage />);
    const live = (await screen.findByText("Live role")).closest("tr")!;
    expect(within(live).getByText("12 questions · 25s each")).toBeInTheDocument();

    const draft = screen.getByText("Draft role").closest("tr")!;
    expect(within(draft).getByText("quiz off")).toBeInTheDocument();
  });

  it("shows the amber no-quiz nudge for published jobs without assessment", async () => {
    mockedJobs.list.mockResolvedValue([
      makeJob({ id: LIVE_ID, title: "Live role", status: "published" }),
    ]);
    render(<JobsPage />);
    const row = (await screen.findByText("Live role")).closest("tr")!;
    expect(within(row).getByText("no quiz yet")).toBeInTheDocument();
  });

  it("shows tag chips with overflow counter and posted date", async () => {
    search = new URLSearchParams("status=all");
    render(<JobsPage />);
    const row = (await screen.findByText("Live role")).closest("tr")!;
    expect(within(row).getByText("python")).toBeInTheDocument();
    expect(within(row).getByText("+1")).toBeInTheDocument();
    expect(within(row).getByText("Jul 12")).toBeInTheDocument();
  });

  it("publishes a draft from the row actions menu", async () => {
    search = new URLSearchParams("status=all");
    mockedJobs.publish.mockResolvedValue(makeJob({ id: DRAFT_ID, status: "published" }));
    render(<JobsPage />);
    await screen.findByText("Draft role");

    await userEvent.click(screen.getByRole("button", { name: "Actions for Draft role" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Overview" })).toHaveAttribute(
      "href",
      `/admin/jobs/${DRAFT_ID}`,
    );
    expect(within(menu).getByRole("menuitem", { name: "Edit" })).toHaveAttribute(
      "href",
      `/admin/jobs/${DRAFT_ID}/edit`,
    );
    expect(within(menu).getByRole("menuitem", { name: "Delete" })).toBeInTheDocument();

    await userEvent.click(within(menu).getByRole("menuitem", { name: "Publish" }));
    expect(mockedJobs.publish).toHaveBeenCalledWith(DRAFT_ID);
    // menu closes and jobs reload after the action
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(mockedJobs.list).toHaveBeenCalledTimes(2);
  });

  it("offers Close instead of Publish for published jobs", async () => {
    render(<JobsPage />);
    await screen.findByText("Live role");

    await userEvent.click(screen.getByRole("button", { name: "Actions for Live role" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Close" })).toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: "Publish" })).not.toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: "Delete" })).not.toBeInTheDocument();
  });

  it("closes a live job only after Confirm, naming the job and its applicants", async () => {
    mockedJobs.close.mockResolvedValue(makeJob({ id: LIVE_ID, status: "closed" }));
    render(<JobsPage />);
    const row = (await screen.findByText("Live role")).closest("tr")!;
    await within(row).findByText("12");

    await userEvent.click(screen.getByRole("button", { name: "Actions for Live role" }));
    await userEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Close" }));
    expect(mockedJobs.close).not.toHaveBeenCalled();

    const dialog = await screen.findByRole("dialog", { name: "Close Live role?" });
    expect(dialog).toHaveTextContent(
      "Stops new applications and removes it from the careers page and Google Jobs. The 12 applicants stay in your pipeline.",
    );
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();

    await userEvent.click(within(dialog).getByRole("button", { name: "Close job" }));
    expect(mockedJobs.close).toHaveBeenCalledWith(LIVE_ID);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mockedJobs.list).toHaveBeenCalledTimes(2);
  });

  it("deletes a draft only after Confirm", async () => {
    search = new URLSearchParams("status=all");
    mockedJobs.delete.mockResolvedValue(undefined);
    render(<JobsPage />);
    await screen.findByText("Draft role");

    await userEvent.click(screen.getByRole("button", { name: "Actions for Draft role" }));
    await userEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Delete" }));
    expect(mockedJobs.delete).not.toHaveBeenCalled();

    const dialog = await screen.findByRole("dialog", { name: "Delete draft Draft role?" });
    expect(dialog).toHaveTextContent("This cannot be undone.");
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();

    await userEvent.click(within(dialog).getByRole("button", { name: "Delete draft" }));
    expect(mockedJobs.delete).toHaveBeenCalledWith(DRAFT_ID);
    expect(mockedJobs.list).toHaveBeenCalledTimes(2);
  });

  it("calls nothing when the confirm is dismissed with Escape or Cancel", async () => {
    search = new URLSearchParams("status=all");
    render(<JobsPage />);
    await screen.findByText("Draft role");

    await userEvent.click(screen.getByRole("button", { name: "Actions for Draft role" }));
    await userEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Delete" }));
    await screen.findByRole("dialog");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Actions for Live role" }));
    await userEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Close" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    expect(mockedJobs.delete).not.toHaveBeenCalled();
    expect(mockedJobs.close).not.toHaveBeenCalled();
    expect(mockedJobs.list).toHaveBeenCalledTimes(1);
  });

  it("says counts are unavailable when stats fail, and Retry loads them", async () => {
    mockedStats.overview.mockRejectedValueOnce(new Error("boom"));
    render(<JobsPage />);
    const row = (await screen.findByText("Live role")).closest("tr")!;
    expect(await screen.findByText(/Counts unavailable/)).toBeInTheDocument();
    // the count cells stay blank: a dash would read like the drafts' zero.
    // Dashes are left to dates that do not apply: never posted, no closing day.
    const [, , applicantsCell, viewsCell] = within(row).getAllByRole("cell");
    expect(applicantsCell).toHaveTextContent(/^$/);
    expect(viewsCell).toHaveTextContent(/^$/);
    expect(within(row).queryByText("\u2014")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await within(row).findByText("12")).toBeInTheDocument();
    expect(screen.queryByText(/Counts unavailable/)).not.toBeInTheDocument();
    expect(mockedJobs.list).toHaveBeenCalledTimes(1);
  });

  it("shows no counts note when stats load", async () => {
    render(<JobsPage />);
    const row = (await screen.findByText("Live role")).closest("tr")!;
    await within(row).findByText("12");
    expect(screen.queryByText(/Counts unavailable/)).not.toBeInTheDocument();
  });

  it("opens the copy's edit page after Duplicate", async () => {
    const COPY_ID = "44444444-4444-4444-4444-444444444444";
    mockedJobs.duplicate.mockResolvedValue(
      makeJob({ id: COPY_ID, title: "Live role (copy)", status: "draft" }),
    );
    render(<JobsPage />);
    await screen.findByText("Live role");

    await userEvent.click(screen.getByRole("button", { name: "Actions for Live role" }));
    await userEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Duplicate" }));
    expect(mockedJobs.duplicate).toHaveBeenCalledWith(LIVE_ID);
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/admin/jobs/${COPY_ID}/edit`));
  });

  it("stays on the list with the error when Duplicate fails", async () => {
    mockedJobs.duplicate.mockRejectedValue(new Error("Could not duplicate"));
    render(<JobsPage />);
    await screen.findByText("Live role");

    await userEvent.click(screen.getByRole("button", { name: "Actions for Live role" }));
    await userEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Duplicate" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not duplicate");
    expect(push).not.toHaveBeenCalled();
  });

  it("says a job closed under the Open filter and links to it", async () => {
    mockedJobs.close.mockResolvedValue(makeJob({ id: LIVE_ID, status: "closed" }));
    render(<JobsPage />);
    await screen.findByText("Live role");
    // after the close the reload returns the job as closed: gone from Open
    mockedJobs.list.mockResolvedValue([
      makeJob({ id: LIVE_ID, title: "Live role", status: "closed" }),
      makeJob({ id: "55555555-5555-5555-5555-555555555555", title: "Other role", status: "published" }),
    ]);

    await userEvent.click(screen.getByRole("button", { name: "Actions for Live role" }));
    await userEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Close" }));
    await userEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Close job" }),
    );

    const toast = await screen.findByText("Live role is now closed.");
    expect(toast.closest('[role="status"]')).not.toBeNull();
    await screen.findByText("Other role");
    expect(screen.queryByRole("link", { name: "Live role" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "View job" }));
    expect(push).toHaveBeenCalledWith(`/admin/jobs/${LIVE_ID}`);
  });

  it("says a draft is now open after Publish", async () => {
    search = new URLSearchParams("status=draft");
    mockedJobs.publish.mockResolvedValue(makeJob({ id: DRAFT_ID, status: "published" }));
    render(<JobsPage />);
    await screen.findByText("Draft role");

    await userEvent.click(screen.getByRole("button", { name: "Actions for Draft role" }));
    await userEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Publish" }));
    expect(await screen.findByText("Draft role is now open.")).toBeInTheDocument();
  });

  it("shows no toast when the action fails or after deleting a draft", async () => {
    search = new URLSearchParams("status=all");
    mockedJobs.publish.mockRejectedValue(new Error("Nope"));
    mockedJobs.delete.mockResolvedValue(undefined);
    render(<JobsPage />);
    await screen.findByText("Draft role");

    await userEvent.click(screen.getByRole("button", { name: "Actions for Draft role" }));
    await userEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Publish" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nope");
    expect(screen.queryByText(/is now/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Actions for Draft role" }));
    await userEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Delete" }));
    await userEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete draft" }),
    );
    await waitFor(() => expect(mockedJobs.list).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/is now/)).not.toBeInTheDocument();
  });

  it("shows counted views for the last 30 days per job", async () => {
    search = new URLSearchParams("status=all");
    render(<JobsPage />);
    const row = (await screen.findByText("Live role")).closest("tr")!;
    expect(screen.getByRole("columnheader", { name: "Views · 30d" })).toBeInTheDocument();
    expect(await within(row).findByText("1,340")).toBeInTheDocument();
    const closedRow = screen.getByText("Old role").closest("tr")!;
    expect(within(closedRow).getByText("25")).toBeInTheDocument();
    const draftRow = screen.getByText("Draft role").closest("tr")!;
    expect(within(draftRow).getAllByText("0").length).toBeGreaterThanOrEqual(1);
  });

  describe("under the md breakpoint", () => {
    function stubViewport(narrow: boolean) {
      vi.stubGlobal(
        "matchMedia",
        vi.fn((query: string) => ({
          matches: narrow,
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        })),
      );
    }

    afterEach(() => vi.unstubAllGlobals());

    it("lists one card per role in place of the table", async () => {
      stubViewport(true);
      search = new URLSearchParams("status=all");
      render(<JobsPage />);
      await screen.findByText("Live role");

      expect(window.matchMedia).toHaveBeenCalledWith("(max-width: 767.98px)");
      expect(screen.queryByRole("table")).not.toBeInTheDocument();
      const cards = within(screen.getByRole("list", { name: "Jobs" })).getAllByRole("listitem");
      expect(cards).toHaveLength(3);

      const live = within(cards[0]);
      expect(live.getByRole("link", { name: "Live role" })).toHaveAttribute(
        "href",
        `/admin/jobs/${LIVE_ID}`,
      );
      expect(live.getByText("Open")).toBeInTheDocument();
      expect(await live.findByRole("link", { name: "12 applicants" })).toHaveAttribute(
        "href",
        `/admin/applicants?job=${LIVE_ID}`,
      );
      expect(live.getByRole("link", { name: "7 in New" })).toHaveAttribute(
        "href",
        `/admin/applicants?job=${LIVE_ID}&stage=new`,
      );
      expect(live.getByText("12 questions · 25s each")).toBeInTheDocument();

      const draft = within(cards[1]);
      expect(draft.getByText("0 applicants")).toBeInTheDocument();
      expect(draft.queryByRole("link", { name: /applicant/ })).not.toBeInTheDocument();
      expect(draft.getByText("quiz off")).toBeInTheDocument();
    });

    it("leaves the applicant count out of a card until counts load", async () => {
      stubViewport(true);
      search = new URLSearchParams("status=all");
      mockedStats.overview.mockRejectedValue(new Error("down"));
      render(<JobsPage />);
      await screen.findByText("Live role");
      expect(await screen.findByText(/Counts unavailable/)).toBeInTheDocument();
      expect(screen.queryByText(/applicants?$/)).not.toBeInTheDocument();
    });

    it("runs row actions from a card", async () => {
      stubViewport(true);
      search = new URLSearchParams("status=all");
      mockedJobs.close.mockResolvedValue(makeJob({ id: LIVE_ID, status: "closed" }));
      render(<JobsPage />);
      await screen.findByRole("link", { name: "12 applicants" });

      await userEvent.click(screen.getByRole("button", { name: "Actions for Live role" }));
      await userEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Close" }));
      const dialog = await screen.findByRole("dialog");
      expect(dialog).toHaveTextContent("12");
      await userEvent.click(within(dialog).getByRole("button", { name: /^Close/ }));
      await waitFor(() => expect(mockedJobs.close).toHaveBeenCalledWith(LIVE_ID));
    });

    it("keeps the table at md and wider", async () => {
      stubViewport(false);
      search = new URLSearchParams("status=all");
      render(<JobsPage />);
      await screen.findByText("Live role");
      expect(screen.getByRole("table")).toBeInTheDocument();
      expect(screen.queryByRole("list", { name: "Jobs" })).not.toBeInTheDocument();
    });
  });

  describe("empty, no-match and load-error states", () => {
    it("says the jobs could not load without the API's words, and Retry loads them", async () => {
      mockedJobs.list.mockRejectedValueOnce(new Error("500 Internal Server Error: db down"));
      mockedStats.overview.mockRejectedValueOnce(new Error("500 too"));
      const { container } = render(<JobsPage />);

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("Couldn't load jobs.");
      expect(alert).toHaveClass("text-danger");
      expect(screen.queryByText(/Internal Server Error|db down/)).not.toBeInTheDocument();
      // no skeleton left spinning under the error, and one Retry, not two
      expect(container.querySelector('[aria-busy="true"]')).toBeNull();
      expect(screen.queryByText(/Counts unavailable/)).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Retry" }));
      expect(await screen.findByText("Live role")).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(mockedJobs.list).toHaveBeenCalledTimes(2);
    });

    it("keeps the list when a later reload fails", async () => {
      mockedJobs.publish.mockResolvedValue(makeJob({ id: DRAFT_ID, status: "published" }));
      search = new URLSearchParams("status=all");
      render(<JobsPage />);
      await screen.findByText("Draft role");
      mockedJobs.list.mockRejectedValueOnce(new Error("gateway timeout"));

      await userEvent.click(screen.getByRole("button", { name: "Actions for Draft role" }));
      await userEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Publish" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load jobs.");
      expect(screen.getByText("Draft role")).toBeInTheDocument();
      expect(screen.queryByText(/gateway timeout/)).not.toBeInTheDocument();
    });

    it("names the empty status pill and shows all jobs in one click", async () => {
      mockedJobs.list.mockResolvedValue([
        makeJob({ id: LIVE_ID, title: "Live role", status: "published" }),
      ]);
      search = new URLSearchParams("status=closed");
      render(<JobsPage />);

      expect(await screen.findByText("No closed jobs.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Show all jobs" }));
      expect(screen.getByText("Live role")).toBeInTheDocument();
      expect(replace).toHaveBeenLastCalledWith("/admin/jobs?status=all", { scroll: false });
    });

    it("names the search that found nothing and clears it in one click", async () => {
      search = new URLSearchParams("status=all&q=kotlin");
      render(<JobsPage />);

      expect(await screen.findByText('No jobs match "kotlin".')).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /all jobs/ })).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
      expect(screen.getByText("Live role")).toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "Search jobs" })).toHaveValue("");
      expect(replace).toHaveBeenLastCalledWith("/admin/jobs?status=all", { scroll: false });
    });

    it("offers the other pills when the search only misses under this one", async () => {
      search = new URLSearchParams("status=open&q=draft");
      render(<JobsPage />);

      expect(await screen.findByText('No open jobs match "draft".')).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Clear search" })).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Search all jobs" }));
      expect(screen.getByText("Draft role")).toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "Search jobs" })).toHaveValue("draft");
    });

    it("does not offer to widen a search that matches nothing anywhere", async () => {
      search = new URLSearchParams("status=open&q=kotlin");
      render(<JobsPage />);

      expect(await screen.findByText('No open jobs match "kotlin".')).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Search all jobs" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Clear search" })).toBeInTheDocument();
    });

    it("greets a workspace with no jobs with what a job is and where to start", async () => {
      mockedJobs.list.mockResolvedValue([]);
      mockedStats.overview.mockResolvedValue(makeOverview([]));
      render(<JobsPage />);

      const heading = await screen.findByRole("heading", { name: "No jobs yet" });
      const card = within(heading.parentElement!);
      expect(card.getByText(/role on your careers page.*quiz/i)).toBeInTheDocument();
      expect(card.getByRole("link", { name: "Create job" })).toHaveAttribute("href", "/admin/jobs/new");
      expect(card.getByRole("link", { name: "Browse the question library" })).toHaveAttribute(
        "href",
        "/admin/questions",
      );
      // an empty workspace is not a search with no hits
      expect(screen.queryByText(/^No jobs\.$|match/)).not.toBeInTheDocument();
    });

    it("keeps the first-run card even when the URL carries a search", async () => {
      mockedJobs.list.mockResolvedValue([]);
      search = new URLSearchParams("q=kotlin");
      render(<JobsPage />);

      expect(await screen.findByRole("heading", { name: "No jobs yet" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();
    });
  });
});
