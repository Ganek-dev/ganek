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

import QuestionsPage from "./page";

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    questions: {
      list: vi.fn(),
      create: vi.fn(),
      retire: vi.fn(),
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
    mocked.retire.mockResolvedValue({ ...existing, status: "retired" });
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

  it("lists company questions and retires one", async () => {
    render(<QuestionsPage />);
    await userEvent.click(screen.getByRole("tab", { name: "Company questions" }));
    expect(await screen.findByText("What does our deploy script do?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retire" }));
    await waitFor(() => expect(mocked.retire).toHaveBeenCalledWith("co-abc"));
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
      "88% of 42 candidates answered correctly, 5% timed out, 7s on average. Rated 3; a 3 usually lands between 50% and 70%. Consider a lower rating in a questions: PR.",
    );
  });

  it("shows the sample without a chip when the hint is empty", async () => {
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
    await waitFor(() => expect(row).toHaveTextContent("50% of 7"));
    expect(within(row).queryByText(/looks/)).not.toBeInTheDocument();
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

    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Add selected questions to questionnaire" }),
      "qnr-1",
    );

    await waitFor(() =>
      expect(mockedQnr.update).toHaveBeenCalledWith("qnr-1", {
        question_refs: ["css-box-2", "py-gil-1"],
      }),
    );
    // flash sits inside the bar; selection persists so the user can add to
    // a second questionnaire without re-selecting
    expect(await screen.findByRole("status")).toHaveTextContent(
      /Added 1 question to "Frontend basics v2"/,
    );
    expect(screen.getByRole("region", { name: "Bulk actions" })).toHaveTextContent(
      "1 selected",
    );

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
