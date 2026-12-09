"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import type { ScreeningQuestion, ScreeningQuestionType } from "@/lib/api";

/** Editor for a list of screening questions (board card "Per-job screening
 * questions"), shared by the job editor and the Hiring settings' company
 * default set. Controlled: every change goes up through `onChange`; the
 * server validates again on save. A preferred answer only produces a mark
 * for the recruiter; nothing here can reject anyone, and the copy says so. */

export const MAX_QUESTIONS = 20;
export const ACK_HELP =
  "For confirmations the company needs. Not for consent to data processing: the privacy notice covers that.";

const TYPE_LABELS: Record<ScreeningQuestionType, string> = {
  yes_no: "Yes / No",
  single_choice: "Single choice",
  short_text: "Short text",
  acknowledgment: "Acknowledgment",
};

const inputCls =
  "h-9 w-full rounded-md border border-edge bg-transparent px-3 text-sm text-foreground focus:border-accent";
/** Two rows to start and grows with the text (field-sizing: content); where
 * the browser lacks that, it stays a scrolling two-row box. Prompts can be
 * 300 characters, so a one-line input hid most of them. */
const promptCls =
  "block w-full min-h-[60px] resize-none rounded-md border border-edge bg-transparent px-3 py-2 text-sm leading-[20px] text-foreground field-sizing-content focus:border-accent";
const selectCls =
  "h-9 w-full rounded-md border border-edge bg-surface px-2.5 text-sm text-foreground focus:border-accent sm:w-auto";
/** 36px tap targets on phones, the compact 28px from `sm` up. */
const iconBtnCls =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-g500 hover:bg-hover-fill hover:text-foreground disabled:opacity-40 sm:h-7 sm:w-7";
const errorCls = "block text-xs text-red-600 dark:text-red-400";

function localId(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return "sq_" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function newLocalQuestion(type: ScreeningQuestionType): ScreeningQuestion {
  return {
    id: localId(),
    type,
    prompt: "",
    options: type === "single_choice" ? ["", ""] : null,
    preferred: null,
    required: type === "acknowledgment",
  };
}

/** What the server would refuse about one question (services/screening.py
 * ScreeningQuestion), in the editor's words, or null when it saves. The
 * server strips the prompt and the options before checking, so this does
 * too. Length caps are enforced by the inputs' maxLength. */
export function questionProblem(question: ScreeningQuestion): string | null {
  if (question.prompt.trim() === "") return "Add a prompt";
  if (question.type !== "single_choice") return null;
  const options = (question.options ?? []).map((option) => option.trim());
  if (options.length < 2) return "Add at least two options";
  if (options.some((option) => option === "")) return "Fill in or remove the empty option";
  if (new Set(options).size !== options.length) return "Options must be different";
  return null;
}

/** What is wrong with one option of a single-choice question, shown at that
 * option: empty, or the same text (after trimming) as an earlier option. The
 * first of two equal options is left alone so only the repeat is marked. */
export function optionProblem(options: string[], index: number): string | null {
  const option = (options[index] ?? "").trim();
  if (option === "") return "Fill in or remove this option";
  const first = options.findIndex((other) => other.trim() === option);
  if (first !== -1 && first < index) return `Same as option ${first + 1}`;
  return null;
}

/** Problems that belong to an option are shown at the option, not again at
 * the bottom of the row. */
const OPTION_PROBLEMS = new Set(["Fill in or remove the empty option", "Options must be different"]);

/** Focus the first field the editor marked after a blocked save, so the
 * message at that field is the one place the problem is said. Hosts call it
 * once the editor has re-rendered with `showProblems`. */
export function focusFirstScreeningProblem(root: ParentNode = document): void {
  const field = root.querySelector<HTMLElement>(
    "[data-screening-editor] [aria-invalid='true']:is(input, textarea, select)",
  );
  if (field) {
    field.scrollIntoView?.({ block: "center" });
    field.focus({ preventScroll: true });
  }
}

/** The first refused row as "Question N: problem" (N is the number the
 * editor shows), or null when the whole list saves. */
export function firstScreeningProblem(questions: ScreeningQuestion[]): string | null {
  for (const [index, question] of questions.entries()) {
    const problem = questionProblem(question);
    if (problem) return `Question ${index + 1}: ${problem}`;
  }
  return null;
}

/** The same question re-typed: options and the preferred answer only make
 * sense for their own type, so a switch clears them. */
function retype(question: ScreeningQuestion, type: ScreeningQuestionType): ScreeningQuestion {
  return {
    ...question,
    type,
    options: type === "single_choice" ? ["", ""] : null,
    preferred: null,
    required: type === "acknowledgment" ? true : question.required,
  };
}

export function ScreeningQuestionsEditor({
  value,
  onChange,
  onReset,
  showProblems = false,
}: {
  value: ScreeningQuestion[];
  onChange: (next: ScreeningQuestion[]) => void;
  /** "Reset to company defaults"; rendered only when given. */
  onReset?: () => void;
  /** Mark every row the server would refuse; the parent turns this on
   * after a save it blocked, so a fresh empty row is not flagged at once. */
  showProblems?: boolean;
}) {
  // fields the user has left at least once, "<question id>:prompt" or
  // "<question id>:<option index>": they are checked from then on, so a
  // fresh empty row is not flagged before anyone typed in it
  const [left, setLeft] = useState<ReadonlySet<string>>(() => new Set());
  function leave(field: string) {
    if (!left.has(field)) setLeft(new Set(left).add(field));
  }

  function update(index: number, patch: Partial<ScreeningQuestion>) {
    onChange(value.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  }
  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= value.length) return;
    const next = [...value];
    [next[index], next[target]] = [next[target]!, next[index]!];
    onChange(next);
  }

  return (
    <div data-screening-editor className="flex flex-col gap-3">
      {value.map((question, index) => {
        const rowProblem = questionProblem(question);
        const promptProblem =
          (showProblems || left.has(`${question.id}:prompt`)) && question.prompt.trim() === ""
            ? "Add a prompt"
            : null;
        // the prompt and option problems sit at their fields; this is what is left
        const problem =
          showProblems && rowProblem && rowProblem !== "Add a prompt" && !OPTION_PROBLEMS.has(rowProblem)
            ? rowProblem
            : null;
        const options = question.options ?? [];
        const marked = problem !== null || promptProblem !== null ||
          options.some((_, i) => (showProblems || left.has(`${question.id}:${i}`)) && optionProblem(options, i));
        return (
        <fieldset
          key={question.id}
          aria-label={`Question ${index + 1}`}
          aria-invalid={marked ? true : undefined}
          className={`min-w-0 rounded-md border p-3.5 ${marked ? "border-red-600 dark:border-red-400" : "border-edge"}`}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p aria-hidden className="text-xs font-semibold text-g600">
              Question {index + 1}
            </p>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                aria-label={`Move question ${index + 1} up`}
                disabled={index === 0}
                onClick={() => move(index, -1)}
                className={iconBtnCls}
              >
                <ArrowUp aria-hidden className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Move question ${index + 1} down`}
                disabled={index === value.length - 1}
                onClick={() => move(index, 1)}
                className={iconBtnCls}
              >
                <ArrowDown aria-hidden className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Remove question ${index + 1}`}
                onClick={() => onChange(value.filter((_, i) => i !== index))}
                className={iconBtnCls}
              >
                <Trash2 aria-hidden className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-2">
            <label className="block min-w-0 flex-1 space-y-1.5">
              <span className="block text-xs font-medium text-g600">Prompt</span>
              <textarea
                aria-label="Prompt"
                aria-invalid={promptProblem ? true : undefined}
                value={question.prompt}
                maxLength={300}
                rows={2}
                onChange={(event) => update(index, { prompt: event.currentTarget.value })}
                onBlur={() => leave(`${question.id}:prompt`)}
                className={promptCls}
              />
              {promptProblem ? (
                <span role="alert" className={errorCls}>
                  {promptProblem}
                </span>
              ) : null}
            </label>
            <label className="block space-y-1.5 sm:shrink-0">
              <span className="block text-xs font-medium text-g600">Type</span>
              <select
                aria-label="Type"
                value={question.type}
                onChange={(event) =>
                  onChange(
                    value.map((q, i) =>
                      i === index
                        ? retype(q, event.currentTarget.value as ScreeningQuestionType)
                        : q,
                    ),
                  )
                }
                className={selectCls}
              >
                {(Object.keys(TYPE_LABELS) as ScreeningQuestionType[]).map((type) => (
                  <option key={type} value={type}>
                    {TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {question.type === "single_choice" ? (
            <div
              role="group"
              aria-labelledby={`${question.id}-options`}
              className="mt-3 flex flex-col gap-2"
            >
              <span id={`${question.id}-options`} className="block text-xs font-medium text-g600">
                Options
              </span>
              {options.map((option, optionIndex) => {
                const optionError =
                  showProblems || left.has(`${question.id}:${optionIndex}`)
                    ? optionProblem(options, optionIndex)
                    : null;
                const errorId = `${question.id}-option-${optionIndex}-error`;
                return (
                <div key={optionIndex}>
                <div className="flex items-center gap-2">
                  <input
                    aria-label={`Option ${optionIndex + 1}`}
                    aria-invalid={optionError ? true : undefined}
                    aria-describedby={optionError ? errorId : undefined}
                    onBlur={() => leave(`${question.id}:${optionIndex}`)}
                    value={option}
                    maxLength={100}
                    onChange={(event) => {
                      const options = [...(question.options ?? [])];
                      options[optionIndex] = event.currentTarget.value;
                      const preferred =
                        question.preferred === option ? event.currentTarget.value : question.preferred;
                      update(index, { options, preferred });
                    }}
                    className={inputCls}
                  />
                  <button
                    type="button"
                    aria-label={`Remove option ${optionIndex + 1}`}
                    disabled={(question.options ?? []).length <= 1}
                    onClick={() => {
                      const options = (question.options ?? []).filter((_, i) => i !== optionIndex);
                      update(index, {
                        options,
                        preferred: options.includes(question.preferred ?? "") ? question.preferred : null,
                      });
                    }}
                    className={iconBtnCls}
                  >
                    <Trash2 aria-hidden className="h-3.5 w-3.5" />
                  </button>
                </div>
                {optionError ? (
                  <span id={errorId} role="alert" className={`mt-1 ${errorCls}`}>
                    {optionError}
                  </span>
                ) : null}
                </div>
                );
              })}
              <button
                type="button"
                disabled={(question.options ?? []).length >= 10}
                onClick={() => update(index, { options: [...(question.options ?? []), ""] })}
                className="inline-flex h-7 w-fit items-center gap-1 rounded-md px-2 text-xs font-medium text-g600 hover:bg-hover-fill disabled:opacity-40"
              >
                <Plus aria-hidden className="h-3 w-3" />
                Add option
              </button>
            </div>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
            {question.type === "yes_no" || question.type === "single_choice" ? (
              <label className="flex items-center gap-2 text-sm">
                <span className="text-xs font-medium text-g600">Preferred answer</span>
                <select
                  aria-label="Preferred answer"
                  value={question.preferred ?? ""}
                  onChange={(event) =>
                    update(index, { preferred: event.currentTarget.value || null })
                  }
                  className={selectCls}
                >
                  <option value="">None</option>
                  {question.type === "yes_no" ? (
                    <>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </>
                  ) : (
                    (question.options ?? [])
                      .filter((option) => option.trim() !== "")
                      .map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))
                  )}
                </select>
              </label>
            ) : null}
            {question.type === "acknowledgment" ? (
              <span className="text-xs text-g500">Always required</span>
            ) : (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  aria-label="Required"
                  checked={question.required}
                  onChange={(event) => update(index, { required: event.currentTarget.checked })}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span className="text-xs font-medium text-g600">Required</span>
              </label>
            )}
          </div>
          {question.type === "acknowledgment" ? (
            <p className="mt-2 text-xs leading-[18px] text-g500">{ACK_HELP}</p>
          ) : null}
          {problem ? (
            <p role="alert" className={`mt-2 ${errorCls}`}>
              {problem}
            </p>
          ) : null}
        </fieldset>
        );
      })}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={value.length >= MAX_QUESTIONS}
          onClick={() => onChange([...value, newLocalQuestion("yes_no")])}
          className="inline-flex h-8 items-center gap-1 rounded-md border border-edge px-2.5 text-[12.5px] font-medium text-g700 hover:bg-hover-fill disabled:opacity-40"
        >
          <Plus aria-hidden className="h-3.5 w-3.5" />
          Add question
        </button>
        {onReset ? (
          <button
            type="button"
            onClick={() => {
              if (value.length === 0 || window.confirm("Replace this job's questions with the company defaults?")) {
                onReset();
              }
            }}
            className="inline-flex h-8 items-center rounded-md px-2.5 text-[12.5px] font-medium text-g600 hover:bg-hover-fill"
          >
            Reset to company defaults
          </button>
        ) : null}
      </div>
      <p className="text-xs leading-[18px] text-g500">
        A preferred answer only marks the applicant for you; it never moves, rejects or emails anyone.
      </p>
    </div>
  );
}
