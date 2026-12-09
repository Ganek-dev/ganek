import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  companyApi,
  type CompanyAdmin,
  questionnaires,
  questions,
  type BankPage,
  type QuestionnaireDetailOut,
  type QuestionOut,
  type ResolvedQuestion,
} from "@/lib/api";

import QuestionnaireBuilderPage from "./page";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useParams: () => ({ id: "q1" }),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    questionnaires: {
      list: vi.fn(),
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    questions: {
      ...original.questions,
      bank: vi.fn(),
      list: vi.fn(),
      resolve: vi.fn(),
    },
    companyApi: { ...original.companyApi, get: vi.fn() },
  };
});

const mockedQnr = vi.mocked(questionnaires);
const mockedQ = vi.mocked(questions);

function baseQuestionnaire(
  overrides: Partial<QuestionnaireDetailOut> = {},
): QuestionnaireDetailOut {
  return {
    id: "q1",
    name: "Frontend basics v2",
    description: "",
    shuffle: false,
    question_refs: ["py-gil-1", "js-closure-3"],
    created_at: "2026-07-25T10:00:00Z",
    updated_at: "2026-07-25T10:00:00Z",
    used_by: [],
    ...overrides,
  };
}

const JOBS = [
  { id: "job-1", title: "Backend Engineer", status: "published" as const },
  { id: "job-2", title: "SRE", status: "draft" as const },
];

const RESOLVED: ResolvedQuestion[] = [
  {
    id: "py-gil-1",
    prompt_md: "What does the GIL prevent?",
    tags: ["python"],
    difficulty: 2,
    time_limit_seconds: 15,
    source: "seed",
    status: "active",
    blocked: false,
  },
  {
    id: "js-closure-3",
    prompt_md: "Which of these captures `i` by value?",
    tags: ["javascript"],
    difficulty: 3,
    time_limit_seconds: 20,
    source: "seed",
    status: "active",
    blocked: false,
  },
];

const BANK: BankPage = {
  items: [
    {
      id: "py-gil-1",
      domain: "software-engineering",
      prompt_md: "What does the GIL prevent?",
      options: { a: "A", b: "B", c: "C", d: "D" },
      correct_key: "a",
      explanation_md: "",
      tags: ["python"],
      difficulty: 2,
      time_limit_seconds: 15,
      blocked: false,
    },
    {
      id: "py-list-alias-1",
      domain: "software-engineering",
      prompt_md: "Aliasing pitfall",
      options: { a: "A", b: "B", c: "C", d: "D" },
      correct_key: "a",
      explanation_md: "",
      tags: ["python"],
      difficulty: 2,
      time_limit_seconds: 15,
      blocked: false,
    },
  ],
  total: 2,
  tags: ["javascript", "python"],
  coverage: [
    { tag: "javascript", total: 1, by_difficulty: { "3": 1 }, blocked: 0 },
    { tag: "python", total: 1, by_difficulty: { "2": 1 }, blocked: 0 },
  ],
};

const OWN_ID = "3f0a1b2c-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const COMPANY: QuestionOut[] = [
  {
    id: OWN_ID,
    prompt_md: "Our deploy checklist: which step comes first?",
    options: { a: "A", b: "B", c: "C", d: "D" },
    correct_key: "a",
    explanation_md: "",
    tags: ["python", "devops"],
    difficulty: 3,
    time_limit_seconds: 30,
    status: "active",
    created_at: "2026-07-25T10:00:00Z",
    answered: false,
  },
  {
    id: "5b6c7d8e-9f00-4a11-b222-333444555666",
    prompt_md: "Retired question nobody should see",
    options: { a: "A", b: "B", c: "C", d: "D" },
    correct_key: "a",
    explanation_md: "",
    tags: ["python"],
    difficulty: 2,
    time_limit_seconds: 20,
    status: "retired",
    created_at: "2026-07-25T10:00:00Z",
    answered: true,
  },
];

describe("QuestionnaireBuilderPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockedQnr.get.mockResolvedValue(baseQuestionnaire());
    mockedQnr.update.mockImplementation(async (_id, patch) =>
      baseQuestionnaire({
        name: patch.name ?? "Frontend basics v2",
        shuffle: patch.shuffle ?? false,
        question_refs: patch.question_refs ?? ["py-gil-1", "js-closure-3"],
      }),
    );
    mockedQnr.delete.mockResolvedValue();
    mockedQ.resolve.mockResolvedValue(RESOLVED);
    mockedQ.bank.mockResolvedValue(BANK);
    mockedQ.list.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders the header, mix bar and each ref as a row", async () => {
    render(<QuestionnaireBuilderPage />);
    expect(await screen.findByLabelText("Questionnaire name")).toHaveValue(
      "Frontend basics v2",
    );
    expect(await screen.findByText("What does the GIL prevent?")).toBeInTheDocument();
    expect(screen.getByText(/Which of these captures/)).toBeInTheDocument();
    // difficulty-mix summary: 1 easy (d2), 1 medium (d3), 0 hard, 35s total
    expect(screen.getByText("2 questions · 35s at default limits")).toBeInTheDocument();
    const legend = screen.getByLabelText("Difficulty mix");
    expect(legend).toHaveTextContent(/^1 easy1 medium0 hard$/);
    expect(legend.querySelectorAll(".bg-g300, .bg-g500, .bg-g700")).toHaveLength(3);
  });

  it("focuses and selects the name of a set made a moment ago, then drops the flag", async () => {
    window.history.replaceState(null, "", "/admin/questionnaires/q1?new=1");
    try {
      render(<QuestionnaireBuilderPage />);
      const field = (await screen.findByLabelText("Questionnaire name")) as HTMLTextAreaElement;
      await waitFor(() => expect(field).toHaveFocus());
      expect(field.selectionStart).toBe(0);
      expect(field.selectionEnd).toBe("Frontend basics v2".length);
      expect(window.location.search).toBe("");
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("leaves focus alone when opening an existing set", async () => {
    render(<QuestionnaireBuilderPage />);
    const field = await screen.findByLabelText("Questionnaire name");
    expect(field).not.toHaveFocus();
  });

  it("adds a library question, removes an existing one, and PATCHes debounced", async () => {
    render(<QuestionnaireBuilderPage />);
    await screen.findAllByText("What does the GIL prevent?");

    // second library row (py-list-alias-1) is not yet in refs -> shows +Add
    // (the library loads once the set has resolved, so its tag can lead)
    await userEvent.click(await screen.findByRole("button", { name: /^Add / }));

    // remove the first attached row by targeting its Remove button directly
    const removeButtons = screen.getAllByRole("button", {
      name: /^Remove /,
    });
    await userEvent.click(removeButtons[0]);

    // debounce ⇒ single PATCH after 600ms with the final ref list
    vi.advanceTimersByTime(700);
    await waitFor(() => expect(mockedQnr.update).toHaveBeenCalledTimes(1));
    expect(mockedQnr.update.mock.calls[0][1]).toEqual(
      expect.objectContaining({
        question_refs: ["js-closure-3", "py-list-alias-1"],
      }),
    );
  });

  describe("library", () => {
    it("a company question appears under Yours and adds with its UUID ref", async () => {
      mockedQ.list.mockResolvedValue(COMPANY);
      render(<QuestionnaireBuilderPage />);
      await screen.findAllByText("What does the GIL prevent?");
      await screen.findByText("Our deploy checklist: which step comes first?");

      // All: own questions first, then the bank, with their real source
      const metaLines = screen.getAllByText(/python ·/);
      expect(metaLines[0]).toHaveTextContent("company");
      expect(screen.queryByText("Retired question nobody should see")).not.toBeInTheDocument();
      // the bank is asked only for what is still served, 25 at a time
      expect(mockedQ.bank).toHaveBeenLastCalledWith(
        expect.objectContaining({ blocked: false, limit: 25, offset: 0 }),
      );

      await userEvent.click(screen.getByRole("button", { name: "Yours" }));
      expect(screen.getByRole("button", { name: "Yours" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.queryByText("Aliasing pitfall")).not.toBeInTheDocument();
      expect(screen.getByText("1 question")).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: /^Add / }));
      expect(screen.getByRole("button", { name: /^Added: / })).toHaveAttribute("aria-disabled", "true");
      vi.advanceTimersByTime(700);
      await waitFor(() => expect(mockedQnr.update).toHaveBeenCalledTimes(1));
      expect(mockedQnr.update.mock.calls[0][1]).toEqual(
        expect.objectContaining({ question_refs: ["py-gil-1", "js-closure-3", OWN_ID] }),
      );

      await userEvent.click(screen.getByRole("button", { name: "Bank" }));
      expect(screen.queryByText("Our deploy checklist: which step comes first?")).not.toBeInTheDocument();
      expect(screen.getByText("Aliasing pitfall")).toBeInTheDocument();
    });

    it("library rows show the level as DifficultyDots, not a d-label", async () => {
      render(<QuestionnaireBuilderPage />);
      await screen.findAllByText("What does the GIL prevent?");
      const aliasRow = (await screen.findByText("Aliasing pitfall")).closest("div.flex");
      expect(aliasRow).not.toBeNull();
      expect(
        within(aliasRow as HTMLElement).getByRole("img", { name: "Difficulty 2 of 5" }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/\bd[1-5]\b/)).not.toBeInTheDocument();
      // every level in the page is the same component: one per set row and library row
      expect(screen.getAllByRole("img", { name: /^Difficulty [1-5] of 5$/ }).length).toBeGreaterThanOrEqual(
        4,
      );
    });

    it("shows shown-of-total and Load more fetches the next offset", async () => {
      mockedQ.bank.mockResolvedValue({ ...BANK, total: 40 });
      render(<QuestionnaireBuilderPage />);
      await screen.findAllByText("What does the GIL prevent?");
      expect(await screen.findByText("2 of 40")).toBeInTheDocument();

      mockedQ.bank.mockResolvedValueOnce({
        ...BANK,
        total: 40,
        items: [{ ...BANK.items[1], id: "py-decorator-2", prompt_md: "Decorator order" }],
      });
      await userEvent.click(screen.getByRole("button", { name: "Load more" }));
      await waitFor(() =>
        expect(mockedQ.bank).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 2 })),
      );
      expect(await screen.findByText("Decorator order")).toBeInTheDocument();
      // the first page is still there, appended to, not replaced
      expect(screen.getByText("Aliasing pitfall")).toBeInTheDocument();
      expect(screen.getByText("3 of 40")).toBeInTheDocument();
    });

    it("starts on the set's dominant tag and searches after a 250ms debounce", async () => {
      mockedQnr.get.mockResolvedValueOnce(
        baseQuestionnaire({ question_refs: ["py-gil-1", "js-closure-3", "py-list-alias-1"] }),
      );
      mockedQ.resolve.mockResolvedValueOnce([
        ...RESOLVED,
        { ...RESOLVED[0], id: "py-list-alias-1", prompt_md: "Aliasing pitfall" },
      ]);
      render(<QuestionnaireBuilderPage />);
      await screen.findAllByText("Aliasing pitfall");
      await waitFor(() => expect(screen.getByLabelText("Filter by tag")).toHaveValue("python"));
      await waitFor(() =>
        expect(mockedQ.bank).toHaveBeenLastCalledWith(expect.objectContaining({ tag: "python" })),
      );
      const callsBefore = mockedQ.bank.mock.calls.length;

      const search = screen.getByLabelText("Search library");
      await userEvent.type(search, "gil");
      // nothing yet: typing is not a request per keystroke
      expect(mockedQ.bank).toHaveBeenCalledTimes(callsBefore);
      vi.advanceTimersByTime(300);
      await waitFor(() => expect(mockedQ.bank).toHaveBeenCalledTimes(callsBefore + 1));
      expect(mockedQ.bank).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: "gil", tag: "python", offset: 0 }),
      );

      // a tag the user picks replaces the default
      await userEvent.selectOptions(screen.getByLabelText("Filter by tag"), "");
      await waitFor(() =>
        expect(mockedQ.bank).toHaveBeenLastCalledWith(expect.objectContaining({ tag: undefined })),
      );
    });

    it("an empty filtered result offers Clear filters", async () => {
      mockedQ.bank.mockResolvedValue({ items: [], total: 0, tags: [], coverage: [] });
      render(<QuestionnaireBuilderPage />);
      await screen.findAllByText("What does the GIL prevent?");
      expect(await screen.findByText("No questions match.")).toBeInTheDocument();
      // the default tag counts as an active filter
      await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
      expect(screen.getByLabelText("Filter by tag")).toHaveValue("");
      expect(screen.getByText("0 questions")).toBeInTheDocument();
    });

    it("a failed load says so and Retry loads the library", async () => {
      mockedQ.bank.mockRejectedValue(new Error("boom"));
      mockedQ.list.mockRejectedValue(new Error("boom"));
      render(<QuestionnaireBuilderPage />);
      await screen.findAllByText("What does the GIL prevent?");
      expect(await screen.findByText("Could not load the library.")).toBeInTheDocument();
      expect(screen.queryByLabelText("Loading library")).not.toBeInTheDocument();

      mockedQ.bank.mockResolvedValue(BANK);
      mockedQ.list.mockResolvedValue([]);
      await userEvent.click(screen.getByRole("button", { name: "Retry" }));
      expect(await screen.findByText("Aliasing pitfall")).toBeInTheDocument();
      expect(screen.queryByText("Could not load the library.")).not.toBeInTheDocument();
    });
  });

  describe("reorder and focus", () => {
    it("Move down on row 1 swaps the first two refs, announces the position and keeps focus on the row", async () => {
      render(<QuestionnaireBuilderPage />);
      await screen.findAllByText("What does the GIL prevent?");
      // the ends are closed: nothing above row 1, nothing below the last row
      expect(screen.getByRole("button", { name: "Move question 1 up" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Move question 2 down" })).toBeDisabled();

      await userEvent.click(screen.getByRole("button", { name: "Move question 1 down" }));
      expect(screen.getByText("Moved to position 2 of 2")).toBeInTheDocument();
      // the GIL row is now row 2; its Move down is disabled at the end, so
      // focus rests on its Move up rather than falling to <body>
      const rows = screen.getAllByRole("listitem");
      expect(rows[1]).toHaveTextContent("What does the GIL prevent?");
      expect(screen.getByRole("button", { name: "Move question 2 up" })).toHaveFocus();

      vi.advanceTimersByTime(700);
      await waitFor(() => expect(mockedQnr.update).toHaveBeenCalledTimes(1));
      expect(mockedQnr.update.mock.calls[0][1]).toEqual(
        expect.objectContaining({ question_refs: ["js-closure-3", "py-gil-1"] }),
      );
    });

    it("Move up by keyboard keeps focus on the moved row's Move up", async () => {
      render(<QuestionnaireBuilderPage />);
      await screen.findAllByText("What does the GIL prevent?");
      const moveUp = screen.getByRole("button", { name: "Move question 2 up" });
      moveUp.focus();
      await userEvent.keyboard("{Enter}");
      expect(screen.getByText("Moved to position 1 of 2")).toBeInTheDocument();
      expect(screen.getAllByRole("listitem")[0]).toHaveTextContent(/Which of these captures/);
      // at the top Move up is disabled, so the row's Move down holds focus
      expect(screen.getByRole("button", { name: "Move question 1 down" })).toHaveFocus();
    });

    it("after Remove, focus moves to the next row's Remove, then to the library search", async () => {
      render(<QuestionnaireBuilderPage />);
      await screen.findAllByText("What does the GIL prevent?");
      await screen.findByLabelText("Search library");

      const removes = screen.getAllByRole("button", { name: /^Remove / });
      removes[0]!.focus();
      await userEvent.keyboard("{Enter}");
      expect(screen.getByText("Removed. 1 question left")).toBeInTheDocument();
      const remaining = screen.getAllByRole("button", { name: /^Remove / });
      expect(remaining).toHaveLength(1);
      expect(remaining[0]).toHaveFocus();
      expect(document.activeElement?.closest("li")).toHaveTextContent(/Which of these captures/);

      await userEvent.keyboard("{Enter}");
      expect(screen.getByText("Removed. 0 questions left")).toBeInTheDocument();
      expect(screen.getByText("No questions yet")).toBeInTheDocument();
      expect(screen.getByLabelText("Search library")).toHaveFocus();
    });

    it("after Add the button stays as a disabled Added and keeps focus", async () => {
      render(<QuestionnaireBuilderPage />);
      await screen.findAllByText("What does the GIL prevent?");
      const add = await screen.findByRole("button", { name: /^Add / });
      add.focus();
      await userEvent.keyboard("{Enter}");
      expect(add).toHaveFocus();
      expect(add).toHaveTextContent("Added");
      expect(add).toHaveAttribute("aria-disabled", "true");
      expect(screen.getByText("Added as question 3 of 3")).toBeInTheDocument();
      // a second Enter on the Added button is a no-op
      await userEvent.keyboard("{Enter}");
      vi.advanceTimersByTime(700);
      await waitFor(() => expect(mockedQnr.update).toHaveBeenCalledTimes(1));
      expect(mockedQnr.update.mock.calls[0][1]).toEqual(
        expect.objectContaining({ question_refs: ["py-gil-1", "js-closure-3", "py-list-alias-1"] }),
      );
    });
  });

  it("toggling shuffle triggers a PATCH with shuffle:true", async () => {
    render(<QuestionnaireBuilderPage />);
    await screen.findByText("What does the GIL prevent?");
    await userEvent.click(screen.getByRole("switch", { name: "Shuffle question order" }));

    vi.advanceTimersByTime(700);
    await waitFor(() => expect(mockedQnr.update).toHaveBeenCalled());
    expect(mockedQnr.update.mock.calls.at(-1)![1]).toEqual(
      expect.objectContaining({ shuffle: true }),
    );
  });

  it("renders a warning row for refs the workspace can no longer see", async () => {
    mockedQnr.get.mockResolvedValueOnce(
      baseQuestionnaire({ question_refs: ["py-gil-1", "ghost-ref"] }),
    );
    // Only py-gil-1 resolves - ghost-ref stays missing after the promise settles.
    mockedQ.resolve.mockResolvedValueOnce([RESOLVED[0]]);
    render(<QuestionnaireBuilderPage />);

    // Poll until exactly one "missing" warning is present (py-gil-1 has
    // resolved, ghost-ref hasn't) - waiting on `findByText` for the GIL prompt
    // is not enough because the library sidebar also renders that prompt.
    await waitFor(() =>
      expect(
        screen.queryAllByText("Skipped at quiz time - not visible to this workspace"),
      ).toHaveLength(1),
    );
    expect(screen.getByText("Missing question ghost-ref")).toBeInTheDocument();
    expect(screen.queryByText("Missing question py-gil-1")).not.toBeInTheDocument();
  });

  describe("honest totals and candidate preview", () => {
    const RETIRED: ResolvedQuestion = {
      id: "old-ref-1",
      prompt_md: "A question we stopped asking",
      tags: ["python"],
      difficulty: 4,
      time_limit_seconds: 60,
      source: "company",
      status: "retired",
      blocked: false,
      options: { a: "Old A", b: "Old B" },
    };
    const WITH_OPTIONS: ResolvedQuestion[] = RESOLVED.map((row) => ({
      ...row,
      options: { a: `${row.id} first`, b: `${row.id} second`, c: `${row.id} third` },
    }));

    beforeEach(() => {
      mockedQnr.get.mockResolvedValue(
        baseQuestionnaire({ question_refs: ["py-gil-1", "old-ref-1", "js-closure-3"] }),
      );
      mockedQ.resolve.mockResolvedValue([WITH_OPTIONS[0]!, RETIRED, WITH_OPTIONS[1]!]);
      vi.mocked(companyApi.get).mockResolvedValue({
        name: "ACME",
        theme: { primary_color: "#0f766e", radius: "round" },
      } as CompanyAdmin);
    });

    it("labels a retired ref and leaves it out of the mix and the time", async () => {
      render(<QuestionnaireBuilderPage />);
      expect(
        await screen.findByText("Skipped at quiz time - retired"),
      ).toBeInTheDocument();
      // 15s + 20s served; the retired 60s hard question counts nowhere
      expect(
        screen.getByText("2 of 3 will be served · 35s at default limits"),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("Difficulty mix")).toHaveTextContent(
        /^1 easy1 medium0 hard$/,
      );
    });

    it("labels a blocked bank question as skipped", async () => {
      mockedQ.resolve.mockResolvedValue([
        { ...WITH_OPTIONS[0]!, blocked: true },
        RETIRED,
        WITH_OPTIONS[1]!,
      ]);
      render(<QuestionnaireBuilderPage />);
      expect(
        await screen.findByText("Skipped at quiz time - blocked company-wide"),
      ).toBeInTheDocument();
      expect(
        screen.getByText("1 of 3 will be served · 20s at default limits"),
      ).toBeInTheDocument();
    });

    it("previews only served questions in the company brand, with no answer marked", async () => {
      render(<QuestionnaireBuilderPage />);
      await screen.findByText("Skipped at quiz time - retired");
      await userEvent.click(screen.getByRole("button", { name: "Preview as candidate" }));
      const dialog = await screen.findByRole("dialog", { name: "Preview as candidate" });
      expect(within(dialog).getByText(/Question 1 of 2/)).toBeInTheDocument();
      expect(within(dialog).getByText("What does the GIL prevent?")).toBeInTheDocument();
      const options = within(dialog).getByRole("list", { name: "Options" });
      expect(within(options).getAllByRole("listitem")).toHaveLength(3);
      expect(options).toHaveTextContent("py-gil-1 first");
      // the brand variables of the branding page wrap the question
      await waitFor(() =>
        expect(options.closest("[style]")).toHaveStyle({ "--brand-primary": "#0f766e" }),
      );
      // no correct-answer marker in the markup
      expect(dialog.innerHTML).not.toMatch(/correct/i);

      await userEvent.click(within(dialog).getByRole("button", { name: /Next/ }));
      expect(within(dialog).getByText(/Question 2 of 2/)).toBeInTheDocument();
      expect(within(dialog).getByText(/Which of these captures/)).toBeInTheDocument();
      expect(within(dialog).getByRole("button", { name: /Next/ })).toBeDisabled();
      // the retired question is never part of the preview
      expect(within(dialog).queryByText("A question we stopped asking")).not.toBeInTheDocument();
    });

    it("cannot preview a set that serves nothing", async () => {
      mockedQnr.get.mockResolvedValue(baseQuestionnaire({ question_refs: ["old-ref-1"] }));
      mockedQ.resolve.mockResolvedValue([RETIRED]);
      render(<QuestionnaireBuilderPage />);
      expect(await screen.findByText("0 of 1 will be served")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Preview as candidate" })).toBeDisabled();
    });
  });

  describe("autosave", () => {
    it("clearing the name makes zero PATCH calls and asks for a name inline", async () => {
      render(<QuestionnaireBuilderPage />);
      const input = await screen.findByLabelText("Questionnaire name");
      await userEvent.clear(input);

      expect(screen.getByRole("alert")).toHaveTextContent("Name required");
      expect(input).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByText("Not saved")).toBeInTheDocument();
      vi.advanceTimersByTime(5000);
      await act(async () => {});
      expect(mockedQnr.update).not.toHaveBeenCalled();

      // a name again: one PATCH with the trimmed name, never "Untitled"
      await userEvent.type(input, "  Backend basics ");
      vi.advanceTimersByTime(700);
      await waitFor(() => expect(mockedQnr.update).toHaveBeenCalledTimes(1));
      expect(mockedQnr.update.mock.calls[0][1]).toEqual(
        expect.objectContaining({ name: "Backend basics" }),
      );
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("whitespace-only name changes are no-ops: no PATCH", async () => {
      render(<QuestionnaireBuilderPage />);
      const input = await screen.findByLabelText("Questionnaire name");
      await userEvent.type(input, "  ");
      vi.advanceTimersByTime(5000);
      await act(async () => {});
      expect(mockedQnr.update).not.toHaveBeenCalled();
      expect(screen.queryByText("Not saved")).not.toBeInTheDocument();
    });

    it("never loops: a server echo that differs from the sent name is not re-saved", async () => {
      mockedQnr.update.mockImplementation(async (_id, patch) =>
        baseQuestionnaire({ name: `${patch.name ?? ""} (server)`, shuffle: patch.shuffle ?? false }),
      );
      render(<QuestionnaireBuilderPage />);
      await screen.findByText("What does the GIL prevent?");
      await userEvent.click(screen.getByRole("switch", { name: "Shuffle question order" }));
      vi.advanceTimersByTime(700);
      await waitFor(() => expect(mockedQnr.update).toHaveBeenCalledTimes(1));
      vi.advanceTimersByTime(5000);
      await act(async () => {});
      expect(mockedQnr.update).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/^Saved \d{2}:\d{2}$/)).toBeInTheDocument();
    });

    it("toggling shuffle then unmounting within 100ms still sends one PATCH", async () => {
      const { unmount } = render(<QuestionnaireBuilderPage />);
      await screen.findByText("What does the GIL prevent?");
      await userEvent.click(screen.getByRole("switch", { name: "Shuffle question order" }));
      vi.advanceTimersByTime(100);
      unmount();

      expect(mockedQnr.update).toHaveBeenCalledTimes(1);
      expect(mockedQnr.update.mock.calls[0][1]).toEqual(expect.objectContaining({ shuffle: true }));
      expect(mockedQnr.update.mock.calls[0][2]).toEqual({ keepalive: true });
    });

    it("hiding the tab flushes the pending save with keepalive", async () => {
      render(<QuestionnaireBuilderPage />);
      await screen.findByText("What does the GIL prevent?");
      await userEvent.click(screen.getByRole("switch", { name: "Shuffle question order" }));
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "hidden",
      });
      try {
        act(() => {
          document.dispatchEvent(new Event("visibilitychange"));
        });
      } finally {
        Reflect.deleteProperty(document, "visibilityState");
      }
      expect(mockedQnr.update).toHaveBeenCalledTimes(1);
      expect(mockedQnr.update.mock.calls[0][2]).toEqual({ keepalive: true });
      // the debounce timer was cleared: no second PATCH for the same edit
      vi.advanceTimersByTime(2000);
      await act(async () => {});
      expect(mockedQnr.update).toHaveBeenCalledTimes(1);
    });

    it("warns before unload only while dirty or saving", async () => {
      render(<QuestionnaireBuilderPage />);
      await screen.findByText("What does the GIL prevent?");

      const clean = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(clean);
      expect(clean.defaultPrevented).toBe(false);

      await userEvent.click(screen.getByRole("switch", { name: "Shuffle question order" }));
      const dirty = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(dirty);
      expect(dirty.defaultPrevented).toBe(true);

      vi.advanceTimersByTime(700);
      await waitFor(() => expect(screen.getByText(/^Saved /)).toBeInTheDocument());
      const saved = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(saved);
      expect(saved.defaultPrevented).toBe(false);
    });

    it("a failed then successful save leaves no error; Retry resends", async () => {
      mockedQnr.update.mockRejectedValueOnce(new Error("boom"));
      render(<QuestionnaireBuilderPage />);
      await screen.findByText("What does the GIL prevent?");
      await userEvent.click(screen.getByRole("switch", { name: "Shuffle question order" }));
      vi.advanceTimersByTime(700);
      await waitFor(() => expect(screen.getByText("Save failed")).toBeInTheDocument());
      expect(mockedQnr.update).toHaveBeenCalledTimes(1);
      // the server message is not printed as a page-level error
      expect(screen.queryByText("boom")).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Retry" }));
      await waitFor(() => expect(mockedQnr.update).toHaveBeenCalledTimes(2));
      expect(mockedQnr.update.mock.calls[1][1]).toEqual(expect.objectContaining({ shuffle: true }));
      await waitFor(() => expect(screen.getByText(/^Saved \d{2}:\d{2}$/)).toBeInTheDocument());
      expect(screen.queryByText("Save failed")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    });

    it("the breadcrumb follows the typed name", async () => {
      render(<QuestionnaireBuilderPage />);
      const input = await screen.findByLabelText("Questionnaire name");
      await userEvent.clear(input);
      await userEvent.type(input, "Data v3");
      expect(screen.getByText(/\/ Data v3$/)).toBeInTheDocument();
    });
  });

  describe("layout holds", () => {
    it("renders the frame first: skeleton rows, no library card, nothing missing", async () => {
      let resolveGet: (row: QuestionnaireDetailOut) => void = () => {};
      mockedQnr.get.mockReturnValueOnce(
        new Promise<QuestionnaireDetailOut>((resolve) => {
          resolveGet = resolve;
        }),
      );
      render(<QuestionnaireBuilderPage />);
      // the header, mix card and list card are in place before the set is known
      const skeletonRows = screen.getByRole("list", { name: "Loading questions" }).children;
      expect(skeletonRows).toHaveLength(3);
      // the three controls' footprint is already there, so the stem column
      // has its final width before the rows land
      expect(skeletonRows[0]!.lastElementChild!.children).toHaveLength(3);
      expect(screen.getByLabelText("Loading difficulty mix")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Delete/ })).toBeDisabled();
      // the library would move on phones when the list takes its final length
      expect(screen.queryByLabelText("Search library")).not.toBeInTheDocument();
      expect(screen.queryByText(/No questions yet/)).not.toBeInTheDocument();

      await act(async () => {
        resolveGet(baseQuestionnaire());
      });
      expect(await screen.findByLabelText("Search library")).toBeInTheDocument();
      expect(screen.queryByRole("list", { name: "Loading questions" })).not.toBeInTheDocument();
    });

    it("a ref still resolving is a skeleton row, never a missing warning", async () => {
      let resolveRows: (rows: ResolvedQuestion[]) => void = () => {};
      mockedQ.resolve.mockReturnValueOnce(
        new Promise<ResolvedQuestion[]>((resolve) => {
          resolveRows = resolve;
        }),
      );
      render(<QuestionnaireBuilderPage />);
      await screen.findByLabelText("Questionnaire name");
      expect(screen.getAllByLabelText("Loading question")).toHaveLength(2);
      expect(screen.queryByText(/Missing question/)).not.toBeInTheDocument();
      expect(screen.queryByText(/not visible to this workspace/)).not.toBeInTheDocument();
      expect(screen.getByLabelText("Loading difficulty mix")).toBeInTheDocument();

      await act(async () => {
        resolveRows(RESOLVED);
      });
      expect(await screen.findAllByText("What does the GIL prevent?")).not.toHaveLength(0);
      expect(screen.queryByLabelText("Loading question")).not.toBeInTheDocument();
      expect(screen.getByText("2 questions · 35s at default limits")).toBeInTheDocument();
      expect(screen.getByLabelText("Difficulty mix")).toHaveTextContent("1 easy1 medium0 hard");
    });

    it("the left column can shrink below a stem's width", async () => {
      render(<QuestionnaireBuilderPage />);
      const input = await screen.findByLabelText("Questionnaire name");
      const grid = input.closest("section")!.querySelector(".grid")!;
      expect(grid).toHaveClass("lg:grid-cols-[minmax(0,1fr)_400px]");
      expect(grid.firstElementChild).toHaveClass("min-w-0");
    });

    it("an empty set has one empty state whose button focuses the library search", async () => {
      mockedQnr.get.mockResolvedValueOnce(baseQuestionnaire({ question_refs: [] }));
      render(<QuestionnaireBuilderPage />);
      expect(await screen.findByText("No questions yet")).toBeInTheDocument();
      // the mix card is a plain zero summary, not a second message
      expect(screen.getByText("0 questions")).toBeInTheDocument();
      expect(screen.getByLabelText("Difficulty mix")).toHaveTextContent("0 easy0 medium0 hard");
      expect(screen.queryByText(/on the right/)).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: "question library" })).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Add from the library" }));
      expect(screen.getByLabelText("Search library")).toHaveFocus();
    });

    it("the name is a one-row textarea that wraps and swallows Enter", async () => {
      render(<QuestionnaireBuilderPage />);
      const input = await screen.findByLabelText("Questionnaire name");
      expect(input.tagName).toBe("TEXTAREA");
      expect(input).toHaveAttribute("rows", "1");
      await userEvent.type(input, "{Enter} v3");
      expect(input).toHaveValue("Frontend basics v2 v3");
      await userEvent.paste("line\nbreak");
      expect(input).toHaveValue("Frontend basics v2 v3line break");
    });
  });

  describe("delete and jobs in use", () => {
    it("says a set is not attached, confirms in a dialog, then deletes and routes back", async () => {
      render(<QuestionnaireBuilderPage />);
      await screen.findByText("What does the GIL prevent?");
      expect(screen.getByText("Not attached to any job")).toBeInTheDocument();
      expect(screen.queryByText(/Changes apply to candidates/)).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: /Delete/ }));
      const dialog = screen.getByRole("alertdialog", { name: "Delete Frontend basics v2?" });
      expect(dialog).toHaveTextContent("This cannot be undone.");
      expect(mockedQnr.delete).not.toHaveBeenCalled();
      // Enter on the default focus cancels, it never deletes
      expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(mockedQnr.delete).not.toHaveBeenCalled();

      await userEvent.click(screen.getByRole("button", { name: /Delete/ }));
      await userEvent.click(screen.getByRole("button", { name: "Delete questionnaire" }));
      await waitFor(() => expect(mockedQnr.delete).toHaveBeenCalledWith("q1"));
      expect(push).toHaveBeenCalledWith("/admin/questionnaires");
    });

    it("names the jobs using the set, warns about edits and offers no Delete in the dialog", async () => {
      mockedQnr.get.mockResolvedValue(baseQuestionnaire({ used_by: JOBS }));
      render(<QuestionnaireBuilderPage />);
      await screen.findByText("What does the GIL prevent?");

      expect(screen.getByText(/Used by 2 jobs:/)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Backend Engineer" })).toHaveAttribute(
        "href",
        "/admin/jobs/job-1",
      );
      expect(screen.getByRole("link", { name: "SRE" })).toHaveAttribute("href", "/admin/jobs/job-2");
      expect(
        screen.getByText(/Changes apply to candidates who start the quiz from now on/),
      ).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: /Delete/ }));
      const dialog = screen.getByRole("alertdialog", { name: "Frontend basics v2 is in use" });
      expect(dialog).toHaveTextContent("Used by 2 jobs. Detach it from each job's quiz");
      const list = screen.getByRole("list", { name: "Jobs using this questionnaire" });
      expect(list).toHaveTextContent("Backend Engineer");
      expect(list).toHaveTextContent("Open");
      expect(list).toHaveTextContent("SRE");
      expect(list).toHaveTextContent("Draft");
      expect(
        screen.queryByRole("button", { name: "Delete questionnaire" }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(mockedQnr.delete).not.toHaveBeenCalled();
    });

    it("shows the jobs the API names when a delete is refused after load", async () => {
      mockedQnr.delete.mockRejectedValue(
        new ApiError(409, "Used by 1 job (SRE).", {
          code: "questionnaire_in_use",
          message: "Used by 1 job (SRE).",
          jobs: [JOBS[1]],
        }),
      );
      render(<QuestionnaireBuilderPage />);
      await screen.findByText("What does the GIL prevent?");
      await userEvent.click(screen.getByRole("button", { name: /Delete/ }));
      await userEvent.click(screen.getByRole("button", { name: "Delete questionnaire" }));

      await screen.findByRole("alertdialog", { name: "Frontend basics v2 is in use" });
      expect(screen.getByRole("list", { name: "Jobs using this questionnaire" })).toHaveTextContent(
        "SRE",
      );
      expect(
        screen.queryByRole("button", { name: "Delete questionnaire" }),
      ).not.toBeInTheDocument();
      expect(push).not.toHaveBeenCalled();
      // the header follows: the set is attached after all
      expect(screen.getByText(/Used by 1 job:/)).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("shows other delete failures as the page error", async () => {
      mockedQnr.delete.mockRejectedValue(new ApiError(500, "Delete failed upstream"));
      render(<QuestionnaireBuilderPage />);
      await screen.findByText("What does the GIL prevent?");
      await userEvent.click(screen.getByRole("button", { name: /Delete/ }));
      await userEvent.click(screen.getByRole("button", { name: "Delete questionnaire" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Delete failed upstream");
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
  });

  describe("row names", () => {
    it("Add and Remove say which question, and inline code loses its backticks", async () => {
      render(<QuestionnaireBuilderPage />);
      await screen.findAllByText("What does the GIL prevent?");
      await screen.findByRole("button", { name: "Add Aliasing pitfall" });

      expect(screen.getByRole("button", { name: "Remove What does the GIL prevent?" })).toBeInTheDocument();
      const remove = screen.getByRole("button", { name: "Remove Which of these captures i by value?" });
      const row = remove.closest("li")!;
      expect(row.textContent).not.toContain("`");
      expect(row.querySelector("code")).toHaveTextContent("i");
      expect(within(row).getByTitle("Which of these captures i by value?")).toBeInTheDocument();
      // the two Remove names differ, so a controls list tells them apart
      const names = screen.getAllByRole("button", { name: /^Remove / }).map((b) => b.getAttribute("aria-label"));
      expect(new Set(names).size).toBe(names.length);
    });
  });
});
