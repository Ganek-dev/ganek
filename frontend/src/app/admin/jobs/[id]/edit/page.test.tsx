import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api, questionnaires, questions, type JobOut } from "@/lib/api";

import EditJobPage from "./page";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useParams: () => ({ id: "11111111-1111-1111-1111-111111111111" }),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    companyApi: {
      ...original.companyApi,
      summary: vi.fn().mockResolvedValue({
        slug: "acme",
        name: "Acme",
        mode: "single",
        screening_questions: [],
      }),
    },
    api: {
      ...original.api,
      jobs: {
        ...original.api.jobs,
        get: vi.fn(),
        update: vi.fn(),
        publish: vi.fn(),
        close: vi.fn(),
        previewLink: vi.fn(),
      },
    },
    questionnaires: { ...original.questionnaires, list: vi.fn() },
    questions: { ...original.questions, resolve: vi.fn() },
  };
});

const mockedJobs = vi.mocked(api.jobs);

function makeJob(overrides: Partial<JobOut>): JobOut {
  return {
    screening_questions: [],
    id: "11111111-1111-1111-1111-111111111111",
    slug: "senior-frontend-engineer",
    title: "Senior Frontend Engineer",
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
    published_at: "2026-07-10T00:00:00Z",
    closed_at: null,
    created_at: "2026-07-01T00:00:00Z",
    updated_at: "2026-07-01T00:00:00Z",
    ...overrides,
  };
}

describe("EditJobPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedJobs.get.mockResolvedValue(makeJob({}));
    mockedJobs.previewLink.mockResolvedValue({
      url: "http://x/jobs/s?preview=default",
      expires_at: "2026-11-02T00:00:00Z",
    });
    vi.mocked(questionnaires.list).mockResolvedValue([]);
    vi.mocked(questions.resolve).mockResolvedValue([]);
  });

  it("renders breadcrumb with the edit segment, status pill and the status card", async () => {
    render(<EditJobPage />);
    expect(
      await screen.findByRole("heading", { name: "Senior Frontend Engineer" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "senior-frontend-engineer" })).toHaveAttribute(
      "href",
      "/admin/jobs/11111111-1111-1111-1111-111111111111",
    );
    expect(screen.getByText(/\/ edit$/)).toBeInTheDocument();
    expect(screen.getAllByText("Open").length).toBeGreaterThan(0);
    expect(screen.getByText(/Live since/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
    expect(screen.queryByText("quiz preview")).not.toBeInTheDocument();
  });

  it("shows the preview actions for an unpublished job in the rail", async () => {
    mockedJobs.get.mockResolvedValue(makeJob({ status: "draft", published_at: null }));
    mockedJobs.previewLink.mockResolvedValue({ url: "http://x/jobs/s?preview=t", expires_at: "2026-11-02T00:00:00Z" });
    render(<EditJobPage />);
    expect(await screen.findByRole("button", { name: "Copy preview link" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View as candidate" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "View as candidate" })).not.toBeInTheDocument();
  });

  it("links View as candidate to the live posting for a published job", async () => {
    render(<EditJobPage />);
    const view = await screen.findByRole("link", { name: "View as candidate" });
    // single mode: the posting lives at the instance root
    expect(view).toHaveAttribute(
      "href",
      expect.stringMatching(/^http:\/\/[^/]+\/jobs\/senior-frontend-engineer$/),
    );
    expect(view).toHaveAttribute("target", "_blank");
    expect(screen.queryByRole("button", { name: "View as candidate" })).not.toBeInTheDocument();
    expect(mockedJobs.previewLink).not.toHaveBeenCalled();
  });

  it("returns to the job overview after saving", async () => {
    mockedJobs.update.mockResolvedValue(makeJob({ title: "Staff Frontend Engineer" }));
    render(<EditJobPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(mockedJobs.update).toHaveBeenCalledWith(
      "11111111-1111-1111-1111-111111111111",
      expect.objectContaining({ title: "Senior Frontend Engineer" }),
    );
    expect(push).toHaveBeenCalledWith("/admin/jobs/11111111-1111-1111-1111-111111111111");
  });

  it("closes a published job from the status card and reloads", async () => {
    mockedJobs.close.mockResolvedValue(makeJob({ status: "closed" }));
    render(<EditJobPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });

    mockedJobs.get.mockResolvedValue(makeJob({ status: "closed" }));
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(mockedJobs.close).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toHaveTextContent("Applicants stay in your pipeline.");
    await userEvent.click(screen.getByRole("button", { name: "Close job" }));

    expect(mockedJobs.close).toHaveBeenCalledWith("11111111-1111-1111-1111-111111111111");
    expect(await screen.findByRole("button", { name: "Publish" })).toBeInTheDocument();
  });

  describe("unsaved changes", () => {
    it("asks before a breadcrumb click throws away an edit", async () => {
      render(<EditJobPage />);
      await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
      await userEvent.type(screen.getByLabelText("Job title"), " II");

      await userEvent.click(screen.getByRole("link", { name: "Jobs" }));
      const dialog = screen.getByRole("dialog");
      expect(dialog).toHaveTextContent("Leave without saving?");
      expect(screen.getByRole("button", { name: "Keep editing" })).toHaveFocus();
      expect(push).not.toHaveBeenCalled();

      await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.getByLabelText("Job title")).toHaveValue("Senior Frontend Engineer II");

      await userEvent.click(screen.getByRole("link", { name: "Jobs" }));
      await userEvent.click(screen.getByRole("button", { name: "Leave without saving" }));
      expect(push).toHaveBeenCalledWith("/admin/jobs");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("Cancel on a clean form navigates without a prompt", async () => {
      render(<EditJobPage />);
      await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
      const cancel = screen.getByRole("link", { name: "Cancel" });
      expect(cancel).toHaveAttribute("href", "/admin/jobs/11111111-1111-1111-1111-111111111111");

      const followed = vi.fn((event: MouseEvent) => event.preventDefault());
      document.addEventListener("click", followed);
      try {
        await userEvent.click(cancel);
      } finally {
        document.removeEventListener("click", followed);
      }
      // the click reached the link untouched: no dialog, nothing held back
      expect(followed).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("Cancel confirms when the form is dirty", async () => {
      render(<EditJobPage />);
      await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
      await userEvent.type(screen.getByLabelText("Tags"), "react{Enter}");

      await userEvent.click(screen.getByRole("link", { name: "Cancel" }));
      expect(screen.getByRole("dialog")).toHaveTextContent("Leave without saving?");
    });

    it("locks Publish / Close in the status card until the edit is saved or undone", async () => {
      render(<EditJobPage />);
      await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
      const close = screen.getByRole("button", { name: "Close" });
      expect(close).toBeEnabled();
      expect(screen.queryByText("Save changes first")).not.toBeInTheDocument();

      await userEvent.type(screen.getByLabelText("Job title"), "X");
      expect(close).toBeDisabled();
      expect(close).toHaveAccessibleDescription("Save changes first");

      // back to the starting value: nothing to save, nothing to lock
      await userEvent.type(screen.getByLabelText("Job title"), "{Backspace}");
      expect(close).toBeEnabled();
      expect(screen.queryByText("Save changes first")).not.toBeInTheDocument();
    });

    it("saves a dirty form without the leave prompt", async () => {
      mockedJobs.update.mockResolvedValue(makeJob({}));
      render(<EditJobPage />);
      await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
      await userEvent.type(screen.getByLabelText("Job title"), " II");
      await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
      expect(push).toHaveBeenCalledWith("/admin/jobs/11111111-1111-1111-1111-111111111111");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });
});
