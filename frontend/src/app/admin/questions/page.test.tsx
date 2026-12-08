import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  questionnaires,
  questions,
  type BankPage,
  type QuestionOut,
  type QuestionnaireOut,
} from "@/lib/api";

import { contrastRatio } from "@/lib/brand";

import QuestionsPage from "./page";

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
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

const questionnaire: QuestionnaireOut = {
  id: "qnr-1",
  name: "Frontend basics v2",
  description: "",
  shuffle: false,
  question_refs: ["css-box-2"],
  created_at: "2026-07-25T10:00:00Z",
  updated_at: "2026-07-25T10:00:00Z",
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
};

describe("QuestionsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
    expect(screen.getByText("open bank")).toBeInTheDocument();
    expect(screen.queryByText(/✓ a\)/)).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Filter by tag"), "python");
    await waitFor(() =>
      expect(mocked.bank).toHaveBeenLastCalledWith(expect.objectContaining({ tag: "python" })),
    );

    await userEvent.click(screen.getByRole("button", { name: "Block" }));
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
    expect(within(row).getByRole("button", { name: "Unblock" })).toBeInTheDocument();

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

    await userEvent.click(screen.getByRole("button", { name: "Retire" }));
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

    await userEvent.click(screen.getByRole("button", { name: "Retire" }));
    await userEvent.click(screen.getByRole("button", { name: "Retire question" }));
    await waitFor(() => expect(mocked.retire).toHaveBeenCalledWith("co-abc"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("names the unused case in the retire dialog", async () => {
    render(<QuestionsPage />);
    await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
    await screen.findByText("What does our deploy script do?");
    await userEvent.click(screen.getByRole("button", { name: "Retire" }));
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
    expect(within(row).queryByRole("button", { name: "Retire" })).not.toBeInTheDocument();

    mocked.list.mockResolvedValue([existing]);
    await userEvent.click(within(row).getByRole("button", { name: "Unretire" }));
    await waitFor(() => expect(mocked.unretire).toHaveBeenCalledWith("co-abc"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Retire" })).toBeInTheDocument());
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
      expect(detail).toHaveTextContent("internal15sd2");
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
      expect(within(row).queryByRole("button", { name: "Duplicate and edit" })).toBeNull();
      await userEvent.click(within(row).getByRole("button", { name: "Edit" }));

      const form = screen.getByRole("form", { name: "Edit question" });
      const prompt = within(form).getByLabelText(/Question \(markdown/);
      expect(prompt).toHaveValue("What does our deploy script do?");
      expect(within(form).getByLabelText("Option B")).toHaveValue("Builds");
      expect(within(form).getByLabelText("Tags")).toHaveValue("internal");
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
      expect(within(row).queryByRole("button", { name: "Edit" })).toBeNull();
      await userEvent.click(within(row).getByRole("button", { name: "Duplicate and edit" }));

      const form = screen.getByRole("form", { name: "Edit question" });
      expect(form).toHaveTextContent(
        "Candidates have answered this question, so it cannot change in place. Saving creates a new question with your changes and retires this one; past results keep the original. Questionnaires that use it switch to the new question.",
      );
      expect(within(form).getByLabelText(/Question \(markdown/)).toHaveValue(
        "What does our deploy script do?",
      );
      await userEvent.selectOptions(within(form).getByLabelText("Correct"), "b");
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
      await userEvent.click(screen.getByRole("button", { name: "Edit" }));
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
      expect(within(row).getByRole("button", { name: "Unretire" })).toBeInTheDocument();
      for (const name of ["Edit", "Duplicate and edit", "Retire"]) {
        expect(within(row).queryByRole("button", { name })).toBeNull();
      }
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
      expect(card.getByRole("checkbox", { name: "Select py-gil-1" })).toBeInTheDocument();
      expect(card.getByRole("img", { name: "Difficulty 3 of 5" })).toBeInTheDocument();
      expect(card.getByText("open bank")).toBeInTheDocument();
      expect(card.getByText("python · 15s")).toBeInTheDocument();
      await waitFor(() => expect(cards[0]).toHaveTextContent("in 3 questionnaires"));

      await userEvent.click(card.getByRole("button", { name: "Block" }));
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
      expect(card.getByRole("checkbox", { name: "Select co-abc" })).toBeInTheDocument();
      await userEvent.click(card.getByRole("button", { name: "Retire" }));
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
});
