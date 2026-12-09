import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api, companyApi, team, type JobOut, type TeamUser } from "@/lib/api";

import { OnboardingChecklist } from "./OnboardingChecklist";

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: { ...original.api, me: vi.fn(), jobs: { ...original.api.jobs, list: vi.fn() } },
    companyApi: { get: vi.fn(), updateBranding: vi.fn() },
    team: {
      list: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      listInvites: vi.fn(),
      invite: vi.fn(),
      resendInvite: vi.fn(),
      revokeInvite: vi.fn(),
    },
  };
});

const mockedApi = vi.mocked(api);
const mockedCompany = vi.mocked(companyApi);
const mockedTeam = vi.mocked(team);
const mockedJobs = vi.mocked(api.jobs);

const admin = {
  id: "u1",
  company_id: "c1",
  email: "a@x.dev",
  role: "admin" as const,
  has_password: true,
};
const soloTeam: TeamUser[] = [
  {
    id: "u1",
    email: "a@x.dev",
    role: "admin",
    is_active: true,
    last_login_at: null,
    created_at: "2026-08-01T00:00:00Z",
  },
];

function makeJob(overrides: Partial<JobOut> = {}): JobOut {
  return {
    screening_questions: [],
    id: "j1",
    slug: "engineer",
    title: "Engineer",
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
    status: "draft",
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
    created_at: "2026-08-01T00:00:00Z",
    updated_at: "2026-08-01T00:00:00Z",
    ...overrides,
  };
}

function mockState({
  theme = {},
  jobs = [] as JobOut[],
  users = soloTeam,
  invites = [] as { id: string }[],
  mode = "single" as const satisfies "single" | "multi",
}: {
  theme?: { primary_color?: string; radius?: "sharp" | "default" | "round" };
  jobs?: JobOut[];
  users?: TeamUser[];
  invites?: { id: string }[];
  mode?: "single" | "multi";
} = {}) {
  mockedApi.me.mockResolvedValue(admin);
  mockedCompany.get.mockResolvedValue({
    screening_questions: [],
    slug: "acmelabs",
    mode,
    smtp_configured: true,
    name: "Acme Labs",
    description: "",
    logo_url: null,
    website: null,
    socials: {},
    theme,
    settings: {},
  });
  mockedJobs.list.mockResolvedValue(jobs);
  mockedTeam.list.mockResolvedValue(users);
  mockedTeam.listInvites.mockResolvedValue(
    invites.map((invite) => ({
      ...invite,
      email: "x@x.dev",
      role: "member" as const,
      created_at: "2026-08-01T00:00:00Z",
      expires_at: "2026-08-08T00:00:00Z",
    })),
  );
}

describe("OnboardingChecklist", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the five steps with progress and CTAs on a fresh workspace", async () => {
    mockState();
    render(<OnboardingChecklist />);
    expect(await screen.findByText("Let's get Acme Labs hiring")).toBeInTheDocument();
    expect(screen.getByText("1 of 5 done")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open branding" })).toHaveAttribute(
      "href",
      "/admin/branding",
    );
    expect(screen.getByRole("link", { name: "Create job" })).toHaveAttribute(
      "href",
      "/admin/jobs/new",
    );
    expect(screen.getByRole("link", { name: "Invite" })).toHaveAttribute("href", "/admin/team");
    // single mode: the canonical careers URL is the instance itself, not a
    // ganek.dev subdomain that self-hosted deployments don't have
    expect(screen.getByText(window.location.host)).toBeInTheDocument();
  });

  it("derives progress from branding, jobs, assessments, and invites", async () => {
    mockState({
      theme: { primary_color: "#7E14FF" },
      jobs: [
        makeJob({
          status: "published",
          quiz_config: { ...makeJob().quiz_config, enabled: true },
        }),
      ],
      invites: [{ id: "i1" }],
    });
    render(<OnboardingChecklist />);
    // all five done -> the checklist retires itself
    await waitFor(() => expect(mockedTeam.listInvites).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByTestId("onboarding-checklist")).not.toBeInTheDocument(),
    );
  });

  it("ticks branding when the owner kept the default theme", async () => {
    // Branding's "Keep default" stores radius "default" and no colour
    mockState({ theme: { radius: "default" } });
    render(<OnboardingChecklist />);
    expect(await screen.findByText("2 of 5 done")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open branding" })).not.toBeInTheDocument();
  });

  it("counts partial progress", async () => {
    mockState({ jobs: [makeJob({ status: "published" })] });
    render(<OnboardingChecklist />);
    expect(await screen.findByText("2 of 5 done")).toBeInTheDocument();
    // job exists without an assessment: step 4 still offers its CTA
    expect(screen.getByRole("link", { name: "Set up assessment" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Create job" })).not.toBeInTheDocument();
  });

  it("leaves the publish step open for a draft-only job and says nothing is live", async () => {
    mockState({ jobs: [makeJob({ id: "d1", status: "draft" })] });
    render(<OnboardingChecklist />);
    expect(await screen.findByText("1 of 5 done")).toBeInTheDocument();
    const publish = screen.getByText("Publish your first job").closest("li");
    expect(publish).not.toHaveTextContent("done");
    // the draft is the way to publishing, not a second new job
    expect(screen.getByRole("link", { name: "Open draft" })).toHaveAttribute(
      "href",
      "/admin/jobs/d1",
    );
    expect(screen.queryByText("Live - candidates can apply")).not.toBeInTheDocument();
  });

  it("ticks the publish step for a published job and says candidates can apply", async () => {
    mockState({ jobs: [makeJob({ status: "published" })] });
    render(<OnboardingChecklist />);
    expect(await screen.findByText("Live - candidates can apply")).toBeInTheDocument();
    const done = screen.getByText("2 done").closest("details");
    expect(done).toHaveTextContent("Publish your first job");
  });

  it("explains the publish step: drafts save, publishing goes live", async () => {
    mockState({ theme: { primary_color: "#7E14FF" } });
    render(<OnboardingChecklist />);
    expect(
      await screen.findByText("Drafts save your work; publishing puts it on your careers page."),
    ).toBeInTheDocument();
  });

  it("disables the assessment button with the reason until a job exists", async () => {
    mockState();
    render(<OnboardingChecklist />);
    const button = await screen.findByRole("button", { name: "Set up assessment" });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription("Post a job first");
    expect(screen.queryByRole("link", { name: "Set up assessment" })).not.toBeInTheDocument();
  });

  it("links the assessment step to the job's assessment settings, published job first", async () => {
    mockState({
      jobs: [makeJob({ id: "d1", status: "draft" }), makeJob({ id: "p1", status: "published" })],
    });
    render(<OnboardingChecklist />);
    expect(await screen.findByRole("link", { name: "Set up assessment" })).toHaveAttribute(
      "href",
      "/admin/jobs/p1/edit#assessment",
    );
    expect(screen.queryByRole("button", { name: "Set up assessment" })).not.toBeInTheDocument();
  });

  it("folds done steps only from two of them", async () => {
    mockState();
    render(<OnboardingChecklist />);
    expect(await screen.findByText("1 of 5 done")).toBeInTheDocument();
    expect(screen.queryByText("1 done")).not.toBeInTheDocument();
  });

  it("adds a done verify-email step in multi mode", async () => {
    mockState({ mode: "multi" });
    render(<OnboardingChecklist />);
    // the admin can only reach the dashboard after the inbox click, so the
    // step always lands ticked: it is the post-verify acknowledgement
    expect(await screen.findByText("2 of 6 done")).toBeInTheDocument();
    // done steps fold into one row; their titles sit inside it
    const done = screen.getByText("2 done").closest("details");
    expect(done).not.toHaveAttribute("open");
    expect(done).toHaveTextContent("Create your workspace");
    expect(done).toHaveTextContent("Verify your email");
  });

  it("opens the careers page at the slug URL in multi mode", async () => {
    mockState({ mode: "multi" });
    render(<OnboardingChecklist />);
    expect(await screen.findByRole("link", { name: "Open" })).toHaveAttribute(
      "href",
      `${window.location.origin}/c/acmelabs`,
    );
  });

  it("opens the careers page at the instance root in single mode", async () => {
    mockState();
    render(<OnboardingChecklist />);
    expect(await screen.findByRole("link", { name: "Open" })).toHaveAttribute(
      "href",
      window.location.origin,
    );
  });

  it("opens the verified custom domain when there is one", async () => {
    mockState({ mode: "multi" });
    mockedCompany.get.mockResolvedValue({
      ...(await mockedCompany.get()),
      careers_domain: "jobs.acme.dev",
    });
    render(<OnboardingChecklist />);
    expect(await screen.findByRole("link", { name: "Open" })).toHaveAttribute(
      "href",
      "https://jobs.acme.dev",
    );
  });

  it("marks the first undone step as next: hint and filled button there only", async () => {
    mockState({ jobs: [makeJob({ status: "published" })] });
    render(<OnboardingChecklist />);
    // branding is the first step still open, although a job already exists
    const next = (await screen.findByText("Brand your careers page")).closest("li");
    expect(next).toHaveAttribute("aria-current", "step");
    expect(next).toHaveTextContent("logo, color, corner radius - ~1 min");
    expect(screen.getByRole("link", { name: "Open branding" })).toHaveClass("bg-accent");
    const later = screen.getByText("Invite your team").closest("li");
    expect(later).not.toHaveAttribute("aria-current");
    expect(later).not.toHaveTextContent("admins, members and reviewers");
    expect(screen.getByRole("link", { name: "Invite" })).not.toHaveClass("bg-accent");
    expect(screen.getByText("2 done")).toBeInTheDocument();
  });

  it("names the roles that exist when inviting is the next step", async () => {
    mockState({
      theme: { primary_color: "#7E14FF" },
      jobs: [
        makeJob({
          status: "published",
          quiz_config: { ...makeJob().quiz_config, enabled: true },
        }),
      ],
    });
    render(<OnboardingChecklist />);
    expect(await screen.findByText("admins, members and reviewers")).toBeInTheDocument();
    expect(screen.queryByText(/recruiters/)).not.toBeInTheDocument();
  });

  it("has no verify-email step in single mode", async () => {
    mockState();
    render(<OnboardingChecklist />);
    expect(await screen.findByText("1 of 5 done")).toBeInTheDocument();
    expect(screen.queryByText("Verify your email")).not.toBeInTheDocument();
  });

  it("holds last visit's height while loading and drops it once the answer is nothing", async () => {
    window.localStorage.setItem("ganek.reserve.onboarding-checklist.l", "392");
    try {
      mockedApi.me.mockResolvedValue({ ...admin, role: "member" });
      render(<OnboardingChecklist />);
      expect(screen.getByTestId("onboarding-checklist-reserved")).toHaveStyle({ height: "392px" });
      await waitFor(() =>
        expect(screen.queryByTestId("onboarding-checklist-reserved")).not.toBeInTheDocument(),
      );
      await waitFor(() =>
        expect(window.localStorage.getItem("ganek.reserve.onboarding-checklist.l")).toBe("0"),
      );
    } finally {
      window.localStorage.clear();
    }
  });

  it("reserves nothing on a browser's first visit and reports when it has settled", async () => {
    mockState({});
    const onSettled = vi.fn();
    render(<OnboardingChecklist onSettled={onSettled} />);
    expect(screen.queryByTestId("onboarding-checklist-reserved")).not.toBeInTheDocument();
    expect(onSettled).not.toHaveBeenCalled();
    expect(await screen.findByTestId("onboarding-checklist")).toBeInTheDocument();
    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(onSettled).toHaveBeenCalledWith(true);
    window.localStorage.clear();
  });

  it("renders nothing for members", async () => {
    mockedApi.me.mockResolvedValue({ ...admin, role: "member" });
    render(<OnboardingChecklist />);
    await waitFor(() => expect(mockedApi.me).toHaveBeenCalled());
    expect(screen.queryByTestId("onboarding-checklist")).not.toBeInTheDocument();
    expect(mockedCompany.get).not.toHaveBeenCalled();
  });

  it("renders nothing when loading fails", async () => {
    mockedApi.me.mockRejectedValue(new Error("boom"));
    render(<OnboardingChecklist />);
    await waitFor(() => expect(mockedApi.me).toHaveBeenCalled());
    expect(screen.queryByTestId("onboarding-checklist")).not.toBeInTheDocument();
  });
});
