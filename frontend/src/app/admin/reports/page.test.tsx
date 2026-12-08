import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { reportsFixture } from "@/components/reports/reportsFixture";
import { api, stats, type JobOut, type ReportsOut, type StatsOverview } from "@/lib/api";

import ReportsPage from "./page";

let search = new URLSearchParams();
const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/reports",
  useRouter: () => ({ push: vi.fn(), replace }),
  useSearchParams: () => search,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: { ...original.api, jobs: { ...original.api.jobs, get: vi.fn() } },
    stats: { overview: vi.fn(), board: vi.fn(), reports: vi.fn() },
  };
});

const mocked = vi.mocked(stats);
const mockedJobs = vi.mocked(api.jobs);

const overview = {
  per_job: [
    { job_id: "j-draft", title: "Draft role", status: "draft", applications: 0, new: 0, views_30d: 0 },
    { job_id: "j-1", title: "Backend Engineer", status: "published", applications: 5, new: 1, views_30d: 0 },
  ],
} as unknown as StatsOverview;

beforeEach(() => {
  vi.clearAllMocks();
  search = new URLSearchParams();
  mocked.overview.mockResolvedValue(overview);
  mocked.reports.mockResolvedValue(reportsFixture);
  mockedJobs.get.mockResolvedValue({ id: "j-1", score_line: null } as unknown as JobOut);
});

describe("ReportsPage", () => {
  it("reads period and job from the URL and updates them", async () => {
    search = new URLSearchParams("period=12m&job=j-1");
    render(<ReportsPage />);
    await screen.findByRole("heading", { name: "Funnel" });
    expect(mocked.reports).toHaveBeenCalledWith({ period: "12m", job_id: "j-1" });
    expect(screen.getByRole("radio", { name: "12 months" })).toBeChecked();

    await userEvent.click(screen.getByRole("radio", { name: "30 days" }));
    expect(replace).toHaveBeenCalledWith("/admin/reports?period=30d&job=j-1", { scroll: false });
  });

  it("defaults to 90 days and all jobs, keeping the URL clean", async () => {
    render(<ReportsPage />);
    await screen.findByRole("heading", { name: "Funnel" });
    expect(mocked.reports).toHaveBeenCalledWith({ period: "90d", job_id: undefined });
    await userEvent.selectOptions(screen.getByLabelText("Job"), "j-1");
    expect(replace).toHaveBeenCalledWith("/admin/reports?job=j-1", { scroll: false });
  });

  it("lists the jobs from the overview, drafts last", async () => {
    render(<ReportsPage />);
    await screen.findByRole("heading", { name: "Funnel" });
    await waitFor(() =>
      expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
        "All jobs",
        "Backend Engineer",
        "Draft role (draft)",
      ]),
    );
  });

  it("keeps the report when the overview fails", async () => {
    mocked.overview.mockRejectedValue(new Error("boom"));
    render(<ReportsPage />);
    await screen.findByRole("heading", { name: "Funnel" });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["All jobs"]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("renders four tiles with deltas and no delta when previous is null", async () => {
    const { unmount } = render(<ReportsPage />);
    const tiles = await screen.findByRole("group", { name: "Headline numbers" });
    expect(within(tiles).getByText("142")).toBeInTheDocument();
    expect(within(tiles).getByText("+18")).toBeInTheDocument();
    expect(within(tiles).getByText("-4")).toBeInTheDocument();
    expect(within(tiles).getByText("+1")).toBeInTheDocument();
    // previous median is null: no delta, the previous n is shown, each note its own token
    expect(within(tiles).getByText("n = 3")).toBeInTheDocument();
    expect(within(tiles).getByText("previous - (n = 2)")).toBeInTheDocument();
    unmount();

    mocked.reports.mockResolvedValue({ ...reportsFixture, period: "all", previous: null });
    render(<ReportsPage />);
    const again = await screen.findByRole("group", { name: "Headline numbers" });
    expect(within(again).queryByText("vs previous")).not.toBeInTheDocument();
    expect(within(again).queryByText(/previous/)).not.toBeInTheDocument();
  });

  it("says no earlier data and draws no delta when the previous period is empty", async () => {
    mocked.reports.mockResolvedValue({
      ...reportsFixture,
      previous: {
        applications: 0,
        reached_interview: 0,
        hires: 0,
        median_time_to_hire_days: null,
        hires_n: 0,
        hire_days: [],
      },
    });
    render(<ReportsPage />);
    const tiles = await screen.findByRole("group", { name: "Headline numbers" });
    expect(within(tiles).getAllByText("no earlier data")).toHaveLength(4);
    expect(within(tiles).getByText("n = 3")).toBeInTheDocument();
    expect(within(tiles).queryByText("vs previous")).not.toBeInTheDocument();
    expect(within(tiles).queryByText("+142")).not.toBeInTheDocument();
  });

  it("hides a 0 vs 0 delta but keeps a real no-change delta", async () => {
    mocked.reports.mockResolvedValue({
      ...reportsFixture,
      cohort: { ...reportsFixture.cohort, hires: 0 },
      previous: { ...reportsFixture.previous!, applications: 142, hires: 0 },
    });
    render(<ReportsPage />);
    const tiles = await screen.findByRole("group", { name: "Headline numbers" });
    // applications 142 vs 142 and reached interview 31 vs 35 compare; hires 0 vs 0 does not
    expect(within(tiles).getAllByText("vs previous")).toHaveLength(2);
    expect(within(tiles).getAllByText("0")).toHaveLength(2); // the hires value and the applications delta
  });

  it("says the comparison is at the same age", async () => {
    render(<ReportsPage />);
    expect(
      await screen.findByText(/Compared with the 90 days before, measured at the same age\./),
    ).toBeInTheDocument();
  });

  it("shows a delta for the median when both are known", async () => {
    mocked.reports.mockResolvedValue({
      ...reportsFixture,
      previous: { ...reportsFixture.previous!, hires_n: 4, median_time_to_hire_days: 30 },
    });
    render(<ReportsPage />);
    const tiles = await screen.findByRole("group", { name: "Headline numbers" });
    expect(within(tiles).getByText("-6 d")).toBeInTheDocument();
  });

  it("shows a dash for a null median", async () => {
    mocked.reports.mockResolvedValue({
      ...reportsFixture,
      cohort: { ...reportsFixture.cohort, median_time_to_hire_days: null, hires_n: 2 },
    });
    render(<ReportsPage />);
    const tiles = await screen.findByRole("group", { name: "Headline numbers" });
    expect(within(tiles).getByText("n = 2")).toBeInTheDocument();
    expect(within(tiles).getByText("previous - (n = 2)")).toBeInTheDocument();
    expect(within(tiles).queryByText("days")).not.toBeInTheDocument();
  });

  it("renders the funnel bars, pass-through text, split counts and the table", async () => {
    render(<ReportsPage />);
    await screen.findByRole("heading", { name: "Funnel" });
    expect(screen.getByRole("img", { name: /^Funnel: Applied 142, 67 percent of decided move on, 38 rejected/ })).toBeInTheDocument();
    expect(screen.getAllByText("View as table", { selector: "summary" }).length).toBeGreaterThan(0);
    expect(screen.getByText("Quiz: 120 invited, 97 completed (81 percent), 14 expired")).toBeInTheDocument();
    expect(screen.getByText("Candidates wait longest in Screening: median 9 days (n = 78).")).toBeInTheDocument();
  });

  it("renders the not-enough-data line for a small cohort", async () => {
    mocked.reports.mockResolvedValue({
      ...reportsFixture,
      diagnosis: ["Not enough data yet (6 applications)"],
    });
    render(<ReportsPage />);
    expect(await screen.findByText("Not enough data yet (6 applications)")).toBeInTheDocument();
  });

  it("renders time in stage with n and oldest live", async () => {
    render(<ReportsPage />);
    expect(await screen.findByText("oldest live candidate: 18 d")).toBeInTheDocument();
    expect(screen.getAllByText("(n = 78)").length).toBeGreaterThan(0);
  });

  it("renders sources with direct first and the interview percent", async () => {
    render(<ReportsPage />);
    await screen.findByRole("heading", { name: "Sources" });
    expect(screen.getByRole("row", { name: "Direct 58 14 24% 2" })).toBeInTheDocument();
  });

  it("moves score distribution and the weekly chart here without a pass line", async () => {
    render(<ReportsPage />);
    expect(await screen.findByRole("img", { name: /^Score distribution/ })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /^Applications per week/ })).toBeInTheDocument();
    expect(screen.queryByText(/pass rate|pass ≥/i)).not.toBeInTheDocument();
  });

  it("shows a loading skeleton, then an error card with our sentence, the detail and Retry", async () => {
    let reject!: (e: Error) => void;
    mocked.reports.mockReturnValue(new Promise<ReportsOut>((_, r) => (reject = r)));
    render(<ReportsPage />);
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    reject(new Error("502 upstream"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load this report.");
    expect(alert).toHaveTextContent("502 upstream");
    expect(within(alert).getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it("Retry asks again and shows the report", async () => {
    mocked.reports.mockRejectedValueOnce(new Error("boom")).mockResolvedValue(reportsFixture);
    render(<ReportsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));
    await screen.findByRole("heading", { name: "Funnel" });
    expect(mocked.reports).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the previous report dimmed and aria-busy while the next one loads", async () => {
    let resolveSecond!: (r: ReportsOut) => void;
    mocked.reports
      .mockResolvedValueOnce(reportsFixture)
      .mockReturnValueOnce(new Promise<ReportsOut>((r) => (resolveSecond = r)));
    const { rerender } = render(<ReportsPage />);
    const tiles = await screen.findByRole("group", { name: "Headline numbers" });
    expect(within(tiles).getByText("142")).toBeInTheDocument();
    search = new URLSearchParams("period=30d");
    rerender(<ReportsPage />);
    const busy = document.querySelector('[aria-busy="true"]');
    expect(busy).not.toBeNull();
    expect(within(busy as HTMLElement).getByRole("group", { name: "Headline numbers" })).toBe(tiles);
    expect(busy!.className).toContain("opacity-60");
    expect(document.querySelector(".animate-pulse")).toBeNull();
    resolveSecond({ ...reportsFixture, cohort: { ...reportsFixture.cohort, applications: 777 } });
    await waitFor(() => expect(within(tiles).getByText("777")).toBeInTheDocument());
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it("says when the job in the URL is not available and offers all jobs", async () => {
    search = new URLSearchParams("job=gone");
    render(<ReportsPage />);
    const notice = await screen.findByRole("status");
    expect(notice).toHaveTextContent("This job is not available");
    expect(screen.queryByRole("heading", { name: "Funnel" })).not.toBeInTheDocument();
    await userEvent.click(within(notice).getByRole("button", { name: "Show all jobs" }));
    expect(replace).toHaveBeenCalledWith("/admin/reports", { scroll: false });
  });

  it("keeps the report for a known job while the overview is unavailable", async () => {
    mocked.overview.mockRejectedValue(new Error("boom"));
    search = new URLSearchParams("job=j-1");
    render(<ReportsPage />);
    await screen.findByRole("heading", { name: "Funnel" });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("shows one empty card for a cohort without applications", async () => {
    mocked.reports.mockResolvedValue({
      ...reportsFixture,
      cohort: { ...reportsFixture.cohort, applications: 0, reached_interview: 0, hires: 0 },
    });
    render(<ReportsPage />);
    expect(await screen.findByText("No applications in the last 90 days.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Headline numbers" })).not.toBeInTheDocument();
    expect(screen.queryByText("Publish a job")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show all time" }));
    expect(replace).toHaveBeenCalledWith("/admin/reports?period=all", { scroll: false });
  });

  it("names the job and offers all jobs when a filtered cohort is empty", async () => {
    search = new URLSearchParams("period=30d&job=j-1");
    mocked.reports.mockResolvedValue({
      ...reportsFixture,
      cohort: { ...reportsFixture.cohort, applications: 0 },
    });
    render(<ReportsPage />);
    expect(await screen.findByText("No applications for this job in the last 30 days.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show all jobs" }));
    expect(replace).toHaveBeenCalledWith("/admin/reports?period=30d", { scroll: false });
  });

  it("points a new workspace at publishing a job, with no Show all time on all time", async () => {
    search = new URLSearchParams("period=all");
    mocked.overview.mockResolvedValue({ per_job: [] } as unknown as StatsOverview);
    mocked.reports.mockResolvedValue({
      ...reportsFixture,
      period: "all",
      previous: null,
      cohort: { ...reportsFixture.cohort, applications: 0 },
    });
    render(<ReportsPage />);
    expect(await screen.findByText("No applications yet.")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Publish a job" })).toHaveAttribute("href", "/admin/jobs/new");
    expect(screen.queryByRole("button", { name: "Show all time" })).not.toBeInTheDocument();
  });

  it("ignores a stale response after the period changes", async () => {
    let resolveFirst!: (r: ReportsOut) => void;
    mocked.reports
      .mockReturnValueOnce(new Promise<ReportsOut>((r) => (resolveFirst = r)))
      .mockResolvedValue({ ...reportsFixture, cohort: { ...reportsFixture.cohort, applications: 777 } });
    const { rerender } = render(<ReportsPage />);
    search = new URLSearchParams("period=30d");
    rerender(<ReportsPage />);
    await screen.findByText("777");
    resolveFirst({ ...reportsFixture, cohort: { ...reportsFixture.cohort, applications: 555 } });
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.getByText("777")).toBeInTheDocument();
    expect(screen.queryByText("555")).not.toBeInTheDocument();
  });
});

describe("ReportsPage score line", () => {
  it("draws the job's score line only with one job filtered and a line set", async () => {
    mockedJobs.get.mockResolvedValue({ id: "j-1", score_line: 60 } as unknown as JobOut);
    search = new URLSearchParams("job=j-1");
    render(<ReportsPage />);
    await screen.findByRole("heading", { name: "Funnel" });
    expect(mockedJobs.get).toHaveBeenCalledWith("j-1");
    expect(await screen.findByTestId("score-line-marker")).toBeInTheDocument();
    expect(screen.getByText("score line 60 (visual only)")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "oldest live candidate: 18 d" })).toHaveAttribute(
      "href",
      "/admin/applicants?job=j-1&stage=screening&sort=stage_age_desc",
    );
  });

  it("draws no line for all jobs, even when a job has one", async () => {
    mockedJobs.get.mockResolvedValue({ id: "j-1", score_line: 60 } as unknown as JobOut);
    render(<ReportsPage />);
    await screen.findByRole("heading", { name: "Funnel" });
    expect(mockedJobs.get).not.toHaveBeenCalled();
    expect(screen.queryByTestId("score-line-marker")).not.toBeInTheDocument();
  });

  it("draws no line when the filtered job has none or cannot be read", async () => {
    search = new URLSearchParams("job=j-1");
    const { unmount } = render(<ReportsPage />);
    await screen.findByRole("heading", { name: "Funnel" });
    await waitFor(() => expect(mockedJobs.get).toHaveBeenCalledWith("j-1"));
    expect(screen.queryByTestId("score-line-marker")).not.toBeInTheDocument();
    unmount();

    mockedJobs.get.mockRejectedValue(new Error("boom"));
    render(<ReportsPage />);
    await screen.findByRole("heading", { name: "Funnel" });
    expect(screen.queryByTestId("score-line-marker")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
