import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { companyApi, type ResolvedQuestion } from "@/lib/api";
import { DEFAULT_BRAND } from "@/lib/brand";

import { QuestionnaireCandidatePreview } from "./QuestionnaireCandidatePreview";

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return { ...original, companyApi: { ...original.companyApi, get: vi.fn() } };
});

const QUESTIONS: ResolvedQuestion[] = [
  {
    id: "py-gil-1",
    prompt_md: "What does the `GIL` prevent?",
    tags: ["python"],
    difficulty: 2,
    time_limit_seconds: 15,
    source: "seed",
    status: "active",
    blocked: false,
    options: { a: "Threads", b: "Processes", c: "Coroutines", d: "Nothing" },
  },
  {
    id: "js-closure-3",
    prompt_md: "Which loop captures by value?",
    tags: ["javascript"],
    difficulty: 3,
    time_limit_seconds: 20,
    source: "seed",
    status: "active",
    blocked: false,
    options: { a: "let", b: "var" },
  },
];

describe("QuestionnaireCandidatePreview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("steps through the questions with lettered options and the shuffle note", async () => {
    vi.mocked(companyApi.get).mockResolvedValue({
      theme: { primary_color: "#7c3aed" },
    } as never);
    render(<QuestionnaireCandidatePreview questions={QUESTIONS} shuffle />);
    expect(screen.getByText(/shuffled for each candidate/)).toBeInTheDocument();
    expect(screen.getByText(/Question 1 of 2 · 15s/)).toBeInTheDocument();
    expect(screen.getByText("GIL").tagName).toBe("CODE");
    const options = screen.getByRole("list", { name: "Options" });
    expect(options).toHaveTextContent(/^AThreadsBProcessesCCoroutinesDNothing$/);
    // shown, not answerable: no option is a button
    expect(options.querySelector("button")).toBeNull();
    expect(screen.getByRole("button", { name: /Previous/ })).toBeDisabled();
    await waitFor(() =>
      expect(options.closest("[style]")).toHaveStyle({ "--brand-primary": "#7c3aed" }),
    );

    await userEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(screen.getByText(/Question 2 of 2 · 20s/)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Options" })).toHaveTextContent(/^AletBvar$/);
  });

  it("falls back to the default brand when the company cannot load", async () => {
    vi.mocked(companyApi.get).mockRejectedValue(new Error("offline"));
    render(<QuestionnaireCandidatePreview questions={QUESTIONS} shuffle={false} />);
    expect(screen.queryByText(/shuffled/)).not.toBeInTheDocument();
    const options = screen.getByRole("list", { name: "Options" });
    await waitFor(() => expect(companyApi.get).toHaveBeenCalled());
    const frame = options.closest("[style]") as HTMLElement;
    expect(frame.style.getPropertyValue("--brand-primary")).toContain(DEFAULT_BRAND);
  });
});
