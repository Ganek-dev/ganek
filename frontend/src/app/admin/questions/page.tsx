"use client";

import Link from "next/link";
import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import ReactMarkdown from "react-markdown";

import { Check, ChevronDown, Plus, Search } from "lucide-react";

import { DifficultyDots } from "@/components/DifficultyDots";
import { Toast, type ToastMessage } from "@/components/Toast";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  questionnaires,
  questions,
  type BankPage,
  type Difficulty,
  type QuestionOut,
  type QuestionStats,
  type QuestionnaireOut,
} from "@/lib/api";
import { inlineMd } from "@/lib/inline-md";
import { useMediaQuery } from "@/lib/use-media-query";

/** Question library, handoff screen 09: card table with the 5-dot difficulty
 * scale, Source pill, handoff-styled search + filters, and the D4 bulk-select
 * bar that appends selected refs to a questionnaire via questionnaires.update
 * (the backend dedupes ref lists preserving order).
 *
 * The three writes here are guarded the same way: a change you can undo gets
 * an Undo (bulk add, block), the one that touches live quizzes for other
 * people asks first (retire) and can be taken back (unretire). Nothing writes
 * on a select's onChange.
 *
 * Company questions can be edited in place until a candidate has answered
 * them (owner decision 2026-12-08). After that the action reads "Duplicate and
 * edit": the copy takes the changes, the old question is retired with its
 * results kept and questionnaires switch to the copy. */

const OPTION_KEYS = ["a", "b", "c", "d"] as const;
const PAGE_SIZE = 25;
const FLASH_MS = 3500;
/** A flash that offers Undo stays up longer: five to ten seconds is the window
 * people actually catch. */
const UNDO_FLASH_MS = 8000;
/** Mirrors CALIBRATION_MIN_SAMPLE in the questions service: below it the
 * percentage is noise, so the UI says so instead of printing it. */
const CALIBRATION_MIN_SAMPLE = 20;
/** The open bank lives in the repo as questions/{domain}/{tag}.yaml; a rating
 * change is a questions: PR there. */
const BANK_REPO_URL = "https://github.com/Ganek-dev/ganek/tree/main/questions";

const inputCls =
  "h-9 w-full rounded-md border border-edge bg-transparent px-3 text-sm outline-none focus:border-g400";
const filterCls =
  "inline-flex h-[34px] items-center gap-1.5 rounded-md border border-edge bg-surface px-3 text-[13px] text-g700 outline-none focus:border-g400";
const labelCls = "text-[13.5px] font-medium";
const rowActionCls =
  "inline-flex h-7 items-center rounded-sm border border-edge bg-surface px-2.5 text-[12px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50";
/** Below `sm` both tables become stacked cards: a 945px table in a 358px card
 * hid Difficulty, Source, Used in and the row action behind `overflow-hidden`. */
const NARROW_QUERY = "(max-width: 639.98px)";
/** the row action as a phone tap target: 40px tall */
const cardActionCls =
  "inline-flex h-10 shrink-0 items-center rounded-md border border-edge bg-surface px-3.5 text-[13px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50";

const TABS = [
  { id: "bank", label: "Open bank" },
  { id: "company", label: "Company questions" },
] as const;
type Tab = (typeof TABS)[number]["id"];

/** The bank's Show filter: both, only what is still served, or only what
 * this company blocked. Server-side, so the count and paging stay honest. */
const SHOW_FILTERS = [
  { id: "all", label: "Show: all" },
  { id: "active", label: "Show: active" },
  { id: "blocked", label: "Show: blocked" },
] as const;
type ShowFilter = (typeof SHOW_FILTERS)[number]["id"];

type SourceLabel = "open bank" | "company" | "retired" | "blocked";

/** Source and state in one pill. "blocked" and "retired" print at full text
 * opacity: the row is not dimmed, the pill says what happened. */
function SourcePill({ label }: { label: SourceLabel }) {
  const cls =
    label === "company"
      ? "border-accent/30 bg-accent/10 text-accent-text"
      : label === "retired" || label === "blocked"
        ? "border-edge bg-muted-fill text-g600"
        : "border-edge text-g600";
  return (
    <span
      className={`inline-flex h-5 items-center rounded-full border px-2 text-[11px] font-medium ${cls}`}
    >
      {label}
    </span>
  );
}

function BulkSelectCheckbox({
  checked,
  onChange,
  label,
  className = "",
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  /** extra classes on the label, the tap target around the 15px box */
  className?: string;
}) {
  return (
    <label className={`inline-flex items-center justify-center ${className}`}>
      <input
        type="checkbox"
        aria-label={label}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-[15px] w-[15px] cursor-pointer accent-accent"
      />
    </label>
  );
}

/** What the bulk bar says after a write; `undo` is present while the add can
 * still be taken back. */
interface BulkFlash {
  text: string;
  undo?: () => Promise<void>;
}

/** The consequence of retiring, in the words the confirm dialog shows. */
function retireImpact(usage: number | undefined): string {
  const used = usage
    ? `Used in ${usage} questionnaire${usage === 1 ? "" : "s"}.`
    : "No questionnaire uses it.";
  return `${used} Retired questions stop being served; past results keep it.`;
}

/** Confirm step for Retire: names the question, states what it is used in
 * and what happens, and starts focus on Cancel so Enter on a slip does
 * nothing. The API is called only from the confirm button. */
function RetireDialog({
  question,
  usage,
  onCancel,
  onConfirm,
}: {
  /** null keeps the dialog closed */
  question: Pick<QuestionOut, "id" | "prompt_md"> | null;
  usage: number | undefined;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open={question !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      {question !== null ? (
        <DialogContent
          showClose={false}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cancelRef.current?.focus();
          }}
        >
          <DialogTitle>Retire this question?</DialogTitle>
          <p className="mt-2 line-clamp-3 text-[13px] [overflow-wrap:anywhere]">
            {question.prompt_md}
          </p>
          <DialogDescription className="mt-2">{retireImpact(usage)}</DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <button
              ref={cancelRef}
              type="button"
              onClick={onCancel}
              className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className="inline-flex h-8 items-center rounded-md bg-inverse px-3.5 text-[13px] font-semibold text-inverse-foreground hover:brightness-[0.94]"
            >
              Retire question
            </button>
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function BulkActionBar({
  selected,
  onClear,
}: {
  selected: Set<string>;
  onClear: () => void;
}) {
  const [list, setList] = useState<QuestionnaireOut[] | null>(null);
  /** the questionnaire picked in the select; nothing is written until Add */
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<BulkFlash | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (list !== null) return;
    questionnaires
      .list()
      .then(setList)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to load questionnaires"),
      );
  }, [list]);

  useEffect(() => {
    if (flash === null) return;
    const id = setTimeout(() => setFlash(null), flash.undo ? UNDO_FLASH_MS : FLASH_MS);
    return () => clearTimeout(id);
  }, [flash]);

  if (selected.size === 0) return null;

  function replaceRow(updated: QuestionnaireOut) {
    setList((current) =>
      current === null ? current : current.map((row) => (row.id === updated.id ? updated : row)),
    );
  }

  /** Writes the selection to the picked questionnaire. Only the Add button
   * calls this: a slip on the select changes nothing. */
  async function addTo() {
    if (list === null || target === "") return;
    const before = list.find((q) => q.id === target);
    if (!before) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await questionnaires.update(before.id, {
        question_refs: [...before.question_refs, ...selected],
      });
      const added = updated.question_refs.length - before.question_refs.length;
      replaceRow(updated);
      if (added === 0) {
        setFlash({ text: `Already in "${updated.name}" - no changes` });
        return;
      }
      setFlash({
        text: `Added ${added} question${added === 1 ? "" : "s"} to "${updated.name}"`,
        // Undo puts back the exact ref list from before the add, so a ref
        // that was already there stays and the order is untouched.
        undo: async () => {
          const restored = await questionnaires.update(updated.id, {
            question_refs: before.question_refs,
          });
          replaceRow(restored);
          const count = restored.question_refs.length;
          setFlash({
            text: `Undone - "${restored.name}" is back to ${count} question${count === 1 ? "" : "s"}`,
          });
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update questionnaire");
    } finally {
      setBusy(false);
    }
  }

  async function runUndo() {
    if (!flash?.undo) return;
    setBusy(true);
    setError(null);
    try {
      await flash.undo();
    } catch (err) {
      setError(`Undo failed: ${err instanceof Error ? err.message : "try again"}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="region"
      aria-label="Bulk actions"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-accent/25 bg-accent/[0.06] px-3.5 py-2"
    >
      <span className="text-sm font-semibold text-accent-text">{selected.size} selected</span>
      <label className="flex items-center gap-2">
        <span className="text-[12.5px] text-g700">Add to questionnaire</span>
        <span className="relative">
          <select
            aria-label="Questionnaire to add to"
            value={target}
            disabled={busy || list === null || list.length === 0}
            onChange={(event) => setTarget(event.target.value)}
            className="inline-flex h-7 appearance-none items-center rounded-sm border border-edge bg-surface pr-7 pl-3 text-[12.5px] font-medium text-g700 outline-none focus:border-g400 disabled:opacity-50"
          >
            <option value="">
              {list === null
                ? "loading…"
                : list.length === 0
                  ? "no questionnaires yet"
                  : "pick one…"}
            </option>
            {list?.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name} ({row.question_refs.length}q)
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden
            className="pointer-events-none absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 text-g500"
          />
        </span>
      </label>
      <button
        type="button"
        disabled={busy || target === ""}
        onClick={() => void addTo()}
        className="inline-flex h-7 items-center rounded-sm bg-inverse px-3 text-[12.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
      >
        Add
      </button>
      {flash ? (
        <span
          role="status"
          className="inline-flex items-center gap-1.5 text-[12.5px] text-emerald-700 dark:text-emerald-400"
        >
          <Check aria-hidden className="h-3.5 w-3.5" />
          {flash.text}
          {flash.undo ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runUndo()}
              className="font-semibold text-accent-text underline-offset-2 hover:underline disabled:opacity-50"
            >
              Undo
            </button>
          ) : null}
        </span>
      ) : null}
      {error ? (
        <span role="alert" className="text-[12.5px] text-red-600 dark:text-red-400">
          {error}
        </span>
      ) : null}
      <button
        type="button"
        onClick={onClear}
        className="ml-auto text-[12.5px] text-g500 hover:underline"
      >
        Deselect
      </button>
    </div>
  );
}

function useUsageCounts(ids: string[]): Record<string, number> {
  // keyed cache so state updates only happen inside promise handlers
  // (react-hooks/set-state-in-effect); reads for the current key fall
  // back to {} until the fetch settles.
  const [cache, setCache] = useState<Record<string, Record<string, number>>>({});
  const key = ids.join(",");
  useEffect(() => {
    if (ids.length === 0 || cache[key] !== undefined) return;
    let cancelled = false;
    questions
      .usage(ids)
      .then((result) => {
        if (!cancelled) setCache((current) => ({ ...current, [key]: result }));
      })
      .catch(() => {
        if (!cancelled) setCache((current) => ({ ...current, [key]: {} }));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return cache[key] ?? {};
}

function useAnswerStats(ids: string[]): Record<string, QuestionStats> {
  const [cache, setCache] = useState<Record<string, Record<string, QuestionStats>>>({});
  const key = ids.join(",");
  useEffect(() => {
    if (ids.length === 0 || cache[key] !== undefined) return;
    let cancelled = false;
    questions
      .stats(ids)
      .then((result) => {
        if (!cancelled) setCache((current) => ({ ...current, [key]: result }));
      })
      .catch(() => {
        if (!cancelled) setCache((current) => ({ ...current, [key]: {} }));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return cache[key] ?? {};
}

/** What a rating usually scores, in whole percent, mirrored from the backend rule. */
const CALIBRATION_BANDS: Record<number, [number, number]> = {
  1: [85, 100],
  2: [70, 85],
  3: [50, 70],
  4: [30, 50],
  5: [0, 30],
};

/** The calibration report in plain words: what candidates did, what the
 * rating usually scores, and the verdict when the fixed rule fired. No
 * percentage below the sample floor. */
function calibrationSentences(stats: QuestionStats, difficulty: number): string[] {
  if (stats.served < CALIBRATION_MIN_SAMPLE) {
    return [
      "Too few answers yet.",
      `${stats.served} answer${stats.served === 1 ? "" : "s"} so far; the report starts at ${CALIBRATION_MIN_SAMPLE}.`,
    ];
  }
  const pct = Math.round(stats.correct_rate * 100);
  const timeout = Math.round(stats.timeout_rate * 100);
  const seconds = stats.avg_response_ms === null ? null : Math.round(stats.avg_response_ms / 1000);
  const [low, high] = CALIBRATION_BANDS[difficulty] ?? [0, 100];
  const lines = [
    `${pct}% of ${stats.served} candidates answered correctly, ${timeout}% timed out` +
      (seconds === null ? "." : `, ${seconds}s on average.`),
    `A difficulty ${difficulty} usually lands between ${low}% and ${high}%.`,
  ];
  if (stats.hint) lines.push(`Candidates found this ${stats.hint} than its rating.`);
  return lines;
}

function CalibrationNote({ stats, difficulty }: { stats?: QuestionStats; difficulty: number }) {
  if (!stats) return null;
  const title = calibrationSentences(stats, difficulty).join(" ");
  if (stats.served < CALIBRATION_MIN_SAMPLE) {
    return (
      <span title={title} className="mt-1 block font-mono text-[11px] text-g500">
        Too few answers yet
      </span>
    );
  }
  const pct = Math.round(stats.correct_rate * 100);
  return (
    <span className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-g500">
      <span title={title}>
        {pct}% of {stats.served}
      </span>
      {stats.hint ? (
        <span
          title={title}
          className="inline-flex h-4 items-center rounded-full border border-amber-200 bg-amber-50 px-1.5 font-sans text-[11px] font-medium text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300"
        >
          looks {stats.hint}
        </span>
      ) : null}
    </span>
  );
}

type QuestionnaireList = QuestionnaireOut[] | "error" | null;

/** The workspace's questionnaires, fetched once the first row opens (the read
 * panel names the ones that use a question). null = not loaded yet. */
function useQuestionnaireList(enabled: boolean): QuestionnaireList {
  const [list, setList] = useState<QuestionnaireList>(null);
  useEffect(() => {
    if (!enabled || list !== null) return;
    let cancelled = false;
    questionnaires
      .list()
      .then((result) => {
        if (!cancelled) setList(result);
      })
      .catch(() => {
        if (!cancelled) setList("error");
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, list]);
  return list;
}

function detailId(questionId: string) {
  return `question-detail-${questionId}`;
}

/** The row's prompt as the disclosure for its read panel. */
function PromptToggle({
  question,
  expanded,
  onToggle,
  className = "",
}: {
  question: Pick<QuestionOut, "id" | "prompt_md">;
  expanded: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-controls={detailId(question.id)}
      onClick={onToggle}
      className={`block w-full max-w-full rounded-sm text-left font-medium hover:underline focus-visible:ring-2 focus-visible:ring-g400 focus-visible:outline-none ${className}`}
    >
      {question.prompt_md}
    </button>
  );
}

type ReadableQuestion = Pick<
  QuestionOut,
  | "id"
  | "prompt_md"
  | "options"
  | "correct_key"
  | "explanation_md"
  | "tags"
  | "difficulty"
  | "time_limit_seconds"
>;

/** Everything a recruiter needs to judge a question before adding, blocking
 * or retiring it: the rendered prompt, the options with the correct one
 * marked, the explanation, tags and time, the calibration report in plain
 * words, and the questionnaires that use it. Admin surface only. */
function QuestionDetail({
  question,
  source,
  domain,
  stats,
  usedIn,
}: {
  question: ReadableQuestion;
  source: "bank" | "company";
  /** bank questions: the questions/{domain} folder the YAML lives in */
  domain?: string;
  stats: QuestionStats | undefined;
  usedIn: QuestionnaireList;
}) {
  const keys = Object.keys(question.options).sort();
  const users =
    usedIn === null || usedIn === "error"
      ? usedIn
      : usedIn.filter((q) => q.question_refs.includes(question.id));
  const dtCls = "text-[12px] font-medium text-g500";
  return (
    <div id={detailId(question.id)} className="space-y-3 text-sm">
      <p className="[overflow-wrap:anywhere]">
        <ReactMarkdown components={inlineMd}>{question.prompt_md}</ReactMarkdown>
      </p>
      <ol aria-label="Options" className="space-y-1.5">
        {keys.map((key) => {
          const correct = key === question.correct_key;
          return (
            <li
              key={key}
              className={`flex items-start gap-2.5 rounded-md border px-3 py-2 ${
                correct
                  ? "border-emerald-300 bg-emerald-50 dark:border-emerald-500/40 dark:bg-emerald-500/10"
                  : "border-edge"
              }`}
            >
              <span className="w-4 shrink-0 pt-px font-mono text-[11.5px] text-g500">
                {key.toUpperCase()}
              </span>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <ReactMarkdown components={inlineMd}>{question.options[key]}</ReactMarkdown>
              </span>
              {correct ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-300">
                  <Check aria-hidden className="h-3.5 w-3.5" />
                  Correct
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
      <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
        <div className="space-y-1">
          <dt className={dtCls}>Explanation</dt>
          <dd className="[overflow-wrap:anywhere]">
            {question.explanation_md.trim() ? (
              <ReactMarkdown components={inlineMd}>{question.explanation_md}</ReactMarkdown>
            ) : (
              <span className="text-g500">No explanation given.</span>
            )}
          </dd>
        </div>
        <div className="space-y-1">
          <dt className={dtCls}>Tags and time</dt>
          <dd className="flex flex-wrap items-center gap-1.5">
            {question.tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex h-[22px] items-center rounded-full border border-edge px-2 font-mono text-[11.5px] text-g700"
              >
                {tag}
              </span>
            ))}
            <span className="font-mono text-[11.5px] text-g500">{question.time_limit_seconds}s</span>
            <span className="inline-flex items-center gap-1.5 pl-1">
              <DifficultyDots level={question.difficulty} />
              <span className="font-mono text-[11px] text-g500">d{question.difficulty}</span>
            </span>
          </dd>
        </div>
        <div className="space-y-1">
          <dt className={dtCls}>Calibration</dt>
          <dd className="space-y-1">
            {stats ? (
              <>
                <p>{calibrationSentences(stats, question.difficulty).join(" ")}</p>
                {stats.hint && stats.served >= CALIBRATION_MIN_SAMPLE ? (
                  source === "bank" ? (
                    <a
                      href={domain ? `${BANK_REPO_URL}/${domain}` : BANK_REPO_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[12.5px] font-medium text-accent-text hover:underline"
                    >
                      Suggest a change on GitHub
                    </a>
                  ) : (
                    <p className="text-g500">
                      Consider a {stats.hint === "easier" ? "lower" : "higher"} rating.
                    </p>
                  )
                ) : null}
              </>
            ) : (
              <p className="text-g500">No candidate has answered this question yet.</p>
            )}
          </dd>
        </div>
        <div className="space-y-1">
          <dt className={dtCls}>Used in</dt>
          <dd>
            {users === null ? (
              <span className="text-g500">Loading questionnaires…</span>
            ) : users === "error" ? (
              <span className="text-g500">Could not load questionnaires.</span>
            ) : users.length === 0 ? (
              <span className="text-g500">No questionnaire uses this question.</span>
            ) : (
              <ul className="space-y-0.5">
                {users.map((q) => (
                  <li key={q.id}>
                    <Link
                      href={`/admin/questionnaires/${q.id}`}
                      className="font-medium text-accent-text hover:underline"
                    >
                      {q.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>
      </dl>
    </div>
  );
}

/** One question as a stacked card for phones: checkbox and prompt first, then
 * a meta line (difficulty, source, where it is used), then the row action as
 * a 40px target. The desktop table above `sm` is untouched. */
function QuestionCard({
  question,
  source,
  usage,
  stats,
  selected,
  onSelect,
  action,
  expanded,
  onToggle,
  detail,
}: {
  question: Pick<QuestionOut, "id" | "prompt_md" | "tags" | "difficulty" | "time_limit_seconds">;
  source: SourceLabel;
  usage: number | undefined;
  stats: QuestionStats | undefined;
  selected: boolean;
  onSelect: (checked: boolean) => void;
  action: ReactNode;
  expanded: boolean;
  onToggle: () => void;
  /** the read panel, rendered under the meta while expanded */
  detail: ReactNode;
}) {
  return (
    <li className="card flex items-start gap-2 py-3 pr-3 pl-2">
      <BulkSelectCheckbox
        checked={selected}
        onChange={onSelect}
        label={`Select ${question.id}`}
        className="h-10 w-10 shrink-0"
      />
      <div className="min-w-0 flex-1 py-1">
        <PromptToggle
          question={question}
          expanded={expanded}
          onToggle={onToggle}
          className="min-h-8 py-1 text-sm whitespace-normal [overflow-wrap:anywhere]"
        />
        <p className="mt-1 font-mono text-[11px] text-g500 [overflow-wrap:anywhere]">
          {[...question.tags, `${question.time_limit_seconds}s`].join(" · ")}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="inline-flex items-center gap-2">
            <DifficultyDots level={question.difficulty} />
            <span className="font-mono text-[11px] text-g500">d{question.difficulty}</span>
          </span>
          <SourcePill label={source} />
          {usage ? (
            <span className="font-mono text-[11.5px] text-g500">
              {`in ${usage} questionnaire${usage === 1 ? "" : "s"}`}
            </span>
          ) : null}
        </div>
        <CalibrationNote stats={stats} difficulty={question.difficulty} />
        {expanded ? <div className="mt-3 border-t border-divider pt-3">{detail}</div> : null}
      </div>
      {action}
    </li>
  );
}

/** Which rows are open. Rows toggle independently so two questions can be
 * compared; the questionnaire list loads once the first one opens. */
function useExpandedRows() {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggle = useCallback((id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const questionnaireList = useQuestionnaireList(expanded.size > 0);
  return { expanded, toggle, questionnaireList };
}

function BankBrowser() {
  const [page, setPage] = useState<BankPage | null>(null);
  const [tag, setTag] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty | "">("");
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<ShowFilter>("all");
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastSeq = useRef(0);
  const usage = useUsageCounts(page?.items.map((q) => q.id) ?? []);
  const stats = useAnswerStats(page?.items.map((q) => q.id) ?? []);
  const { expanded, toggle: toggleExpanded, questionnaireList } = useExpandedRows();

  const reload = useCallback(() => {
    questions
      .bank({
        tag: tag || undefined,
        difficulty: difficulty === "" ? undefined : difficulty,
        q: search || undefined,
        blocked: show === "all" ? undefined : show === "blocked",
        limit: PAGE_SIZE,
        offset,
      })
      .then(setPage)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to load the question bank"),
      );
  }, [tag, difficulty, search, show, offset]);
  useEffect(reload, [reload]);

  const narrow = useMediaQuery(NARROW_QUERY);

  const filtersActive = tag !== "" || difficulty !== "" || search !== "" || show !== "all";

  function announce(text: string, action?: ToastMessage["action"]) {
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, text, action });
  }

  function toggle(id: string, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  /** Block applies company-wide at once, so the toast says so and offers the
   * way back. Unblock is itself the undo, so its toast only confirms. */
  async function toggleBlock(id: string, blocked: boolean) {
    setError(null);
    setBusyId(id);
    try {
      await (blocked ? questions.unblock(id) : questions.block(id));
      reload();
      if (blocked) {
        announce("Back in your quizzes");
      } else {
        announce("Blocked from all quizzes", {
          label: "Undo",
          run: async () => {
            try {
              await questions.unblock(id);
              reload();
              announce("Back in your quizzes");
            } catch (err) {
              setToast(null);
              setError(`Undo failed: ${err instanceof Error ? err.message : "try again"}`);
            }
          },
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Blocking requires an admin account");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-g500">
        The open-source bank your quizzes draw from. Blocking a question here removes it from
        every quiz across your company; per-job exclusions live on each job&apos;s quiz preview.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-[260px]">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-[11px] h-[15px] w-[15px] -translate-y-1/2 text-g500"
          />
          <input
            aria-label="Search questions"
            placeholder="Search questions…"
            value={search}
            onChange={(event) => {
              setOffset(0);
              setSearch(event.target.value);
            }}
            className="h-[34px] w-full rounded-md border border-edge bg-surface pr-3 pl-[34px] text-[13.5px] outline-none focus:border-g400"
          />
        </div>
        <div className="relative">
          <select
            aria-label="Filter by tag"
            value={tag}
            onChange={(event) => {
              setOffset(0);
              setTag(event.target.value);
            }}
            className={`${filterCls} appearance-none pr-8`}
          >
            <option value="">Tag: all</option>
            {(page?.tags ?? []).map((t) => (
              <option key={t} value={t}>
                Tag: {t}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden
            className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-g500"
          />
        </div>
        <div className="relative">
          <select
            aria-label="Filter by difficulty"
            value={difficulty}
            onChange={(event) => {
              setOffset(0);
              setDifficulty(event.target.value === "" ? "" : Number(event.target.value));
            }}
            className={`${filterCls} appearance-none pr-8`}
          >
            <option value="">Difficulty: any</option>
            {[1, 2, 3, 4, 5].map((level) => (
              <option key={level} value={level}>
                Difficulty: {level}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden
            className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-g500"
          />
        </div>
        <div className="relative">
          <select
            aria-label="Show"
            value={show}
            onChange={(event) => {
              setOffset(0);
              setShow(event.target.value as ShowFilter);
            }}
            className={`${filterCls} appearance-none pr-8`}
          >
            {SHOW_FILTERS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden
            className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-g500"
          />
        </div>
        {filtersActive ? (
          <button
            type="button"
            onClick={() => {
              setTag("");
              setDifficulty("");
              setSearch("");
              setShow("all");
              setOffset(0);
            }}
            className="ml-1 text-[12.5px] font-medium text-accent-text hover:underline"
          >
            Clear
          </button>
        ) : null}
      </div>

      <BulkActionBar selected={selected} onClear={() => setSelected(new Set())} />

      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}

      {page === null ? (
        <div aria-busy="true" className="space-y-2">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-14 animate-pulse rounded-lg bg-muted-fill" />
          ))}
        </div>
      ) : page.items.length === 0 ? (
        <p className="text-sm text-g500">
          {show === "blocked" && !tag && !difficulty && !search
            ? "No blocked questions. Every bank question is served to your candidates."
            : "No questions match."}
        </p>
      ) : (
        <>
          {narrow ? (
            <ul aria-label="Open bank questions" className="space-y-2">
              {page.items.map((question) => (
                <QuestionCard
                  key={question.id}
                  question={question}
                  source={question.blocked ? "blocked" : "open bank"}
                  usage={usage[question.id]}
                  stats={stats[question.id]}
                  selected={selected.has(question.id)}
                  onSelect={(checked) => toggle(question.id, checked)}
                  expanded={expanded.has(question.id)}
                  onToggle={() => toggleExpanded(question.id)}
                  detail={
                    <QuestionDetail
                      question={question}
                      source="bank"
                      domain={question.domain}
                      stats={stats[question.id]}
                      usedIn={questionnaireList}
                    />
                  }
                  action={
                    <button
                      type="button"
                      disabled={busyId === question.id}
                      onClick={() => toggleBlock(question.id, question.blocked)}
                      className={cardActionCls}
                    >
                      {question.blocked ? "Unblock" : "Block"}
                    </button>
                  }
                />
              ))}
            </ul>
          ) : (
            <div className="card overflow-hidden">
              <table className="w-full text-[13.5px]">
                <thead>
                  <tr className="border-b border-divider text-left text-[12.5px] font-medium text-g500">
                    <th className="h-10 w-10 px-3" />
                    <th className="h-10 px-3 font-medium">Question</th>
                    <th className="h-10 px-3 font-medium">Difficulty</th>
                    <th className="h-10 px-3 font-medium">Source</th>
                    <th className="h-10 px-3 font-medium">Used in</th>
                    <th className="h-10 px-3" />
                  </tr>
                </thead>
                <tbody>
                  {page.items.map((question) => (
                    <Fragment key={question.id}>
                    <tr
                      className={`border-b border-divider hover:bg-hover-fill ${
                        expanded.has(question.id) ? "border-b-0" : "last:border-b-0"
                      }`}
                    >
                      <td className="px-3 py-3 align-middle">
                        <BulkSelectCheckbox
                          checked={selected.has(question.id)}
                          onChange={(checked) => toggle(question.id, checked)}
                          label={`Select ${question.id}`}
                        />
                      </td>
                      <td className="max-w-[520px] px-3 py-3 align-middle">
                        <PromptToggle
                          question={question}
                          expanded={expanded.has(question.id)}
                          onToggle={() => toggleExpanded(question.id)}
                          className="truncate"
                        />
                        <p className="mt-1 truncate font-mono text-[11px] text-g500">
                          {[...question.tags, `${question.time_limit_seconds}s`].join(" · ")}
                        </p>
                      </td>
                      <td className="px-3 py-3 align-middle whitespace-nowrap">
                        <span className="inline-flex items-center gap-2">
                          <DifficultyDots level={question.difficulty} />
                          <span className="font-mono text-[11px] text-g500">
                            d{question.difficulty}
                          </span>
                        </span>
                        <CalibrationNote stats={stats[question.id]} difficulty={question.difficulty} />
                      </td>
                      <td className="px-3 py-3 align-middle whitespace-nowrap">
                        <SourcePill label={question.blocked ? "blocked" : "open bank"} />
                      </td>
                      <td className="px-3 py-3 align-middle whitespace-nowrap font-mono text-[11.5px] text-g500">
                        {usage[question.id]
                          ? `${usage[question.id]} questionnaire${usage[question.id] === 1 ? "" : "s"}`
                          : "-"}
                      </td>
                      <td className="px-3 py-3 text-right align-middle">
                        <button
                          type="button"
                          disabled={busyId === question.id}
                          onClick={() => toggleBlock(question.id, question.blocked)}
                          className={rowActionCls}
                        >
                          {question.blocked ? "Unblock" : "Block"}
                        </button>
                      </td>
                    </tr>
                    {expanded.has(question.id) ? (
                      <tr className="border-b border-divider last:border-b-0">
                        <td colSpan={6} className="px-3 pt-1 pb-4 pl-[52px]">
                          <QuestionDetail
                            question={question}
                            source="bank"
                            domain={question.domain}
                            stats={stats[question.id]}
                            usedIn={questionnaireList}
                          />
                        </td>
                      </tr>
                    ) : null}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex items-center justify-between text-sm text-g500">
            <span className="font-mono text-[11.5px]">
              {`${offset + 1}-${offset + page.items.length} of ${page.total}`}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                className={rowActionCls}
              >
                Previous
              </button>
              <button
                type="button"
                disabled={offset + PAGE_SIZE >= page.total}
                onClick={() => setOffset(offset + PAGE_SIZE)}
                className={rowActionCls}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

function CompanyQuestions() {
  const [items, setItems] = useState<QuestionOut[] | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** the question Retire was clicked on; the dialog asks before anything is written */
  const [retiring, setRetiring] = useState<QuestionOut | null>(null);
  /** the question Edit was clicked on; the form opens prefilled with it */
  const [editing, setEditing] = useState<QuestionOut | null>(null);
  const formOpen = showForm || editing !== null;
  const usage = useUsageCounts(items?.map((q) => q.id) ?? []);
  const stats = useAnswerStats(items?.map((q) => q.id) ?? []);
  const { expanded, toggle: toggleExpanded, questionnaireList } = useExpandedRows();
  const narrow = useMediaQuery(NARROW_QUERY);

  const reload = useCallback(() => {
    questions
      .list()
      .then(setItems)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to load questions"),
      );
  }, []);
  useEffect(reload, [reload]);

  function toggle(id: string, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function openForm(question: QuestionOut | null) {
    setError(null);
    setEditing(question);
    setShowForm(question === null);
  }

  function closeForm() {
    setShowForm(false);
    setEditing(null);
  }

  /** New question, edit in place, or (once answered) duplicate and edit: the
   * same form, the target decided by the row it was opened from. */
  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    const data = new FormData(event.currentTarget);
    const str = (name: string) => String(data.get(name) ?? "").trim();
    const payload = {
      prompt_md: str("prompt_md"),
      options: {
        a: str("option_a"),
        b: str("option_b"),
        c: str("option_c"),
        d: str("option_d"),
      },
      correct_key: str("correct_key"),
      explanation_md: str("explanation_md"),
      tags: str("tags")
        .split(",")
        .map((tag) => tag.trim().toLowerCase())
        .filter(Boolean),
      difficulty: Number(str("difficulty") || "3"),
      time_limit_seconds: Number(str("time_limit_seconds") || "15"),
    };
    try {
      if (editing && editing.answered) await questions.duplicate(editing.id, payload);
      else if (editing) await questions.update(editing.id, payload);
      else await questions.create(payload);
      closeForm();
      reload();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : editing
            ? "Failed to save question"
            : "Failed to create question",
      );
    } finally {
      setBusy(false);
    }
  }

  /** Called from the dialog's confirm button only. */
  async function retire(id: string) {
    setRetiring(null);
    setError(null);
    try {
      await questions.retire(id);
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to retire question");
    }
  }

  async function unretire(id: string) {
    setError(null);
    try {
      await questions.unretire(id);
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to unretire question");
    }
  }

  /** Edit (or Duplicate and edit, once a candidate has answered) and Retire on
   * an active row, Unretire on a retired one. */
  function rowAction(question: QuestionOut, className: string, groupClassName: string) {
    if (question.status !== "active") {
      return (
        <button type="button" onClick={() => void unretire(question.id)} className={className}>
          Unretire
        </button>
      );
    }
    return (
      <span className={groupClassName}>
        <button
          type="button"
          onClick={() => openForm(question)}
          className={className}
          title={
            question.answered
              ? "Candidates have answered this question: your changes go to a copy and this one is retired."
              : undefined
          }
        >
          {question.answered ? "Duplicate and edit" : "Edit"}
        </button>
        <button type="button" onClick={() => setRetiring(question)} className={className}>
          Retire
        </button>
      </span>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-g500">
          Private to your company; mixed into quizzes whose tags match. The open-source bank
          covers general topics - add questions about your stack and domain here.
        </p>
        <button
          type="button"
          onClick={() => (formOpen ? closeForm() : openForm(null))}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-inverse pr-3 pl-2 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94]"
        >
          <Plus aria-hidden className="h-[15px] w-[15px]" />
          {formOpen ? "Cancel" : "New question"}
        </button>
      </div>

      <BulkActionBar selected={selected} onClear={() => setSelected(new Set())} />

      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}

      {formOpen ? (
        <form
          /* remount per target so the uncontrolled fields take their defaults */
          key={editing?.id ?? "new"}
          onSubmit={handleSubmit}
          aria-label={editing ? "Edit question" : "New question"}
          className="card space-y-4 p-5"
        >
          {editing?.answered ? (
            <p className="rounded-md border border-edge bg-muted-fill px-3 py-2 text-[13px] text-g700">
              Candidates have answered this question, so it cannot change in place. Saving
              creates a new question with your changes and retires this one; past results keep
              the original. Questionnaires that use it switch to the new question.
            </p>
          ) : null}
          <label className="flex flex-col gap-2">
            <span className={labelCls}>Question (markdown, answerable in ~15s)</span>
            <textarea
              name="prompt_md"
              required
              minLength={10}
              rows={2}
              defaultValue={editing?.prompt_md ?? ""}
              className="w-full rounded-md border border-edge bg-transparent px-3 py-2 text-sm outline-none focus:border-g400"
            />
          </label>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {OPTION_KEYS.map((key) => (
              <label key={key} className="flex flex-col gap-2">
                <span className={labelCls}>Option {key.toUpperCase()}</span>
                <input
                  name={`option_${key}`}
                  required
                  defaultValue={editing?.options[key] ?? ""}
                  className={inputCls}
                />
              </label>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <label className="flex flex-col gap-2">
              <span className={labelCls}>Correct</span>
              <select name="correct_key" className={inputCls} defaultValue={editing?.correct_key ?? "a"}>
                {OPTION_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {key.toUpperCase()}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-2">
              <span className={labelCls}>Difficulty</span>
              <select
                name="difficulty"
                className={inputCls}
                defaultValue={String(editing?.difficulty ?? 3)}
              >
                {[1, 2, 3, 4, 5].map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-2">
              <span className={labelCls}>Seconds</span>
              <input
                name="time_limit_seconds"
                type="number"
                min={10}
                max={60}
                defaultValue={editing?.time_limit_seconds ?? 15}
                className={inputCls}
              />
            </label>
            <label className="flex flex-col gap-2">
              <span className={labelCls}>Tags</span>
              <input
                name="tags"
                required
                placeholder="python, internal"
                defaultValue={editing?.tags.join(", ") ?? ""}
                className={inputCls}
              />
            </label>
          </div>
          <label className="flex flex-col gap-2">
            <span className={labelCls}>Explanation (shown to reviewers)</span>
            <textarea
              name="explanation_md"
              rows={2}
              defaultValue={editing?.explanation_md ?? ""}
              className="w-full rounded-md border border-edge bg-transparent px-3 py-2 text-sm outline-none focus:border-g400"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-8 items-center justify-center rounded-md bg-inverse px-3 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
          >
            {busy
              ? "…"
              : editing?.answered
                ? "Save as a new question"
                : editing
                  ? "Save changes"
                  : "Create question"}
          </button>
        </form>
      ) : null}

      {items === null ? (
        <div aria-busy="true" className="space-y-2">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="h-14 animate-pulse rounded-lg bg-muted-fill" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="text-sm text-g500">No company questions yet.</p>
      ) : narrow ? (
        <ul aria-label="Company questions" className="space-y-2">
          {items.map((question) => (
            <QuestionCard
              key={question.id}
              question={question}
              source={question.status === "retired" ? "retired" : "company"}
              usage={usage[question.id]}
              stats={stats[question.id]}
              selected={selected.has(question.id)}
              onSelect={(checked) => toggle(question.id, checked)}
              expanded={expanded.has(question.id)}
              onToggle={() => toggleExpanded(question.id)}
              detail={
                <QuestionDetail
                  question={question}
                  source="company"
                  stats={stats[question.id]}
                  usedIn={questionnaireList}
                />
              }
              action={rowAction(question, cardActionCls, "flex shrink-0 flex-col gap-1.5")}
            />
          ))}
        </ul>
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full text-[13.5px]">
            <thead>
              <tr className="border-b border-divider text-left text-[12.5px] font-medium text-g500">
                <th className="h-10 w-10 px-3" />
                <th className="h-10 px-3 font-medium">Question</th>
                <th className="h-10 px-3 font-medium">Difficulty</th>
                <th className="h-10 px-3 font-medium">Source</th>
                <th className="h-10 px-3 font-medium">Used in</th>
                <th className="h-10 px-3" />
              </tr>
            </thead>
            <tbody>
              {items.map((question) => (
                <Fragment key={question.id}>
                <tr
                  className={`border-b border-divider hover:bg-hover-fill ${
                    expanded.has(question.id) ? "border-b-0" : "last:border-b-0"
                  }`}
                >
                  <td className="px-3 py-3 align-middle">
                    <BulkSelectCheckbox
                      checked={selected.has(question.id)}
                      onChange={(checked) => toggle(question.id, checked)}
                      label={`Select ${question.id}`}
                    />
                  </td>
                  <td className="max-w-[520px] px-3 py-3 align-middle">
                    <PromptToggle
                      question={question}
                      expanded={expanded.has(question.id)}
                      onToggle={() => toggleExpanded(question.id)}
                      className="truncate"
                    />
                    <p className="mt-1 truncate font-mono text-[11px] text-g500">
                      {[...question.tags, `${question.time_limit_seconds}s`].join(" · ")}
                    </p>
                  </td>
                  <td className="px-3 py-3 align-middle whitespace-nowrap">
                    <span className="inline-flex items-center gap-2">
                      <DifficultyDots level={question.difficulty} />
                      <span className="font-mono text-[11px] text-g500">
                        d{question.difficulty}
                      </span>
                    </span>
                    <CalibrationNote stats={stats[question.id]} difficulty={question.difficulty} />
                  </td>
                  <td className="px-3 py-3 align-middle whitespace-nowrap">
                    <SourcePill label={question.status === "retired" ? "retired" : "company"} />
                  </td>
                  <td className="px-3 py-3 align-middle whitespace-nowrap font-mono text-[11.5px] text-g500">
                    {usage[question.id]
                      ? `${usage[question.id]} questionnaire${usage[question.id] === 1 ? "" : "s"}`
                      : "-"}
                  </td>
                  <td className="px-3 py-3 text-right align-middle">
                    {rowAction(question, rowActionCls, "inline-flex gap-1.5")}
                  </td>
                </tr>
                {expanded.has(question.id) ? (
                  <tr className="border-b border-divider last:border-b-0">
                    <td colSpan={6} className="px-3 pt-1 pb-4 pl-[52px]">
                      <QuestionDetail
                        question={question}
                        source="company"
                        stats={stats[question.id]}
                        usedIn={questionnaireList}
                      />
                    </td>
                  </tr>
                ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <RetireDialog
        question={retiring}
        usage={retiring ? usage[retiring.id] : undefined}
        onCancel={() => setRetiring(null)}
        onConfirm={() => {
          if (retiring) void retire(retiring.id);
        }}
      />
    </div>
  );
}

export default function QuestionsPage() {
  const [tab, setTab] = useState<Tab>("bank");
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ bank: null, company: null });

  const tabCls = (active: boolean) =>
    `inline-flex h-7 items-center rounded-full px-[11px] text-[12.5px] font-medium whitespace-nowrap ${
      active
        ? "bg-inverse text-inverse-foreground"
        : "border border-edge bg-surface text-g700 hover:border-g400"
    }`;

  /** roving tabindex: arrows move between the pills and select as they go */
  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const index = TABS.findIndex((t) => t.id === tab);
    const step = event.key === "ArrowRight" ? 1 : TABS.length - 1;
    const next = TABS[(index + step) % TABS.length].id;
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-[22px] font-semibold tracking-[-0.01em]">
          Question library
        </h1>
        <div role="tablist" aria-label="Question source" className="flex gap-1.5">
          {TABS.map((t) => (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[t.id] = el;
              }}
              type="button"
              role="tab"
              id={`questions-tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`questions-panel-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => setTab(t.id)}
              onKeyDown={onTabKeyDown}
              className={tabCls(tab === t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div
        role="tabpanel"
        id={`questions-panel-${tab}`}
        aria-labelledby={`questions-tab-${tab}`}
      >
        {tab === "bank" ? <BankBrowser /> : <CompanyQuestions />}
      </div>
    </section>
  );
}
