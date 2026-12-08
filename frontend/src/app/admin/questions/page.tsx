"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Fragment,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import ReactMarkdown from "react-markdown";

import { Check, ChevronDown, Plus, Search, X } from "lucide-react";

import { DifficultyDots } from "@/components/DifficultyDots";
import { Toast, type ToastMessage } from "@/components/Toast";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  api,
  questionnaires,
  questions,
  type BankPage,
  type Difficulty,
  type JobOut,
  type QuestionInput,
  type QuestionOut,
  type QuestionStats,
  type QuestionnaireOut,
  type TagCoverage,
} from "@/lib/api";
import { inlineMd } from "@/lib/inline-md";
import { PromptPreview, promptPreviewText } from "@/lib/prompt-preview";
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
 * The create form marks the correct option with a radio per option (no
 * default), takes tags through a combobox that suggests tags in use and warns
 * when no job's quiz draws from one, and checks fields as they are left.
 *
 * Company questions can be edited in place until a candidate has answered
 * them (owner decision 2026-12-08). After that the action reads "Duplicate and
 * edit": the copy takes the changes, the old question is retired with its
 * results kept and questionnaires switch to the copy.
 *
 * Filters (search, tag, difficulty, the bank's Show and page) live in the URL
 * and are shared by both tabs; search waits for a pause before it asks. The
 * selection is one set for the page, so it holds across tabs, pages and
 * filters, with a header checkbox per page and a count of picked rows that
 * are not on screen. */

const OPTION_KEYS = ["a", "b", "c", "d"] as const;
const PAGE_SIZE = 25;
const FLASH_MS = 3500;
/** A flash that offers Undo stays up longer: five to ten seconds is the window
 * people actually catch. */
const UNDO_FLASH_MS = 8000;
/** Mirrors CALIBRATION_MIN_SAMPLE in the questions service: below it the
 * percentage is noise, so the UI says so instead of printing it. */
const CALIBRATION_MIN_SAMPLE = 20;
/** A level with fewer bank questions than this is thin: a quiz that allows
 * only that level repeats the same few across candidates. */
const THIN_LEVEL_COUNT = 3;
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

/** Search waits this long after the last keystroke before it asks the server:
 * one request for "pyt", not three. */
const SEARCH_DEBOUNCE_MS = 250;

/** The library's state lives in the URL (`?tab=&q=&tag=&difficulty=&show=&page=`),
 * so a reload or a shared link shows the same list and both tabs read the same
 * filters. Defaults are omitted so the plain `/admin/questions` link stays
 * clean. `show` and `page` apply to the bank; the company list is short and
 * filtered in the browser. */
interface LibraryFilters {
  tab: Tab;
  q: string;
  tag: string;
  difficulty: Difficulty | "";
  show: ShowFilter;
  /** 1-based bank page */
  page: number;
}

const DEFAULT_FILTERS: LibraryFilters = {
  tab: "bank",
  q: "",
  tag: "",
  difficulty: "",
  show: "all",
  page: 1,
};

function filtersFromParams(params: URLSearchParams): LibraryFilters {
  const difficulty = Number(params.get("difficulty"));
  const show = params.get("show");
  const page = Number(params.get("page"));
  return {
    tab: params.get("tab") === "company" ? "company" : "bank",
    q: params.get("q") ?? "",
    tag: params.get("tag") ?? "",
    difficulty: Number.isInteger(difficulty) && difficulty >= 1 && difficulty <= 5 ? difficulty : "",
    show: SHOW_FILTERS.some((option) => option.id === show) ? (show as ShowFilter) : "all",
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

function filtersToSearch(filters: LibraryFilters): string {
  const params = new URLSearchParams();
  if (filters.tab !== DEFAULT_FILTERS.tab) params.set("tab", filters.tab);
  if (filters.q !== "") params.set("q", filters.q);
  if (filters.tag !== "") params.set("tag", filters.tag);
  if (filters.difficulty !== "") params.set("difficulty", String(filters.difficulty));
  if (filters.show !== DEFAULT_FILTERS.show) params.set("show", filters.show);
  if (filters.page > 1) params.set("page", String(filters.page));
  return params.toString();
}

/** The filters a Clear resets: everything but the tab. */
function filtersActive(filters: LibraryFilters): boolean {
  return (
    filters.q !== "" ||
    filters.tag !== "" ||
    filters.difficulty !== "" ||
    filters.show !== DEFAULT_FILTERS.show
  );
}

type FilterChange = Partial<Omit<LibraryFilters, "tab">>;

/** The selection is one set for the whole page: it holds across tabs, pages
 * and filter changes, and the bulk bar says how many picked rows are not on
 * screen. Only the page owns it; the tabs read and change it. */
interface Selection {
  selected: Set<string>;
  select: (id: string, checked: boolean) => void;
  selectMany: (ids: string[], checked: boolean) => void;
  clear: () => void;
}

function useSelection(): Selection {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const select = useCallback((id: string, checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const selectMany = useCallback((ids: string[], checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }, []);
  const clear = useCallback(() => setSelected(new Set()), []);
  return { selected, select, selectMany, clear };
}

/** Header checkbox: ticks every selectable row on this page, shows a mixed
 * state while only some of them are picked, and is inert with nothing to pick. */
function SelectAllCheckbox({
  ids,
  selection,
  text,
  className = "",
}: {
  /** the selectable rows on screen */
  ids: string[];
  selection: Selection;
  /** visible label; without it the box carries the name itself */
  text?: string;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const picked = ids.filter((id) => selection.selected.has(id)).length;
  const all = ids.length > 0 && picked === ids.length;
  const some = picked > 0 && !all;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some;
  }, [some]);
  return (
    <label className={`inline-flex items-center gap-2 ${className}`}>
      <input
        ref={ref}
        type="checkbox"
        aria-label={text === undefined ? "Select all on this page" : undefined}
        checked={all}
        disabled={ids.length === 0}
        onChange={(event) => selection.selectMany(ids, event.target.checked)}
        className="h-[15px] w-[15px] cursor-pointer accent-accent disabled:cursor-default"
      />
      {text !== undefined ? <span className="text-[12.5px] text-g700">{text}</span> : null}
    </label>
  );
}

interface TagOption {
  tag: string;
  count: number;
}

/** One filter bar for both tabs: search, tag and difficulty read the shared
 * filters; the bank adds its Show select. Typing updates the box at once and
 * the filters after the debounce, so one request goes out per pause. */
function FilterBar({
  filters,
  onChange,
  onClear,
  tags,
  withShow,
}: {
  filters: LibraryFilters;
  onChange: (change: FilterChange) => void;
  onClear: () => void;
  tags: TagOption[];
  withShow: boolean;
}) {
  const [draft, setDraft] = useState(filters.q);
  // a change from outside (Clear, a shared link) wins over what the box holds
  const [seenQ, setSeenQ] = useState(filters.q);
  if (filters.q !== seenQ) {
    setSeenQ(filters.q);
    setDraft(filters.q);
  }

  useEffect(() => {
    if (draft === filters.q) return;
    const id = setTimeout(() => onChange({ q: draft, page: 1 }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [draft, filters.q, onChange]);

  // a tag from the URL that no row on this tab carries still shows as picked
  const tagOptions =
    filters.tag !== "" && !tags.some((option) => option.tag === filters.tag)
      ? [...tags, { tag: filters.tag, count: 0 }]
      : tags;

  const chevron = (
    <ChevronDown
      aria-hidden
      className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-g500"
    />
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative w-[260px]">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-[11px] h-[15px] w-[15px] -translate-y-1/2 text-g500"
        />
        <input
          type="search"
          aria-label="Search questions"
          placeholder="Search questions…"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className="h-[34px] w-full rounded-md border border-edge bg-surface pr-3 pl-[34px] text-[13.5px] outline-none focus:border-g400 [&::-webkit-search-cancel-button]:hidden"
        />
      </div>
      <div className="relative">
        <select
          aria-label="Filter by tag"
          value={filters.tag}
          onChange={(event) => onChange({ tag: event.target.value, page: 1 })}
          className={`${filterCls} appearance-none pr-8`}
        >
          <option value="">Tag: all</option>
          {tagOptions.map((option) => (
            <option key={option.tag} value={option.tag}>
              Tag: {option.tag} ({option.count})
            </option>
          ))}
        </select>
        {chevron}
      </div>
      <div className="relative">
        <select
          aria-label="Filter by difficulty"
          value={filters.difficulty}
          onChange={(event) =>
            onChange({
              difficulty: event.target.value === "" ? "" : Number(event.target.value),
              page: 1,
            })
          }
          className={`${filterCls} appearance-none pr-8`}
        >
          <option value="">Difficulty: any</option>
          {[1, 2, 3, 4, 5].map((level) => (
            <option key={level} value={level}>
              Difficulty: {level}
            </option>
          ))}
        </select>
        {chevron}
      </div>
      {withShow ? (
        <div className="relative">
          <select
            aria-label="Show"
            value={filters.show}
            onChange={(event) => onChange({ show: event.target.value as ShowFilter, page: 1 })}
            className={`${filterCls} appearance-none pr-8`}
          >
            {SHOW_FILTERS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
          {chevron}
        </div>
      ) : null}
      {filtersActive(filters) ? (
        <button
          type="button"
          onClick={onClear}
          className="ml-1 text-[12.5px] font-medium text-accent-text hover:underline"
        >
          Clear
        </button>
      ) : null}
    </div>
  );
}

/** Nothing matched the filters: say so and offer the way out. */
function NoMatch({ onClear }: { onClear: () => void }) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-g500">
      <span>No questions match these filters.</span>
      <button
        type="button"
        onClick={onClear}
        className="text-[12.5px] font-medium text-accent-text hover:underline"
      >
        Clear filters
      </button>
    </p>
  );
}

/** Fixed column widths: the Question column takes what is left, so columns
 * stay put when a filter changes which rows are on screen. */
function LibraryColumns({ actions }: { actions: number }) {
  return (
    <colgroup>
      <col className="w-10" />
      <col />
      <col style={{ width: 176 }} />
      <col style={{ width: 104 }} />
      <col style={{ width: 128 }} />
      <col style={{ width: actions }} />
    </colgroup>
  );
}

/** The bulk bar's place is held while nothing is picked, so the first tick
 * does not push the rows down under the cursor. */
function BulkBarSlot({
  selection,
  visibleIds,
}: {
  selection: Selection;
  visibleIds: string[];
}) {
  return (
    <div className="min-h-[46px]">
      {selection.selected.size === 0 ? (
        <p className="flex min-h-[46px] items-center text-[12.5px] text-g500">
          Tick questions to add them to a questionnaire.
        </p>
      ) : (
        <BulkActionBar
          selected={selection.selected}
          visibleIds={visibleIds}
          onClear={selection.clear}
        />
      )}
    </div>
  );
}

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
            <PromptPreview prompt={question.prompt_md} maxChars={Infinity} />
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
  visibleIds,
  onClear,
}: {
  selected: Set<string>;
  /** the rows on screen; picked rows outside them are counted as not shown */
  visibleIds: string[];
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

  const visible = new Set(visibleIds);
  const hidden = [...selected].filter((id) => !visible.has(id)).length;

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
      <span className="text-sm font-semibold text-accent-text">
        {selected.size} selected
        {hidden > 0 ? (
          <span className="font-normal text-g500"> ({hidden} not shown)</span>
        ) : null}
      </span>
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

/** The row's prompt, as a plain one-line preview, is the disclosure for its
 * read panel; `title` carries the whole prompt. */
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
      title={promptPreviewText(question.prompt_md, Infinity)}
      className={`block w-full max-w-full rounded-sm text-left font-medium hover:underline focus-visible:ring-2 focus-visible:ring-g400 focus-visible:outline-none ${className}`}
    >
      <PromptPreview prompt={question.prompt_md} />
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
            <span className="inline-flex items-center pl-1">
              <DifficultyDots level={question.difficulty} />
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
  selectable = true,
  action,
  expanded,
  onToggle,
  detail,
  highlighted = false,
}: {
  question: Pick<QuestionOut, "id" | "prompt_md" | "tags" | "difficulty" | "time_limit_seconds">;
  source: SourceLabel;
  /** the row just created or saved */
  highlighted?: boolean;
  usage: number | undefined;
  stats: QuestionStats | undefined;
  selected: boolean;
  onSelect: (checked: boolean) => void;
  /** false on a retired row: the space stays, the box does not */
  selectable?: boolean;
  action: ReactNode;
  expanded: boolean;
  onToggle: () => void;
  /** the read panel, rendered under the meta while expanded */
  detail: ReactNode;
}) {
  return (
    <li
      data-highlighted={highlighted || undefined}
      className={`card flex items-start gap-2 py-3 pr-3 pl-2 ${highlighted ? "bg-accent-soft" : ""}`}
    >
      {selectable ? (
        <BulkSelectCheckbox
          checked={selected}
          onChange={onSelect}
          label={`Select: ${promptPreviewText(question.prompt_md)}`}
          className="h-10 w-10 shrink-0"
        />
      ) : (
        <span aria-hidden className="h-10 w-10 shrink-0" />
      )}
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
          <DifficultyDots level={question.difficulty} />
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

/** "38 questions · d1 6 · d2 11 · d3 12 · d4 8 · d5 1" under the filters once
 * a tag is picked: does the bank cover this role, and at which levels? Thin
 * levels are named, not only coloured. Blocked questions stay in the count
 * and are said beside it, so the number matches the open bank in the repo. */
function CoverageStrip({ coverage }: { coverage: TagCoverage }) {
  const levels = [1, 2, 3, 4, 5].map((level) => ({
    level,
    count: coverage.by_difficulty[String(level)] ?? 0,
  }));
  return (
    <p className="font-mono text-[11px] text-g500">
      <span>
        {coverage.total} {coverage.total === 1 ? "question" : "questions"}
      </span>
      {levels.map(({ level, count }) => (
        <Fragment key={level}>
          <span aria-hidden> · </span>
          {count < THIN_LEVEL_COUNT ? (
            <span className="font-medium text-warn">
              d{level} {count} (thin)
            </span>
          ) : (
            <span>
              d{level} {count}
            </span>
          )}
        </Fragment>
      ))}
      {coverage.blocked > 0 ? (
        <>
          <span aria-hidden> · </span>
          <span>{coverage.blocked} blocked by you</span>
        </>
      ) : null}
    </p>
  );
}

function BankBrowser({
  filters,
  onFilter,
  onClear,
  selection,
}: {
  filters: LibraryFilters;
  onFilter: (change: FilterChange) => void;
  onClear: () => void;
  selection: Selection;
}) {
  const [page, setPage] = useState<BankPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastSeq = useRef(0);
  /** the newest request; an older answer that lands later is dropped */
  const requestSeq = useRef(0);
  const usage = useUsageCounts(page?.items.map((q) => q.id) ?? []);
  const stats = useAnswerStats(page?.items.map((q) => q.id) ?? []);
  const { expanded, toggle: toggleExpanded, questionnaireList } = useExpandedRows();

  const { tag, difficulty, q: search, show } = filters;
  const offset = (filters.page - 1) * PAGE_SIZE;

  const reload = useCallback(() => {
    requestSeq.current += 1;
    const seq = requestSeq.current;
    questions
      .bank({
        tag: tag || undefined,
        difficulty: difficulty === "" ? undefined : difficulty,
        q: search || undefined,
        blocked: show === "all" ? undefined : show === "blocked",
        limit: PAGE_SIZE,
        offset,
      })
      .then((result) => {
        if (seq === requestSeq.current) setPage(result);
      })
      .catch((err: unknown) => {
        if (seq !== requestSeq.current) return;
        setError(err instanceof Error ? err.message : "Failed to load the question bank");
      });
  }, [tag, difficulty, search, show, offset]);
  useEffect(reload, [reload]);

  const narrow = useMediaQuery(NARROW_QUERY);

  const tagCoverage = tag ? (page?.coverage.find((row) => row.tag === tag) ?? null) : null;
  const tagOptions: TagOption[] = (page?.coverage ?? []).map((row) => ({
    tag: row.tag,
    count: row.total,
  }));
  const visibleIds = page?.items.map((question) => question.id) ?? [];

  function announce(text: string, action?: ToastMessage["action"]) {
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, text, action });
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

  function blockButton(question: BankPage["items"][number], className: string) {
    return (
      <button
        type="button"
        disabled={busyId === question.id}
        onClick={() => toggleBlock(question.id, question.blocked)}
        aria-label={`${question.blocked ? "Unblock" : "Block"}: ${promptPreviewText(question.prompt_md)}`}
        className={className}
      >
        {question.blocked ? "Unblock" : "Block"}
      </button>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-g500">
        The open-source bank your quizzes draw from. Blocking a question here removes it from
        every quiz across your company; per-job exclusions live on each job&apos;s quiz preview.
      </p>
      <FilterBar
        filters={filters}
        onChange={onFilter}
        onClear={onClear}
        tags={tagOptions}
        withShow
      />

      {tagCoverage ? <CoverageStrip coverage={tagCoverage} /> : null}

      <BulkBarSlot selection={selection} visibleIds={visibleIds} />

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
        show === "blocked" && !tag && !difficulty && !search ? (
          <p className="text-sm text-g500">
            No blocked questions. Every bank question is served to your candidates.
          </p>
        ) : filtersActive(filters) ? (
          <NoMatch onClear={onClear} />
        ) : (
          <p className="text-sm text-g500">The question bank is empty.</p>
        )
      ) : (
        <>
          {narrow ? (
            <>
              <SelectAllCheckbox
                ids={visibleIds}
                selection={selection}
                text="Select all on this page"
                className="h-10 px-2"
              />
              <ul aria-label="Open bank questions" className="space-y-2">
                {page.items.map((question) => (
                  <QuestionCard
                    key={question.id}
                    question={question}
                    source={question.blocked ? "blocked" : "open bank"}
                    usage={usage[question.id]}
                    stats={stats[question.id]}
                    selected={selection.selected.has(question.id)}
                    onSelect={(checked) => selection.select(question.id, checked)}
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
                    action={blockButton(question, cardActionCls)}
                  />
                ))}
              </ul>
            </>
          ) : (
            <div className="card overflow-hidden">
              <table className="w-full table-fixed text-[13.5px]">
                <LibraryColumns actions={96} />
                <thead>
                  <tr className="border-b border-divider text-left text-[12.5px] font-medium text-g500">
                    <th className="h-10 px-3">
                      <SelectAllCheckbox
                        ids={visibleIds}
                        selection={selection}
                        className="justify-center"
                      />
                    </th>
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
                            checked={selection.selected.has(question.id)}
                            onChange={(checked) => selection.select(question.id, checked)}
                            label={`Select: ${promptPreviewText(question.prompt_md)}`}
                          />
                        </td>
                        <td className="px-3 py-3 align-middle">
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
                          <DifficultyDots level={question.difficulty} />
                          <CalibrationNote
                            stats={stats[question.id]}
                            difficulty={question.difficulty}
                          />
                        </td>
                        <td className="px-3 py-3 align-middle whitespace-nowrap">
                          <SourcePill label={question.blocked ? "blocked" : "open bank"} />
                        </td>
                        <td className="px-3 py-3 align-middle font-mono text-[11.5px] whitespace-nowrap text-g500">
                          {usage[question.id]
                            ? `${usage[question.id]} questionnaire${usage[question.id] === 1 ? "" : "s"}`
                            : "-"}
                        </td>
                        <td className="px-3 py-3 text-right align-middle">
                          {blockButton(question, rowActionCls)}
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
                disabled={filters.page <= 1}
                onClick={() => onFilter({ page: filters.page - 1 })}
                className={rowActionCls}
              >
                Previous
              </button>
              <button
                type="button"
                disabled={offset + PAGE_SIZE >= page.total}
                onClick={() => onFilter({ page: filters.page + 1 })}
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

/** Fields the question form checks itself. The form is `noValidate`: the
 * messages are ours, shown under the field and read out via aria-describedby. */
type FormField =
  | "prompt_md"
  | "option_a"
  | "option_b"
  | "option_c"
  | "option_d"
  | "correct_key"
  | "time_limit_seconds"
  | "tags";

/** Submit order: the first field with a message takes focus. */
const FORM_FIELDS: FormField[] = [
  "prompt_md",
  "option_a",
  "option_b",
  "option_c",
  "option_d",
  "correct_key",
  "time_limit_seconds",
  "tags",
];
/** form control name per field; the tag combobox input is not a payload field */
const FIELD_CONTROL: Record<FormField, string> = {
  prompt_md: "prompt_md",
  option_a: "option_a",
  option_b: "option_b",
  option_c: "option_c",
  option_d: "option_d",
  correct_key: "correct_key",
  time_limit_seconds: "time_limit_seconds",
  tags: "tag_draft",
};
const PROMPT_MIN = 10;
const SECONDS_MIN = 10;
const SECONDS_MAX = 60;
const TAGS_MAX = 10;
const SUGGESTIONS_MAX = 8;
const fieldErrorCls = "text-xs leading-[18px] text-red-600 dark:text-red-400";
const fieldCls = `${inputCls} aria-invalid:border-red-600 dark:aria-invalid:border-red-400`;

/** One tag the way the server stores it: trimmed, lowercase, inner whitespace
 * collapsed to one space. The same shape as job quiz tags, so the "no job
 * uses this tag" check compares like with like. */
function normalizeTag(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

/** The tags a job's quiz draws from: its own quiz tags, else the job's tags;
 * none while the quiz is off or a questionnaire replaces tag selection. */
function jobQuizTags(job: JobOut): string[] {
  if (!job.quiz_config.enabled || job.quiz_config.questionnaire_id !== null) return [];
  const own = job.quiz_config.tags ?? [];
  return own.length > 0 ? own : job.tags;
}

function checkField(field: FormField, value: string | string[] | null): string | null {
  switch (field) {
    case "prompt_md":
      return typeof value === "string" && value.trim().length >= PROMPT_MIN
        ? null
        : `Write the question (at least ${PROMPT_MIN} characters).`;
    case "option_a":
    case "option_b":
    case "option_c":
    case "option_d":
      return typeof value === "string" && value.trim() !== ""
        ? null
        : `Fill in option ${field.slice(-1).toUpperCase()}.`;
    case "correct_key":
      return value ? null : "Mark the correct option.";
    case "time_limit_seconds": {
      const text = typeof value === "string" ? value.trim() : "";
      const seconds = Number(text);
      return /^\d+$/.test(text) && seconds >= SECONDS_MIN && seconds <= SECONDS_MAX
        ? null
        : `Seconds must be a whole number from ${SECONDS_MIN} to ${SECONDS_MAX}.`;
    }
    case "tags": {
      const tags = Array.isArray(value) ? value : [];
      if (tags.length === 0) return "Add at least one tag.";
      if (tags.length > TAGS_MAX) return `At most ${TAGS_MAX} tags.`;
      return null;
    }
  }
}

/** Tags as chips behind a combobox that suggests tags already in use (bank,
 * company questions, job quizzes). Enter adds the highlighted suggestion or
 * the draft, a comma adds the draft as typed, arrows walk the list and
 * Backspace on an empty draft removes the last chip. A chip no job's quiz
 * draws from is called out: a company question is only served when its tags
 * match a job, so a typo here means it is never asked and nobody is told. */
function TagCombobox({
  tags,
  onChange,
  suggestions,
  jobTags,
  invalid,
  describedBy,
  onBlur,
}: {
  tags: string[];
  onChange: (next: string[]) => void;
  suggestions: string[];
  /** tags some job's quiz draws from; null while unknown (no warning then) */
  jobTags: Set<string> | null;
  invalid: boolean;
  describedBy?: string;
  /** called with the chips as they stand once the draft has been added */
  onBlur: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const needle = normalizeTag(draft);
  const matches = suggestions
    .filter((tag) => !tags.includes(tag) && (needle === "" || tag.includes(needle)))
    .slice(0, SUGGESTIONS_MAX);
  const listOpen = open && matches.length > 0;
  const activeIndex = Math.min(active, Math.max(matches.length - 1, 0));
  const unused = jobTags === null ? [] : tags.filter((tag) => !jobTags.has(tag));

  function add(raw: string): string[] {
    const tag = normalizeTag(raw);
    setDraft("");
    setActive(0);
    if (tag === "" || tags.includes(tag)) return tags;
    const next = [...tags, tag];
    onChange(next);
    return next;
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && matches.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActive((index) => (listOpen ? (index + 1) % matches.length : 0));
    } else if (event.key === "ArrowUp" && matches.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActive((index) => (listOpen ? (index - 1 + matches.length) % matches.length : 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      add(listOpen ? matches[activeIndex] : draft);
    } else if (event.key === ",") {
      event.preventDefault();
      add(draft);
    } else if (event.key === "Escape") {
      // the list closes first; a second Esc reaches the form and closes it
      if (listOpen) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    } else if (event.key === "Backspace" && draft === "" && tags.length > 0) {
      onChange(tags.slice(0, -1));
    }
  }

  const described = [describedBy, unused.length > 0 ? "tags-warning" : null]
    .filter(Boolean)
    .join(" ");

  return (
    <div>
      <div
        className={`flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border px-2 py-1.5 ${
          invalid ? "border-red-600 dark:border-red-400" : "border-edge"
        }`}
      >
        {tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex h-6 items-center gap-1.5 rounded-[7px] bg-muted-fill px-2 font-mono text-[11.5px] text-g700"
          >
            {tag}
            <button
              type="button"
              aria-label={`Remove tag ${tag}`}
              onClick={() => onChange(tags.filter((t) => t !== tag))}
              className="text-g500 hover:text-g700"
            >
              <X aria-hidden className="h-[11px] w-[11px]" />
            </button>
          </span>
        ))}
        <input
          name="tag_draft"
          role="combobox"
          aria-labelledby="tags-label"
          aria-describedby={described === "" ? undefined : described}
          aria-invalid={invalid || undefined}
          aria-expanded={listOpen}
          aria-controls="tags-listbox"
          aria-autocomplete="list"
          aria-activedescendant={listOpen ? `tags-option-${activeIndex}` : undefined}
          autoComplete="off"
          placeholder={tags.length === 0 ? "python, internal" : ""}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          onBlur={() => {
            setOpen(false);
            onBlur(add(draft));
          }}
          className="h-6 min-w-[90px] flex-1 bg-transparent px-1 text-[13px] outline-none"
        />
      </div>
      {listOpen ? (
        <ul
          id="tags-listbox"
          role="listbox"
          aria-label="Tag suggestions"
          className="card mt-1 max-h-48 overflow-auto py-1"
        >
          {matches.map((tag, index) => (
            <li
              key={tag}
              id={`tags-option-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              /* keep focus in the input so the click is not swallowed by blur */
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => add(tag)}
              className={`cursor-pointer px-3 py-1.5 font-mono text-[12px] text-g700 ${
                index === activeIndex ? "bg-hover-fill" : ""
              }`}
            >
              {tag}
            </li>
          ))}
        </ul>
      ) : null}
      {unused.length > 0 ? (
        <p id="tags-warning" role="note" className="mt-1.5 text-xs leading-[18px] text-warn">
          {unused.length === 1 ? "No job uses this tag yet" : "No job uses these tags yet"}:{" "}
          {unused.join(", ")}. {"A company question is only asked when a job's quiz tags match."}
        </p>
      ) : null}
    </div>
  );
}

/** The create and edit form. Mounted fresh per target (the parent keys it), so
 * the uncontrolled fields take their defaults; tags and the correct option are
 * controlled because they are not plain text inputs. Validation runs when a
 * field is left and again on submit, which focuses the first message instead
 * of sending anything. Esc and the Cancel button close it. */
function QuestionForm({
  editing,
  suggestions,
  jobTags,
  busy,
  onSubmit,
  onCancel,
}: {
  editing: QuestionOut | null;
  suggestions: string[];
  jobTags: Set<string> | null;
  busy: boolean;
  onSubmit: (payload: QuestionInput) => void;
  onCancel: () => void;
}) {
  const [tags, setTags] = useState<string[]>(editing?.tags ?? []);
  const [correctKey, setCorrectKey] = useState<string | null>(editing?.correct_key ?? null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FormField, string>>>({});

  function setFieldError(field: FormField, message: string | null) {
    setFieldErrors((current) => {
      if ((current[field] ?? null) === message) return current;
      const next = { ...current };
      if (message) next[field] = message;
      else delete next[field];
      return next;
    });
  }

  /** Checked when a field is left. */
  function onFieldBlur(event: React.FocusEvent<HTMLFormElement>) {
    const target: EventTarget | null = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    const field = target.name as FormField;
    if (field === "correct_key") setFieldError(field, checkField(field, correctKey));
    else if (field !== "tags" && FORM_FIELDS.includes(field)) {
      setFieldError(field, checkField(field, target.value));
    }
  }

  /** An edit clears the field's message until it is left again. */
  function onFieldInput(event: React.FormEvent<HTMLFormElement>) {
    const field = (event.target as HTMLInputElement).name as FormField;
    if (fieldErrors[field]) setFieldError(field, null);
  }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const str = (name: string) => String(data.get(name) ?? "").trim();
    const values: Record<FormField, string | string[] | null> = {
      prompt_md: str("prompt_md"),
      option_a: str("option_a"),
      option_b: str("option_b"),
      option_c: str("option_c"),
      option_d: str("option_d"),
      correct_key: correctKey,
      time_limit_seconds: str("time_limit_seconds"),
      tags,
    };
    const errors: Partial<Record<FormField, string>> = {};
    for (const field of FORM_FIELDS) {
      const message = checkField(field, values[field]);
      if (message) errors[field] = message;
    }
    setFieldErrors(errors);
    const first = FORM_FIELDS.find((field) => errors[field]);
    if (first) {
      const node = form.elements.namedItem(FIELD_CONTROL[first]);
      // a radio group comes back as a RadioNodeList: focus its first radio
      const target = node instanceof Element ? node : (node?.[0] ?? null);
      if (target instanceof HTMLElement) target.focus();
      return;
    }
    onSubmit({
      prompt_md: str("prompt_md"),
      options: { a: str("option_a"), b: str("option_b"), c: str("option_c"), d: str("option_d") },
      correct_key: correctKey ?? "",
      explanation_md: str("explanation_md"),
      tags,
      difficulty: Number(str("difficulty") || "3"),
      time_limit_seconds: Number(str("time_limit_seconds")),
    });
  }

  function describe(field: FormField, hintId?: string) {
    const ids = [fieldErrors[field] ? `${field}-error` : null, hintId].filter(Boolean).join(" ");
    return {
      "aria-invalid": fieldErrors[field] ? (true as const) : undefined,
      "aria-describedby": ids === "" ? undefined : ids,
    };
  }

  function errorLine(field: FormField) {
    const message = fieldErrors[field];
    return message ? (
      <span id={`${field}-error`} className={fieldErrorCls}>
        {message}
      </span>
    ) : null;
  }

  const textareaCls =
    "w-full rounded-md border border-edge bg-transparent px-3 py-2 text-sm outline-none focus:border-g400 aria-invalid:border-red-600 dark:aria-invalid:border-red-400";

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      onBlur={onFieldBlur}
      onInput={onFieldInput}
      onKeyDown={onKeyDown}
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
        <span className={labelCls}>Question (markdown)</span>
        <textarea
          name="prompt_md"
          required
          minLength={PROMPT_MIN}
          rows={2}
          autoFocus
          defaultValue={editing?.prompt_md ?? ""}
          {...describe("prompt_md")}
          className={textareaCls}
        />
        {errorLine("prompt_md")}
      </label>
      <fieldset className="space-y-2">
        <legend className={labelCls}>Options - mark the correct one</legend>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {OPTION_KEYS.map((key) => {
            const field: FormField = `option_${key}`;
            return (
              <div key={key} className="flex flex-col gap-2">
                <label className="flex flex-col gap-2">
                  <span className={labelCls}>Option {key.toUpperCase()}</span>
                  <input
                    name={field}
                    required
                    defaultValue={editing?.options[key] ?? ""}
                    {...describe(field)}
                    className={fieldCls}
                  />
                </label>
                {errorLine(field)}
                <label className="inline-flex items-center gap-2 text-[13px] text-g700">
                  <input
                    type="radio"
                    name="correct_key"
                    value={key}
                    checked={correctKey === key}
                    onChange={() => setCorrectKey(key)}
                    aria-label={`${key.toUpperCase()} is correct`}
                    aria-describedby={fieldErrors.correct_key ? "correct_key-error" : undefined}
                    className="h-4 w-4 accent-accent"
                  />
                  Correct
                </label>
              </div>
            );
          })}
        </div>
        {errorLine("correct_key")}
      </fieldset>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-[1fr_1fr_2fr]">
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
          <span className={labelCls}>
            Seconds ({SECONDS_MIN}-{SECONDS_MAX})
          </span>
          <input
            name="time_limit_seconds"
            type="number"
            inputMode="numeric"
            min={SECONDS_MIN}
            max={SECONDS_MAX}
            step={1}
            defaultValue={editing?.time_limit_seconds ?? 15}
            {...describe("time_limit_seconds")}
            className={fieldCls}
          />
          {errorLine("time_limit_seconds")}
        </label>
        <div className="col-span-2 flex flex-col gap-2 sm:col-span-1">
          <span id="tags-label" className={labelCls}>
            Tags
          </span>
          <TagCombobox
            tags={tags}
            onChange={(next) => {
              setTags(next);
              if (fieldErrors.tags) setFieldError("tags", null);
            }}
            suggestions={suggestions}
            jobTags={jobTags}
            invalid={Boolean(fieldErrors.tags)}
            describedBy={[fieldErrors.tags ? "tags-error" : null, "tags-hint"]
              .filter(Boolean)
              .join(" ")}
            onBlur={(next) => setFieldError("tags", checkField("tags", next))}
          />
          <span id="tags-hint" className="text-xs leading-[18px] text-g500">
            Enter or a comma adds a tag. The question is asked in quizzes whose tags match.
          </span>
          {errorLine("tags")}
        </div>
      </div>
      <label className="flex flex-col gap-2">
        <span className={labelCls}>Explanation (shown to reviewers)</span>
        <textarea
          name="explanation_md"
          rows={2}
          defaultValue={editing?.explanation_md ?? ""}
          className={textareaCls}
        />
      </label>
      <div className="flex items-center gap-2">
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
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex h-8 items-center justify-center rounded-md border border-edge px-3 text-[13.5px] font-medium text-g700 hover:bg-hover-fill"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

function CompanyQuestions({
  filters,
  onFilter,
  onClear,
  selection,
}: {
  filters: LibraryFilters;
  onFilter: (change: FilterChange) => void;
  onClear: () => void;
  selection: Selection;
}) {
  const [items, setItems] = useState<QuestionOut[] | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** the question Retire was clicked on; the dialog asks before anything is written */
  const [retiring, setRetiring] = useState<QuestionOut | null>(null);
  /** the question Edit was clicked on; the form opens prefilled with it */
  const [editing, setEditing] = useState<QuestionOut | null>(null);
  const formOpen = showForm || editing !== null;
  const [toast, setToast] = useState<ToastMessage | null>(null);
  /** the row just created or saved, lit until the flash window passes */
  const [highlightId, setHighlightId] = useState<string | null>(null);
  /** tag suggestions and the jobs' quiz tags; loaded once the form first opens */
  const [lookups, setLookups] = useState<{ jobs: JobOut[] | null; bankTags: string[] } | null>(
    null,
  );
  const lookupsStarted = useRef(false);
  const newButtonRef = useRef<HTMLButtonElement>(null);
  /** set before the form closes when focus should land back on New question */
  const returnFocus = useRef(false);
  const usage = useUsageCounts(items?.map((q) => q.id) ?? []);
  const stats = useAnswerStats(items?.map((q) => q.id) ?? []);
  const { expanded, toggle: toggleExpanded, questionnaireList } = useExpandedRows();
  const narrow = useMediaQuery(NARROW_QUERY);

  const { q: search, tag, difficulty } = filters;
  /** The shared filters applied in the browser (the list is short), active
   * rows first and retired ones last in the server's order. */
  const visible = useMemo(() => {
    if (items === null) return null;
    const needle = search.trim().toLowerCase();
    const rows = items.filter(
      (question) =>
        (tag === "" || question.tags.includes(tag)) &&
        (difficulty === "" || question.difficulty === difficulty) &&
        (needle === "" ||
          question.prompt_md.toLowerCase().includes(needle) ||
          question.tags.some((t) => t.includes(needle))),
    );
    return [
      ...rows.filter((question) => question.status === "active"),
      ...rows.filter((question) => question.status !== "active"),
    ];
  }, [items, search, tag, difficulty]);
  const tagOptions = useMemo((): TagOption[] => {
    const counts = new Map<string, number>();
    for (const question of items ?? []) {
      for (const t of question.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return [...counts]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([t, count]) => ({ tag: t, count }));
  }, [items]);
  /** retired rows are listed but cannot be picked for a questionnaire */
  const selectableIds = (visible ?? [])
    .filter((question) => question.status === "active")
    .map((question) => question.id);

  const reload = useCallback(() => {
    questions
      .list()
      .then(setItems)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to load questions"),
      );
  }, []);
  useEffect(reload, [reload]);

  useEffect(() => {
    if (!formOpen || lookupsStarted.current) return;
    lookupsStarted.current = true;
    void Promise.all([
      api.jobs.list().catch(() => null),
      questions
        .bank({ limit: 1 })
        .then((page) => page.tags)
        .catch(() => [] as string[]),
    ]).then(([jobList, bankTags]) => setLookups({ jobs: jobList, bankTags }));
  }, [formOpen]);

  // the toolbar button is hidden while the form is open, so it is focused once it is back
  useEffect(() => {
    if (formOpen || !returnFocus.current) return;
    returnFocus.current = false;
    newButtonRef.current?.focus();
  }, [formOpen]);

  useEffect(() => {
    if (highlightId === null) return;
    const id = setTimeout(() => setHighlightId(null), UNDO_FLASH_MS);
    return () => clearTimeout(id);
  }, [highlightId]);

  const jobTags = lookups?.jobs ? new Set(lookups.jobs.flatMap(jobQuizTags)) : null;
  const suggestions = Array.from(
    new Set([
      ...(lookups?.bankTags ?? []),
      ...(items ?? []).flatMap((question) => question.tags),
      ...(jobTags ?? []),
    ]),
  ).sort();

  function openForm(question: QuestionOut | null) {
    setError(null);
    setEditing(question);
    setShowForm(question === null);
  }

  function closeForm() {
    setShowForm(false);
    setEditing(null);
  }

  function cancelForm() {
    returnFocus.current = true;
    closeForm();
  }

  /** New question, edit in place, or (once answered) duplicate and edit: the
   * same form, the target decided by the row it was opened from. The form has
   * already checked the payload. */
  async function save(payload: QuestionInput) {
    setError(null);
    setBusy(true);
    try {
      let saved: QuestionOut;
      let text: string;
      if (editing && editing.answered) {
        saved = await questions.duplicate(editing.id, payload);
        text = "Saved as a new question";
      } else if (editing) {
        saved = await questions.update(editing.id, payload);
        text = "Question saved";
      } else {
        saved = await questions.create(payload);
        text = "Question created";
      }
      returnFocus.current = true;
      closeForm();
      setHighlightId(saved.id);
      setToast({ id: Date.now(), text });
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
    /** every row has the same buttons: the name says which question */
    const preview = promptPreviewText(question.prompt_md);
    if (question.status !== "active") {
      return (
        <button
          type="button"
          onClick={() => void unretire(question.id)}
          aria-label={`Unretire: ${preview}`}
          className={className}
        >
          Unretire
        </button>
      );
    }
    const editLabel = question.answered ? "Duplicate and edit" : "Edit";
    return (
      <span className={groupClassName}>
        <button
          type="button"
          onClick={() => openForm(question)}
          aria-label={`${editLabel}: ${preview}`}
          className={className}
          title={
            question.answered
              ? "Candidates have answered this question: your changes go to a copy and this one is retired."
              : undefined
          }
        >
          {editLabel}
        </button>
        <button
          type="button"
          onClick={() => setRetiring(question)}
          aria-label={`Retire: ${preview}`}
          className={className}
        >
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
        {formOpen ? null : (
          <button
            ref={newButtonRef}
            type="button"
            onClick={() => openForm(null)}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-inverse pr-3 pl-2 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94]"
          >
            <Plus aria-hidden className="h-[15px] w-[15px]" />
            New question
          </button>
        )}
      </div>

      <FilterBar
        filters={filters}
        onChange={onFilter}
        onClear={onClear}
        tags={tagOptions}
        withShow={false}
      />

      <BulkBarSlot selection={selection} visibleIds={selectableIds} />

      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}

      {formOpen ? (
        <QuestionForm
          /* remount per target so the fields take their defaults */
          key={editing?.id ?? "new"}
          editing={editing}
          suggestions={suggestions}
          jobTags={jobTags}
          busy={busy}
          onSubmit={(payload) => void save(payload)}
          onCancel={cancelForm}
        />
      ) : null}

      {items === null || visible === null ? (
        <div aria-busy="true" className="space-y-2">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="h-14 animate-pulse rounded-lg bg-muted-fill" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="card flex flex-col items-start gap-3 p-5">
          <p className="text-sm text-g500">
            Add questions about your own stack. The open bank covers general topics; what
            only your team would know goes here.
          </p>
          {formOpen ? null : (
            <button
              type="button"
              onClick={() => openForm(null)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-inverse pr-3 pl-2 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94]"
            >
              <Plus aria-hidden className="h-[15px] w-[15px]" />
              New question
            </button>
          )}
        </div>
      ) : visible.length === 0 ? (
        <NoMatch onClear={onClear} />
      ) : narrow ? (
        <>
          <SelectAllCheckbox
            ids={selectableIds}
            selection={selection}
            text="Select all on this page"
            className="h-10 px-2"
          />
          <ul aria-label="Company questions" className="space-y-2">
            {visible.map((question) => (
              <QuestionCard
                key={question.id}
                question={question}
                source={question.status === "retired" ? "retired" : "company"}
                highlighted={highlightId === question.id}
                usage={usage[question.id]}
                stats={stats[question.id]}
                selectable={question.status === "active"}
                selected={selection.selected.has(question.id)}
                onSelect={(checked) => selection.select(question.id, checked)}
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
        </>
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full table-fixed text-[13.5px]">
            <LibraryColumns actions={224} />
            <thead>
              <tr className="border-b border-divider text-left text-[12.5px] font-medium text-g500">
                <th className="h-10 px-3">
                  <SelectAllCheckbox
                    ids={selectableIds}
                    selection={selection}
                    className="justify-center"
                  />
                </th>
                <th className="h-10 px-3 font-medium">Question</th>
                <th className="h-10 px-3 font-medium">Difficulty</th>
                <th className="h-10 px-3 font-medium">Source</th>
                <th className="h-10 px-3 font-medium">Used in</th>
                <th className="h-10 px-3" />
              </tr>
            </thead>
            <tbody>
              {visible.map((question) => (
                <Fragment key={question.id}>
                <tr
                  data-highlighted={highlightId === question.id || undefined}
                  className={`border-b border-divider hover:bg-hover-fill ${
                    expanded.has(question.id) ? "border-b-0" : "last:border-b-0"
                  } ${highlightId === question.id ? "bg-accent-soft" : ""}`}
                >
                  <td className="px-3 py-3 align-middle">
                    {question.status === "active" ? (
                      <BulkSelectCheckbox
                        checked={selection.selected.has(question.id)}
                        onChange={(checked) => selection.select(question.id, checked)}
                        label={`Select: ${promptPreviewText(question.prompt_md)}`}
                      />
                    ) : null}
                  </td>
                  <td className="px-3 py-3 align-middle">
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
                    <DifficultyDots level={question.difficulty} />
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
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

function QuestionsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [filters, setFilters] = useState<LibraryFilters>(() => filtersFromParams(searchParams));
  /** what the address bar holds; the first render writes nothing */
  const written = useRef(filtersToSearch(filters));
  const selection = useSelection();
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ bank: null, company: null });
  const tab = filters.tab;

  useEffect(() => {
    const search = filtersToSearch(filters);
    if (search === written.current) return;
    written.current = search;
    router.replace(search === "" ? "/admin/questions" : `/admin/questions?${search}`, {
      scroll: false,
    });
  }, [filters, router]);

  const update = useCallback((change: FilterChange) => {
    setFilters((current) => ({ ...current, ...change }));
  }, []);
  const clear = useCallback(() => {
    setFilters((current) => ({ ...DEFAULT_FILTERS, tab: current.tab }));
  }, []);
  const setTab = useCallback((next: Tab) => {
    setFilters((current) => (current.tab === next ? current : { ...current, tab: next }));
  }, []);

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
        {tab === "bank" ? (
          <BankBrowser
            filters={filters}
            onFilter={update}
            onClear={clear}
            selection={selection}
          />
        ) : (
          <CompanyQuestions
            filters={filters}
            onFilter={update}
            onClear={clear}
            selection={selection}
          />
        )}
      </div>
    </section>
  );
}

/** useSearchParams needs a Suspense boundary for the static shell. */
export default function QuestionsPage() {
  return (
    <Suspense>
      <QuestionsPageInner />
    </Suspense>
  );
}
