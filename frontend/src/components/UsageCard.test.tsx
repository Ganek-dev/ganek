import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { companyApi, type CompanyAdmin, type UsageOut } from "@/lib/api";

import { UsageCard } from "./UsageCard";

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    companyApi: { ...original.companyApi, get: vi.fn(), usage: vi.fn() },
  };
});

const mocked = vi.mocked(companyApi);

const company: CompanyAdmin = {
  screening_questions: [],
  slug: "acme",
  name: "Acme",
  description: "",
  mode: "multi",
  smtp_configured: true,
  logo_url: null,
  website: null,
  socials: {},
  theme: {},
  settings: {},
};

const usage: UsageOut = {
  emails_today: 12,
  emails_per_day_limit: 500,
  applications_this_hour: 0,
  applications_per_hour_limit: 100,
  active_jobs: 3,
  active_jobs_limit: 50,
  warnings: [],
};

describe("UsageCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.get.mockResolvedValue(company);
    mocked.usage.mockResolvedValue(usage);
  });

  it("shows the three counters against their limits in multi mode", async () => {
    render(<UsageCard />);
    expect(await screen.findByRole("heading", { name: "Usage and limits" })).toBeInTheDocument();
    expect(screen.getByText("Open jobs")).toBeInTheDocument();
    expect(screen.getByText("3 of 50")).toBeInTheDocument();
    expect(screen.getByText("Applications this hour")).toBeInTheDocument();
    expect(screen.getByText("0 of 100")).toBeInTheDocument();
    expect(screen.getByText("Candidate emails today")).toBeInTheDocument();
    expect(screen.getByText("12 of 500")).toBeInTheDocument();
    // meters are real progressbars so the fill is queryable, not decoration
    expect(screen.getByRole("progressbar", { name: "Open jobs" })).toHaveAttribute(
      "aria-valuenow",
      "3",
    );
  });

  it("holds last visit's height while loading, then remembers what it rendered", async () => {
    window.localStorage.setItem("ganek.reserve.usage-card.l", "148");
    try {
      render(<UsageCard />);
      expect(screen.getByTestId("usage-card-reserved")).toHaveStyle({ height: "148px" });
      expect(await screen.findByTestId("usage-card")).toBeInTheDocument();
      expect(screen.queryByTestId("usage-card-reserved")).not.toBeInTheDocument();
      // jsdom lays nothing out, so the remembered height is rewritten as 0
      await waitFor(() =>
        expect(window.localStorage.getItem("ganek.reserve.usage-card.l")).toBe("0"),
      );
    } finally {
      window.localStorage.clear();
    }
  });

  it("reserves nothing when the card was not shown last time", () => {
    render(<UsageCard />);
    expect(screen.queryByTestId("usage-card-reserved")).not.toBeInTheDocument();
  });

  it("says no limit for a guard that is off", async () => {
    mocked.usage.mockResolvedValue({ ...usage, emails_per_day_limit: 0 });
    render(<UsageCard />);
    expect(await screen.findByText("No limit (12 today)")).toBeInTheDocument();
    expect(
      screen.queryByRole("progressbar", { name: "Candidate emails today" }),
    ).not.toBeInTheDocument();
  });

  it("reads an unlimited job count as a count, not a fraction", async () => {
    mocked.usage.mockResolvedValue({ ...usage, active_jobs: 1, active_jobs_limit: 0 });
    render(<UsageCard />);
    expect(await screen.findByText("No limit (1 open)")).toBeInTheDocument();
  });

  it("has no status line while every counter is under its limit", async () => {
    render(<UsageCard />);
    expect(await screen.findByTestId("usage-card")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByText(/Past a limit, candidates see/)).toBeInTheDocument();
  });

  it("says what candidates see, until when and who can change it at the application limit", async () => {
    mocked.usage.mockResolvedValue({ ...usage, applications_this_hour: 100 });
    render(<UsageCard />);
    const status = await screen.findByRole("status");
    expect(screen.getByText("100 of 100")).toBeInTheDocument();
    // the reset is the next full hour, shown in the reader's own clock
    expect(status).toHaveTextContent(/Applications are paused until \d{1,2}[:.]00/);
    expect(status).toHaveTextContent(
      'Candidates who try to apply see "This employer has reached its limit for now - please try again later".',
    );
    expect(status).toHaveTextContent(
      "These limits are set by whoever runs this Ganek instance, not by your plan.",
    );
    // the generic footnote gives way to the specific status
    expect(screen.queryByText(/Past a limit, candidates see/)).not.toBeInTheDocument();
  });

  it("explains the email limit pauses applications until midnight UTC", async () => {
    mocked.usage.mockResolvedValue({ ...usage, emails_today: 500 });
    render(<UsageCard />);
    expect(await screen.findByRole("status")).toHaveTextContent(
      /Today's candidate emails are used up, so applications are paused until midnight UTC \(.+ your time\)/,
    );
  });

  it("says a full job limit only blocks publishing", async () => {
    mocked.usage.mockResolvedValue({ ...usage, active_jobs: 50 });
    render(<UsageCard />);
    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(
      "Open jobs are at the limit. Candidates notice nothing, but you cannot publish another job until one closes.",
    );
    expect(status).not.toHaveTextContent("Applications are paused");
  });

  it("stays hidden on a single-company instance", async () => {
    mocked.get.mockResolvedValue({ ...company, mode: "single" });
    const { container } = render(<UsageCard />);
    await waitFor(() => expect(mocked.get).toHaveBeenCalled());
    expect(mocked.usage).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing when the counters cannot be loaded", async () => {
    mocked.usage.mockRejectedValue(new Error("boom"));
    const { container } = render(<UsageCard />);
    await waitFor(() => expect(mocked.usage).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
