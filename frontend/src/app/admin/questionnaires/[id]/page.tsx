"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  CircleAlert,
  CircleDashed,
  Eye,
  GripVertical,
  Loader2,
  Search,
  Trash2,
  X,
} from "lucide-react";

import { DifficultyDots } from "@/components/DifficultyDots";
import { QuestionnaireCandidatePreview } from "@/components/QuestionnaireCandidatePreview";
import {
  QuestionnaireDeleteDialog,
  usedByLabel,
  type QuestionnaireDeleteRequest,
  jobsFromRefusal,
} from "@/components/QuestionnaireDeleteDialog";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import {
  questionnaires,
  questions,
  type BankPage,
  type Difficulty,
  type QuestionnaireJobRef,
  type QuestionnaireOut,
  type QuestionOut,
  type ResolvedQuestion,
} from "@/lib/api";
import { PromptPreview, promptPreviewText } from "@/lib/prompt-preview";
import { dominantTag, filterCompanyQuestions, skipReason } from "@/lib/questionnaire-library";

/** Questionnaire builder, handoff screen 16: editable title, difficulty-mix
 * summary, shuffle toggle and the ordered rows on the left: Move up / Move
 * down per row (keyboard and touch), mouse drag as a shortcut, a polite live
 * region that says where a row went, and focus that stays put after Add,
 * Remove and Move. The library on the right has +Add / Added buttons (below
 * the list on phones, where every target is 40px and stems wrap to two
 * lines). The library is the
 * union of this company's own questions and the open bank: a Yours / Bank /
 * All chip, tag and difficulty filters (the tag defaults to the set's most
 * common one), a debounced search, a "shown of total" line and Load more
 * for the bank's next page. Retired and blocked questions are never
 * offered. Timing is deferred to the attached job's quiz_config (there is
 * no per-questionnaire time field in the model), so the segmented control
 * from the mock is intentionally omitted here - the job form still owns it. */

const LIBRARY_PAGE_SIZE = 25;
const LIBRARY_SEARCH_DEBOUNCE_MS = 250;

type LibrarySource = "all" | "company" | "bank";
const LIBRARY_SOURCES: { id: LibrarySource; label: string }[] = [
  { id: "company", label: "Yours" },
  { id: "bank", label: "Bank" },
  { id: "all", label: "All" },
];

const filterSelectCls =
  "h-10 w-full appearance-none rounded-md border border-edge bg-transparent pr-8 pl-3 text-[12.5px] text-g700 outline-none focus:border-g400 lg:h-8";

const SAVE_DEBOUNCE_MS = 600;

const rowIconBtnCls =
  "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-sm text-g500 hover:bg-muted-fill hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent lg:h-7 lg:w-7";

/** Where focus goes once the list has re-rendered after a keyboard edit:
 * the moved row's own button (the other arrow when that one is disabled at
 * an end), or the Remove of the row that took the removed row's place. */
type FocusTarget =
  | { kind: "row"; refId: string; action: "move-up" | "move-down" }
  | { kind: "remove"; index: number };
/** Skeleton rows while the set is still loading (its length is unknown then). */
const LOADING_ROW_COUNT = 3;
/** Skeleton rows while the library's first page loads; the real page is up to
 * LIBRARY_PAGE_SIZE rows, the rest sits below the fold at both breakpoints. */
const LIBRARY_SKELETON_ROWS = 8;

/** saving = a PATCH is in flight; error = the last PATCH failed and the
 * edits are kept for Retry. Whether edits are waiting ("Not saved") is not
 * stored: it is the current snapshot compared with the last saved one. */
type SavingState = "idle" | "saving" | "error";

/** What the server holds (or should hold): the name is compared trimmed so
 * a trailing space or an empty field can never start a save loop. */
interface Snapshot {
  name: string;
  shuffle: boolean;
  refs: string[];
}

function snapshotOf(name: string, shuffle: boolean, refs: string[]): Snapshot {
  return { name: name.trim(), shuffle, refs };
}

function sameSnapshot(a: Snapshot, b: Snapshot): boolean {
  return (
    a.name === b.name &&
    a.shuffle === b.shuffle &&
    a.refs.length === b.refs.length &&
    a.refs.every((ref, i) => ref === b.refs[i])
  );
}

/** 24h wall clock for the "Saved 14:02" status (locale-free: fixed width). */
function clockLabel(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function totalTimeLabel(seconds: number): string {
  if (seconds <= 0) return "-";
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  if (minutes === 0) return `${seconds}s`;
  if (rest === 0) return `~${minutes} min`;
  return `~${minutes}m ${rest}s`;
}

/** Difficulty mix: a 7px track plus one 16px line (three below lg, where the
 * summary wraps), the same height in every state (loading, empty, filled),
 * so the shuffle label and the list card below never move while the set
 * resolves. The segments use the neutral gray ramp (g300 easy, g500 medium,
 * g700 hard: darker = harder, no red for hard). Below the track: the count
 * and time ("9 of 11 will be served · ~4 min at default limits"), and the
 * legend (a swatch and the count per level). Below lg the count line has two
 * lines reserved (the long form wraps once on a 202px card, a 390 viewport
 * with a classic scrollbar) and the legend one; one row at lg. The empty set reads as a plain zero
 * summary: the list card carries the one empty state. */
const MIX_TONES = {
  easy: "bg-g300",
  medium: "bg-g500",
  hard: "bg-g700",
} as const;

function MixSwatch({ tone }: { tone: keyof typeof MIX_TONES }) {
  return (
    <span
      aria-hidden
      className={`mr-1 inline-block h-1.5 w-1.5 shrink-0 rounded-full ${MIX_TONES[tone]}`}
    />
  );
}

/** `rows` is every ref of the set once resolved (null: not visible). Only
 * the rows the quiz will serve count in the bar, the legend and the time;
 * when some are skipped the count line says so ("9 of 11 will be served").
 * The time is each question's own limit: a job can override it per
 * question, hence "at default limits". */
function MixBar({ rows, pending }: { rows: (ResolvedQuestion | null)[]; pending: boolean }) {
  if (pending) {
    return (
      <div aria-busy="true" aria-label="Loading difficulty mix">
        <div className="h-[7px] animate-pulse rounded-full bg-muted-fill" />
        <div className="mt-2 h-12 w-72 max-w-full animate-pulse rounded-sm bg-muted-fill lg:h-4" />
      </div>
    );
  }
  const items = rows.filter((q): q is ResolvedQuestion => q !== null && skipReason(q) === null);
  const total = items.length;
  const skipped = rows.length - total;
  const easy = items.filter((q) => q.difficulty <= 2).length;
  const medium = items.filter((q) => q.difficulty === 3).length;
  const hard = items.filter((q) => q.difficulty >= 4).length;
  const totalSeconds = items.reduce((sum, q) => sum + q.time_limit_seconds, 0);
  const countLabel =
    skipped > 0
      ? `${total} of ${rows.length} will be served`
      : `${total} question${total === 1 ? "" : "s"}`;
  // an empty bar, not NaN widths, when nothing is served
  const share = (n: number) => `${total === 0 ? 0 : (n / total) * 100}%`;

  return (
    <div>
      <div className="flex h-[7px] overflow-hidden rounded-full bg-muted-fill">
        <span className={`block ${MIX_TONES.easy}`} style={{ width: share(easy) }} />
        <span className={`block ${MIX_TONES.medium}`} style={{ width: share(medium) }} />
        <span className={`block ${MIX_TONES.hard}`} style={{ width: share(hard) }} />
      </div>
      <div className="mt-2 font-mono text-[11px] leading-4 text-g500 lg:flex lg:items-center lg:gap-3">
        {/* two lines reserved below lg: the long form wraps once there */}
        <p className="min-h-8 lg:min-h-0 lg:whitespace-nowrap">
          {countLabel}
          {total > 0 ? ` · ${totalTimeLabel(totalSeconds)} at default limits` : ""}
        </p>
        <p aria-label="Difficulty mix" className="flex flex-wrap items-center gap-x-2">
          <span className="inline-flex items-center whitespace-nowrap">
            <MixSwatch tone="easy" />
            {easy} easy
          </span>
          <span className="inline-flex items-center whitespace-nowrap">
            <MixSwatch tone="medium" />
            {medium} medium
          </span>
          <span className="inline-flex items-center whitespace-nowrap">
            <MixSwatch tone="hard" />
            {hard} hard
          </span>
        </p>
      </div>
    </div>
  );
}

function LibraryRow({
  question,
  added,
  onAdd,
}: {
  question: ResolvedQuestion;
  added: boolean;
  onAdd: () => void;
}) {
  return (
    <div className="flex items-center gap-2.5 border-b border-divider py-2.5 last:border-b-0">
      <div className="min-w-0 flex-1">
        <p
          title={promptPreviewText(question.prompt_md, Infinity)}
          className="line-clamp-2 text-[12.5px] font-medium leading-[18px] [overflow-wrap:anywhere]"
        >
          <PromptPreview prompt={question.prompt_md} />
        </p>
        <p className="mt-0.5 truncate font-mono text-[11px] leading-4 text-g500">
          {question.tags.join(" · ")} · <DifficultyDots level={question.difficulty} /> ·{" "}
          {question.source === "seed" ? "bank" : "company"}
        </p>
      </div>
      {/* the same element before and after Add: focus stays on it */}
      <button
        type="button"
        aria-disabled={added || undefined}
        aria-label={`${added ? "Added:" : "Add"} ${promptPreviewText(question.prompt_md)}`}
        onClick={added ? undefined : onAdd}
        className={`inline-flex h-10 shrink-0 items-center gap-1 rounded-md border px-3 text-[11.5px] font-semibold lg:h-[26px] lg:px-2.5 ${
          added
            ? "cursor-default border-transparent text-emerald-700 dark:text-emerald-400"
            : "border-edge bg-surface text-accent-text hover:border-accent"
        }`}
      >
        {added ? <Check aria-hidden className="h-3 w-3" /> : null}
        {added ? "Added" : "+ Add"}
      </button>
    </div>
  );
}

/** Same box as LibraryRow (18px stem, 16px meta, 10px padding, the + Add
 * placeholder's 40px below lg) so the first page replaces the skeleton
 * without moving the link below it. */
function LibraryRowSkeleton() {
  return (
    <div className="flex items-center gap-2.5 border-b border-divider py-2.5 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="h-[18px] w-4/5 animate-pulse rounded-sm bg-muted-fill" />
        <div className="mt-0.5 h-4 w-2/5 animate-pulse rounded-sm bg-muted-fill" />
      </div>
      <div className="h-10 w-14 shrink-0 animate-pulse rounded-md bg-muted-fill lg:h-[26px]" />
    </div>
  );
}

interface BuilderRowProps {
  index: number;
  /** null: asked and not visible to this workspace (warning row) */
  question: ResolvedQuestion | null;
  /** still resolving: the row keeps its box and shows a skeleton stem */
  pending: boolean;
  refId: string;
  count: number;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
  isDragging: boolean;
  onDragStart: () => void;
  onDragOver: (event: React.DragEvent<HTMLLIElement>) => void;
  onDragEnd: () => void;
  onDrop: () => void;
}

/** Row box: 12px padding, a 20px stem line (two below lg) and a 16px meta
 * line. Below lg the three controls wrap to their own 40px line under the
 * stem, right-aligned, so the stem keeps the card's width (three 40px
 * targets beside it would leave it 154px on a 390 phone). The pending
 * skeleton uses the same box, and the loaded content keeps the box's
 * height even when the preview is short, so resolving the set swaps
 * content in place. */
function BuilderRow({
  index,
  question,
  pending,
  refId,
  count,
  onMove,
  onRemove,
  isDragging,
  onDragStart,
  onDragOver,
  onDragEnd,
  onDrop,
}: BuilderRowProps) {
  const skip = pending ? null : skipReason(question);
  return (
    <li
      data-ref={refId}
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-divider px-4 py-3 last:border-b-0 hover:bg-hover-fill lg:flex-nowrap lg:gap-3 ${
        isDragging ? "opacity-40" : ""
      }`}
    >
      <GripVertical
        aria-hidden
        className="hidden h-3.5 w-3.5 shrink-0 cursor-grab text-g500 lg:block"
      />
      <span className="w-6 shrink-0 font-mono text-[11px] text-g500">{index + 1}</span>
      {pending ? (
        <div aria-busy="true" aria-label="Loading question" className="min-w-0 flex-1">
          <div className="h-10 w-3/4 animate-pulse rounded-sm bg-muted-fill lg:h-5" />
          <div className="mt-1 h-4 w-2/5 animate-pulse rounded-sm bg-muted-fill" />
        </div>
      ) : (
        /* the skeleton's 60px box below lg (two stem lines, the meta line):
           a preview that fits one line must not pull the rows, the reorder
           hint and the library up by a line when it lands */
        <div className="min-h-[60px] min-w-0 flex-1 lg:min-h-0">
          <p
            title={question ? promptPreviewText(question.prompt_md, Infinity) : undefined}
            className={`line-clamp-2 text-[13.5px] leading-5 font-medium [overflow-wrap:anywhere] lg:line-clamp-1 ${
              skip ? "text-g500" : ""
            }`}
          >
            {question ? <PromptPreview prompt={question.prompt_md} /> : `Missing question ${refId}`}
          </p>
          {question ? (
            /* one 16px line in every width: the tags give way, so the row
               keeps the skeleton's height when the question lands */
            <div className="mt-1 flex flex-nowrap items-center gap-2.5 font-mono text-[11px] leading-4 text-g500">
              <span className="shrink-0">{question.source === "seed" ? "bank" : "company"}</span>
              <DifficultyDots level={question.difficulty} />
              {/* a skipped row says why in place of its tags: the line
                  never grows past one row */}
              {skip ? (
                <span
                  title={`Skipped at quiz time - ${skip}`}
                  className="min-w-0 truncate text-amber-700 dark:text-amber-400"
                >
                  Skipped at quiz time - {skip}
                </span>
              ) : (
                <span className="min-w-0 truncate">{question.tags.slice(0, 3).join(" · ")}</span>
              )}
              <span className="shrink-0 lg:hidden">{question.time_limit_seconds}s</span>
            </div>
          ) : (
            <p
              title="Skipped at quiz time - not visible to this workspace. Remove to clean up."
              className="mt-1 truncate font-mono text-[11px] leading-4 text-amber-700 dark:text-amber-400"
            >
              Skipped at quiz time - not visible to this workspace
            </p>
          )}
        </div>
      )}
      {question ? (
        <span className="hidden h-5 shrink-0 items-center rounded-full bg-muted-fill px-2 font-mono text-[11px] text-g600 lg:inline-flex">
          {question.time_limit_seconds}s
        </span>
      ) : null}
      <div className="flex basis-full items-center justify-end gap-0.5 lg:basis-auto lg:shrink-0">
        <button
          type="button"
          data-action="move-up"
          aria-label={`Move question ${index + 1} up`}
          disabled={index === 0}
          onClick={() => onMove(-1)}
          className={rowIconBtnCls}
        >
          <ArrowUp aria-hidden className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          data-action="move-down"
          aria-label={`Move question ${index + 1} down`}
          disabled={index === count - 1}
          onClick={() => onMove(1)}
          className={rowIconBtnCls}
        >
          <ArrowDown aria-hidden className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          data-action="remove"
          aria-label={`Remove ${question ? promptPreviewText(question.prompt_md) : `missing question ${refId}`}`}
          onClick={onRemove}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-sm text-g500 hover:bg-muted-fill hover:text-red-600 lg:h-7 lg:w-7 dark:hover:text-red-400"
        >
          <X aria-hidden className="h-3.5 w-3.5" />
        </button>
      </div>
    </li>
  );
}

/** The list card before the set is known: the same row box with the grip
 * and the three controls as blank footprints, so the stem column already
 * has its final width and nothing slides when the rows land. Its length
 * cannot match the real set, so nothing is placed below the list until the
 * set has loaded (the library card comes then). */
function BuilderRowSkeleton({ index }: { index: number }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-divider px-4 py-3 last:border-b-0 lg:flex-nowrap lg:gap-3">
      <span aria-hidden className="hidden h-3.5 w-3.5 shrink-0 lg:block" />
      <span className="w-6 shrink-0 font-mono text-[11px] text-g500">{index + 1}</span>
      <div className="min-w-0 flex-1">
        <div className="h-10 w-3/4 animate-pulse rounded-sm bg-muted-fill lg:h-5" />
        <div className="mt-1 h-4 w-2/5 animate-pulse rounded-sm bg-muted-fill" />
      </div>
      <div aria-hidden className="flex basis-full items-center justify-end gap-0.5 lg:basis-auto lg:shrink-0">
        <span className="h-10 w-10 lg:h-7 lg:w-7" />
        <span className="h-10 w-10 lg:h-7 lg:w-7" />
        <span className="h-10 w-10 lg:h-7 lg:w-7" />
      </div>
    </li>
  );
}

export default function QuestionnaireBuilderPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const [questionnaire, setQuestionnaire] = useState<QuestionnaireOut | null>(null);
  // jobs whose quiz points at this set: named in the header, and they block Delete
  const [usedBy, setUsedBy] = useState<QuestionnaireJobRef[]>([]);
  const [deleteRequest, setDeleteRequest] = useState<QuestionnaireDeleteRequest | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [name, setName] = useState("");
  const [shuffle, setShuffle] = useState(false);
  const [refs, setRefs] = useState<string[]>([]);
  // null = we asked and the workspace can't see it (the builder shows a
  // "missing" warning row); undefined = we haven't asked yet.
  const [resolved, setResolved] = useState<Record<string, ResolvedQuestion | null>>({});
  const [librarySource, setLibrarySource] = useState<LibrarySource>("all");
  // what is typed, and what the lists are filtered by (250ms behind)
  const [libraryDraft, setLibraryDraft] = useState("");
  const [libraryQuery, setLibraryQuery] = useState("");
  // null until the user picks a tag: the set's most common tag applies then
  const [libraryTag, setLibraryTag] = useState<string | null>(null);
  const [libraryDifficulty, setLibraryDifficulty] = useState<Difficulty | "">("");
  // the bank pages loaded so far (items accumulate under one filters key);
  // a key other than the current filters' means a fresh page is on its way
  const [bank, setBank] = useState<{ key: string; page: BankPage } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [companyQuestions, setCompanyQuestions] = useState<QuestionOut[] | null>(null);
  const [companyError, setCompanyError] = useState<string | null>(null);
  const [bankError, setBankError] = useState<string | null>(null);
  const bankSeq = useRef(0);
  const [saving, setSaving] = useState<SavingState>("idle");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  // what the server holds: the loaded row, then each snapshot sent
  const [lastSaved, setLastSaved] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  // what the live region says after Add, Remove or Move
  const [announcement, setAnnouncement] = useState("");
  const listRef = useRef<HTMLUListElement | null>(null);
  const focusAfterRender = useRef<FocusTarget | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nameRef = useRef<HTMLTextAreaElement | null>(null);
  const librarySearchRef = useRef<HTMLInputElement | null>(null);
  // the edits not yet sent; null while the server is up to date (or while
  // the name is empty, which is never sent)
  const pendingRef = useRef<Snapshot | null>(null);
  const idRef = useRef<string | null>(null);
  const saveSeq = useRef(0);
  const settledSeq = useRef(0);
  const inFlight = useRef(0);

  useEffect(() => {
    questionnaires
      .get(params.id)
      .then((row) => {
        setQuestionnaire(row);
        setUsedBy(row.used_by);
        setName(row.name);
        setShuffle(row.shuffle);
        setRefs(row.question_refs);
        idRef.current = row.id;
        setLastSaved(snapshotOf(row.name, row.shuffle, [...row.question_refs]));
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to load questionnaire"),
      );
  }, [params.id]);

  // Resolve the currently-referenced questions whenever refs change; keep a
  // cache so scrubbing through drag-to-reorder doesn't re-fetch each move.
  // Refs we already asked about (whether found or not) are skipped - we mark
  // "not found" as `null` in the cache so the effect can't infinite-loop.
  useEffect(() => {
    const missing = refs.filter((ref) => !(ref in resolved));
    if (missing.length === 0) return;
    let cancelled = false;
    questions
      .resolve(missing)
      .then((rows) => {
        if (cancelled) return;
        const returned = new Set(rows.map((row) => row.id));
        setResolved((prev) => {
          const next = { ...prev };
          for (const row of rows) next[row.id] = row;
          for (const ref of missing) {
            if (!returned.has(ref)) next[ref] = null;
          }
          return next;
        });
      })
      .catch(() => {
        if (cancelled) return;
        // best-effort - mark as tried so we don't retry-loop
        setResolved((prev) => {
          const next = { ...prev };
          for (const ref of missing) {
            if (!(ref in next)) next[ref] = null;
          }
          return next;
        });
      });
    return () => {
      cancelled = true;
    };
  }, [refs, resolved]);

  // Typing leads, the filter follows after the debounce.
  useEffect(() => {
    if (libraryDraft === libraryQuery) return;
    const id = setTimeout(() => setLibraryQuery(libraryDraft), LIBRARY_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [libraryDraft, libraryQuery]);

  const loadCompanyQuestions = useCallback(() => {
    let cancelled = false;
    questions
      .list()
      .then((rows) => {
        if (cancelled) return;
        setCompanyQuestions(rows);
        setCompanyError(null);
      })
      .catch(() => {
        if (cancelled) return;
        setCompanyError("Could not load the library.");
      });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(loadCompanyQuestions, [loadCompanyQuestions]);

  function clearLibraryFilters() {
    setLibrarySource("all");
    setLibraryDraft("");
    setLibraryQuery("");
    setLibraryTag("");
    setLibraryDifficulty("");
  }

  // The name is a one-row textarea that grows with its text (field-sizing:
  // content). Browsers without it get the height from scrollHeight.
  useEffect(() => {
    const el = nameRef.current;
    if (!el || "fieldSizing" in el.style) return;
    el.style.height = "auto";
    if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`;
  }, [name, questionnaire]);

  // A set made a moment ago (New questionnaire, Duplicate) arrives with
  // ?new=1: its placeholder name is focused and selected, ready to type over.
  // The flag is dropped from the URL so a reload does not grab focus again.
  const loaded = questionnaire !== null;
  useEffect(() => {
    if (!loaded) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("new")) return;
    url.searchParams.delete("new");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    const el = nameRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, [loaded]);

  function clearSaveTimer() {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
  }

  /** Sends the pending edits now. `keepalive` is for the moment the page is
   * left: the request outlives the tab. The snapshot sent (not the server
   * echo) becomes the saved state, so a normalising server cannot start a
   * loop; a late response from an older save never overwrites a newer one. */
  const flush = useCallback((keepalive: boolean) => {
    const pending = pendingRef.current;
    const id = idRef.current;
    if (pending === null || id === null) return;
    clearSaveTimer();
    pendingRef.current = null;
    const seq = ++saveSeq.current;
    inFlight.current += 1;
    setSaving("saving");
    questionnaires
      .update(
        id,
        { name: pending.name, shuffle: pending.shuffle, question_refs: pending.refs },
        { keepalive },
      )
      .then((updated) => {
        if (seq < settledSeq.current) return;
        settledSeq.current = seq;
        setLastSaved(pending);
        if (seq !== saveSeq.current) return; // a newer save reports instead
        setQuestionnaire(updated);
        setSavedAt(clockLabel(new Date()));
        setSaving("idle");
      })
      .catch(() => {
        if (seq !== saveSeq.current) return;
        // keep the edits: Retry or the next change sends them again
        if (pendingRef.current === null) pendingRef.current = pending;
        setSaving("error");
      })
      .finally(() => {
        inFlight.current -= 1;
      });
  }, []);

  const snapshot = snapshotOf(name, shuffle, refs);
  const nameMissing = questionnaire !== null && snapshot.name === "";
  const dirty =
    questionnaire !== null && (lastSaved === null || !sameSnapshot(lastSaved, snapshot));

  // Debounced save. Only the timer lives here: no PATCH for a no-op (the
  // normalised snapshot equals what the server holds), none at all while
  // the name is empty.
  useEffect(() => {
    if (questionnaire === null) return;
    const next = snapshotOf(name, shuffle, refs);
    const unchanged = lastSaved !== null && sameSnapshot(lastSaved, next);
    clearSaveTimer();
    if (next.name === "" || unchanged) {
      pendingRef.current = null;
      return;
    }
    pendingRef.current = next;
    saveTimer.current = setTimeout(() => flush(false), SAVE_DEBOUNCE_MS);
  }, [name, shuffle, refs, questionnaire, lastSaved, flush]);

  // Leaving must not drop the last edits: a pending save goes out at once
  // when the tab is hidden or the page unloads (keepalive) and when the
  // builder unmounts (in-app navigation). The browser prompt covers the
  // window between a change and the server's answer.
  useEffect(() => {
    function onVisibilityChange() {
      if (document.visibilityState === "hidden") flush(true);
    }
    function onPageHide() {
      flush(true);
    }
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (pendingRef.current === null && inFlight.current === 0) return;
      event.preventDefault();
      // older browsers only prompt when returnValue is set
      event.returnValue = "";
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
      flush(true);
    };
  }, [flush]);

  const attachedResolved = useMemo(
    () =>
      refs
        .map((ref) => resolved[ref])
        .filter((row): row is ResolvedQuestion => row !== null && row !== undefined),
    [refs, resolved],
  );
  const resolving = refs.some((ref) => !(ref in resolved));
  // every ref once asked about (null: not visible), for the honest totals
  const settledRows = useMemo(
    () =>
      refs
        .filter((ref) => ref in resolved)
        .map((ref) => resolved[ref] ?? null),
    [refs, resolved],
  );
  const served = useMemo(
    () => attachedResolved.filter((row) => skipReason(row) === null),
    [attachedResolved],
  );

  // The library starts on the set's most common tag until the user picks one.
  const defaultTag = useMemo(() => dominantTag(attachedResolved) ?? "", [attachedResolved]);
  const effectiveTag = libraryTag ?? defaultTag;
  const filtersKey = `${effectiveTag}\u0000${libraryDifficulty}\u0000${libraryQuery.trim()}`;

  /** One bank page for the current filters; offset > 0 appends (Load more).
   * A reply for filters that have since changed is dropped. */
  const loadBank = useCallback(
    (offset: number) => {
      const seq = ++bankSeq.current;
      const key = filtersKey;
      questions
        .bank({
          tag: effectiveTag || undefined,
          difficulty: libraryDifficulty === "" ? undefined : libraryDifficulty,
          q: libraryQuery.trim() || undefined,
          blocked: false,
          limit: LIBRARY_PAGE_SIZE,
          offset,
        })
        .then((page) => {
          if (seq !== bankSeq.current) return;
          setBank((prev) =>
            offset > 0 && prev && prev.key === key
              ? { key, page: { ...page, items: [...prev.page.items, ...page.items] } }
              : { key, page },
          );
          setBankError(null);
          setLoadingMore(false);
        })
        .catch(() => {
          if (seq !== bankSeq.current) return;
          setBankError("Could not load the library.");
          setLoadingMore(false);
        });
    },
    [filtersKey, effectiveTag, libraryDifficulty, libraryQuery],
  );
  // The first page follows the filters; until the set and its questions are
  // known, with no tag picked, wait for the default tag instead of fetching twice.
  const awaitingDefaultTag = libraryTag === null && (questionnaire === null || resolving);
  useEffect(() => {
    if (awaitingDefaultTag) return;
    loadBank(0);
  }, [loadBank, awaitingDefaultTag]);

  function retryLibrary() {
    if (companyQuestions === null) {
      setCompanyError(null);
      loadCompanyQuestions();
    }
    setBankError(null);
    loadBank(0);
  }

  const companyMatches = useMemo(
    () =>
      filterCompanyQuestions(companyQuestions ?? [], {
        tag: effectiveTag,
        difficulty: libraryDifficulty,
        q: libraryQuery,
      }),
    [companyQuestions, effectiveTag, libraryDifficulty, libraryQuery],
  );
  const libraryRows = useMemo<ResolvedQuestion[]>(() => {
    const own: ResolvedQuestion[] =
      librarySource === "bank"
        ? []
        : companyMatches.map((row) => ({
            id: row.id,
            prompt_md: row.prompt_md,
            tags: row.tags,
            difficulty: row.difficulty,
            time_limit_seconds: row.time_limit_seconds,
            source: "company",
            status: row.status,
            blocked: false,
          }));
    const open: ResolvedQuestion[] =
      librarySource === "company"
        ? []
        : (bank?.page.items ?? []).map((row) => ({
            id: row.id,
            prompt_md: row.prompt_md,
            tags: row.tags,
            difficulty: row.difficulty,
            time_limit_seconds: row.time_limit_seconds,
            source: "seed",
            status: "active",
            blocked: row.blocked,
          }));
    return [...own, ...open];
  }, [librarySource, companyMatches, bank]);
  const libraryTotal =
    (librarySource === "bank" ? 0 : companyMatches.length) +
    (librarySource === "company" ? 0 : (bank?.page.total ?? 0));
  const bankHasMore = bank !== null && bank.page.items.length < bank.page.total;
  const libraryHasMore = librarySource !== "company" && bankHasMore;
  const libraryReady = bank !== null && companyQuestions !== null;
  // a page for other filters is on screen until the current one lands
  const bankStale = bank === null || bank.key !== filtersKey;
  const bankLoading = (bankStale && bankError === null) || loadingMore;
  const libraryError = companyError ?? bankError;
  const libraryFiltersActive =
    effectiveTag !== "" ||
    libraryDifficulty !== "" ||
    libraryDraft !== "" ||
    librarySource !== "all";
  const libraryTags = useMemo(() => {
    const all = new Set<string>(bank?.page.tags ?? []);
    for (const row of companyQuestions ?? []) {
      if (row.status === "active") for (const tag of row.tags) all.add(tag);
    }
    if (effectiveTag) all.add(effectiveTag);
    return [...all].sort();
  }, [bank, companyQuestions, effectiveTag]);

  // Focus never drops to <body>: once the rows have re-rendered, it lands
  // where the edit left off (the moved row, the next Remove, or the search).
  useLayoutEffect(() => {
    const target = focusAfterRender.current;
    if (target === null) return;
    focusAfterRender.current = null;
    const list = listRef.current;
    if (target.kind === "row") {
      const row = list
        ? Array.from(list.querySelectorAll<HTMLLIElement>("li[data-ref]")).find(
            (li) => li.dataset.ref === target.refId,
          )
        : undefined;
      const other = target.action === "move-up" ? "move-down" : "move-up";
      const candidates = [target.action, other].map((action) =>
        row?.querySelector<HTMLButtonElement>(`button[data-action="${action}"]`),
      );
      candidates.find((el) => el && !el.disabled)?.focus();
      return;
    }
    const removes = list
      ? Array.from(list.querySelectorAll<HTMLButtonElement>('button[data-action="remove"]'))
      : [];
    const next = removes[Math.min(target.index, removes.length - 1)];
    if (next) next.focus();
    else librarySearchRef.current?.focus();
  }, [refs]);

  function addRef(refId: string) {
    if (refs.includes(refId)) return;
    const next = [...refs, refId];
    setRefs(next);
    setAnnouncement(`Added as question ${next.length} of ${next.length}`);
  }

  function removeRef(index: number) {
    const refId = refs[index];
    if (refId === undefined) return;
    const next = refs.filter((ref) => ref !== refId);
    focusAfterRender.current = { kind: "remove", index };
    setRefs(next);
    setAnnouncement(`Removed. ${next.length} ${next.length === 1 ? "question" : "questions"} left`);
  }

  /** Move up / Move down: the keyboard and touch way to reorder. */
  function moveRef(index: number, delta: -1 | 1) {
    const target = index + delta;
    const refId = refs[index];
    if (refId === undefined || target < 0 || target >= refs.length) return;
    const next = [...refs];
    [next[index], next[target]] = [next[target]!, next[index]!];
    focusAfterRender.current = {
      kind: "row",
      refId,
      action: delta < 0 ? "move-up" : "move-down",
    };
    setRefs(next);
    setAnnouncement(`Moved to position ${target + 1} of ${next.length}`);
  }

  /** The empty state's one action: the library search, wherever the library
   * card sits (beside the list on wide screens, below it on phones). */
  function focusLibrarySearch() {
    const el = librarySearchRef.current;
    if (!el) return;
    el.scrollIntoView?.({ block: "center", behavior: "smooth" });
    el.focus({ preventScroll: true });
  }

  function askDelete() {
    if (!questionnaire) return;
    setDeleteRequest({ name: name.trim() || questionnaire.name, jobs: usedBy });
  }

  async function handleDelete() {
    if (!questionnaire || deleting) return;
    setDeleting(true);
    try {
      await questionnaires.delete(questionnaire.id);
      // nothing left to save into a row that is gone
      clearSaveTimer();
      pendingRef.current = null;
      router.push("/admin/questionnaires");
    } catch (err) {
      const jobs = jobsFromRefusal(err);
      if (jobs) {
        // a job was attached since the page loaded: the dialog names it
        setUsedBy(jobs);
        setDeleteRequest((current) => (current ? { ...current, jobs } : current));
      } else {
        setDeleteRequest(null);
        setError(err instanceof Error ? err.message : "Delete failed");
      }
    } finally {
      setDeleting(false);
    }
  }

  function onDragStart(index: number) {
    setDragIndex(index);
  }
  function onDragOver(index: number, event: React.DragEvent<HTMLLIElement>) {
    event.preventDefault();
    if (dragIndex === null || dragIndex === index) return;
    setRefs((current) => {
      const next = [...current];
      const [moved] = next.splice(dragIndex, 1);
      next.splice(index, 0, moved);
      return next;
    });
    setDragIndex(index);
  }
  function onDragEnd() {
    setDragIndex(null);
  }

  const attachedSet = new Set(refs);

  if (error && questionnaire === null) {
    return (
      <p role="alert" className="text-sm text-red-600 dark:text-red-400">
        {error}
      </p>
    );
  }
  // The frame (header, mix card, list card) renders before the data: each
  // part keeps its box while the set, then the questions, then the library
  // arrive, so loading swaps content in place instead of moving it.
  const loading = questionnaire === null;
  const liveName = snapshot.name || questionnaire?.name || "";
  const failed = saving === "error" && dirty;
  const status: { label: string; icon: React.ReactNode; tone: string } =
    saving === "saving"
      ? {
          label: "Saving",
          icon: <Loader2 aria-hidden className="h-3 w-3 animate-spin" />,
          tone: "text-g500",
        }
      : failed
        ? {
            label: "Save failed",
            icon: <CircleAlert aria-hidden className="h-3 w-3" />,
            tone: "text-red-600 dark:text-red-400",
          }
        : dirty
          ? {
              label: "Not saved",
              icon: <CircleDashed aria-hidden className="h-3 w-3" />,
              tone: "text-g500",
            }
          : savedAt !== null
            ? {
                label: `Saved ${savedAt}`,
                icon: <Check aria-hidden className="h-3 w-3" />,
                tone: "text-emerald-700 dark:text-emerald-400",
              }
            : { label: "", icon: null, tone: "text-g500" };

  return (
    <section aria-busy={loading || undefined} className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-[11.5px] text-g500">
            <Link href="/admin/questionnaires" className="hover:text-accent-text">
              Questionnaires
            </Link>{" "}
            / {liveName}
          </p>
          {/* below lg the name takes the whole row and the status wraps under
              it; the name wraps instead of truncating (one-row textarea that
              grows, Enter is swallowed) */}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 lg:flex-nowrap">
            {loading ? (
              <div className="h-[29.5px] basis-full animate-pulse rounded-sm bg-muted-fill lg:h-[33.5px] lg:min-w-0 lg:flex-1 lg:basis-0" />
            ) : (
              <textarea
                ref={nameRef}
                aria-label="Questionnaire name"
                rows={1}
                value={name}
                onChange={(event) => setName(event.target.value.replace(/[\r\n]+/g, " "))}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.preventDefault();
                }}
                aria-invalid={nameMissing || undefined}
                aria-describedby={nameMissing ? "questionnaire-name-error" : undefined}
                className={`field-sizing-content block basis-full resize-none overflow-hidden border-b-[1.5px] border-dashed bg-transparent pb-0.5 font-heading text-[18px] leading-[26px] font-semibold tracking-[-0.01em] outline-none focus:border-accent lg:min-w-0 lg:flex-1 lg:basis-0 lg:text-[22px] lg:leading-[30px] ${
                  nameMissing ? "border-red-600 dark:border-red-400" : "border-edge"
                }`}
              />
            )}
            {/* fixed width: the label changes, the title row never reflows */}
            <div className="flex w-[172px] shrink-0 items-center gap-2">
              <span
                aria-live="polite"
                className={`inline-flex h-5 w-[108px] items-center gap-1 font-mono text-[11px] tabular-nums ${status.tone}`}
              >
                {status.icon}
                <span className="truncate">{status.label}</span>
              </span>
              {failed ? (
                <button
                  type="button"
                  onClick={() => flush(false)}
                  className="inline-flex h-6 items-center rounded-md border border-edge bg-surface px-2 text-[11.5px] font-medium text-g700 hover:bg-muted-fill"
                >
                  Retry
                </button>
              ) : null}
            </div>
          </div>
          {nameMissing ? (
            <p
              id="questionnaire-name-error"
              role="alert"
              className="mt-1 text-[12px] text-red-600 dark:text-red-400"
            >
              Name required - changes are not saved until the questionnaire has a name.
            </p>
          ) : null}
          {/* which jobs screen with this set; fixed line height so the
              header does not move when the answer lands */}
          <p className="mt-1.5 min-h-[18px] text-[12.5px] leading-[18px] text-g500">
            {loading ? null : usedBy.length === 0 ? (
              "Not attached to any job"
            ) : (
              <>
                {usedByLabel(usedBy.length)}:{" "}
                {usedBy.map((job, index) => (
                  <span key={job.id}>
                    {index > 0 ? ", " : ""}
                    <Link
                      href={`/admin/jobs/${job.id}`}
                      className="text-accent-text hover:underline"
                    >
                      {job.title}
                    </Link>
                  </span>
                ))}
                <span className="text-g500">
                  {" "}
                  · Changes apply to candidates who start the quiz from now on
                </span>
              </>
            )}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          <button
            type="button"
            aria-label="Preview as candidate"
            onClick={() => setPreviewOpen(true)}
            disabled={loading || resolving || served.length === 0}
            className="inline-flex h-10 items-center gap-1.5 rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50 lg:h-8"
          >
            <Eye aria-hidden className="h-3.5 w-3.5" />
            <span className="lg:hidden">Preview</span>
            <span className="hidden lg:inline">Preview as candidate</span>
          </button>
          {/* destructive, so it reads as one: red text and border, not a
              neutral button at the title's weight */}
          <button
            type="button"
            onClick={askDelete}
            disabled={loading}
            className="inline-flex h-10 items-center gap-1.5 rounded-md border border-red-200 bg-surface px-3 text-[13px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 lg:h-8 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
          >
            <Trash2 aria-hidden className="h-3.5 w-3.5" />
            Delete
          </button>
        </div>
      </div>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        {previewOpen ? (
          <DialogContent
            aria-describedby={undefined}
            className="max-h-[85vh] max-w-[min(40rem,calc(100vw-2rem))] overflow-y-auto"
          >
            <QuestionnaireCandidatePreview
              questions={served}
              shuffle={shuffle}
              titleAs={DialogTitle}
            />
          </DialogContent>
        ) : null}
      </Dialog>

      <QuestionnaireDeleteDialog
        request={deleteRequest}
        busy={deleting}
        onCancel={() => setDeleteRequest(null)}
        onConfirm={handleDelete}
      />

      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}

      {/* minmax(0, 1fr): the left column never grows to a stem's min-content
          width, so a long code question cannot push the library off-screen */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0">
          <div className="card flex items-center gap-6 px-[18px] py-3.5">
            <div className="min-w-0 flex-1">
              <MixBar rows={settledRows} pending={loading || resolving} />
            </div>
            <label className="flex shrink-0 items-center gap-2 text-[12.5px] text-g700">
              <span>Shuffle</span>
              <Switch
                size="sm"
                checked={shuffle}
                disabled={loading}
                aria-label="Shuffle question order"
                onCheckedChange={setShuffle}
              />
            </label>
          </div>

          <div className="card mt-3.5 overflow-hidden">
            <p aria-live="polite" aria-atomic="true" className="sr-only">
              {announcement}
            </p>
            {loading ? (
              <ul aria-label="Loading questions">
                {Array.from({ length: LOADING_ROW_COUNT }, (_, i) => (
                  <BuilderRowSkeleton key={i} index={i} />
                ))}
              </ul>
            ) : refs.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <p className="text-sm font-medium">No questions yet</p>
                <p className="mt-1 text-[12.5px] text-g500">
                  Pick questions from the library, or write a new one in the{" "}
                  <Link href="/admin/questions" className="text-accent-text hover:underline">
                    question library
                  </Link>
                  .
                </p>
                <button
                  type="button"
                  onClick={focusLibrarySearch}
                  className="mt-4 inline-flex h-10 items-center rounded-md bg-accent px-3.5 text-[13px] font-semibold text-white hover:brightness-[0.94] lg:h-8"
                >
                  Add from the library
                </button>
              </div>
            ) : (
              <ul ref={listRef}>
                {refs.map((refId, index) => (
                  <BuilderRow
                    key={refId}
                    index={index}
                    question={resolved[refId] ?? null}
                    pending={!(refId in resolved)}
                    refId={refId}
                    count={refs.length}
                    onMove={(delta) => moveRef(index, delta)}
                    onRemove={() => removeRef(index)}
                    isDragging={dragIndex === index}
                    onDragStart={() => onDragStart(index)}
                    onDragOver={(event) => onDragOver(index, event)}
                    onDragEnd={onDragEnd}
                    onDrop={onDragEnd}
                  />
                ))}
              </ul>
            )}
            {refs.length > 0 ? (
              <p className="border-t border-divider py-3 text-center font-mono text-[11px] text-g500">
                <span className="lg:hidden">reorder with the arrows</span>
                <span className="hidden lg:inline">reorder with the arrows or by dragging</span>
                {" "}- order is what candidates see unless shuffled
              </p>
            ) : null}
          </div>
        </div>

        {/* appears once the set is known: inserted below a list of the final
            length, so it never moves on phones where it sits under the list */}
        {loading ? null : (
          <div className="card px-[18px] py-4">
            <div className="font-heading text-[15px] font-semibold">Add from library</div>
            <div role="group" aria-label="Question source" className="mt-3 flex flex-wrap gap-1.5">
              {LIBRARY_SOURCES.map((option) => {
                const active = librarySource === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setLibrarySource(option.id)}
                    className={`inline-flex h-10 items-center rounded-full px-3 text-[12.5px] font-medium whitespace-nowrap lg:h-7 lg:px-[11px] ${
                      active
                        ? "bg-inverse text-inverse-foreground"
                        : "border border-edge bg-surface text-g700 hover:border-g400"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
            <div className="relative mt-3">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-[11px] h-[14px] w-[14px] -translate-y-1/2 text-g500"
              />
              <input
                ref={librarySearchRef}
                type="search"
                aria-label="Search library"
                placeholder="Search questions…"
                value={libraryDraft}
                onChange={(event) => setLibraryDraft(event.target.value)}
                className="h-10 w-full rounded-md border border-edge bg-transparent pr-3 pl-8 text-[13px] outline-none focus:border-g400 lg:h-8"
              />
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div className="relative">
                <select
                  aria-label="Filter by tag"
                  value={effectiveTag}
                  onChange={(event) => setLibraryTag(event.target.value)}
                  className={filterSelectCls}
                >
                  <option value="">Tag: all</option>
                  {libraryTags.map((tag) => (
                    <option key={tag} value={tag}>
                      Tag: {tag}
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
                  value={libraryDifficulty}
                  onChange={(event) =>
                    setLibraryDifficulty(
                      event.target.value === "" ? "" : Number(event.target.value),
                    )
                  }
                  className={filterSelectCls}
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
            </div>
            <div className="mt-3 flex flex-col">
              {libraryError !== null && !libraryReady ? (
                <div role="alert" className="py-6 text-center text-sm text-g500">
                  <p>{libraryError}</p>
                  <button
                    type="button"
                    onClick={retryLibrary}
                    className="mt-2 inline-flex h-10 items-center rounded-md border border-edge bg-surface px-3 text-[12px] font-semibold text-accent-text hover:border-accent lg:h-[30px]"
                  >
                    Retry
                  </button>
                </div>
              ) : !libraryReady ? (
                <div aria-busy="true" aria-label="Loading library">
                  {Array.from({ length: LIBRARY_SKELETON_ROWS }, (_, i) => (
                    <LibraryRowSkeleton key={i} />
                  ))}
                </div>
              ) : libraryRows.length === 0 ? (
                <div className="py-6 text-center text-sm text-g500">
                  <p>
                    {librarySource === "company" && companyMatches.length === 0 && !libraryFiltersActive
                      ? "You have no questions of your own yet."
                      : "No questions match."}
                  </p>
                  {libraryFiltersActive ? (
                    <button
                      type="button"
                      onClick={clearLibraryFilters}
                      className="mt-2 inline-flex h-10 items-center rounded-md border border-edge bg-surface px-3 text-[12px] font-semibold text-accent-text hover:border-accent lg:h-[30px]"
                    >
                      Clear filters
                    </button>
                  ) : null}
                </div>
              ) : (
                <div aria-busy={bankLoading || undefined}>
                  {libraryRows.map((row) => (
                    <LibraryRow
                      key={row.id}
                      question={row}
                      added={attachedSet.has(row.id)}
                      onAdd={() => addRef(row.id)}
                    />
                  ))}
                </div>
              )}
              {libraryReady && libraryError !== null ? (
                <p role="alert" className="mt-2 text-center text-[12px] text-red-600 dark:text-red-400">
                  {libraryError}{" "}
                  <button
                    type="button"
                    onClick={retryLibrary}
                    className="font-semibold text-accent-text underline-offset-2 hover:underline"
                  >
                    Retry
                  </button>
                </p>
              ) : null}
              {/* one fixed-height footer line, there from the first paint:
                  the count and Load more never push the link below them */}
              <div className="mt-3 flex h-10 items-center justify-between gap-3 font-mono text-[11px] text-g500 lg:h-[30px]">
                {libraryReady ? (
                  <span aria-live="polite">
                    {libraryTotal === 0
                      ? "0 questions"
                      : libraryRows.length < libraryTotal
                        ? `${libraryRows.length} of ${libraryTotal}`
                        : `${libraryTotal} ${libraryTotal === 1 ? "question" : "questions"}`}
                  </span>
                ) : (
                  <span aria-hidden className="h-3 w-24 animate-pulse rounded-sm bg-muted-fill" />
                )}
                {libraryReady && libraryHasMore ? (
                  <button
                    type="button"
                    disabled={bankLoading}
                    onClick={() => {
                      setLoadingMore(true);
                      loadBank(bank?.page.items.length ?? 0);
                    }}
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-edge bg-surface px-3 text-[11.5px] font-semibold text-accent-text hover:border-accent disabled:opacity-60 lg:h-[26px] lg:px-2.5"
                  >
                    {bankLoading ? (
                      <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
                    ) : null}
                    Load more
                  </button>
                ) : null}
              </div>
              <Link
                href="/admin/questions"
                className="mt-2 inline-flex h-10 w-full items-center justify-center rounded-md border border-dashed border-edge text-[12px] font-medium text-g500 hover:border-accent hover:text-accent-text lg:h-[30px]"
              >
                + Write a new question
              </Link>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
