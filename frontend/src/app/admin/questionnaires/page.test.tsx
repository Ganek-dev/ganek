import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { questionnaires, type QuestionnaireListOut } from "@/lib/api";

import QuestionnairesIndexPage from "./page";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    questionnaires: { list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  };
});

const mocked = vi.mocked(questionnaires);

function makeRow(overrides: Partial<QuestionnaireListOut>): QuestionnaireListOut {
  return {
    id: "q1",
    name: "Frontend basics v2",
    description: "12-question sweep across HTML, CSS and React.",
    shuffle: false,
    question_refs: ["a", "b", "c"],
    created_at: "2026-07-25T10:00:00Z",
    updated_at: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
    active_count: 3,
    easy_count: 1,
    medium_count: 1,
    hard_count: 1,
    total_seconds: 240,
    used_by: [],
    ...overrides,
  };
}

describe("QuestionnairesIndexPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.list.mockResolvedValue([makeRow({})]);
    mocked.create.mockResolvedValue(makeRow({ id: "new-q", name: "Untitled" }));
  });

  it("lists questionnaires with name, contents, use and relative updated time", async () => {
    render(<QuestionnairesIndexPage />);
    expect(await screen.findByText("Frontend basics v2")).toBeInTheDocument();
    expect(screen.getByText(/12-question sweep/)).toBeInTheDocument();
    expect(screen.getByText("3 questions · ~4 min")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "1 easy, 1 medium, 1 hard" })).toBeInTheDocument();
    expect(screen.getByText("Not attached")).toBeInTheDocument();
    expect(screen.getByText(/3h ago/)).toBeInTheDocument();
    // the yes/no Shuffle column is gone; order shows as a chip only when random
    expect(screen.queryByRole("columnheader", { name: "Shuffle" })).not.toBeInTheDocument();
    expect(screen.queryByText("Random order")).not.toBeInTheDocument();
  });

  it("flags a set that would serve nothing instead of showing it as usable", async () => {
    mocked.list.mockResolvedValue([
      makeRow({ id: "empty", name: "Empty set", question_refs: [], active_count: 0, easy_count: 0, medium_count: 0, hard_count: 0, total_seconds: 0 }),
      makeRow({ id: "stale", name: "Stale set", question_refs: ["r1", "r2", "r3"], active_count: 0, easy_count: 0, medium_count: 0, hard_count: 0, total_seconds: 0 }),
    ]);
    render(<QuestionnairesIndexPage />);
    await screen.findByText("Empty set");
    // both the 0-ref set and the all-retired set get the same warn label, no mix bar
    expect(screen.getAllByText("Empty - add questions")).toHaveLength(2);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("says how many stored refs still serve when some are retired or missing", async () => {
    mocked.list.mockResolvedValue([
      makeRow({
        question_refs: Array.from({ length: 11 }, (_, i) => `r${i}`),
        active_count: 10,
        easy_count: 4,
        medium_count: 4,
        hard_count: 2,
        total_seconds: 200,
      }),
    ]);
    render(<QuestionnairesIndexPage />);
    expect(await screen.findByText("10 of 11 active · ~3 min")).toBeInTheDocument();
  });

  it("links the jobs that use a set and marks random order with a chip", async () => {
    mocked.list.mockResolvedValue([
      makeRow({
        shuffle: true,
        used_by: [
          { id: "job-1", title: "SRE", status: "published" },
          { id: "job-2", title: "Platform engineer", status: "draft" },
        ],
      }),
    ]);
    render(<QuestionnairesIndexPage />);
    await screen.findByText("Frontend basics v2");
    expect(screen.getByText(/Used by 2 jobs/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "SRE" })).toHaveAttribute("href", "/admin/jobs/job-1");
    expect(screen.getByRole("link", { name: "Platform engineer" })).toHaveAttribute(
      "href",
      "/admin/jobs/job-2",
    );
    expect(screen.getByText("Random order")).toBeInTheDocument();
  });

  it("shows an empty-state CTA when there are no questionnaires", async () => {
    mocked.list.mockResolvedValue([]);
    render(<QuestionnairesIndexPage />);
    const copy = await screen.findByText(/No questionnaires yet/);
    // the line break is visual only: copied or read aloud it is still two sentences
    expect(copy.textContent).toBe(
      "No questionnaires yet. Create one to curate a fixed set of questions for a role.",
    );
    expect(screen.getByRole("button", { name: "Create the first" })).toBeInTheDocument();
  });

  it("creates an empty questionnaire and routes to its builder", async () => {
    render(<QuestionnairesIndexPage />);
    await screen.findByText("Frontend basics v2");
    await userEvent.click(screen.getByRole("button", { name: /New questionnaire/ }));
    await waitFor(() => expect(mocked.create).toHaveBeenCalledTimes(1));
    expect(mocked.create.mock.calls[0][0].name).toMatch(/Untitled /);
    expect(push).toHaveBeenCalledWith("/admin/questionnaires/new-q");
  });

  it("surfaces API errors as an alert", async () => {
    mocked.list.mockRejectedValueOnce(new Error("boom"));
    render(<QuestionnairesIndexPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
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

    it("lists one card per questionnaire with its contents on a meta line", async () => {
      stubViewport(true);
      mocked.list.mockResolvedValue([
        makeRow({}),
        makeRow({
          id: "q2",
          name: "Solo",
          question_refs: ["a"],
          shuffle: true,
          description: "",
          active_count: 1,
          easy_count: 1,
          medium_count: 0,
          hard_count: 0,
          total_seconds: 30,
          used_by: [{ id: "job-1", title: "SRE", status: "published" }],
        }),
      ]);
      render(<QuestionnairesIndexPage />);
      await screen.findByText("Frontend basics v2");

      expect(window.matchMedia).toHaveBeenCalledWith("(max-width: 639.98px)");
      expect(screen.queryByRole("table")).not.toBeInTheDocument();
      const cards = within(screen.getByRole("list", { name: "Questionnaires" })).getAllByRole(
        "listitem",
      );
      expect(cards).toHaveLength(2);

      const first = within(cards[0]);
      expect(first.getByRole("link", { name: "Frontend basics v2" })).toHaveAttribute(
        "href",
        "/admin/questionnaires/q1",
      );
      expect(first.getByText(/12-question sweep/)).toBeInTheDocument();
      expect(cards[0]).toHaveTextContent("3 questions · ~4 min");
      expect(cards[0]).toHaveTextContent("Not attached");
      expect(cards[0]).not.toHaveTextContent("Random order");
      expect(cards[0]).toHaveTextContent(/updated 3h ago/);

      expect(cards[1]).toHaveTextContent("1 question · 30s");
      expect(cards[1]).toHaveTextContent("Random order");
      expect(within(cards[1]).getByRole("link", { name: "SRE" })).toHaveAttribute(
        "href",
        "/admin/jobs/job-1",
      );
    });

    it("keeps the table on a wide screen", async () => {
      stubViewport(false);
      render(<QuestionnairesIndexPage />);
      await screen.findByText("Frontend basics v2");
      expect(screen.getByRole("table")).toBeInTheDocument();
      expect(screen.queryByRole("list", { name: "Questionnaires" })).not.toBeInTheDocument();
    });
  });
});
