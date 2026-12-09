import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ScreeningQuestion } from "@/lib/api";

import {
  ACK_HELP,
  ScreeningQuestionsEditor,
  firstScreeningProblem,
  newLocalQuestion,
  optionProblem,
  questionProblem,
} from "./ScreeningQuestionsEditor";

const PERMIT: ScreeningQuestion = {
  id: "sq_0000aa01",
  type: "yes_no",
  prompt: "Can you work in Germany?",
  options: null,
  preferred: "yes",
  required: true,
};
const DAYS: ScreeningQuestion = {
  id: "sq_0000aa02",
  type: "single_choice",
  prompt: "Days on site?",
  options: ["0", "1-2"],
  preferred: null,
  required: false,
};
const ACK: ScreeningQuestion = {
  id: "sq_0000aa04",
  type: "acknowledgment",
  prompt: "I confirm the information is accurate",
  options: null,
  preferred: null,
  required: true,
};

function last(onChange: ReturnType<typeof vi.fn>): ScreeningQuestion[] {
  return onChange.mock.calls.at(-1)![0] as ScreeningQuestion[];
}

describe("ScreeningQuestionsEditor", () => {
  afterEach(() => vi.restoreAllMocks());

  it("adds a yes/no question with a fresh id, optional, no preferred answer", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ScreeningQuestionsEditor value={[]} onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: "Add question" }));
    const next = last(onChange);
    expect(next).toHaveLength(1);
    expect(next[0].type).toBe("yes_no");
    expect(next[0].id).toMatch(/^sq_[0-9a-f]{8}$/);
    expect(next[0].required).toBe(false);
    expect(next[0].preferred).toBeNull();
  });

  it("newLocalQuestion makes an acknowledgment required with no options or preferred", () => {
    const q = newLocalQuestion("acknowledgment");
    expect(q.required).toBe(true);
    expect(q.options).toBeNull();
    expect(q.preferred).toBeNull();
    expect(newLocalQuestion("single_choice").options).toEqual(["", ""]);
  });

  it("renders a row per question with prompt, type, preferred and required controls", () => {
    render(<ScreeningQuestionsEditor value={[PERMIT, DAYS]} onChange={vi.fn()} />);
    const first = screen.getByRole("group", { name: "Question 1" });
    expect(within(first).getByLabelText("Prompt")).toHaveValue("Can you work in Germany?");
    expect(within(first).getByLabelText("Type")).toHaveValue("yes_no");
    expect(within(first).getByLabelText("Preferred answer")).toHaveValue("yes");
    expect(within(first).getByLabelText("Required")).toBeChecked();
    const second = screen.getByRole("group", { name: "Question 2" });
    expect(within(second).getByLabelText("Option 1")).toHaveValue("0");
    expect(within(second).getByLabelText("Option 2")).toHaveValue("1-2");
    expect(within(second).getByLabelText("Preferred answer")).toHaveValue("");
  });

  it("switching to single choice opens two empty options and clears the preferred answer", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ScreeningQuestionsEditor value={[PERMIT]} onChange={onChange} />);
    await user.selectOptions(screen.getByLabelText("Type"), "single_choice");
    const [q] = last(onChange);
    expect(q.type).toBe("single_choice");
    expect(q.options).toEqual(["", ""]);
    expect(q.preferred).toBeNull();
  });

  it("acknowledgment rows show Always required and the help copy, no preferred picker", () => {
    render(<ScreeningQuestionsEditor value={[ACK]} onChange={vi.fn()} />);
    const row = screen.getByRole("group", { name: "Question 1" });
    expect(within(row).getByText("Always required")).toBeInTheDocument();
    expect(within(row).getByText(ACK_HELP)).toBeInTheDocument();
    expect(within(row).queryByLabelText("Preferred answer")).toBeNull();
    expect(within(row).queryByLabelText("Required")).toBeNull();
  });

  it("edits the prompt, adds and removes options, toggles required", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ScreeningQuestionsEditor value={[DAYS]} onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: "Add option" }));
    expect(last(onChange)[0].options).toEqual(["0", "1-2", ""]);
    await user.click(screen.getByRole("button", { name: "Remove option 1" }));
    expect(last(onChange)[0].options).toEqual(["1-2"]);
    await user.click(screen.getByLabelText("Required"));
    expect(last(onChange)[0].required).toBe(true);
    await user.type(screen.getByLabelText("Prompt"), "!");
    expect(last(onChange)[0].prompt).toBe("Days on site?!");
  });

  it("moves rows up and down and deletes them", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ScreeningQuestionsEditor value={[PERMIT, DAYS]} onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: "Move question 2 up" }));
    expect(last(onChange).map((q) => q.id)).toEqual([DAYS.id, PERMIT.id]);
    await user.click(screen.getByRole("button", { name: "Move question 1 down" }));
    expect(last(onChange).map((q) => q.id)).toEqual([DAYS.id, PERMIT.id]);
    await user.click(screen.getByRole("button", { name: "Remove question 1" }));
    expect(last(onChange).map((q) => q.id)).toEqual([DAYS.id]);
  });

  it("Reset to company defaults asks to confirm only when the list is not empty", async () => {
    const user = userEvent.setup();
    const onReset = vi.fn();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { rerender } = render(
      <ScreeningQuestionsEditor value={[PERMIT]} onChange={vi.fn()} onReset={onReset} />,
    );
    await user.click(screen.getByRole("button", { name: "Reset to company defaults" }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(onReset).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await user.click(screen.getByRole("button", { name: "Reset to company defaults" }));
    expect(onReset).toHaveBeenCalledTimes(1);
    rerender(<ScreeningQuestionsEditor value={[]} onChange={vi.fn()} onReset={onReset} />);
    await user.click(screen.getByRole("button", { name: "Reset to company defaults" }));
    expect(confirm).toHaveBeenCalledTimes(2); // no dialog for an empty list
    expect(onReset).toHaveBeenCalledTimes(2);
  });

  it("the prompt is a two-row textarea under its label, so long prompts stay readable", () => {
    const long = "Do you hold a work permit for Germany, or will you need sponsorship? ".repeat(4).trim();
    render(<ScreeningQuestionsEditor value={[{ ...PERMIT, prompt: long }]} onChange={vi.fn()} />);
    const prompt = screen.getByLabelText("Prompt");
    expect(prompt.tagName).toBe("TEXTAREA");
    expect(prompt).toHaveAttribute("rows", "2");
    expect(prompt).toHaveAttribute("maxlength", "300");
    expect(prompt).toHaveValue(long);
    // the label text sits above the control, inside the same label element
    const label = prompt.closest("label");
    expect(label).not.toBeNull();
    expect(within(label!).getByText("Prompt")).toBeInTheDocument();
    expect(label!.firstElementChild).toHaveTextContent("Prompt");
  });

  it("move and remove sit in the header row next to the question number", () => {
    render(<ScreeningQuestionsEditor value={[PERMIT, DAYS]} onChange={vi.fn()} />);
    const header = screen.getByText("Question 1").parentElement!;
    expect(within(header).getByRole("button", { name: "Move question 1 up" })).toBeInTheDocument();
    expect(within(header).getByRole("button", { name: "Move question 1 down" })).toBeInTheDocument();
    expect(within(header).getByRole("button", { name: "Remove question 1" })).toBeInTheDocument();
    // the controls row below holds only the fields
    expect(header).not.toContainElement(screen.getAllByLabelText("Prompt")[0]!);
    expect(header).not.toContainElement(screen.getAllByLabelText("Type")[0]!);
  });

  it("the fields row stacks below sm and the type label sits above its select", () => {
    render(<ScreeningQuestionsEditor value={[PERMIT]} onChange={vi.fn()} />);
    const fields = screen.getByLabelText("Prompt").closest("label")!.parentElement!;
    expect(fields.className).toMatch(/\bflex-col\b/);
    expect(fields.className).toMatch(/\bsm:flex-row\b/);
    const typeLabel = screen.getByLabelText("Type").closest("label")!;
    expect(typeLabel.firstElementChild).toHaveTextContent("Type");
    expect(typeLabel.className).toMatch(/\bblock\b/);
  });

  it("shows a visible number on every row", () => {
    render(<ScreeningQuestionsEditor value={[PERMIT, DAYS]} onChange={vi.fn()} />);
    expect(
      within(screen.getByRole("group", { name: "Question 2" })).getByText("Question 2"),
    ).toBeVisible();
  });

  it.each([
    ["an empty prompt", { ...PERMIT, prompt: "   " }, "Add a prompt"],
    ["one option", { ...DAYS, options: ["0"] }, "Add at least two options"],
    ["an empty option", { ...DAYS, options: ["0", " "] }, "Fill in or remove the empty option"],
    ["duplicate options", { ...DAYS, options: ["0", " 0 "] }, "Options must be different"],
  ])("refuses %s like the server does", (_, question, problem) => {
    expect(questionProblem(question)).toBe(problem);
    expect(firstScreeningProblem([PERMIT, question])).toBe(`Question 2: ${problem}`);
  });

  it("passes the states the server accepts", () => {
    expect(firstScreeningProblem([PERMIT, DAYS, ACK])).toBeNull();
    expect(firstScreeningProblem([])).toBeNull();
    expect(questionProblem({ ...newLocalQuestion("short_text"), prompt: "Notice?" })).toBeNull();
  });

  it("marks refused rows only when asked to", () => {
    const bad = { ...DAYS, options: ["0", "0"] };
    const { rerender } = render(
      <ScreeningQuestionsEditor value={[PERMIT, bad]} onChange={vi.fn()} />,
    );
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(<ScreeningQuestionsEditor value={[PERMIT, bad]} onChange={vi.fn()} showProblems />);
    const row = screen.getByRole("group", { name: "Question 2" });
    // said once, at the repeated option, not again at the bottom of the row
    expect(within(row).getAllByRole("alert").map((el) => el.textContent)).toEqual([
      "Same as option 1",
    ]);
    expect(within(row).getByLabelText("Option 2")).toHaveAttribute("aria-invalid", "true");
    expect(within(screen.getByRole("group", { name: "Question 1" })).queryByRole("alert")).toBeNull();
  });

  it("flags a duplicate option when the field is left, at that option", async () => {
    const user = userEvent.setup();
    const dup = { ...DAYS, options: ["Berlin", "Berlin"] };
    render(<ScreeningQuestionsEditor value={[dup]} onChange={vi.fn()} />);
    const second = screen.getByLabelText("Option 2");
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(second);
    expect(screen.queryByRole("alert")).toBeNull();
    await user.tab();
    expect(second).toHaveAttribute("aria-invalid", "true");
    expect(second).toHaveAccessibleDescription("Same as option 1");
    expect(screen.getByLabelText("Option 1")).not.toHaveAttribute("aria-invalid");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it("flags an empty option and an empty prompt when they are left", async () => {
    const user = userEvent.setup();
    render(<ScreeningQuestionsEditor value={[{ ...DAYS, prompt: "", options: ["", "1-2"] }]} onChange={vi.fn()} />);
    await user.click(screen.getByLabelText("Prompt"));
    await user.click(screen.getByLabelText("Option 1"));
    expect(screen.getByLabelText("Prompt")).toHaveAttribute("aria-invalid", "true");
    await user.tab();
    expect(screen.getByLabelText("Option 1")).toHaveAccessibleDescription(
      "Fill in or remove this option",
    );
    expect(screen.getAllByRole("alert").map((el) => el.textContent)).toEqual([
      "Add a prompt",
      "Fill in or remove this option",
    ]);
  });

  it("optionProblem marks only the repeat and trims like the server", () => {
    expect(optionProblem(["0", " 0 "], 0)).toBeNull();
    expect(optionProblem(["0", " 0 "], 1)).toBe("Same as option 1");
    expect(optionProblem(["0", " "], 1)).toBe("Fill in or remove this option");
  });

  it("labels the options with a visible Options heading", () => {
    render(<ScreeningQuestionsEditor value={[DAYS]} onChange={vi.fn()} />);
    const group = screen.getByRole("group", { name: "Options" });
    expect(within(group).getByText("Options")).toBeVisible();
    expect(within(group).getByLabelText("Option 1")).toBeInTheDocument();
  });

  it("gives icon buttons a 36px target below sm", () => {
    render(<ScreeningQuestionsEditor value={[DAYS]} onChange={vi.fn()} />);
    const button = screen.getByRole("button", { name: "Remove question 1" });
    expect(button.className).toMatch(/(^| )h-9 w-9 /);
    expect(button.className).toMatch(/\bsm:h-7\b/);
  });

  it("has no reset button without onReset and caps the list at twenty", () => {
    const twenty = Array.from({ length: 20 }, (_, i) => ({ ...PERMIT, id: `sq_000000${String(i).padStart(2, "0")}` }));
    render(<ScreeningQuestionsEditor value={twenty} onChange={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Reset to company defaults" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add question" })).toBeDisabled();
  });
});
