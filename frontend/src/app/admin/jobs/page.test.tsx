import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

  it("renders applicant counts with the new-applicants accent", async () => {
    search = new URLSearchParams("status=all");
    render(<JobsPage />);
    const row = (await screen.findByText("Live role")).closest("tr")!;
    expect(within(row).getByText("12")).toBeInTheDocument();
    expect(within(row).getByText("+7 new")).toBeInTheDocument();

    const closedRow = screen.getByText("Old role").closest("tr")!;
    expect(within(closedRow).getByText("3")).toBeInTheDocument();
    expect(within(closedRow).queryByText(/new/)).not.toBeInTheDocument();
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
    // The only dash left is the posted date of a job that never went live.
    expect(within(row).queryByText("-")).not.toBeInTheDocument();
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
});
