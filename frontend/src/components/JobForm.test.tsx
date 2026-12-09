import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  questionnaires,
  questions,
  team,
  type JobInput,
  type JobOut,
  type QuestionnaireListOut,
  type QuizMatch,
  type ResolvedQuestion,
} from "@/lib/api";

import { JobForm } from "./JobForm";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    questionnaires: { ...original.questionnaires, list: vi.fn() },
    questions: { ...original.questions, resolve: vi.fn(), match: vi.fn() },
    team: { ...original.team, list: vi.fn() },
  };
});

const mockedQnr = vi.mocked(questionnaires);
const mockedQ = vi.mocked(questions);

const SAMPLE_QUESTIONNAIRE: QuestionnaireListOut = {
  id: "qnr-1",
  name: "Frontend basics v2",
  description: "",
  shuffle: false,
  question_refs: ["py-gil-1", "js-closure-3", "css-box-2"],
  created_at: "2026-07-25T10:00:00Z",
  updated_at: "2026-07-25T10:00:00Z",
  active_count: 3,
  easy_count: 1,
  medium_count: 1,
  hard_count: 1,
  total_seconds: 60,
  used_by: [],
};

const SAMPLE_RESOLVED: ResolvedQuestion[] = [
  {
    id: "py-gil-1",
    prompt_md: "GIL?",
    tags: ["python"],
    difficulty: 2,
    time_limit_seconds: 20,
    source: "seed",
    status: "active",
    blocked: false,
  },
  {
    id: "js-closure-3",
    prompt_md: "Closure?",
    tags: ["javascript"],
    difficulty: 3,
    time_limit_seconds: 20,
    source: "seed",
    status: "active",
    blocked: false,
  },
  {
    id: "css-box-2",
    prompt_md: "Box?",
    tags: ["css"],
    difficulty: 4,
    time_limit_seconds: 20,
    source: "seed",
    status: "active",
    blocked: false,
  },
];

const BIG_POOL: QuizMatch = {
  total: 14,
  by_difficulty: { "1": 2, "2": 4, "3": 5, "4": 2, "5": 1 },
  time_limit_seconds_total: 14 * 20,
};

function makeJob(overrides: Partial<JobOut>): JobOut {
  return {
    screening_questions: [],
    id: "11111111-1111-1111-1111-111111111111",
    slug: "senior-frontend-engineer",
    title: "Senior Frontend Engineer",
    description_md: "",
    location: "Remote - Europe",
    remote_policy: "remote",
    employment_type: "full_time",
    salary_min: null,
    salary_max: null,
    salary_currency: null,
    salary_period: "year",
    closes_at: null,
    tags: ["react", "typescript"],
    status: "published",
    quiz_config: {
      enabled: true,
      tags: null,
      question_count: 12,
      include_company_questions: true,
      time_limit_seconds: 25,
      difficulties: [2, 3],
      exclude_ids: [],
      questionnaire_id: null,
    },
    published_at: "2026-07-10T00:00:00Z",
    closed_at: null,
    created_at: "2026-07-01T00:00:00Z",
    updated_at: "2026-07-01T00:00:00Z",
    ...overrides,
  };
}

describe("JobForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedQnr.list.mockResolvedValue([]);
    mockedQ.resolve.mockResolvedValue([]);
    mockedQ.match.mockResolvedValue(BIG_POOL);
    vi.mocked(team.list).mockResolvedValue([]);
  });

  it("renders fields with defaults and assessment collapsed", () => {
    render(<JobForm submitLabel="Create job" onSubmit={vi.fn()} />);
    expect(screen.getByLabelText("Job title")).toBeRequired();
    expect(screen.getByLabelText("Remote policy")).toHaveValue("onsite");
    expect(screen.getByLabelText("Employment type")).toHaveValue("full_time");
    expect(screen.getByRole("switch", { name: "Skills assessment" })).not.toBeChecked();
    expect(screen.queryByLabelText("Questions")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create job" })).toBeInTheDocument();
  });

  it("hints when the location contradicts the remote policy but still saves", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    const user = userEvent.setup();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Job title"), "SRE");
    await user.type(screen.getByLabelText("Location"), "Berlin or remote (EU)");
    expect(screen.getByRole("status")).toHaveTextContent("remote policy is On-site");
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      location: "Berlin or remote (EU)",
      remote_policy: "onsite",
    });
    await user.selectOptions(screen.getByLabelText("Remote policy"), "remote");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("blocks the save while a screening question would be refused and names the row", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    const user = userEvent.setup();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText("Job title"), "SRE");
    await user.click(screen.getByRole("button", { name: "Add question" }));
    await user.click(screen.getByRole("button", { name: "Create job" }));
    expect(onSubmit).not.toHaveBeenCalled();
    // said once, at the field, and focus goes there
    expect(screen.getAllByRole("alert").map((el) => el.textContent)).toEqual(["Add a prompt"]);
    expect(screen.getByLabelText("Prompt")).toHaveFocus();
    await user.type(screen.getByLabelText("Prompt"), "Can you work in Germany?");
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].screening_questions).toMatchObject([
      { prompt: "Can you work in Germany?" },
    ]);
  });

  it("hints on an existing job that already contradicts itself", () => {
    render(
      <JobForm
        submitLabel="Save"
        onSubmit={vi.fn()}
        initial={makeJob({ location: "Berlin, on-site", remote_policy: "remote" })}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("mentions on-site work");
  });

  it("adds and removes tags via the chip input", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);

    await userEvent.type(screen.getByLabelText("Job title"), "Backend Dev");
    const tagInput = screen.getByPlaceholderText("Add tag…");
    await userEvent.type(tagInput, "Python{Enter}FastAPI,backend{Enter}python{Enter}");
    expect(screen.getByText("python")).toBeInTheDocument();
    expect(screen.getByText("fastapi")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Remove tag backend" }));
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Backend Dev", tags: ["python", "fastapi"] }),
    );
  });

  it("submits salary period and the closes-on date", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);

    await userEvent.type(screen.getByLabelText("Job title"), "Backend Dev");
    await userEvent.selectOptions(screen.getByLabelText("Period"), "month");
    await userEvent.type(screen.getByLabelText(/Closes on/), "2026-12-01");
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ salary_period: "month", closes_at: "2026-12-01" }),
    );
  });

  it("defaults to a yearly salary and no deadline", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);

    await userEvent.type(screen.getByLabelText("Job title"), "Backend Dev");
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ salary_period: "year", closes_at: null }),
    );
  });

  it("submits assessment config from the right rail controls", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);

    await userEvent.type(screen.getByLabelText("Job title"), "Backend Dev");
    await userEvent.click(screen.getByRole("switch", { name: "Skills assessment" }));
    await userEvent.click(screen.getByRole("button", { name: "25s" }));
    await userEvent.click(screen.getByRole("button", { name: "Difficulty 3 of 5" }));
    await userEvent.click(screen.getByRole("button", { name: "Difficulty 2 of 5" }));
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        quiz_config: {
          enabled: true,
          tags: null,
          question_count: 6,
          include_company_questions: true,
          time_limit_seconds: 25,
          difficulties: [2, 3],
          exclude_ids: [],
          questionnaire_id: null,
        },
      }),
    );
  });

  it("prefills from an existing job, incl. non-preset timer and slug", () => {
    render(
      <JobForm
        initial={makeJob({
          quiz_config: {
            enabled: true,
            tags: null,
            question_count: 12,
            include_company_questions: true,
            time_limit_seconds: 45,
            difficulties: null,
            exclude_ids: [],
            questionnaire_id: null,
          },
        })}
        submitLabel="Save changes"
        onSubmit={vi.fn()}
      />,
    );
    expect(screen.getByLabelText("URL slug")).toHaveValue("senior-frontend-engineer");
    expect(screen.getByText("react")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Skills assessment" })).toBeChecked();
    // legacy 45s value gets its own selected segment next to the presets
    expect(screen.getByRole("button", { name: "45s" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "20s" })).toHaveAttribute("aria-pressed", "false");
  });

  it("wraps the description selection via the markdown toolbar", async () => {
    render(<JobForm submitLabel="Create job" onSubmit={vi.fn()} />);
    const textarea = screen.getByLabelText("Description");
    await userEvent.click(screen.getByRole("button", { name: "Bold" }));
    expect(textarea).toHaveValue("**bold**");
  });

  it("renders extra rail content", () => {
    render(<JobForm submitLabel="Save" onSubmit={vi.fn()} rail={<div>Status card</div>} />);
    expect(screen.getByText("Status card")).toBeInTheDocument();
  });

  it("attaching a questionnaire hides the pick-by-tags controls and submits questionnaire_id", async () => {
    mockedQnr.list.mockResolvedValue([SAMPLE_QUESTIONNAIRE]);
    mockedQ.resolve.mockResolvedValue(SAMPLE_RESOLVED);
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);

    await userEvent.type(screen.getByLabelText("Job title"), "Frontend Dev");
    await userEvent.click(screen.getByRole("switch", { name: "Skills assessment" }));

    const picker = await screen.findByLabelText("Attach questionnaire");
    await userEvent.selectOptions(picker, "qnr-1");

    // attached summary appears; pick-by-tags controls disappear
    await waitFor(() =>
      expect(screen.getAllByText("Frontend basics v2").length).toBeGreaterThan(0),
    );
    expect(screen.queryByLabelText("Questions")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Question tags/)).not.toBeInTheDocument();
    // mix bar summary from the resolved questions
    expect(
      screen.getByText(/3 questions · 1 easy · 1 medium · 1 hard/),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Create job" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        quiz_config: expect.objectContaining({ questionnaire_id: "qnr-1" }),
      }),
    );
  });

  it("disables a set with no active questions in the picker and says why", async () => {
    mockedQnr.list.mockResolvedValue([
      SAMPLE_QUESTIONNAIRE,
      {
        ...SAMPLE_QUESTIONNAIRE,
        id: "qnr-empty",
        name: "Empty set",
        question_refs: ["retired-1"],
        active_count: 0,
        easy_count: 0,
        medium_count: 0,
        hard_count: 0,
        total_seconds: 0,
      },
    ]);
    render(<JobForm submitLabel="Create job" onSubmit={vi.fn()} />);
    await userEvent.click(screen.getByRole("switch", { name: "Skills assessment" }));

    const picker = await screen.findByLabelText("Attach questionnaire");
    const empty = within(picker).getByRole("option", {
      name: "Empty set (empty - add questions first)",
    });
    expect(empty).toBeDisabled();
    expect(within(picker).getByRole("option", { name: "Frontend basics v2 (3q)" })).toBeEnabled();
  });

  it("detach clears the attach and brings the pick-by-tags controls back", async () => {
    mockedQnr.list.mockResolvedValue([SAMPLE_QUESTIONNAIRE]);
    mockedQ.resolve.mockResolvedValue(SAMPLE_RESOLVED);
    render(
      <JobForm
        initial={makeJob({
          quiz_config: {
            enabled: true,
            tags: null,
            question_count: 6,
            include_company_questions: true,
            time_limit_seconds: 25,
            difficulties: null,
            exclude_ids: [],
            questionnaire_id: "qnr-1",
          },
        })}
        submitLabel="Save changes"
        onSubmit={vi.fn()}
      />,
    );

    await screen.findByRole("button", { name: "Detach" });
    expect(screen.queryByLabelText("Questions")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Detach" }));
    expect(await screen.findByLabelText("Questions")).toBeInTheDocument();
    expect(screen.getByLabelText(/Question tags/)).toBeInTheDocument();
  });
});

describe("JobForm screening questions", () => {
  const PERMIT = {
    id: "sq_0000aa01",
    type: "yes_no" as const,
    prompt: "Can you work in Germany?",
    options: null,
    preferred: "yes",
    required: true,
  };

  it("submits the edited list", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText("Job title"), "Backend Engineer");
    await userEvent.click(screen.getByRole("button", { name: "Add question" }));
    await userEvent.type(screen.getByLabelText("Prompt"), "Can you work in Germany?");
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const values = onSubmit.mock.calls[0]![0];
    expect(values.screening_questions).toHaveLength(1);
    expect(values.screening_questions[0]).toMatchObject({
      type: "yes_no",
      prompt: "Can you work in Germany?",
      required: false,
    });
  });

  it("starts a new job from the company defaults and can reset to them", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} defaultScreening={[PERMIT]} />);
    expect(screen.getByLabelText("Prompt")).toHaveValue("Can you work in Germany?");
    await userEvent.click(screen.getByRole("button", { name: "Remove question 1" }));
    expect(screen.queryByLabelText("Prompt")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reset to company defaults" }));
    expect(screen.getByLabelText("Prompt")).toHaveValue("Can you work in Germany?");
  });

  it("prefills from the existing job, not from the company defaults", () => {
    render(
      <JobForm
        initial={makeJob({ screening_questions: [{ ...PERMIT, prompt: "Notice period?" }] })}
        submitLabel="Save changes"
        onSubmit={vi.fn()}
        defaultScreening={[PERMIT]}
      />,
    );
    expect(screen.getByLabelText("Prompt")).toHaveValue("Notice period?");
  });
});

describe("JobForm scorecard", () => {
  const CRIT = { id: "aaaaaaaa", label: "Problem solving", hint: "" };

  it("edits the job template and sends it back with saved ids intact", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(
      <JobForm
        initial={makeJob({ scorecard_template: [CRIT] })}
        submitLabel="Save changes"
        onSubmit={onSubmit}
      />,
    );
    expect(screen.getByRole("heading", { name: "Scorecard" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add criterion" }));
    await userEvent.type(screen.getAllByLabelText("Criterion label")[1]!, "Design");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0]![0].scorecard_template).toEqual([
      CRIT,
      { id: "", label: "Design", hint: "" },
    ]);
  });

  it("shows the empty hint on a job with no template", () => {
    render(<JobForm initial={makeJob({})} submitLabel="Save changes" onSubmit={vi.fn()} />);
    expect(
      screen.getByText(
        "Rate candidates against the criteria you add here. New jobs start from the company default in Settings.",
      ),
    ).toBeInTheDocument();
  });

  it("leaves the template out on create so the server copies the company default", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);
    expect(screen.queryByRole("heading", { name: "Scorecard" })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Job title"), "Backend Engineer");
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0]![0]).not.toHaveProperty("scorecard_template");
  });
});

describe("JobForm blank scorecard label", () => {
  it("blocks the save with an inline message until the label is filled in", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm initial={makeJob({})} submitLabel="Save changes" onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole("button", { name: "Add criterion" }));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText("Label is required")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Criterion label"), "Design");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
  });
});

describe("JobForm job fields", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedQnr.list.mockResolvedValue([]);
    mockedQ.resolve.mockResolvedValue([]);
    mockedQ.match.mockResolvedValue(BIG_POOL);
    vi.mocked(team.list).mockResolvedValue([
      {
        id: "user-ana",
        email: "ana@acme.test",
        display_label: "Ana",
        role: "admin",
        is_active: true,
        last_login_at: null,
        created_at: "2026-07-01T00:00:00Z",
      },
      {
        id: "user-gone",
        email: "gone@acme.test",
        display_label: "Gone",
        role: "member",
        is_active: false,
        last_login_at: null,
        created_at: "2026-07-01T00:00:00Z",
      },
    ]);
  });

  it("submits department, seniority, language, owner and the internal note", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);

    await userEvent.type(screen.getByLabelText("Job title"), "Platform Engineer");
    await userEvent.type(screen.getByLabelText("Department"), "Infrastructure");
    await userEvent.selectOptions(screen.getByLabelText("Seniority"), "senior");
    await userEvent.selectOptions(screen.getByLabelText("Posting language"), "pl");
    await screen.findByRole("option", { name: "Ana" });
    // inactive teammates are not offered
    expect(screen.queryByRole("option", { name: "Gone" })).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText(/^Owner/), "user-ana");
    await userEvent.type(screen.getByLabelText(/^Internal note/), "Budget approved");
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        department: "Infrastructure",
        seniority: "senior",
        language: "pl",
        owner_user_id: "user-ana",
        internal_note: "Budget approved",
        auto_close: false,
      }),
    );
  });

  it("offers the score line with the skills assessment, labelled as visual only", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm initial={makeJob({})} submitLabel="Save changes" onSubmit={onSubmit} />);
    const field = screen.getByLabelText("Score line (optional, visual only)");
    expect(field).toHaveValue(null);
    expect(field).toHaveAccessibleDescription(/Nothing is\s+filtered, sorted or rejected on it/);
    expect(field).toHaveAttribute("min", "0");
    expect(field).toHaveAttribute("max", "100");
    await userEvent.type(field, "70");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ score_line: 70 }));
  });

  it("shows the saved score line and clears it when emptied", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(
      <JobForm initial={makeJob({ score_line: 65 })} submitLabel="Save changes" onSubmit={onSubmit} />,
    );
    const field = screen.getByLabelText("Score line (optional, visual only)");
    expect(field).toHaveValue(65);
    await userEvent.clear(field);
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ score_line: null }));
  });

  it("keeps the saved score line when the assessment is switched off", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(
      <JobForm initial={makeJob({ score_line: 65 })} submitLabel="Save changes" onSubmit={onSubmit} />,
    );
    await userEvent.click(screen.getByRole("switch", { name: "Skills assessment" }));
    expect(screen.queryByLabelText("Score line (optional, visual only)")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ score_line: 65 }));
  });

  it("sends nulls for unset fields", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText("Job title"), "Backend Dev");
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        department: "",
        seniority: null,
        language: null,
        owner_user_id: null,
        internal_note: "",
      }),
    );
  });

  it("offers auto-close only once a closes-on date is set", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);
    const toggle = screen.getByRole("checkbox", {
      name: "Close the job automatically after this day",
    });
    expect(toggle).toBeDisabled();

    await userEvent.type(screen.getByLabelText("Job title"), "Backend Dev");
    await userEvent.type(screen.getByLabelText(/Closes on/), "2026-12-01");
    expect(toggle).toBeEnabled();
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ closes_at: "2026-12-01", auto_close: true }),
    );
  });

  it("keeps a stored owner and language that the pickers do not list", async () => {
    vi.mocked(team.list).mockRejectedValue(new Error("offline"));
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(
      <JobForm
        initial={makeJob({ owner_user_id: "user-x", language: "ja", department: "Data" })}
        submitLabel="Save changes"
        onSubmit={onSubmit}
      />,
    );
    expect(screen.getByLabelText("Department")).toHaveValue("Data");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ owner_user_id: "user-x", language: "ja", department: "Data" }),
      ),
    );
  });

  it("offers 45 and 60 second timers for longer questions", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText("Job title"), "Backend Dev");
    await userEvent.click(screen.getByRole("switch", { name: "Skills assessment" }));
    expect(screen.getByRole("button", { name: "45s" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "60s" }));
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        quiz_config: expect.objectContaining({ time_limit_seconds: 60 }),
      }),
    );
  });

  it("opens Build one in a new tab so the typed job is not thrown away", async () => {
    render(<JobForm submitLabel="Create job" onSubmit={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("Job title"), "Backend Dev");
    await userEvent.click(screen.getByRole("switch", { name: "Skills assessment" }));
    const build = await screen.findByRole("link", { name: /Build one/ });
    expect(build).toHaveAttribute("href", "/admin/questionnaires");
    expect(build).toHaveAttribute("target", "_blank");
    expect(build).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("tells the rail whether there are unsaved edits and shows Cancel only with a target", async () => {
    const { rerender } = render(
      <JobForm
        submitLabel="Create job"
        onSubmit={vi.fn()}
        rail={({ dirty }) => <p>{dirty ? "unsaved" : "clean"}</p>}
      />,
    );
    expect(screen.getByText("clean")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Cancel" })).not.toBeInTheDocument();

    // a state-held control (the assessment switch) counts, and so does undoing it
    await userEvent.click(screen.getByRole("switch", { name: "Skills assessment" }));
    expect(screen.getByText("unsaved")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("switch", { name: "Skills assessment" }));
    expect(screen.getByText("clean")).toBeInTheDocument();

    // the markdown toolbar edits the description without an input event
    await userEvent.click(screen.getByRole("button", { name: "Bold" }));
    expect(screen.getByText("unsaved")).toBeInTheDocument();

    rerender(
      <JobForm
        submitLabel="Create job"
        onSubmit={vi.fn()}
        cancelHref="/admin/jobs"
        rail={({ dirty }) => <p>{dirty ? "unsaved" : "clean"}</p>}
      />,
    );
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute("href", "/admin/jobs");
  });
});

describe("JobForm layout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedQnr.list.mockResolvedValue([]);
    mockedQ.resolve.mockResolvedValue([]);
    mockedQ.match.mockResolvedValue(BIG_POOL);
    vi.mocked(team.list).mockResolvedValue([]);
  });

  function precedes(first: HTMLElement, second: HTMLElement): boolean {
    return (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  }

  it("reads top-down: the role, then headed Pay and Posting details, then a folded Team only group", () => {
    render(<JobForm submitLabel="Create job" onSubmit={vi.fn()} />);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Pay",
      "Posting details",
      "Team only",
    ]);
    const description = screen.getByLabelText("Description");
    expect(precedes(screen.getByLabelText("Employment type"), description)).toBe(true);
    expect(precedes(description, screen.getByLabelText("Tags"))).toBe(true);
    expect(precedes(screen.getByLabelText("Tags"), screen.getByLabelText("Salary min"))).toBe(true);
    expect(precedes(screen.getByLabelText("Period"), screen.getByLabelText("Department"))).toBe(
      true,
    );
    expect(
      precedes(screen.getByLabelText("Posting language"), screen.getByLabelText(/^Owner/)),
    ).toBe(true);

    const teamOnly = screen.getByRole("heading", { name: "Team only" }).closest("details");
    expect(teamOnly).not.toBeNull();
    expect(teamOnly!.open).toBe(false);
    expect(teamOnly).toContainElement(screen.getByLabelText(/^Owner/));
    expect(teamOnly).toContainElement(screen.getByLabelText(/^Internal note/));
    expect(teamOnly).toHaveTextContent("Owner and internal note. Never shown to candidates.");
  });

  it("says what the folded Team only group holds and follows edits", async () => {
    render(
      <JobForm
        initial={makeJob({ owner_user_id: "user-x", internal_note: "Budget approved" })}
        submitLabel="Save changes"
        onSubmit={vi.fn()}
      />,
    );
    const summary = screen.getByRole("heading", { name: "Team only" }).parentElement!;
    expect(summary).toHaveTextContent("Owner set, has a note. Never shown to candidates.");
    await userEvent.clear(screen.getByLabelText(/^Internal note/));
    expect(summary).toHaveTextContent("Owner set. Never shown to candidates.");
    await userEvent.selectOptions(screen.getByLabelText(/^Owner/), "");
    expect(summary).toHaveTextContent("Owner and internal note. Never shown to candidates.");
  });

  it("says where the currency and the posting language show up", () => {
    render(<JobForm submitLabel="Create job" onSubmit={vi.fn()} />);
    expect(screen.getByLabelText("Currency (ISO)")).toHaveAccessibleDescription(
      "Shown on the job page and to Google Jobs.",
    );
    expect(screen.getByLabelText("Posting language")).toHaveAccessibleDescription(
      "Shown on the job page and to Google Jobs.",
    );
  });
});

describe("JobForm field checks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedQnr.list.mockResolvedValue([]);
    mockedQ.resolve.mockResolvedValue([]);
    mockedQ.match.mockResolvedValue(BIG_POOL);
    vi.mocked(team.list).mockResolvedValue([]);
  });

  it("marks the title as required and says so when it is empty", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);
    expect(screen.getByText("Required")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));
    expect(onSubmit).not.toHaveBeenCalled();
    const title = screen.getByLabelText("Job title");
    expect(title).toHaveAttribute("aria-invalid", "true");
    expect(title).toHaveAccessibleDescription("Add a job title.");
    expect(title).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("Check Job title before saving.");
  });

  it("blocks a salary min above the max with an inline message and focuses it", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText("Job title"), "Backend Dev");
    await userEvent.type(screen.getByLabelText("Salary min"), "90000");
    await userEvent.type(screen.getByLabelText("Salary max"), "60000");
    await userEvent.type(screen.getByLabelText("Currency (ISO)"), "EU");
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));
    expect(onSubmit).not.toHaveBeenCalled();
    const max = screen.getByLabelText("Salary max");
    expect(max).toHaveAccessibleDescription("Salary max must be at least the min.");
    expect(max).toHaveFocus();
    expect(screen.getByLabelText("Currency (ISO)")).toHaveAccessibleDescription(
      "Use a 3-letter currency code, like EUR or USD. Shown on the job page and to Google Jobs.",
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Check 2 fields before saving: Salary max, Currency.",
    );

    // fixing a field clears its message; the save then goes through, code uppercased
    await userEvent.clear(max);
    await userEvent.type(max, "120000");
    expect(max).not.toHaveAttribute("aria-invalid");
    await userEvent.type(screen.getByLabelText("Currency (ISO)"), "r");
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      salary_min: 90000,
      salary_max: 120000,
      salary_currency: "EUR",
    });
  });

  it("places a 422 on salary_max beside that field in plain words", async () => {
    const onSubmit = vi
      .fn<(values: JobInput) => Promise<void>>()
      .mockRejectedValue(
        new ApiError(422, "Input should be greater than or equal to 0", [
          {
            loc: ["body", "salary_max"],
            msg: "Input should be greater than or equal to 0",
            type: "greater_than_equal",
          },
        ]),
      );
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText("Job title"), "Backend Dev");
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const max = await screen.findByLabelText("Salary max");
    await waitFor(() =>
      expect(max).toHaveAccessibleDescription("Enter a whole number, 0 or more."),
    );
    expect(max).toHaveFocus();
    expect(screen.queryByText(/greater_than_equal|Input should be/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create job" })).toBeEnabled();
  });

  it("maps the server's model-level salary check to the max field", async () => {
    const onSubmit = vi
      .fn<(values: JobInput) => Promise<void>>()
      .mockRejectedValue(
        new ApiError(422, "Value error, salary_min cannot exceed salary_max", [
          { loc: ["body"], msg: "Value error, salary_min cannot exceed salary_max" },
        ]),
      );
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText("Job title"), "Backend Dev");
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Salary max")).toHaveAccessibleDescription(
        "Salary max must be at least the min.",
      ),
    );
    expect(screen.queryByText(/Value error/)).not.toBeInTheDocument();
  });

  it("drops the pydantic prefix from a refusal it cannot place", async () => {
    const onSubmit = vi
      .fn<(values: JobInput) => Promise<void>>()
      .mockRejectedValue(new ApiError(409, "Value error, slug already taken"));
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText("Job title"), "Backend Dev");
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/^slug already taken$/);
  });

  it("warns in amber when the closes-on day has passed, without blocking", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText("Job title"), "Backend Dev");
    const closes = screen.getByLabelText(/Closes on/);
    await userEvent.type(closes, "2999-01-01");
    expect(screen.queryByText(/already passed/)).not.toBeInTheDocument();
    await userEvent.clear(closes);
    await userEvent.type(closes, "2020-01-01");
    expect(closes).toHaveAccessibleDescription(/already passed.*closes within the hour/);
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  });

  it("refuses a score line of 150 inline", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm initial={makeJob({})} submitLabel="Save changes" onSubmit={onSubmit} />);
    const field = screen.getByLabelText("Score line (optional, visual only)");
    await userEvent.type(field, "150");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription(
      /Enter a whole number from 0 to 100, or leave it empty\./,
    );
    expect(field).toHaveFocus();
  });

  it("says Saving while the save is in flight", async () => {
    let finish: () => void = () => {};
    const onSubmit = vi
      .fn<(values: JobInput) => Promise<void>>()
      .mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
    render(<JobForm initial={makeJob({})} submitLabel="Save changes" onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const button = await screen.findByRole("button", { name: "Saving…" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    finish();
  });
});

describe("JobForm quiz match line", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedQnr.list.mockResolvedValue([]);
    mockedQ.resolve.mockResolvedValue([]);
    mockedQ.match.mockResolvedValue(BIG_POOL);
    vi.mocked(team.list).mockResolvedValue([]);
  });

  async function enableQuiz() {
    await userEvent.click(screen.getByRole("switch", { name: "Skills assessment" }));
  }

  it("asks for tags first, then counts once the job has tags", async () => {
    render(<JobForm submitLabel="Create job" onSubmit={vi.fn()} />);
    await enableQuiz();
    expect(screen.getByText("Add tags to see how many questions match.")).toBeInTheDocument();
    expect(mockedQ.match).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText("Tags"), "python{Enter}");
    expect(
      await screen.findByText(
        /6 of 14 matching questions · about 2 min · mix 6 easy · 5 medium · 3 hard/,
      ),
    ).toBeInTheDocument();
    expect(mockedQ.match).toHaveBeenLastCalledWith({ tags: ["python"], difficulties: [] });
    expect(screen.getByText("Using job tags: python")).toBeInTheDocument();
  });

  it("re-counts with the quiz's own tags and the chosen levels", async () => {
    render(
      <JobForm initial={makeJob({ tags: ["react"] })} submitLabel="Save" onSubmit={vi.fn()} />,
    );
    await screen.findByText(/of 14 matching questions/);
    expect(mockedQ.match).toHaveBeenLastCalledWith({ tags: ["react"], difficulties: [2, 3] });

    mockedQ.match.mockResolvedValue({ ...BIG_POOL, total: 20 });
    await userEvent.type(screen.getByLabelText("Question tags"), "sql,");
    await screen.findByText(/of 20 matching questions/);
    expect(mockedQ.match).toHaveBeenLastCalledWith({ tags: ["sql"], difficulties: [2, 3] });
    expect(
      screen.getByText("Used instead of the job tags for the quiz only."),
    ).toBeInTheDocument();

    mockedQ.match.mockResolvedValue({ ...BIG_POOL, total: 30 });
    await userEvent.click(screen.getByRole("button", { name: "All levels" }));
    await screen.findByText(/of 30 matching questions/);
    expect(mockedQ.match).toHaveBeenLastCalledWith({ tags: ["sql"], difficulties: [] });
  });

  it("warns in amber when fewer questions match than the Questions count", async () => {
    mockedQ.match.mockResolvedValue({
      total: 3,
      by_difficulty: { "2": 1, "3": 2 },
      time_limit_seconds_total: 60,
    });
    render(<JobForm initial={makeJob({})} submitLabel="Save" onSubmit={vi.fn()} />);
    expect(await screen.findByText(/3 of 3 matching questions · about 1 min/)).toBeInTheDocument();
    expect(
      screen.getByText(/Only 3 match, fewer than the 12 asked for: every candidate gets the same 3/),
    ).toBeInTheDocument();
  });

  it("says when nothing matches and when the count failed", async () => {
    mockedQ.match.mockResolvedValue({ total: 0, by_difficulty: {}, time_limit_seconds_total: 0 });
    const { unmount } = render(
      <JobForm initial={makeJob({})} submitLabel="Save" onSubmit={vi.fn()} />,
    );
    expect(await screen.findByText(/No questions match these tags and levels/)).toBeInTheDocument();
    unmount();

    mockedQ.match.mockRejectedValue(new Error("boom"));
    render(<JobForm initial={makeJob({})} submitLabel="Save" onSubmit={vi.fn()} />);
    expect(
      await screen.findByText("Could not count matching questions right now."),
    ).toBeInTheDocument();
  });

  it("submits the quiz's own tags as chips, lower-cased", async () => {
    const onSubmit = vi.fn<(values: JobInput) => Promise<void>>().mockResolvedValue();
    render(<JobForm submitLabel="Create job" onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText("Job title"), "Data Dev");
    await enableQuiz();
    await userEvent.type(screen.getByLabelText("Question tags"), "SQL{Enter}pandas,");
    await userEvent.click(screen.getByRole("button", { name: "Remove question tag pandas" }));
    await userEvent.click(screen.getByRole("button", { name: "Create job" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ quiz_config: expect.objectContaining({ tags: ["sql"] }) }),
    );
  });

  it("starts on All levels, which clears any picked level", async () => {
    render(<JobForm submitLabel="Create job" onSubmit={vi.fn()} />);
    await enableQuiz();
    const all = screen.getByRole("button", { name: "All levels" });
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("1 basic")).toBeInTheDocument();
    expect(screen.getByText("5 expert")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Difficulty 4 of 5" }));
    expect(all).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(all);
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Difficulty 4 of 5" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("explains the attempt and shows the switch-off hint only while the quiz is on", async () => {
    render(<JobForm submitLabel="Create job" onSubmit={vi.fn()} />);
    expect(
      screen.getByText(
        "Candidates take it right after applying (one attempt, timed per question).",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Switch off to accept CV-only/)).not.toBeInTheDocument();
    await enableQuiz();
    expect(screen.getByText(/Switch off to accept CV-only/)).toBeInTheDocument();
  });
});
