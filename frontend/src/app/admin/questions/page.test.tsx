import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  api,
  questionnaires,
  questions,
  type BankPage,
  type JobOut,
  type QuestionOut,
  type QuestionnaireListOut,
} from "@/lib/api";

import { contrastRatio } from "@/lib/brand";

import QuestionsPage from "./page";

/** what the address bar holds when the page mounts; tests set it per case */
let search = new URLSearchParams();
const replace = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/questions",
  useRouter: () => ({ push, replace }),
  useSearchParams: () => search,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: { ...original.api, jobs: { ...original.api.jobs, list: vi.fn() } },
    questions: {
      list: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      duplicate: vi.fn(),
      retire: vi.fn(),
      unretire: vi.fn(),
      bank: vi.fn(),
      block: vi.fn(),
      unblock: vi.fn(),
      resolve: vi.fn(),
      usage: vi.fn(),
      stats: vi.fn(),
    },
    questionnaires: {
      list: vi.fn(),
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  };
});

const mocked = vi.mocked(questions);
const mockedQnr = vi.mocked(questionnaires);
const mockedJobs = vi.mocked(api.jobs);

/** One published job whose quiz draws from the "internal" tag. */
const job: JobOut = {
  screening_questions: [],
  id: "11111111-1111-1111-1111-111111111111",
  slug: "platform-engineer",
  title: "Platform engineer",
  description_md: "",
  location: "",
  remote_policy: "remote",
  employment_type: "full_time",
  salary_min: null,
  salary_max: null,
  salary_currency: null,
  salary_period: "year",
  closes_at: null,
  tags: ["python"],
  status: "published",
  quiz_config: {
    enabled: true,
    tags: ["internal"],
    question_count: 6,
    include_company_questions: true,
    time_limit_seconds: 20,
    difficulties: null,
    exclude_ids: [],
    questionnaire_id: null,
  },
  published_at: "2026-07-01T00:00:00Z",
  closed_at: null,
  created_at: "2026-07-01T00:00:00Z",
  updated_at: "2026-07-01T00:00:00Z",
} as JobOut;

const questionnaire: QuestionnaireListOut = {
  id: "qnr-1",
  name: "Frontend basics v2",
  description: "",
  shuffle: false,
  question_refs: ["css-box-2"],
  created_at: "2026-07-25T10:00:00Z",
  updated_at: "2026-07-25T10:00:00Z",
  active_count: 1,
  easy_count: 0,
  medium_count: 1,
  hard_count: 0,
  total_seconds: 15,
  used_by: [],
};

const existing: QuestionOut = {
  id: "co-abc",
  prompt_md: "What does our deploy script do?",
  options: { a: "Deploys", b: "Builds", c: "Tests", d: "Nothing" },
  correct_key: "a",
  explanation_md: "",
  tags: ["internal"],
  difficulty: 2,
  time_limit_seconds: 15,
  status: "active",
  created_at: "2026-07-22T10:00:00Z",
  answered: false,
};

const bankPage: BankPage = {
  items: [
    {
      id: "py-gil-1",
      domain: "software-engineering",
      prompt_md: "What does the GIL prevent?",
      options: { a: "Parallel bytecode", b: "IO", c: "Imports", d: "GC" },
      correct_key: "a",
      explanation_md: "",
      tags: ["python"],
      difficulty: 3,
      time_limit_seconds: 15,
      blocked: false,
    },
  ],
  total: 42,
  tags: ["asyncio", "python"],
  coverage: [
    { tag: "asyncio", total: 4, by_difficulty: { "2": 1, "3": 3 }, blocked: 0 },
    {
      tag: "python",
      total: 38,
      by_difficulty: { "1": 6, "2": 11, "3": 12, "4": 8, "5": 1 },
      blocked: 0,
    },
  ],
};

describe("QuestionsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    search = new URLSearchParams();
    mocked.list.mockResolvedValue([existing]);
    mocked.create.mockResolvedValue({ ...existing, id: "co-new" });
    mocked.update.mockResolvedValue(existing);
    mocked.duplicate.mockResolvedValue({ ...existing, id: "co-new" });
    mocked.retire.mockResolvedValue({ ...existing, status: "retired" });
    mocked.unretire.mockResolvedValue({ ...existing, status: "active" });
    mocked.bank.mockResolvedValue(bankPage);
    mocked.block.mockResolvedValue(undefined);
    mocked.unblock.mockResolvedValue(undefined);
    mockedQnr.list.mockResolvedValue([questionnaire]);
    mocked.usage.mockResolvedValue({});
    mocked.stats.mockResolvedValue({});
    mockedJobs.list.mockResolvedValue([job]);
    mockedQnr.update.mockImplementation(async (id, patch) => ({
      ...questionnaire,
      id,
      question_refs: patch.question_refs ?? questionnaire.question_refs,
    }));
  });

  it("defaults to the bank tab with filters and blocks a question", async () => {
    render(<QuestionsPage />);
    expect(await screen.findByText("What does the GIL prevent?")).toBeInTheDocument();
    expect(screen.getByText("1-1 of 42")).toBeInTheDocument();

    // 5-dot scale + Source pill replace the old options list
    expect(screen.getByRole("img", { name: "Difficulty 3 of 5" })).toBeInTheDocument();
    expect(screen.queryByText("d3")).not.toBeInTheDocument();
    expect(screen.getByText("open bank")).toBeInTheDocument();
    expect(screen.queryByText(/✓ a\)/)).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Filter by tag"), "python");
    await waitFor(() =>
      expect(mocked.bank).toHaveBeenLastCalledWith(expect.objectContaining({ tag: "python" })),
    );

    await userEvent.click(screen.getByRole("button", { name: /^Block: / }));
    await waitFor(() => expect(mocked.block).toHaveBeenCalledWith("py-gil-1"));
    // the company-wide change is said out loud, with the way back
    const toast = await screen.findByText("Blocked from all quizzes");
    await userEvent.click(within(toast.parentElement!).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(mocked.unblock).toHaveBeenCalledWith("py-gil-1"));
    expect(await screen.findByText("Back in your quizzes")).toBeInTheDocument();
  });

  it("marks a blocked row with a pill at full opacity and filters by Show", async () => {
    mocked.bank.mockResolvedValue({
      ...bankPage,
      items: [{ ...bankPage.items[0], blocked: true }],
    });
    render(<QuestionsPage />);
    const row = (await screen.findByText("What does the GIL prevent?")).closest("tr")!;
    expect(within(row).getByText("blocked")).toBeInTheDocument();
    expect(within(row).queryByText("open bank")).not.toBeInTheDocument();
    expect(row.className).not.toMatch(/opacity/);
    expect(within(row).getByRole("button", { name: /^Unblock: / })).toBeInTheDocument();

    // the meta line is --gray-500 on --surface in both themes (globals.css);
    // with the row no longer dimmed that is the contrast candidates' recruiters read
    expect(contrastRatio("#71717a", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#94949e", "#1b1b1f")).toBeGreaterThanOrEqual(4.5);

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Show" }), "blocked");
    await waitFor(() =>
      expect(mocked.bank).toHaveBeenLastCalledWith(
        expect.objectContaining({ blocked: true, offset: 0 }),
      ),
    );
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Show" }), "active");
    await waitFor(() =>
      expect(mocked.bank).toHaveBeenLastCalledWith(expect.objectContaining({ blocked: false })),
    );
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() =>
      expect(mocked.bank).toHaveBeenLastCalledWith(expect.objectContaining({ blocked: undefined })),
    );
  });

  it("shows bank coverage per tag: counts in the select, a strip once a tag is picked", async () => {
    render(<QuestionsPage />);
    await screen.findByText("What does the GIL prevent?");
    const select = screen.getByRole("combobox", { name: "Filter by tag" });
    expect(within(select).getByRole("option", { name: "Tag: python (38)" })).toBeInTheDocument();
    expect(within(select).getByRole("option", { name: "Tag: asyncio (4)" })).toBeInTheDocument();
    // nothing to read before a tag is picked
    expect(screen.queryByText(/^\d+ questions$/)).not.toBeInTheDocument();

    await userEvent.selectOptions(select, "python");
    const total = await screen.findByText("38 questions");
    const strip = total.parentElement!;
    const levels = [1, 2, 3, 4, 5].map((level) =>
      within(strip).getByText(new RegExp(`^d${level} \\d+`)).textContent!,
    );
    const counts = levels.map((text) => Number(text.match(/^d\d (\d+)/)![1]));
    expect(counts).toEqual([6, 11, 12, 8, 1]);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(38);
    // the thin level is named, not only coloured
    expect(within(strip).getByText("d5 1 (thin)").className).toMatch(/text-warn/);
    expect(within(strip).getByText("d1 6").className).not.toMatch(/text-warn/);
    expect(within(strip).queryByText(/blocked by you/)).not.toBeInTheDocument();

    // a level with no questions reads as thin too, blocked ones are said beside the count
    mocked.bank.mockResolvedValue({
      ...bankPage,
      coverage: [
        bankPage.coverage[0],
        { tag: "python", total: 3, by_difficulty: { "2": 1, "3": 2 }, blocked: 2 },
      ],
    });
    await userEvent.selectOptions(select, "asyncio");
    await userEvent.selectOptions(select, "python");
    expect(await screen.findByText("3 questions")).toBeInTheDocument();
    expect(screen.getByText("d1 0 (thin)")).toBeInTheDocument();
    expect(screen.getByText("2 blocked by you")).toBeInTheDocument();
  });

  it("clears active filters via the Clear link", async () => {
    render(<QuestionsPage />);
    await screen.findByText("What does the GIL prevent?");
    expect(screen.queryByRole("button", { name: "Clear" })).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Search questions"), "gil");
    expect(await screen.findByRole("button", { name: "Clear" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() =>
      expect(mocked.bank).toHaveBeenLastCalledWith(expect.objectContaining({ q: undefined })),
    );
    expect(screen.queryByRole("button", { name: "Clear" })).not.toBeInTheDocument();
  });

  it("retires a company question only after the impact is confirmed", async () => {
    mocked.usage.mockResolvedValue({ "co-abc": 2 });
    render(<QuestionsPage />);
    await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
    expect(await screen.findByText("What does our deploy script do?")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("table")).toHaveTextContent("2 questionnaires"));

    await userEvent.click(screen.getByRole("button", { name: /^Retire: / }));
    const dialog = await screen.findByRole("dialog", { name: "Retire this question?" });
    expect(dialog).toHaveTextContent(
      "Used in 2 questionnaires. Retired questions stop being served; past results keep it.",
    );
    expect(mocked.retire).not.toHaveBeenCalled();
    // focus starts on Cancel: Enter on a slip does nothing
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();

    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocked.retire).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: /^Retire: / }));
    await userEvent.click(screen.getByRole("button", { name: "Retire question" }));
    await waitFor(() => expect(mocked.retire).toHaveBeenCalledWith("co-abc"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("names the unused case in the retire dialog", async () => {
    render(<QuestionsPage />);
    await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
    await screen.findByText("What does our deploy script do?");
    await userEvent.click(screen.getByRole("button", { name: /^Retire: / }));
    expect(await screen.findByRole("dialog")).toHaveTextContent(
      "No questionnaire uses it. Retired questions stop being served; past results keep it.",
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocked.retire).not.toHaveBeenCalled();
  });

  it("offers Unretire on a retired row and restores it", async () => {
    mocked.list.mockResolvedValue([{ ...existing, status: "retired" }]);
    render(<QuestionsPage />);
    await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
    const row = (await screen.findByText("What does our deploy script do?")).closest("tr")!;
    expect(within(row).getByText("retired")).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: /^Retire: / })).not.toBeInTheDocument();

    mocked.list.mockResolvedValue([existing]);
    await userEvent.click(within(row).getByRole("button", { name: /^Unretire: / }));
    await waitFor(() => expect(mocked.unretire).toHaveBeenCalledWith("co-abc"));
    await waitFor(() => expect(screen.getByRole("button", { name: /^Retire: / })).toBeInTheDocument());
  });

  it("renders the Used-in column when a question is referenced by questionnaires", async () => {
    mocked.usage.mockResolvedValue({ "py-gil-1": 3 });
    render(<QuestionsPage />);
    const row = (await screen.findByText("What does the GIL prevent?")).closest("tr")!;
    await waitFor(() =>
      expect(row).toHaveTextContent("3 questionnaires"),
    );
  });

  it("shows answer stats under the difficulty and a chip when the hint fires", async () => {
    mocked.stats.mockResolvedValue({
      "py-gil-1": {
        served: 42,
        correct_rate: 0.88,
        timeout_rate: 0.05,
        avg_response_ms: 7000,
        hint: "easier",
      },
    });
    render(<QuestionsPage />);
    const row = (await screen.findByText("What does the GIL prevent?")).closest("tr")!;
    await waitFor(() => expect(row).toHaveTextContent("88% of 42"));
    expect(within(row).getByText("looks easier")).toBeInTheDocument();
    expect(within(row).getByText("looks easier")).toHaveAttribute(
      "title",
      "88% of 42 candidates answered correctly, 5% timed out, 7s on average. A difficulty 3 usually lands between 50% and 70%. Candidates found this easier than its rating.",
    );
    expect(within(row).getByText("looks easier").getAttribute("title")).not.toMatch(/\bPR\b/);
  });

  it("shows the sample without a chip when the hint is empty", async () => {
    mocked.stats.mockResolvedValue({
      "py-gil-1": {
        served: 25,
        correct_rate: 0.6,
        timeout_rate: 0,
        avg_response_ms: 9000,
        hint: null,
      },
    });
    render(<QuestionsPage />);
    const row = (await screen.findByText("What does the GIL prevent?")).closest("tr")!;
    await waitFor(() => expect(row).toHaveTextContent("60% of 25"));
    expect(within(row).queryByText(/looks/)).not.toBeInTheDocument();
  });

  it("hides the percentage below the sample floor", async () => {
    mocked.stats.mockResolvedValue({
      "py-gil-1": {
        served: 7,
        correct_rate: 0.5,
        timeout_rate: 0,
        avg_response_ms: 9000,
        hint: null,
      },
    });
    render(<QuestionsPage />);
    const row = (await screen.findByText("What does the GIL prevent?")).closest("tr")!;
    await waitFor(() => expect(row).toHaveTextContent("Too few answers yet"));
    expect(row.textContent).not.toMatch(/%/);

    await userEvent.click(screen.getByRole("button", { name: "What does the GIL prevent?" }));
    const detail = screen.getByRole("list", { name: "Options" }).closest("tr")!;
    expect(detail).toHaveTextContent("Too few answers yet. 7 answers so far; the report starts at 20.");
    expect(detail.textContent).not.toMatch(/%/);
    expect(screen.queryByRole("link", { name: /Suggest a change/ })).not.toBeInTheDocument();
  });

  describe("read a question in full", () => {
    it("opens a bank row to its options with one Correct marker, by keyboard", async () => {
      mockedQnr.list.mockResolvedValue([
        { ...questionnaire, question_refs: ["css-box-2", "py-gil-1"] },
        { ...questionnaire, id: "qnr-2", name: "Backend screen", question_refs: ["sql-join-1"] },
      ]);
      render(<QuestionsPage />);
      const toggle = await screen.findByRole("button", { name: "What does the GIL prevent?" });
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("list", { name: "Options" })).not.toBeInTheDocument();

      toggle.focus();
      await userEvent.keyboard("{Enter}");
      expect(toggle).toHaveAttribute("aria-expanded", "true");
      const options = within(screen.getByRole("list", { name: "Options" })).getAllByRole(
        "listitem",
      );
      expect(options.map((o) => o.textContent)).toEqual([
        "AParallel bytecodeCorrect",
        "BIO",
        "CImports",
        "DGC",
      ]);
      expect(screen.getAllByText("Correct")).toHaveLength(1);
      expect(screen.getByText("No explanation given.")).toBeInTheDocument();
      expect(screen.getByText("No candidate has answered this question yet.")).toBeInTheDocument();

      // the questionnaires that use it, by name, as links to the builder
      const link = await screen.findByRole("link", { name: "Frontend basics v2" });
      expect(link).toHaveAttribute("href", "/admin/questionnaires/qnr-1");
      expect(screen.queryByRole("link", { name: "Backend screen" })).not.toBeInTheDocument();

      await userEvent.keyboard(" ");
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("list", { name: "Options" })).not.toBeInTheDocument();
    });

    it("explains calibration in plain words and points bank questions at GitHub", async () => {
      mocked.stats.mockResolvedValue({
        "py-gil-1": {
          served: 42,
          correct_rate: 0.88,
          timeout_rate: 0.05,
          avg_response_ms: 7000,
          hint: "easier",
        },
      });
      render(<QuestionsPage />);
      await userEvent.click(await screen.findByRole("button", { name: "What does the GIL prevent?" }));
      const detail = screen.getByRole("list", { name: "Options" }).closest("tr")!;
      expect(detail).toHaveTextContent(
        "88% of 42 candidates answered correctly, 5% timed out, 7s on average. A difficulty 3 usually lands between 50% and 70%. Candidates found this easier than its rating.",
      );
      expect(detail.textContent).not.toMatch(/\bPR\b/);
      expect(screen.getByRole("link", { name: "Suggest a change on GitHub" })).toHaveAttribute(
        "href",
        "https://github.com/Ganek-dev/ganek/tree/main/questions/software-engineering",
      );
    });

    it("opens a company row with its explanation and a rating suggestion instead of a link", async () => {
      mocked.list.mockResolvedValue([
        { ...existing, explanation_md: "It runs `deploy.sh` on the **main** branch." },
      ]);
      mocked.stats.mockResolvedValue({
        "co-abc": {
          served: 30,
          correct_rate: 0.2,
          timeout_rate: 0.1,
          avg_response_ms: null,
          hint: "harder",
        },
      });
      render(<QuestionsPage />);
      await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
      await userEvent.click(
        await screen.findByRole("button", { name: "What does our deploy script do?" }),
      );
      const detail = screen.getByRole("list", { name: "Options" }).closest("tr")!;
      expect(within(detail).getAllByText("Correct")).toHaveLength(1);
      expect(within(detail).getByText("main").tagName).toBe("STRONG");
      expect(detail).toHaveTextContent(
        "20% of 30 candidates answered correctly, 10% timed out. A difficulty 2 usually lands between 70% and 85%. Candidates found this harder than its rating.",
      );
      expect(within(detail).getByText("Consider a higher rating.")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /GitHub/ })).not.toBeInTheDocument();
      expect(detail).toHaveTextContent("internal15s");
      expect(within(detail).getByRole("img", { name: "Difficulty 2 of 5" })).toBeInTheDocument();
      expect(within(detail).queryByText("d2")).not.toBeInTheDocument();
    });
  });

  it("bulk-select bar appends selected refs to a questionnaire", async () => {
    render(<QuestionsPage />);
    const row = (await screen.findByText("What does the GIL prevent?")).closest("tr")!;

    // no bar until something is selected
    expect(screen.queryByRole("region", { name: "Bulk actions" })).not.toBeInTheDocument();
    await userEvent.click(
      row.querySelector('input[type="checkbox"]') as HTMLInputElement,
    );

    const bar = await screen.findByRole("region", { name: "Bulk actions" });
    expect(bar).toHaveTextContent("1 selected");

    // Add is inert until a questionnaire is picked
    const add = within(bar).getByRole("button", { name: "Add" });
    expect(add).toBeDisabled();

    // picking alone writes nothing: a misclick in the select is free
    await userEvent.selectOptions(
      within(bar).getByRole("combobox", { name: "Questionnaire to add to" }),
      "qnr-1",
    );
    expect(mockedQnr.update).not.toHaveBeenCalled();
    expect(add).toBeEnabled();

    await userEvent.click(add);
    await waitFor(() =>
      expect(mockedQnr.update).toHaveBeenCalledWith("qnr-1", {
        question_refs: ["css-box-2", "py-gil-1"],
      }),
    );
    // flash sits inside the bar; selection persists so the user can add to
    // a second questionnaire without re-selecting
    const flash = await within(bar).findByRole("status");
    expect(flash).toHaveTextContent(/Added 1 question to "Frontend basics v2"/);
    expect(bar).toHaveTextContent("1 selected");

    // Undo restores the questionnaire's previous ref list exactly
    await userEvent.click(within(flash).getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(mockedQnr.update).toHaveBeenLastCalledWith("qnr-1", {
        question_refs: ["css-box-2"],
      }),
    );
    expect(within(bar).getByRole("status")).toHaveTextContent(
      /Undone - "Frontend basics v2" is back to 1 question/,
    );
    expect(within(bar).queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();

    // Deselect clears the selection and hides the bar
    await userEvent.click(screen.getByRole("button", { name: "Deselect" }));
    expect(screen.queryByRole("region", { name: "Bulk actions" })).not.toBeInTheDocument();
  });

  it("creates a question with normalized tags", async () => {
    render(<QuestionsPage />);
    await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
    await userEvent.click(await screen.findByRole("button", { name: "New question" }));
    await userEvent.type(
      screen.getByLabelText(/Question \(markdown/),
      "What is our style guide?",
    );
    await userEvent.type(screen.getByLabelText("Option A"), "PEP8");
    await userEvent.type(screen.getByLabelText("Option B"), "Chaos");
    await userEvent.type(screen.getByLabelText("Option C"), "Tabs");
    await userEvent.type(screen.getByLabelText("Option D"), "None");
    await userEvent.click(screen.getByRole("radio", { name: "A is correct" }));
    await userEvent.type(screen.getByLabelText("Tags"), " Internal, style ");
    await userEvent.click(screen.getByRole("button", { name: "Create question" }));

    await waitFor(() =>
      expect(mocked.create).toHaveBeenCalledWith(
        expect.objectContaining({
          prompt_md: "What is our style guide?",
          options: { a: "PEP8", b: "Chaos", c: "Tabs", d: "None" },
          correct_key: "a",
          tags: ["internal", "style"],
          difficulty: 3,
          time_limit_seconds: 15,
        }),
      ),
    );
  });

  describe("edit until the first answer", () => {
    it("edits an unanswered company question in place from a prefilled form", async () => {
      render(<QuestionsPage />);
      await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
      const row = (await screen.findByText("What does our deploy script do?")).closest("tr")!;
      expect(within(row).queryByRole("button", { name: /^Duplicate and edit: / })).toBeNull();
      await userEvent.click(within(row).getByRole("button", { name: /^Edit: / }));

      const form = screen.getByRole("form", { name: "Edit question" });
      const prompt = within(form).getByLabelText(/Question \(markdown/);
      expect(prompt).toHaveValue("What does our deploy script do?");
      expect(within(form).getByLabelText("Option B")).toHaveValue("Builds");
      expect(within(form).getByRole("button", { name: "Remove tag internal" })).toBeInTheDocument();
      expect(within(form).getByRole("radio", { name: "A is correct" })).toBeChecked();
      expect(within(form).getByLabelText("Difficulty")).toHaveValue("2");
      expect(within(form).queryByText(/cannot change in place/)).toBeNull();
      // the header button now closes the form
      expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();

      await userEvent.clear(prompt);
      await userEvent.type(prompt, "What does our deploy script really do?");
      await userEvent.click(within(form).getByRole("button", { name: "Save changes" }));

      await waitFor(() =>
        expect(mocked.update).toHaveBeenCalledWith(
          "co-abc",
          expect.objectContaining({
            prompt_md: "What does our deploy script really do?",
            options: { a: "Deploys", b: "Builds", c: "Tests", d: "Nothing" },
            correct_key: "a",
            tags: ["internal"],
            difficulty: 2,
            time_limit_seconds: 15,
          }),
        ),
      );
      expect(mocked.create).not.toHaveBeenCalled();
      expect(mocked.duplicate).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.queryByRole("form")).not.toBeInTheDocument());
      expect(mocked.list).toHaveBeenCalledTimes(2);
    });

    it("offers Duplicate and edit on an answered question and explains what happens", async () => {
      mocked.list.mockResolvedValue([{ ...existing, answered: true }]);
      render(<QuestionsPage />);
      await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
      const row = (await screen.findByText("What does our deploy script do?")).closest("tr")!;
      expect(within(row).queryByRole("button", { name: /^Edit: / })).toBeNull();
      await userEvent.click(within(row).getByRole("button", { name: /^Duplicate and edit: / }));

      const form = screen.getByRole("form", { name: "Edit question" });
      expect(form).toHaveTextContent(
        "Candidates have answered this question, so it cannot change in place. Saving creates a new question with your changes and retires this one; past results keep the original. Questionnaires that use it switch to the new question.",
      );
      expect(within(form).getByLabelText(/Question \(markdown/)).toHaveValue(
        "What does our deploy script do?",
      );
      await userEvent.click(within(form).getByRole("radio", { name: "B is correct" }));
      await userEvent.click(within(form).getByRole("button", { name: "Save as a new question" }));

      await waitFor(() =>
        expect(mocked.duplicate).toHaveBeenCalledWith(
          "co-abc",
          expect.objectContaining({ prompt_md: "What does our deploy script do?", correct_key: "b" }),
        ),
      );
      expect(mocked.update).not.toHaveBeenCalled();
      expect(mocked.create).not.toHaveBeenCalled();
    });

    it("shows the server's refusal when the question was answered meanwhile", async () => {
      mocked.update.mockRejectedValue(
        new Error("Candidates have already answered this question, so it cannot change in place."),
      );
      render(<QuestionsPage />);
      await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
      await screen.findByText("What does our deploy script do?");
      await userEvent.click(screen.getByRole("button", { name: /^Edit: / }));
      await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Candidates have already answered this question",
      );
      // the form stays open with the typed values
      expect(screen.getByRole("form", { name: "Edit question" })).toBeInTheDocument();
    });

    it("keeps Unretire alone on a retired row", async () => {
      mocked.list.mockResolvedValue([{ ...existing, status: "retired", answered: true }]);
      render(<QuestionsPage />);
      await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
      const row = (await screen.findByText("What does our deploy script do?")).closest("tr")!;
      expect(within(row).getByRole("button", { name: /^Unretire: / })).toBeInTheDocument();
      for (const name of ["Edit", "Duplicate and edit", "Retire"]) {
        expect(within(row).queryByRole("button", { name })).toBeNull();
      }
    });
  });

  describe("create question form", () => {
    async function openNewForm() {
      render(<QuestionsPage />);
      await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
      await userEvent.click(await screen.findByRole("button", { name: "New question" }));
      return screen.getByRole("form", { name: "New question" });
    }

    async function fillValid(form: HTMLElement) {
      await userEvent.type(within(form).getByLabelText(/Question \(markdown/), "What is our style guide?");
      for (const [key, text] of [["A", "PEP8"], ["B", "Chaos"], ["C", "Tabs"], ["D", "None"]]) {
        await userEvent.type(within(form).getByLabelText(`Option ${key}`), text);
      }
      await userEvent.type(within(form).getByLabelText("Tags"), "internal,");
    }

    it("focuses the question on open, hides the toolbar button and closes on Esc back to it", async () => {
      const form = await openNewForm();
      expect(within(form).getByLabelText(/Question \(markdown/)).toHaveFocus();
      expect(screen.queryByRole("button", { name: "New question" })).toBeNull();
      expect(within(form).getByText("Seconds (10-60)")).toBeInTheDocument();

      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("form")).toBeNull();
      expect(screen.getByRole("button", { name: "New question" })).toHaveFocus();
    });

    it("closes from the Cancel button next to Create question", async () => {
      const form = await openNewForm();
      await userEvent.click(within(form).getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("form")).toBeNull();
      expect(screen.getByRole("button", { name: "New question" })).toHaveFocus();
    });

    it("refuses to submit without a correct option: message, focus, no request", async () => {
      const form = await openNewForm();
      await fillValid(form);
      for (const key of ["A", "B", "C", "D"]) {
        expect(within(form).getByRole("radio", { name: `${key} is correct` })).not.toBeChecked();
      }
      await userEvent.click(within(form).getByRole("button", { name: "Create question" }));

      const message = within(form).getByText("Mark the correct option.");
      expect(message).toHaveAttribute("id", "correct_key-error");
      const first = within(form).getByRole("radio", { name: "A is correct" });
      expect(first).toHaveFocus();
      expect(first).toHaveAttribute("aria-describedby", "correct_key-error");
      expect(mocked.create).not.toHaveBeenCalled();
      expect(screen.getByRole("form", { name: "New question" })).toBeInTheDocument();

      // marking one clears the message
      await userEvent.click(first);
      expect(within(form).queryByText("Mark the correct option.")).toBeNull();
    });

    it("checks a field when it is left and wires the message to it", async () => {
      const form = await openNewForm();
      const seconds = within(form).getByLabelText("Seconds (10-60)");
      await userEvent.clear(seconds);
      await userEvent.type(seconds, "5");
      await userEvent.tab();
      expect(seconds).toHaveAttribute("aria-invalid", "true");
      expect(seconds).toHaveAttribute("aria-describedby", "time_limit_seconds-error");
      expect(within(form).getByText("Seconds must be a whole number from 10 to 60.")).toHaveAttribute(
        "id",
        "time_limit_seconds-error",
      );

      const prompt = within(form).getByLabelText(/Question \(markdown/);
      await userEvent.type(prompt, "Short");
      await userEvent.tab();
      expect(prompt).toHaveAttribute("aria-invalid", "true");
      expect(within(form).getByText("Write the question (at least 10 characters).")).toBeInTheDocument();

      // typing clears the message until the field is left again
      await userEvent.type(seconds, "0");
      expect(seconds).not.toHaveAttribute("aria-invalid");
    });

    it("warns when no job's quiz draws from a tag, and not for one that is used", async () => {
      const form = await openNewForm();
      const tags = within(form).getByRole("combobox", { name: "Tags" });
      await userEvent.type(tags, "internal,");
      expect(within(form).getByRole("button", { name: "Remove tag internal" })).toBeInTheDocument();
      await waitFor(() => expect(mockedJobs.list).toHaveBeenCalled());
      expect(within(form).queryByText(/No job uses/)).toBeNull();

      await userEvent.type(tags, "Py Thon3,");
      const note = await within(form).findByRole("note");
      expect(note).toHaveTextContent("No job uses this tag yet: py thon3.");
      expect(tags).toHaveAttribute("aria-describedby", expect.stringContaining("tags-warning"));

      await userEvent.click(within(form).getByRole("button", { name: "Remove tag py thon3" }));
      expect(within(form).queryByRole("note")).toBeNull();
    });

    it("suggests tags in use and adds the highlighted one with the keyboard", async () => {
      const form = await openNewForm();
      const tags = within(form).getByRole("combobox", { name: "Tags" });
      await waitFor(() => expect(mocked.bank).toHaveBeenCalledWith({ limit: 1 }));
      await userEvent.type(tags, "py");
      const list = within(form).getByRole("listbox", { name: "Tag suggestions" });
      // "python" comes from the bank and the job; "asyncio" does not match the draft
      expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual(["python"]);
      expect(tags).toHaveAttribute("aria-expanded", "true");

      await userEvent.keyboard("{ArrowDown}{Enter}");
      expect(within(form).getByRole("button", { name: "Remove tag python" })).toBeInTheDocument();
      expect(tags).toHaveValue("");
      expect(mocked.create).not.toHaveBeenCalled();

      // Esc with the list open only closes the list
      await userEvent.type(tags, "in");
      expect(within(form).getByRole("listbox")).toBeInTheDocument();
      await userEvent.keyboard("{Escape}");
      expect(within(form).queryByRole("listbox")).toBeNull();
      expect(screen.getByRole("form", { name: "New question" })).toBeInTheDocument();
    });

    it("announces the creation and lights the new row", async () => {
      const created = { ...existing, id: "co-new", prompt_md: "What is our style guide?" };
      mocked.list.mockResolvedValueOnce([existing]).mockResolvedValueOnce([existing, created]);
      const form = await openNewForm();
      await fillValid(form);
      await userEvent.click(within(form).getByRole("radio", { name: "B is correct" }));
      await userEvent.click(within(form).getByRole("button", { name: "Create question" }));

      await waitFor(() =>
        expect(mocked.create).toHaveBeenCalledWith(
          expect.objectContaining({ correct_key: "b", tags: ["internal"], time_limit_seconds: 15 }),
        ),
      );
      const status = await screen.findByText("Question created");
      expect(status.closest("[role=status]")).not.toBeNull();
      const row = (await screen.findByText("What is our style guide?")).closest("tr")!;
      expect(row).toHaveAttribute("data-highlighted", "true");
      expect(
        (screen.getByText("What does our deploy script do?").closest("tr") as HTMLElement),
      ).not.toHaveAttribute("data-highlighted");
      expect(screen.queryByRole("form")).toBeNull();
      expect(screen.getByRole("button", { name: "New question" })).toHaveFocus();
    });
  });

  it("exposes the source switch as tabs, arrows move and select", async () => {
    render(<QuestionsPage />);
    const tabs = within(screen.getByRole("tablist", { name: "Question source" })).getAllByRole(
      "tab",
    );
    expect(tabs.map((t) => t.textContent)).toEqual(["Open bank", "Company questions"]);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(tabs[1]).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("tabpanel", { name: "Open bank" })).toBeInTheDocument();

    await userEvent.click(tabs[1]);
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs[0]).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("tabpanel", { name: "Company questions" })).toBeInTheDocument();
    expect(await screen.findByText("What does our deploy script do?")).toBeInTheDocument();

    tabs[1].focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(tabs[0]).toHaveFocus();
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("What does the GIL prevent?")).toBeInTheDocument();
  });

  describe("filters and selection that hold", () => {
    const second = {
      ...bankPage.items[0],
      id: "py-async-2",
      prompt_md: "What does `await` yield to?",
      tags: ["asyncio"],
    };
    const retired: QuestionOut = {
      ...existing,
      id: "co-old",
      prompt_md: "Which office printer is on the third floor?",
      status: "retired",
    };

    it("asks once for a search after the pause and writes it to the URL", async () => {
      render(<QuestionsPage />);
      await screen.findByText("What does the GIL prevent?");
      expect(mocked.bank).toHaveBeenCalledTimes(1);

      await userEvent.type(screen.getByLabelText("Search questions"), "pyt");
      await waitFor(() =>
        expect(mocked.bank).toHaveBeenLastCalledWith(expect.objectContaining({ q: "pyt" })),
      );
      // one request for the word, none for "p" or "py"
      const searched = mocked.bank.mock.calls.map(([filters]) => filters?.q).filter(Boolean);
      expect(searched).toEqual(["pyt"]);
      expect(replace).toHaveBeenLastCalledWith("/admin/questions?q=pyt", { scroll: false });
    });

    it("reads the filters from the URL on load and keeps them across a reload", async () => {
      search = new URLSearchParams("tag=python&difficulty=4&page=2");
      render(<QuestionsPage />);
      await waitFor(() =>
        expect(mocked.bank).toHaveBeenCalledWith(
          expect.objectContaining({ tag: "python", difficulty: 4, offset: 25 }),
        ),
      );
      expect(screen.getByLabelText("Filter by tag")).toHaveValue("python");
      expect(screen.getByLabelText("Filter by difficulty")).toHaveValue("4");
      expect(await screen.findByText(/38 questions/)).toBeInTheDocument();
      // what the URL already says is not written again
      expect(replace).not.toHaveBeenCalled();
    });

    it("ignores bogus URL values and writes a page change", async () => {
      search = new URLSearchParams("difficulty=9&show=maybe&page=0");
      render(<QuestionsPage />);
      await screen.findByText("What does the GIL prevent?");
      expect(mocked.bank).toHaveBeenLastCalledWith(
        expect.objectContaining({ difficulty: undefined, blocked: undefined, offset: 0 }),
      );

      await userEvent.click(screen.getByRole("button", { name: "Next" }));
      await waitFor(() =>
        expect(mocked.bank).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 25 })),
      );
      expect(replace).toHaveBeenLastCalledWith("/admin/questions?page=2", { scroll: false });
    });

    it("drops a slow answer that arrives after a newer filter", async () => {
      mocked.bank.mockImplementation((filters) => {
        if (filters?.tag === "asyncio") {
          return new Promise((resolve) =>
            setTimeout(() => resolve({ ...bankPage, total: 4 }), 60),
          );
        }
        return Promise.resolve(filters?.tag === "python" ? { ...bankPage, total: 38 } : bankPage);
      });
      render(<QuestionsPage />);
      await screen.findByText("1-1 of 42");
      const tagSelect = screen.getByLabelText("Filter by tag");
      await userEvent.selectOptions(tagSelect, "asyncio");
      await userEvent.selectOptions(tagSelect, "python");
      expect(await screen.findByText("1-1 of 38")).toBeInTheDocument();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(screen.getByText("1-1 of 38")).toBeInTheDocument();
      expect(screen.queryByText("1-1 of 4")).not.toBeInTheDocument();
    });

    it("keeps the selection across tabs and says how many picked rows are not shown", async () => {
      render(<QuestionsPage />);
      await userEvent.click(
        await screen.findByRole("checkbox", { name: "Select: What does the GIL prevent?" }),
      );
      expect(screen.getByRole("region", { name: "Bulk actions" })).toHaveTextContent(
        /^1 selected(?! \()/,
      );

      await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
      const bar = await screen.findByRole("region", { name: "Bulk actions" });
      expect(bar).toHaveTextContent("1 selected (1 not shown)");
      await userEvent.click(
        await screen.findByRole("checkbox", { name: "Select: What does our deploy script do?" }),
      );
      expect(bar).toHaveTextContent("2 selected (1 not shown)");

      await userEvent.click(screen.getByRole("tab", { name: "Open bank" }));
      await screen.findByText("What does the GIL prevent?");
      expect(screen.getByRole("region", { name: "Bulk actions" })).toHaveTextContent(
        "2 selected (1 not shown)",
      );
      expect(screen.getByRole("checkbox", { name: "Select: What does the GIL prevent?" })).toBeChecked();
    });

    it("selects the page from the header checkbox and shows a mixed state", async () => {
      mocked.bank.mockResolvedValue({ ...bankPage, items: [bankPage.items[0], second] });
      render(<QuestionsPage />);
      await screen.findByText("What does the GIL prevent?");
      // the slot holds the bar's place before anything is picked
      expect(screen.getByText("Tick questions to add them to a questionnaire.")).toBeInTheDocument();

      const header = screen.getByRole("checkbox", { name: "Select all on this page" });
      expect(header).not.toBeChecked();
      await userEvent.click(header);
      expect(header).toBeChecked();
      expect(screen.getByRole("region", { name: "Bulk actions" })).toHaveTextContent("2 selected");
      expect(
        screen.queryByText("Tick questions to add them to a questionnaire."),
      ).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole("checkbox", { name: "Select: What does the GIL prevent?" }));
      expect(header).toBePartiallyChecked();
      expect(header).not.toBeChecked();

      await userEvent.click(header);
      expect(header).toBeChecked();
      expect(header).not.toBePartiallyChecked();
      await userEvent.click(header);
      expect(header).not.toBeChecked();
      expect(screen.queryByRole("region", { name: "Bulk actions" })).not.toBeInTheDocument();
    });

    it("lists retired company questions last, without a checkbox", async () => {
      mocked.list.mockResolvedValue([retired, existing]);
      render(<QuestionsPage />);
      await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
      const rows = (await screen.findAllByRole("row")).slice(1);
      expect(rows[0]).toHaveTextContent("What does our deploy script do?");
      expect(rows[1]).toHaveTextContent("Which office printer is on the third floor?");
      expect(within(rows[0]).getByRole("checkbox")).toBeInTheDocument();
      expect(within(rows[1]).queryByRole("checkbox")).not.toBeInTheDocument();

      // the header picks only the active row
      await userEvent.click(screen.getByRole("checkbox", { name: "Select all on this page" }));
      expect(screen.getByRole("region", { name: "Bulk actions" })).toHaveTextContent(/^1 selected/);
    });

    it("filters company questions with the shared bar", async () => {
      mocked.list.mockResolvedValue([
        existing,
        { ...existing, id: "co-py", prompt_md: "Which Python version runs in prod?", tags: ["python"] },
      ]);
      render(<QuestionsPage />);
      await userEvent.selectOptions(await screen.findByLabelText("Filter by tag"), "python");
      await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
      // the tag chosen on the bank tab still applies; the bank's Show select does not
      expect(await screen.findByText("Which Python version runs in prod?")).toBeInTheDocument();
      expect(screen.queryByText("What does our deploy script do?")).not.toBeInTheDocument();
      expect(screen.getByLabelText("Filter by tag")).toHaveValue("python");
      expect(screen.queryByLabelText("Show")).not.toBeInTheDocument();

      await userEvent.selectOptions(screen.getByLabelText("Filter by difficulty"), "5");
      expect(await screen.findByText("No questions match these filters.")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
      expect(await screen.findByText("What does our deploy script do?")).toBeInTheDocument();
      expect(replace).toHaveBeenLastCalledWith("/admin/questions?tab=company", { scroll: false });
    });

    it("offers a next step on an empty bank result and an empty company list", async () => {
      mocked.bank.mockResolvedValue({ ...bankPage, items: [], total: 0 });
      mocked.list.mockResolvedValue([]);
      search = new URLSearchParams("q=nothing");
      render(<QuestionsPage />);
      expect(await screen.findByText("No questions match these filters.")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
      await waitFor(() =>
        expect(mocked.bank).toHaveBeenLastCalledWith(expect.objectContaining({ q: undefined })),
      );
      expect(screen.getByLabelText("Search questions")).toHaveValue("");

      await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
      expect(await screen.findByText(/Add questions about your own stack/)).toBeInTheDocument();
      await userEvent.click(screen.getAllByRole("button", { name: "New question" })[0]);
      expect(screen.getByRole("form", { name: "New question" })).toBeInTheDocument();
    });
  });

  describe("on a phone", () => {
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

    it("stacks bank rows as cards that keep select, meta and Block reachable", async () => {
      stubViewport(true);
      mocked.usage.mockResolvedValue({ "py-gil-1": 3 });
      render(<QuestionsPage />);
      await screen.findByText("What does the GIL prevent?");

      expect(window.matchMedia).toHaveBeenCalledWith("(max-width: 639.98px)");
      expect(screen.queryByRole("table")).not.toBeInTheDocument();
      const cards = within(
        screen.getByRole("list", { name: "Open bank questions" }),
      ).getAllByRole("listitem");
      expect(cards).toHaveLength(1);
      const card = within(cards[0]);
      expect(card.getByRole("checkbox", { name: "Select: What does the GIL prevent?" })).toBeInTheDocument();
      expect(card.getByRole("img", { name: "Difficulty 3 of 5" })).toBeInTheDocument();
      expect(card.getByText("open bank")).toBeInTheDocument();
      expect(card.getByText("python · 15s")).toBeInTheDocument();
      await waitFor(() => expect(cards[0]).toHaveTextContent("in 3 questionnaires"));

      await userEvent.click(card.getByRole("button", { name: /^Block: / }));
      await waitFor(() => expect(mocked.block).toHaveBeenCalledWith("py-gil-1"));
    });

    it("stacks company rows as cards with Retire reachable", async () => {
      stubViewport(true);
      render(<QuestionsPage />);
      await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
      await screen.findByText("What does our deploy script do?");

      expect(screen.queryByRole("table")).not.toBeInTheDocument();
      const cards = within(screen.getByRole("list", { name: "Company questions" })).getAllByRole(
        "listitem",
      );
      expect(cards).toHaveLength(1);
      const card = within(cards[0]);
      expect(card.getByText("company")).toBeInTheDocument();
      expect(card.getByRole("checkbox", { name: "Select: What does our deploy script do?" })).toBeInTheDocument();
      await userEvent.click(card.getByRole("button", { name: /^Retire: / }));
      expect(mocked.retire).not.toHaveBeenCalled();
      await userEvent.click(await screen.findByRole("button", { name: "Retire question" }));
      await waitFor(() => expect(mocked.retire).toHaveBeenCalledWith("co-abc"));
    });

    it("keeps the table on a wide screen", async () => {
      stubViewport(false);
      render(<QuestionsPage />);
      await screen.findByText("What does the GIL prevent?");
      expect(screen.getByRole("table")).toBeInTheDocument();
      expect(screen.queryByRole("list", { name: "Open bank questions" })).not.toBeInTheDocument();
    });
  });

  describe("row names", () => {
    it("names Select and Block by the question, so two rows never read the same", async () => {
      mocked.bank.mockResolvedValue({
        ...bankPage,
        items: [
          bankPage.items[0],
          {
            ...bankPage.items[0],
            id: "py-merge-2",
            prompt_md: "Given:\n\n```python\ndef merge(a, b):\n    return {**a, **b}\n```\n\nWhat does `merge({}, {})` return?",
          },
        ],
      });
      render(<QuestionsPage />);
      const row = (await screen.findByText("What does the GIL prevent?")).closest("tr")!;
      expect(within(row).getByRole("checkbox", { name: "Select: What does the GIL prevent?" })).toBeInTheDocument();
      expect(within(row).getByRole("button", { name: "Block: What does the GIL prevent?" })).toBeInTheDocument();

      // the fenced prompt shows as plain text with a code chip, no backticks
      const stem = screen.getByRole("button", { name: /^Given: code What does merge/ });
      expect(stem.textContent).not.toContain("`");
      expect(stem.textContent).not.toContain("def merge");
      expect(stem.querySelector("code")).toHaveTextContent("merge({}, {})");
      expect(within(stem).getByText("code")).toBeInTheDocument();
      expect(stem).toHaveAttribute("title", expect.stringContaining("What does merge({}, {}) return?"));
      const second = stem.closest("tr")!;
      expect(
        within(second).getByRole("button", { name: "Block: Given: code What does merge({}, {}) return?" }),
      ).toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: /^Block: / })).toHaveLength(2);
    });

    it("names Edit and Retire by the company question", async () => {
      render(<QuestionsPage />);
      await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
      const row = (await screen.findByText("What does our deploy script do?")).closest("tr")!;
      expect(within(row).getByRole("button", { name: "Edit: What does our deploy script do?" })).toHaveTextContent("Edit");
      expect(within(row).getByRole("button", { name: "Retire: What does our deploy script do?" })).toHaveTextContent("Retire");
    });
  });
});
