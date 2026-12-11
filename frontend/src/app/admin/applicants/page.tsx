"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";

import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BellRing,
  Check,
  ChevronDown,
  Clock,
  Download,
  Mail,
  X,
} from "lucide-react";

import {
  api,
  applications,
  companyApi,
  emailTemplates,
  type ApplicationOut,
  type ApplicationStage,
  type MessageInput,
  type EmailDelivery,
  type EmailKind,
  type EmailKindInfo,
  type EmailTemplate,
  type StageFields,
  type IntegrityFlag,
  type JobOut,
  type QuizAnswerReview,
  type QuizResult,
  type ReviewIntegrityEvent,
} from "@/lib/api";
import {
  clearNarrowing,
  countActive,
  filtersToParams,
  integrityReviewHref,
  parseFilters,
  toApiFilters,
  type ApplicantFilters,
  type SortKey,
} from "@/lib/applicant-filters";
import { describeFlag } from "@/lib/integrity-flags";
import { attemptStateLabel } from "@/lib/quiz-state";
import { STAGE_LABELS } from "@/lib/stages";
import { relativeTime } from "@/lib/time";
import {
  CHIP_TONE,
  FlagChip,
  SCORE_SEGMENT,
  ScoreChip,
  ScreeningChip,
  StagePill,
  scoreLineLabel,
} from "@/components/ApplicantChips";
import { ChipLegend } from "@/components/ChipLegend";
import { MessageDialog } from "@/components/MessageDialog";
import { useFocusReturn } from "@/lib/focus-return";
import { SendAfterRadios } from "@/components/SendAfterRadios";
import { BUILTIN_TEMPLATE, REASON_HELPER, StageEmailDialog } from "@/components/StageEmailDialog";
import { formatSendAfter, presetSendAfter, type SendAfterPreset } from "@/lib/send-after";
import { REJECTION_REASONS, type RejectionReason } from "@/lib/rejection-reasons";
import { ApplicantFilterBar } from "@/components/ApplicantFilterBar";
import { CvFileLink } from "@/components/CvFileLink";
import { DecisionDateControl } from "@/components/DecisionDateControl";
import { InterviewCard } from "@/components/InterviewCard";
import { AccessTrailCard } from "@/components/AccessTrailCard";
import { NotesCard } from "@/components/NotesCard";
import { ScorecardsCard } from "@/components/ScorecardsCard";
import { ScreeningAnswers } from "@/components/ScreeningAnswers";
import { TimelineCard } from "@/components/TimelineCard";
import { Toast, type ToastMessage } from "@/components/Toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Menu, MenuContent, MenuDotsTrigger, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { BusyLabel } from "@/components/BusyLabel";

/** Applicant review, handoff screen 11: split view - a 360px list of
 * candidates (score chips, flag dots, stage chip) beside a detail panel
 * with a score strip, per-question answers, an integrity card, and internal
 * notes. The "top N%" percentile stat needs a backend field still on a
 * feature branch, so it is intentionally omitted here. */

type StagePill = { value: ApplicationStage | "all"; label: string };

const LIST_PAGE_SIZE = 50;
/** Room for a two-digit count in a stage pill, whatever the count is. */
const PILL_COUNT_SLOT = "inline-block min-w-[2ch] text-left tabular-nums";
/** Server cap on bulk reject, bulk stage and the export selection. */
const BULK_CAP = 100;

const STAGE_PILLS: StagePill[] = [
  { value: "all", label: "All" },
  { value: "new", label: "New" },
  { value: "screening", label: "Screening" },
  { value: "interview", label: "Interview" },
  { value: "offer", label: "Offer" },
  { value: "hired", label: "Hired" },
  { value: "rejected", label: "Rejected" },
  { value: "withdrawn", label: "Withdrawn" },
];

const STAGE_ORDER: ApplicationStage[] = ["new", "screening", "interview", "offer", "hired"];

const SORT_OPTIONS: Array<{ value: SortKey; label: string }> = [
  { value: "applied_desc", label: "Newest first" },
  { value: "applied_asc", label: "Oldest first" },
  { value: "score_desc", label: "Score: high to low" },
  { value: "score_asc", label: "Score: low to high" },
  { value: "name_asc", label: "Name A to Z" },
  { value: "stage_age_desc", label: "Longest in stage" },
  { value: "stage_age_asc", label: "Shortest in stage" },
];

/** "in screening for 4d": how long the row has sat in its current stage. */
function stageAge(app: ApplicationOut, now: Date): string {
  const age = relativeTime(app.stage_changed_at, now);
  if (age === "just now") return `moved to ${STAGE_LABELS[app.stage]} just now`;
  return `in ${STAGE_LABELS[app.stage]} for ${age.replace(" ago", "")}`;
}


/** True while a key press belongs to a field: shortcuts stay out of the way
 * of typing. Checkboxes and radios are not typing. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.closest('[contenteditable="true"]')) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    return !["checkbox", "radio", "button", "submit", "reset"].includes(target.type);
  }
  return false;
}

/** A dialog, confirm or menu owns the keyboard while it is open. */
const OVERLAY = '[role="dialog"], [role="alertdialog"], [role="menu"]';

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded-[4px] border border-edge bg-muted-fill px-1 font-mono text-[11px] text-g700">
      {children}
    </kbd>
  );
}

function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${minutes}:${String(secs).padStart(2, "0")}`;
}

function ScoreStrip({
  result,
  answers,
  scoreLine,
}: {
  result: QuizResult;
  answers: QuizAnswerReview[] | null;
  /** The job's own line (jobs.score_line) or null: a labelled marker under
   * the score, same neutral tone on either side. Display only. */
  scoreLine: number | null;
}) {
  const total = result.question_ids.length || answers?.length || 12;
  const percent = result.score === null ? null : Math.round(result.score * 100);

  // Segment source: prefer real answers if loaded; otherwise fall back to
  // the aggregate correct/wrong split, then a placeholder shape.
  let segments: Array<"correct" | "wrong" | "timeout"> = [];
  if (answers) {
    segments = answers.map((review) => {
      if (review.is_correct) return "correct";
      if (review.answer_key === null) return "timeout";
      return "wrong";
    });
  } else if (result.score !== null) {
    const correct = Math.round(result.score * total);
    segments = [
      ...Array<"correct">(correct).fill("correct"),
      ...Array<"wrong">(total - correct).fill("wrong"),
    ];
  }

  const counts = segments.reduce(
    (acc, kind) => ({ ...acc, [kind]: acc[kind] + 1 }),
    { correct: 0, wrong: 0, timeout: 0 },
  );

  const totalMs = answers?.reduce((sum, review) => sum + (review.response_ms ?? 0), 0) ?? 0;
  const totalDuration = totalMs > 0 ? formatDuration(totalMs / 1000) : null;
  const avgDuration =
    answers && answers.length > 0 && totalMs > 0
      ? formatDuration(totalMs / 1000 / answers.length)
      : null;

  return (
    <div className="mt-5 flex items-center gap-7 rounded-lg border border-divider px-5 py-4">
      <div>
        <div
          role="img"
          aria-label={percent === null ? "Quiz not scored" : `Quiz score ${percent}%`}
          className={`font-heading text-4xl leading-none font-semibold ${percent === null ? "text-g500" : "text-foreground"}`}
        >
          {percent ?? "-"}
          {percent === null ? null : <span className="text-lg text-g500">%</span>}
        </div>
        <div className="mt-1.5 font-mono text-[11px] text-g500">
          {counts.correct + counts.wrong + counts.timeout > 0
            ? `${counts.correct} of ${total} correct`
            : "no answers recorded"}
        </div>
        {percent !== null && scoreLine !== null ? (
          <div
            data-testid="score-line-marker"
            className="mt-1.5 flex items-center font-mono text-[11px] text-g600"
          >
            <span aria-hidden className="mr-1.5 inline-block h-3 w-0.5 rounded-sm bg-g500" />
            {scoreLineLabel(percent, scoreLine)}
          </div>
        ) : null}
      </div>
      <div aria-hidden className="h-14 w-px self-stretch bg-divider" />
      <div className="flex-1">
        <div
          role="img"
          aria-label={`Per-question outcomes: ${counts.correct} correct, ${counts.wrong} wrong, ${counts.timeout} timed out`}
          className="flex gap-[3px]"
        >
          {segments.length === 0
            ? Array.from({ length: total }, (_, i) => (
                <span key={i} className="h-[22px] flex-1 rounded-sm bg-muted-fill" />
              ))
            : segments.map((kind, i) => (
                <span
                  key={i}
                  data-outcome={kind}
                  className={`h-[22px] flex-1 rounded-sm ${SCORE_SEGMENT[kind]}`}
                />
              ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-4 font-mono text-[11px] text-g500">
          <span>
            <span aria-hidden className={`mr-1.5 inline-block h-2 w-2 rounded-sm ${SCORE_SEGMENT.correct}`} />
            {counts.correct} correct
          </span>
          <span>
            <span aria-hidden className={`mr-1.5 inline-block h-2 w-2 rounded-sm ${SCORE_SEGMENT.wrong}`} />
            {counts.wrong} wrong
          </span>
          <span>
            <span aria-hidden className={`mr-1.5 inline-block h-2 w-2 rounded-sm ${SCORE_SEGMENT.timeout}`} />
            {counts.timeout} timed out
          </span>
          {totalDuration ? (
            <span className="ml-auto">
              total {totalDuration}
              {avgDuration ? ` · avg ${avgDuration}/q` : ""}
            </span>
          ) : answers === null ? (
            // the timing arrives with the answers: hold its place so the
            // legend wraps once, not again when they load
            <span aria-hidden className="invisible ml-auto">
              total 0:00 · avg 0:00/q
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function templatesOf(kinds: EmailKindInfo[] | null, kind: EmailKindInfo["kind"]): EmailTemplate[] {
  return kinds?.find((entry) => entry.kind === kind)?.templates ?? [];
}

/** The kind's default template id, the Ganek default when custom templates
 * exist without a default, "" when there are none (nothing is sent). */
function defaultChoice(kinds: EmailKindInfo[], kind: EmailKindInfo["kind"]): string {
  const own = templatesOf(kinds, kind);
  if (own.length === 0) return "";
  return own.find((t) => t.is_default)?.id ?? BUILTIN_TEMPLATE;
}

function templateName(templates: EmailTemplate[], value: string): string {
  return templates.find((t) => t.id === value)?.name ?? "Ganek default";
}

function TemplateSelect({
  label,
  value,
  templates,
  onChange,
}: {
  label: string;
  value: string;
  templates: EmailTemplate[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex items-center gap-1.5 text-[12.5px] text-g600">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-7 rounded-sm border border-edge bg-surface px-1.5 text-[12.5px] text-foreground"
      >
        <option value={BUILTIN_TEMPLATE}>Ganek default</option>
        {templates.map((template) => (
          <option key={template.id} value={template.id}>
            {template.name}
          </option>
        ))}
      </select>
    </label>
  );
}

type BulkPreviewState =
  | { kind: "loading" }
  | { kind: "ready"; subject: string; text: string }
  | { kind: "error" };

/** The rejection email as the first selected candidate would receive it
 * (card "Candidate emails", PR 3): every candidate gets their own values.
 * In the sticky bar it is one line (label + subject) with a Show toggle, so
 * two previews never grow the bar over the list rows (#368); the reject
 * confirmation renders it expanded, so the full mail is seen before sending. */
function BulkPreview({
  kind,
  label,
  applicationId,
  candidateName,
  templateId,
  defaultOpen = false,
}: {
  kind: EmailKind;
  label: string;
  applicationId: string;
  candidateName: string;
  templateId: string | undefined;
  defaultOpen?: boolean;
}) {
  const [fetched, setFetched] = useState<{ key: string; state: BulkPreviewState } | null>(null);
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  const key = `${kind}:${applicationId}:${templateId ?? ""}`;

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      applications
        .emailPreview(applicationId, kind, templateId)
        .then((preview) => {
          if (!cancelled) {
            setFetched({
              key,
              state: { kind: "ready", subject: preview.subject, text: preview.text },
            });
          }
        })
        .catch(() => {
          if (!cancelled) setFetched({ key, state: { kind: "error" } });
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [applicationId, kind, templateId, key]);

  const state: BulkPreviewState =
    fetched !== null && fetched.key === key ? fetched.state : { kind: "loading" };
  return (
    <div className="w-full min-w-0 space-y-1">
      <div className="flex min-w-0 items-center gap-2 text-[12px] text-g600">
        <span className="shrink-0 font-medium text-g700">{label}:</span>
        <span className="min-w-0 flex-1 truncate">
          {state.kind === "loading" ? (
            <span aria-busy="true" aria-label="Loading preview" className="text-g500">
              Loading preview…
            </span>
          ) : state.kind === "error" ? (
            "Preview unavailable. The emails are still sent when you confirm."
          ) : (
            <span className="font-medium text-foreground" title={state.subject}>
              {state.subject}
            </span>
          )}
        </span>
        {state.kind === "ready" ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            aria-label={`${open ? "Hide" : "Show"} ${label.toLowerCase()}`}
            onClick={() => setOpen((value) => !value)}
            className="shrink-0 text-[12px] font-medium text-accent-text hover:underline"
          >
            {open ? "Hide" : "Show"}
          </button>
        ) : null}
      </div>
      {state.kind === "ready" && open ? (
        <div id={bodyId} className="space-y-1">
          <p className="text-[11.5px] text-g500">
            Shown for {candidateName}; each candidate gets their own values.
          </p>
          <pre
            data-testid="bulk-email-text"
            className="max-h-40 overflow-auto rounded-md border border-edge bg-muted-fill p-2 font-mono text-[11.5px] leading-[17px] whitespace-pre-wrap text-g700"
          >
            {state.text}
          </pre>
        </div>
      ) : null}
    </div>
  );
}

/** One checked applicant as the bulk bar sees it: the stage is the list's
 * latest when the row is loaded, else the one it had when it was checked. */
type BulkRow = { id: string; name: string; stage: ApplicationStage; visible: boolean };

/** "A, B and 3 more": toasts stay one line however large the selection. */
function nameList(names: string[], max = 3): string {
  if (names.length <= max) return names.join(", ");
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}

function BulkActionBar({
  rows,
  onClear,
  onChanged,
  onToast,
}: {
  rows: BulkRow[];
  onClear: () => void;
  onChanged: () => void;
  /** Shows the page's toast (null clears it); the page stamps the id. */
  onToast: (toast: Omit<ToastMessage, "id"> | null) => void;
}) {
  const [notify, setNotify] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // "Move to..." only picks; the "Move N to <Stage>" button commits
  const [target, setTarget] = useState<ApplicationStage | "">("");
  // when the rejection mails go out; reset to tomorrow morning on every open
  const [bulkPreset, setBulkPreset] = useState<SendAfterPreset>("tomorrow");
  // the internal rejection reason for every row (PR 2); never emailed
  const [bulkReason, setBulkReason] = useState<RejectionReason | "">("");
  const [bulkNote, setBulkNote] = useState("");
  // the workspace's email templates (PR 3), listed once the checkbox is on;
  // "" = no custom template for that kind, so nothing is sent
  const [kinds, setKinds] = useState<EmailKindInfo[] | null>(null);
  const [rejectTemplate, setRejectTemplate] = useState("");
  const [interviewTemplate, setInterviewTemplate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // keyboard focus follows the confirm step: into its first control when it
  // opens, back to "Reject..." when it is dismissed
  const firstConfirmControl = useRef<HTMLSelectElement>(null);
  const rejectButton = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);
  useEffect(() => {
    if (confirming) firstConfirmControl.current?.focus();
    else if (wasConfirming.current) rejectButton.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);
  // Cancel discards: a note about this set must not arm the next
  function keepThem() {
    setConfirming(false);
    setBulkReason("");
    setBulkNote("");
  }

  // an emptied selection disarms the bar: the email opt-in, a picked target
  // and an open confirm step never carry over to the next set of rows
  if (rows.length === 0 && (notify || confirming || target !== "")) {
    setNotify(false);
    setConfirming(false);
    setTarget("");
  }

  useEffect(() => {
    if (!notify || kinds !== null) return;
    let cancelled = false;
    emailTemplates
      .list()
      .then((data) => {
        if (cancelled) return;
        setKinds(data.kinds);
        setRejectTemplate(defaultChoice(data.kinds, "rejection"));
        setInterviewTemplate(defaultChoice(data.kinds, "stage_advance"));
      })
      .catch(() => {
        if (!cancelled) setKinds([]);
      });
    return () => {
      cancelled = true;
    };
  }, [notify, kinds]);

  if (rows.length === 0) return null;
  const rejectionTemplates = templatesOf(kinds, "rejection");
  const advanceTemplates = templatesOf(kinds, "stage_advance");

  const ids = rows.map((row) => row.id);
  const names = rows.map((row) => row.name);
  const tooMany = rows.length > BULK_CAP;
  const hidden = rows.filter((row) => !row.visible).length;
  // the server skips rows already rejected or withdrawn; so does the count
  const rejectable = rows.filter((row) => row.stage !== "rejected" && row.stage !== "withdrawn");
  // a move skips rows already in the target and withdrawn ones
  const movable =
    target === "" ? [] : rows.filter((row) => row.stage !== target && row.stage !== "withdrawn");
  const willEmail = notify && target === "interview";

  /** Moves the rows back to the stage each one came from, one call per
   * stage. Leaving rejected cancels a still-scheduled rejection mail. */
  function undoAction(moved: BulkRow[], cancelsMail: boolean): ToastMessage["action"] {
    return {
      label: "Undo",
      run: async () => {
        onToast(null);
        const byStage = new Map<ApplicationStage, string[]>();
        for (const row of moved) {
          byStage.set(row.stage, [...(byStage.get(row.stage) ?? []), row.id]);
        }
        try {
          let restored = 0;
          for (const [stage, stageIds] of byStage) {
            restored += (await applications.bulkStage(stageIds, stage, false)).updated;
          }
          onToast({
            text: `Moved ${restored} back.${cancelsMail ? " Scheduled emails cancelled." : ""}`,
          });
        } catch (err) {
          onToast({
            tone: "error",
            text: `Undo failed: ${err instanceof Error ? err.message : "try again"}`,
          });
        } finally {
          onChanged();
        }
      },
    };
  }

  /** "Skipped Kenji Sato (already in Interview)": every skipped row the bar
   * knew about, by name and reason, plus a count for any the server skipped
   * on its own (moved by someone else since the list loaded). */
  function skippedNote(known: Array<{ row: BulkRow; reason: string }>, serverSkipped: number) {
    const byReason = new Map<string, string[]>();
    for (const { row, reason } of known) {
      byReason.set(reason, [...(byReason.get(reason) ?? []), row.name]);
    }
    const parts = Array.from(byReason, ([reason, who]) => `${nameList(who)} (${reason})`);
    const extra = serverSkipped - known.length;
    if (extra > 0) parts.push(`${extra} more that changed since the list loaded`);
    return parts.length > 0 ? ` Skipped ${parts.join("; ")}.` : "";
  }

  async function confirmReject() {
    setBusy(true);
    setError(null);
    try {
      const fields: StageFields = {
        rejectionReason: bulkReason || null,
        rejectionNote: bulkNote.trim() || null,
      };
      if (notify && rejectTemplate) fields.templateId = rejectTemplate;
      if (notify) fields.sendAfter = presetSendAfter(bulkPreset);
      const { rejected, skipped } = await applications.bulkReject(ids, notify, fields);
      setConfirming(false);
      setBulkReason("");
      setBulkNote("");
      const delayedAt = notify ? (fields.sendAfter ?? null) : null;
      const mailNote =
        rejected === 0 || !notify
          ? ""
          : delayedAt
            ? ` Emails scheduled for ${formatSendAfter(delayedAt)}.`
            : " Emails sent.";
      const known = rows
        .filter((row) => !rejectable.includes(row))
        .map((row) => ({
          row,
          reason: row.stage === "withdrawn" ? "withdrawn" : "already rejected",
        }));
      onToast({
        text: `Rejected ${rejected}.${mailNote}${skippedNote(known, skipped)}`,
        // Undo only when the server rejected exactly the rows the bar expected
        action:
          rejected > 0 && rejected === rejectable.length
            ? undoAction(rejectable, delayedAt !== null)
            : undefined,
      });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bulk reject failed");
    } finally {
      setBusy(false);
    }
  }

  async function move(stage: ApplicationStage) {
    setBusy(true);
    setError(null);
    try {
      const { updated, skipped } =
        stage === "interview" && notify && interviewTemplate
          ? await applications.bulkStage(ids, stage, notify, { templateId: interviewTemplate })
          : await applications.bulkStage(ids, stage, notify);
      setTarget("");
      const known = rows
        .filter((row) => !movable.includes(row))
        .map((row) => ({
          row,
          reason: row.stage === "withdrawn" ? "withdrawn" : `already in ${STAGE_LABELS[stage]}`,
        }));
      // an interview mail that went out cannot be unsent; the toast says so
      const mailNote = updated > 0 && notify && stage === "interview" ? " Emails sent." : "";
      onToast({
        text: `Moved ${updated} to ${STAGE_LABELS[stage]}.${mailNote}${skippedNote(known, skipped)}`,
        // Undo only when the server moved exactly the rows the bar expected
        action: updated > 0 && updated === movable.length ? undoAction(movable, false) : undefined,
      });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bulk move failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sticky bottom-0 z-10 space-y-2 border-t border-edge bg-surface p-2.5 shadow-[0_-6px_12px_-8px_rgba(0,0,0,0.25)]">
      {confirming ? (
          <div
            role="group"
            aria-label="Confirm rejection"
            // Escape is "Keep them", like every other confirm on the page
            onKeyDown={(event) => {
              if (event.key !== "Escape" || busy) return;
              event.preventDefault();
              keepThem();
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[12.5px] text-g600">
                Reject {rejectable.length} applicant{rejectable.length === 1 ? "" : "s"}?
              </span>
              {/* everyone by name with their stage, also rows another view
                  hides; scrolls so the sticky bar never covers the list */}
              <ul
                aria-label="Applicants to reject"
                className="max-h-24 overflow-auto text-[11.5px] text-g500"
              >
                {rows.map((row) => (
                  <li key={row.id}>
                    {row.name} - {STAGE_LABELS[row.stage]}
                    {rejectable.includes(row) ? "" : " (skipped)"}
                    {row.visible ? "" : " (not in this view)"}
                  </li>
                ))}
              </ul>
              {notify ? (
                <span className="text-[11.5px] text-g500">
                  Email: {templateName(rejectionTemplates, rejectTemplate)}
                </span>
              ) : null}
            </span>
            <div className="flex w-full flex-col gap-1.5">
              <label className="text-[12px] font-medium text-g700">
                Reason (internal, optional)
                <select
                  ref={firstConfirmControl}
                  value={bulkReason}
                  onChange={(event) => setBulkReason(event.target.value as RejectionReason | "")}
                  className="mt-1 block h-7 w-full rounded-sm border border-edge bg-surface px-1.5 text-[12.5px] font-normal text-foreground"
                >
                  <option value="">No reason recorded</option>
                  {REJECTION_REASONS.filter((reason) => reason.key !== "withdrew").map((reason) => (
                    <option key={reason.key} value={reason.key}>
                      {reason.label}
                    </option>
                  ))}
                </select>
              </label>
              <input
                type="text"
                aria-label="Internal note"
                value={bulkNote}
                onChange={(event) => setBulkNote(event.target.value)}
                placeholder="Internal note (optional)"
                maxLength={1000}
                className="h-7 w-full rounded-sm border border-edge bg-surface px-1.5 text-[12.5px] text-foreground placeholder:text-g500"
              />
              <p className="text-[11px] text-g500">{REASON_HELPER}</p>
              {notify ? <SendAfterRadios value={bulkPreset} onChange={setBulkPreset} /> : null}
              {notify && kinds !== null && ids.length > 0 ? (
                <BulkPreview
                  kind="rejection"
                  label="Rejection email"
                  applicationId={ids[0]}
                  candidateName={names[0]}
                  templateId={rejectTemplate || undefined}
                  defaultOpen
                />
              ) : null}
            </div>
            <button
              aria-busy={busy || undefined}
              type="button"
              disabled={busy}
              onClick={() => void confirmReject()}
              className="inline-flex h-7 items-center rounded-sm bg-red-600 px-2.5 text-[12.5px] font-medium text-white hover:brightness-[0.94] disabled:opacity-50"
            >
              <BusyLabel busy={busy}>Yes, reject</BusyLabel>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={keepThem}
              className="inline-flex h-7 items-center rounded-sm border border-edge bg-surface px-2.5 text-[12.5px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50"
            >
              Keep them
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold">{rows.length} selected</span>
              {hidden > 0 ? (
                <span className="text-[12.5px] text-warn">({hidden} not in this view)</span>
              ) : null}
              <div className="relative">
                <select
                  aria-label="Move selected to stage"
                  value={target}
                  disabled={busy || tooMany}
                  onChange={(event) => setTarget(event.target.value as ApplicationStage | "")}
                  className="inline-flex h-7 appearance-none items-center rounded-sm border border-edge bg-surface pr-7 pl-2.5 text-[12.5px] font-medium text-g700 outline-none hover:bg-muted-fill focus:border-g400 disabled:opacity-50"
                >
                  <option value="">Move to…</option>
                  {STAGE_ORDER.map((stage) => (
                    <option key={stage} value={stage}>
                      {STAGE_LABELS[stage]}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 text-g500"
                />
              </div>
              {target !== "" ? (
                <>
                  <button
                    aria-busy={busy || undefined}
                    type="button"
                    disabled={busy || tooMany || movable.length === 0}
                    onClick={() => void move(target)}
                    className="inline-flex h-7 items-center rounded-sm bg-inverse px-2.5 text-[12.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
                  >
                    <BusyLabel busy={busy}>{`Move ${movable.length} to ${STAGE_LABELS[target]}`}</BusyLabel>
                  </button>
                  <span className="text-[12px] text-g600">
                    {movable.length === 0
                      ? `Everyone selected is already in ${STAGE_LABELS[target]} or withdrawn.`
                      : willEmail
                        ? `will email ${movable.length}`
                        : notify
                          ? "no email for this stage"
                          : null}
                  </span>
                </>
              ) : null}
              <button
                ref={rejectButton}
                type="button"
                disabled={busy || tooMany || rejectable.length === 0}
                title={
                  rejectable.length === 0
                    ? "Everyone selected is already rejected or withdrawn"
                    : undefined
                }
                onClick={() => {
                  setBulkPreset("tomorrow");
                  setConfirming(true);
                }}
                className={`inline-flex h-7 items-center rounded-sm border border-edge bg-surface px-2.5 text-[12.5px] font-medium hover:bg-muted-fill disabled:opacity-50 ${CHIP_TONE.negative.text}`}
              >
                Reject…
              </button>
              <button
                type="button"
                onClick={onClear}
                className="ml-auto text-[12.5px] text-g500 hover:underline"
              >
                Clear
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <a
                href={applications.exportUrl("csv", { ids })}
                download
                aria-disabled={tooMany || undefined}
                className="inline-flex h-7 items-center gap-1.5 rounded-sm border border-edge bg-surface px-2.5 text-[12.5px] font-medium text-g700 hover:bg-muted-fill aria-disabled:pointer-events-none aria-disabled:opacity-50"
              >
                <Download aria-hidden className="h-3.5 w-3.5" />
                Export selected (CSV)
              </a>
              <label className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-g600">
                <input
                  type="checkbox"
                  checked={notify}
                  onChange={(event) => setNotify(event.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--color-accent)]"
                />
                Also email candidates
              </label>
              {notify && rejectionTemplates.length > 0 ? (
                <TemplateSelect
                  label="Rejection template"
                  value={rejectTemplate}
                  templates={rejectionTemplates}
                  onChange={setRejectTemplate}
                />
              ) : null}
              {notify && advanceTemplates.length > 0 ? (
                <TemplateSelect
                  label="Interview template"
                  value={interviewTemplate}
                  templates={advanceTemplates}
                  onChange={setInterviewTemplate}
                />
              ) : null}
              {tooMany ? (
                <span className="text-[11.5px] text-warn">
                  Up to {BULK_CAP} at a time - narrow the selection.
                </span>
              ) : null}
            </div>
            {notify && kinds !== null && ids.length > 0 ? (
              <>
                <BulkPreview
                  kind="rejection"
                  label="Rejection email"
                  applicationId={ids[0]}
                  candidateName={names[0]}
                  templateId={rejectTemplate || undefined}
                />
                <BulkPreview
                  kind="stage_advance"
                  label="Interview email"
                  applicationId={ids[0]}
                  candidateName={names[0]}
                  templateId={interviewTemplate || undefined}
                />
              </>
            ) : null}
          </>
        )}
      {error ? (
        <span role="alert" className="text-[12.5px] text-danger">
          {error}
        </span>
      ) : null}
    </div>
  );
}

function eventLabel(event: ReviewIntegrityEvent): string {
  if (event.type === "blur") {
    const seconds =
      event.duration_ms !== null ? ` ${(event.duration_ms / 1000).toFixed(1)}s` : "";
    return `focus lost${seconds}`;
  }
  if (event.type === "paste") return "paste";
  return event.type;
}

/**
 * The quiz's markdown for the recruiter's answer review: the same renderer the
 * candidate saw (react-markdown, raw HTML dropped), paragraphs unwrapped so a
 * stem or option stays on its line, inline code in the mono face.
 */
const answerMd = {
  p: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  code: ({ children }: { children?: React.ReactNode }) => (
    <code className="rounded-[5px] bg-muted-fill px-1.5 py-0.5 font-mono text-[0.9em]">
      {children}
    </code>
  ),
};

/** Explanations may run to several paragraphs: keep them apart. */
const explanationMd = {
  ...answerMd,
  p: ({ children }: { children?: React.ReactNode }) => <p className="mt-1">{children}</p>,
};

function AnswerMd({ children }: { children: string }) {
  return <ReactMarkdown components={answerMd}>{children}</ReactMarkdown>;
}

function AnswerRow({
  index,
  review,
  requested = false,
}: {
  index: number;
  review: QuizAnswerReview;
  /** The integrity review linked to this answer: bring it into view. */
  requested?: boolean;
}) {
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (requested) row.current?.scrollIntoView?.({ block: "center" });
  }, [requested]);
  const candidate =
    review.answer_key === null ? null : review.options[review.answer_key];
  const timedOut = review.answer_key === null;
  const seconds =
    review.response_ms !== null ? formatDuration(review.response_ms / 1000) : "-";

  const Icon = review.is_correct ? Check : timedOut ? Clock : X;
  const iconTone = review.is_correct
    ? CHIP_TONE.positive.text
    : timedOut
      ? "text-g500"
      : CHIP_TONE.negative.text;

  return (
    <li
      ref={row}
      aria-current={requested ? "true" : undefined}
      className={`flex items-start gap-3 border-b border-divider py-[11px] last:border-b-0 ${
        requested ? "-mx-2 rounded-sm bg-muted-fill px-2" : ""
      }`}
    >
      <span className="w-6 shrink-0 pt-0.5 font-mono text-[11px] text-g500">Q{index + 1}</span>
      <Icon aria-hidden className={`mt-0.5 h-[15px] w-[15px] shrink-0 ${iconTone}`} />
      <div className="min-w-0 flex-1">
        <p className={`text-[13.5px] font-medium ${timedOut ? "text-g500" : ""}`}>
          <AnswerMd>{review.prompt_md}</AnswerMd>
        </p>
        {timedOut ? (
          <p className="mt-1 text-xs text-g500">time ran out - no answer</p>
        ) : review.is_correct ? (
          <p className="mt-1 text-[12.5px] text-g600">
            answered:{" "}
            <span className="font-medium">
              <AnswerMd>{candidate ?? ""}</AnswerMd>
            </span>
          </p>
        ) : (
          <p className="mt-1 text-[12.5px] text-g600">
            answered:{" "}
            <span className={CHIP_TONE.negative.text}>
              <AnswerMd>{candidate ?? ""}</AnswerMd>
            </span>
            {" · "}correct:{" "}
            <span className={`${CHIP_TONE.positive.text} font-medium`}>
              <AnswerMd>{review.options[review.correct_key] ?? ""}</AnswerMd>
            </span>
          </p>
        )}
        {review.integrity_events.length > 0 ? (
          <p className="mt-1 flex flex-wrap gap-2 font-mono text-[11px] text-amber-700 dark:text-amber-400">
            {review.integrity_events.map((event, i) => (
              <span key={i} className="inline-flex items-center gap-1">
                <AlertTriangle aria-hidden className="h-3 w-3" />
                {eventLabel(event)}
              </span>
            ))}
          </p>
        ) : null}
        {review.explanation_md ? (
          <details className="mt-1 text-xs text-g500">
            <summary className="cursor-pointer font-medium hover:text-g700">Explanation</summary>
            <ReactMarkdown components={explanationMd}>{review.explanation_md}</ReactMarkdown>
          </details>
        ) : null}
      </div>
      <span className="shrink-0 font-mono text-[11px] text-g500">{seconds}</span>
    </li>
  );
}

function IntegrityCard({ result, applicationId }: { result: QuizResult; applicationId: string }) {
  const searchParams = useSearchParams();
  const flags = result.integrity.flags ?? [];

  return (
    <section
      id="panel-integrity"
      aria-label="Integrity"
      className="mt-5 scroll-mt-4 border-t border-divider pt-5"
    >
      <div className="flex items-center justify-between">
        <h3 className="font-mono text-[11px] tracking-[0.08em] text-g500 uppercase">
          Integrity
        </h3>
        <span className="flex items-center gap-2">
          <FlagChip count={flags.length} showZero />
          <Link
            href={integrityReviewHref(applicationId, searchParams)}
            className="text-[11.5px] font-medium text-accent-text hover:underline"
          >
            Review
            <ArrowRight aria-hidden className="ml-0.5 inline h-3 w-3 align-[-1px]" />
          </Link>
        </span>
      </div>
      {result.integrity.reissue_requested ? (
        <p className="mt-2.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[12px] font-medium text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
          Candidate&apos;s link expired - they requested a new one
          {result.integrity.reissue_requested.count > 1
            ? ` (×${result.integrity.reissue_requested.count})`
            : ""}
          . Re-issue from the review page.
        </p>
      ) : null}
      {result.integrity.reissue ? (
        <p className="mt-2.5 text-[12px] text-g500">
          Fresh quiz - re-issued after{" "}
          {result.integrity.reissue.reason === "expired"
            ? "the previous link expired"
            : result.integrity.reissue.reason === "accommodation"
              ? "extra time was granted"
              : "an integrity review"}
          {result.integrity.reissue.mode === "auto" ? " (automatic)" : ""}.
        </p>
      ) : null}
      {result.integrity.accommodation ? (
        <p className="mt-2.5 text-[12px] text-g500">
          Extra time granted: {result.integrity.accommodation.time_multiplier}x the usual limit
          per question.
        </p>
      ) : null}
      {flags.length === 0 ? (
        <p className="mt-2.5 text-[12.5px] leading-[19px] text-g600">
          No integrity events detected during the quiz.
        </p>
      ) : (
        <ul className="mt-2.5 space-y-2 text-[12.5px] leading-[19px] text-g600">
          {flags.map((flag: IntegrityFlag) => {
            const copy = describeFlag(flag, {
              integrity: result.integrity,
              scorePercent: result.score === null ? null : Math.round(result.score * 100),
            });
            return (
              <li key={flag.code}>
                <p className="font-medium">{copy ? copy.title : flag.summary}</p>
                <p className="text-g500">{copy ? copy.recorded : flag.detail}</p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The panel header's one-line digest: each figure jumps to its section.
 * Scrolls in place instead of following the hash, so the URL (which is the
 * list state) stays untouched. */
function PanelSummary({ app }: { app: ApplicationOut }) {
  const attempt = app.quiz_attempt?.status === "completed" ? app.quiz_attempt : null;
  const items: Array<{ target: string; label: string }> = [];
  if (attempt) {
    if (attempt.score !== null) {
      items.push({ target: "panel-score", label: `Quiz ${Math.round(attempt.score * 100)}%` });
    }
    const flags = (attempt.integrity.flags ?? []).length;
    items.push({ target: "panel-integrity", label: `${flags} flag${flags === 1 ? "" : "s"}` });
  }
  if (app.screening_answers.length > 0) {
    const mismatches = app.screening_answers.filter((answer) => answer.match === false).length;
    items.push({
      target: "panel-screening",
      label: `${mismatches} screening mismatch${mismatches === 1 ? "" : "es"}`,
    });
  }
  if (items.length === 0) return null;
  return (
    <nav
      aria-label="Applicant summary"
      className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] font-medium text-g700"
    >
      {items.map((item, index) => (
        <span key={item.target} className="inline-flex items-center gap-2">
          {index > 0 ? (
            <span aria-hidden className="text-g500">
              ·
            </span>
          ) : null}
          <a
            href={`#${item.target}`}
            onClick={(event) => {
              const section = document.getElementById(item.target);
              if (!section) return;
              event.preventDefault();
              section.scrollIntoView?.({ block: "start" });
            }}
            className="underline decoration-edge underline-offset-2 hover:decoration-current"
          >
            {item.label}
          </a>
        </span>
      ))}
    </nav>
  );
}

function DetailPanel({
  app,
  jobTitle,
  scoreLine,
  answers,
  onStage,
  onDownloadCv,
  onRemind,
  onExport,
  onErase,
  onUpdateEmail,
  onSetDecisionDate,
  onSendMessage,
  actionError,
  decisionWindowDays,
  now,
  trailTick,
  onTimelineChanged,
  focusHeading,
  narrowOpen,
  onBackToList,
}: {
  app: ApplicationOut;
  jobTitle: string;
  /** The job's own score line, or null when the job has none. */
  scoreLine: number | null;
  answers: QuizAnswerReview[] | null;
  onStage: (stage: ApplicationStage, notify: boolean, fields?: StageFields) => void;
  onDownloadCv: () => void;
  onRemind: (fields: StageFields) => Promise<boolean>;
  onExport: () => void;
  onErase: () => Promise<boolean>;
  onUpdateEmail: (email: string) => Promise<string | null>;
  /** The candidate's promised decision date (null = settings window): an error, or null. */
  onSetDecisionDate: (date: string | null) => Promise<string | null>;
  /** A one-off message (PR 4): resolves to an error to show, or null. */
  onSendMessage: (fields: MessageInput) => Promise<string | null>;
  /** Why the last action on this applicant failed; shown beside the actions. */
  actionError: string | null;
  /** The company's decision window in days; null while it is not known. */
  decisionWindowDays: number | null;
  now: Date;
  trailTick: number;
  /** The timeline cancelled a scheduled mail: refresh the delivery trail. */
  onTimelineChanged: () => void;
  /** The reviewer picked this row: move focus to the panel heading. */
  focusHeading: boolean;
  /** Below lg the panel replaces the list while this is on. */
  narrowOpen: boolean;
  onBackToList: () => void;
}) {
  const searchParams = useSearchParams();
  // the integrity review links to one answer (?selected=<id>&answer=<n>);
  // read once, so it marks that applicant's answer and no one else's
  const [requestedAnswer] = useState(() => ({
    applicationId: searchParams.get("selected"),
    position: Number(searchParams.get("answer")) || null,
  }));
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusHeading) heading.current?.focus();
  }, [focusHeading]);
  // The candidate-facing moves (interview, reject) always go through the
  // dialog: it holds the "Email the candidate" switch, the preview of the
  // exact mail and, for a rejection, the internal reason. Other stages have
  // no mail and move at once.
  // "reminder" (no move) opens the same dialog for the assessment reminder
  const [dialog, setDialog] = useState<{
    stage: "interview" | "rejected" | "reminder";
    mailOnly?: boolean;
  } | null>(null);
  // The delivery trail, loaded only for a rejected application so the
  // "Send rejection email" button knows whether a rejection mail already
  // exists. null = not loaded (or failed): no button, never a flicker.
  // Refetches whenever trailTick bumps (any panel action that writes a
  // timeline row, and the timeline Cancel), so that is the reload hook.
  // Also loaded while the assessment is pending: an invite that never went
  // out is said in the quiz block, not only at the bottom of the timeline.
  const [deliveries, setDeliveries] = useState<EmailDelivery[] | null>(null);
  const isRejected = app.stage === "rejected";
  const quizPending = app.quiz_attempt?.status === "pending";
  const needsDeliveries = isRejected || quizPending;
  useEffect(() => {
    if (!needsDeliveries) return;
    let cancelled = false;
    applications
      .emails(app.id)
      .then((rows) => {
        if (!cancelled) setDeliveries(rows);
      })
      .catch(() => {
        if (!cancelled) setDeliveries(null);
      });
    return () => {
      cancelled = true;
    };
  }, [app.id, needsDeliveries, trailTick]);
  // The newest assessment mail (invite or reminder) decides: a reminder that
  // went out after a failed invite means the candidate has the link.
  const inviteFailure = useMemo(() => {
    if (!quizPending || deliveries === null) return null;
    const newest = deliveries
      .filter((row) => row.kind === "quiz_invite" || row.kind === "quiz_reminder")
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    if (!newest) return null;
    if (newest.status === "bounced" || newest.status === "complained") return "address";
    if (newest.status !== "failed") return null;
    return newest.last_error === "Email not configured" ? "unconfigured" : "failed";
  }, [quizPending, deliveries]);
  const canRemind = quizPending && app.stage !== "rejected" && app.stage !== "withdrawn";
  // a failed action is said beside the actions and brought into view
  const actionAlert = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (actionError !== null) actionAlert.current?.scrollIntoView?.({ block: "nearest" });
  }, [actionError]);
  const canMailAgain =
    isRejected &&
    deliveries !== null &&
    !deliveries.some(
      (row) =>
        row.kind === "rejection" && ["scheduled", "queued", "sent"].includes(row.status),
    );
  // Every dialog and the erase confirm hand focus back to what opened them;
  // an opener that is gone by then (Reject after a rejection) falls back to
  // the panel heading. Menu items unmount with their menu, so their opener
  // is the menu's trigger.
  const focusReturn = useFocusReturn(heading);
  const stageTrigger = useRef<HTMLButtonElement>(null);
  const moreTrigger = useRef<HTMLButtonElement>(null);
  // A confirmed move can take its opener away a moment after the dialog
  // closed (Reject is gone once the applicant is rejected): the browser then
  // drops focus to <body>. Pick it up at the heading, same applicant only.
  const lastStage = useRef({ id: app.id, stage: app.stage });
  useEffect(() => {
    const last = lastStage.current;
    lastStage.current = { id: app.id, stage: app.stage };
    if (last.id !== app.id || last.stage === app.stage) return;
    if (document.activeElement === null || document.activeElement === document.body) {
      heading.current?.focus();
    }
  }, [app.id, app.stage]);
  function returnFocus(event: Event) {
    event.preventDefault();
    focusReturn.restore();
  }
  function requestStage(stage: ApplicationStage, opener: HTMLElement | null) {
    if (stage === "rejected" || stage === "interview") {
      focusReturn.remember(opener);
      setDialog({ stage });
      return;
    }
    onStage(stage, false);
  }
  const [reminded, setReminded] = useState(false);
  const [confirmingErase, setConfirmingErase] = useState(false);
  const [eraseBusy, setEraseBusy] = useState(false);
  // How many applications the erase removes: the candidate's rows with this
  // company, counted when the confirm opens. null = not known (loading or
  // the lookup failed): the confirm then says "all their applications".
  const [eraseCount, setEraseCount] = useState<number | null>(null);
  const eraseKeep = useRef<HTMLButtonElement>(null);
  const eraseOpening = useRef(false);
  const eraseTextId = useId();
  const candidateId = app.candidate.id;
  const candidateEmail = app.candidate.email;
  useEffect(() => {
    if (!confirmingErase) return;
    let cancelled = false;
    applications
      .list({ q: candidateEmail, limit: 200 })
      .then((page) => {
        if (cancelled) return;
        const count = page.items.filter((row) => row.candidate.id === candidateId).length;
        setEraseCount(count > 0 ? count : null);
      })
      .catch(() => {
        if (!cancelled) setEraseCount(null);
      });
    return () => {
      cancelled = true;
    };
  }, [confirmingErase, candidateId, candidateEmail]);
  function keepCandidate() {
    setConfirmingErase(false);
    setEraseCount(null);
    focusReturn.restore();
  }
  const [emailOpen, setEmailOpen] = useState(false);
  // "Send a message" (PR 4): the counter re-keys the dialog per opening
  const [messageOpen, setMessageOpen] = useState(false);
  const [messageOpening, setMessageOpening] = useState(0);
  const [emailDraft, setEmailDraft] = useState(app.candidate.email);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const nextStage = useMemo(() => {
    const currentIndex = STAGE_ORDER.indexOf(app.stage);
    if (currentIndex < 0 || currentIndex >= STAGE_ORDER.length - 1) return null;
    return STAGE_ORDER[currentIndex + 1];
  }, [app.stage]);

  async function confirmErase() {
    setEraseBusy(true);
    try {
      await onErase();
    } finally {
      setEraseBusy(false);
      setConfirmingErase(false);
      setEraseCount(null);
    }
  }

  async function saveEmail(event: React.FormEvent) {
    event.preventDefault();
    if (emailBusy) return;
    setEmailBusy(true);
    setEmailError(null);
    const failure = await onUpdateEmail(emailDraft);
    setEmailBusy(false);
    if (failure !== null) setEmailError(failure);
    else setEmailOpen(false);
  }

  return (
    // sticky with its own scroll on desktop: a row picked far down the list
    // still shows the panel header instead of a blank right column
    // below lg it is one screen at a time: hidden until a row is picked,
    // then shown in place of the list
    <div
      className={`card min-w-0 p-4 sm:p-6 lg:sticky lg:top-4 lg:block lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto ${
        narrowOpen ? "" : "hidden"
      }`}
    >
      {narrowOpen ? (
        <button
          type="button"
          onClick={onBackToList}
          className="mb-3 -ml-1.5 inline-flex h-9 items-center gap-1.5 rounded-md px-1.5 text-[13px] font-medium text-g700 hover:bg-hover-fill lg:hidden"
        >
          <ArrowLeft aria-hidden className="h-4 w-4" />
          Back to list
        </button>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              ref={heading}
              tabIndex={-1}
              className="min-w-0 font-heading text-[19px] font-semibold [overflow-wrap:anywhere]"
            >
              {app.candidate.name}
            </h2>
            <StagePill stage={app.stage} />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-3.5 text-[13px] text-g600">
            <span className="font-mono text-xs break-all">{app.candidate.email}</span>
            <CvFileLink app={app} onDownload={onDownloadCv} />
            <span className="font-mono text-[11.5px] text-g500">
              {jobTitle} · applied {relativeTime(app.created_at, now)}
              {app.source ? ` · via ${app.source}` : ""}
              {app.stage_changed_at !== app.created_at ? ` · ${stageAge(app, now)}` : ""}
            </span>
          </div>
          <PanelSummary app={app} />
        </div>
        <div className="flex flex-col gap-2 sm:shrink-0 sm:items-end">
          <div className="flex flex-wrap items-center gap-2">
            {nextStage && app.stage !== "rejected" && app.stage !== "withdrawn" ? (
              <button
                type="button"
                onClick={(event) => requestStage(nextStage, event.currentTarget)}
                className="inline-flex h-8 items-center rounded-md bg-accent px-3.5 text-[13.5px] font-semibold text-white hover:brightness-[0.94]"
              >
                Move to {STAGE_LABELS[nextStage]}
              </button>
            ) : null}
            {/* past the offer a red Reject is no longer the main action: it
                stays reachable from the stage menu */}
            {app.stage !== "rejected" &&
            app.stage !== "withdrawn" &&
            app.stage !== "offer" &&
            app.stage !== "hired" ? (
              <button
                type="button"
                onClick={(event) => requestStage("rejected", event.currentTarget)}
                className={`inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13.5px] font-medium hover:bg-muted-fill ${CHIP_TONE.negative.text}`}
              >
                Reject
              </button>
            ) : null}
            {canMailAgain ? (
              <button
                type="button"
                onClick={(event) => {
                  focusReturn.remember(event.currentTarget);
                  setDialog({ stage: "rejected", mailOnly: true });
                }}
                className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13.5px] font-medium text-g700 hover:bg-muted-fill"
              >
                Send rejection email
              </button>
            ) : null}
            {/* a menu, not a <select>: arrowing through a closed select fires
                change per key press on Windows/Linux, and every change moved
                the applicant. Only picking an item commits. */}
            <Menu>
              <MenuTrigger
                ref={stageTrigger}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-edge bg-surface pr-2 pl-3 text-[13px] font-medium text-g700 outline-none hover:bg-muted-fill focus-visible:border-g400 data-[state=open]:bg-muted-fill"
              >
                Stage: {STAGE_LABELS[app.stage]}
                <ChevronDown aria-hidden className="h-3.5 w-3.5 text-g500" />
              </MenuTrigger>
              <MenuContent className="w-48">
                {STAGE_ORDER.filter((stage) => stage !== app.stage).map((stage) => (
                  <MenuItem key={stage} onSelect={() => requestStage(stage, stageTrigger.current)}>
                    Move to {STAGE_LABELS[stage]}
                  </MenuItem>
                ))}
                {app.stage !== "rejected" ? (
                  <MenuItem
                    onSelect={() => requestStage("rejected", stageTrigger.current)}
                    className="text-danger"
                  >
                    Reject…
                  </MenuItem>
                ) : null}
              </MenuContent>
            </Menu>
            <Menu>
              <MenuDotsTrigger
                ref={moreTrigger}
                label="More actions"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-edge bg-surface text-g500 hover:bg-muted-fill data-[state=open]:bg-muted-fill"
              />
              <MenuContent
                className="w-52"
                // "Erase candidate..." opens the inline confirm: once the menu
                // has closed, focus goes to Keep, the least destructive choice
                // (which also makes a screen reader announce the alertdialog),
                // not back to the trigger. The menu traps focus until then.
                onCloseAutoFocus={(event) => {
                  if (!eraseOpening.current) return;
                  eraseOpening.current = false;
                  event.preventDefault();
                  eraseKeep.current?.focus();
                }}
              >
                <MenuItem onSelect={onExport}>Export data (JSON)</MenuItem>
                <MenuItem
                  onSelect={() => {
                    focusReturn.remember(moreTrigger.current);
                    setEmailDraft(app.candidate.email);
                    setEmailError(null);
                    setEmailOpen(true);
                  }}
                >
                  Edit candidate email…
                </MenuItem>
                <MenuItem
                  onSelect={() => {
                    focusReturn.remember(moreTrigger.current);
                    eraseOpening.current = true;
                    setConfirmingErase(true);
                  }}
                  className="text-danger"
                >
                  Erase candidate…
                </MenuItem>
              </MenuContent>
            </Menu>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <button
              type="button"
              onClick={(event) => {
                focusReturn.remember(event.currentTarget);
                setMessageOpening((n) => n + 1);
                setMessageOpen(true);
              }}
              className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-accent-text hover:underline"
            >
              <Mail aria-hidden className="h-3 w-3" />
              Send a message
            </button>
            {app.quiz_attempt?.status === "pending" &&
            app.stage !== "rejected" &&
            app.stage !== "withdrawn" ? (
              reminded ? (
                <span className="font-mono text-[11px] text-g500">Reminder sent</span>
              ) : (
                <button
                  type="button"
                  onClick={(event) => {
                    focusReturn.remember(event.currentTarget);
                    setDialog({ stage: "reminder" });
                  }}
                  className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-accent-text hover:underline"
                >
                  <BellRing aria-hidden className="h-3 w-3" />
                  Send reminder
                </button>
              )
            ) : null}
          </div>
        </div>
      </div>

      {actionError !== null ? (
        <p
          ref={actionAlert}
          role="alert"
          className="mt-3 scroll-mt-4 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[12.5px] font-medium text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
        >
          {actionError}
        </p>
      ) : null}

      {confirmingErase ? (
        <div
          role="alertdialog"
          aria-label="Erase candidate"
          aria-describedby={eraseTextId}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || eraseBusy) return;
            event.preventDefault();
            keepCandidate();
          }}
          className="mt-4 flex flex-wrap items-center gap-3 rounded-md border border-edge bg-muted-fill p-3"
        >
          <span id={eraseTextId} className="max-w-prose text-[12.5px] text-g700">
            {`Erase ${app.candidate.name}'s data? This permanently removes ${
              eraseCount === null
                ? "all their applications"
                : eraseCount === 1
                  ? "their 1 application"
                  : `all ${eraseCount} of their applications`
            } with your company - CV files, assessment results, notes and calendar events. It cannot be undone.`}
          </span>
          <button
            aria-busy={eraseBusy || undefined}
            type="button"
            disabled={eraseBusy}
            onClick={() => void confirmErase()}
            className="inline-flex h-7 items-center rounded-sm bg-red-600 px-2.5 text-[12.5px] font-medium text-white hover:brightness-[0.94] disabled:opacity-50"
          >
            <BusyLabel busy={eraseBusy}>Yes, erase</BusyLabel>
          </button>
          <button
            type="button"
            ref={eraseKeep}
            disabled={eraseBusy}
            onClick={keepCandidate}
            className="inline-flex h-7 items-center rounded-sm border border-edge bg-surface px-2.5 text-[12.5px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50"
          >
            Keep
          </button>
        </div>
      ) : null}

      <Dialog open={emailOpen} onOpenChange={setEmailOpen}>
        <DialogContent onCloseAutoFocus={returnFocus}>
          <DialogTitle>Edit candidate email</DialogTitle>
          <DialogDescription>
            Quiz, status and booking emails go to this address. Existing links keep working.
          </DialogDescription>
          <form onSubmit={(event) => void saveEmail(event)} className="mt-3 space-y-3">
            <div>
              <label
                htmlFor={`candidate-email-${app.id}`}
                className="mb-1 block text-[12.5px] font-medium text-g600"
              >
                Candidate email
              </label>
              <input
                id={`candidate-email-${app.id}`}
                type="email"
                required
                value={emailDraft}
                disabled={emailBusy}
                onChange={(event) => setEmailDraft(event.target.value)}
                className="h-8 w-full rounded-md border border-edge bg-surface px-2.5 text-[13px] outline-none focus:border-accent disabled:opacity-60"
              />
            </div>
            {emailError ? (
              <p role="alert" className="text-[12.5px] text-danger">
                {emailError}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={emailBusy}
                onClick={() => setEmailOpen(false)}
                className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                aria-busy={emailBusy || undefined}
                type="submit"
                disabled={emailBusy}
                className="inline-flex h-8 items-center rounded-md bg-accent px-3.5 text-[13px] font-semibold text-white hover:brightness-[0.94] disabled:opacity-50"
              >
                <BusyLabel busy={emailBusy}>Save email</BusyLabel>
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <MessageDialog
        key={`message-${messageOpening}`}
        open={messageOpen}
        applicationId={app.id}
        candidateName={app.candidate.name}
        onSend={async (fields) => {
          const result = await onSendMessage(fields);
          if (result === null) setMessageOpen(false);
          return result;
        }}
        onCancel={() => setMessageOpen(false)}
        onCloseAutoFocus={returnFocus}
      />
      <StageEmailDialog
        key={dialog ? `${dialog.stage}-${dialog.mailOnly ? "mail" : "move"}` : "closed"}
        open={dialog !== null}
        applicationId={app.id}
        candidateName={app.candidate.name}
        stage={dialog?.stage ?? "rejected"}
        mailOnly={dialog?.mailOnly ?? false}
        // a same-minute rejection reads automated: a rejection waits until
        // tomorrow morning unless the recruiter picks otherwise, like bulk.
        // A mail for someone already rejected (mail-only) is sent on demand.
        defaultPreset={dialog?.mailOnly ? "now" : "tomorrow"}
        onConfirm={(fields, email) => {
          const stage = dialog?.stage ?? "rejected";
          setDialog(null);
          if (stage === "reminder") {
            const { templateId, subject, body } = fields;
            void onRemind({ templateId, subject, body }).then((ok) => {
              if (ok) setReminded(true);
            });
            return;
          }
          onStage(stage, email, fields);
        }}
        onCancel={() => setDialog(null)}
        onCloseAutoFocus={returnFocus}
      />

      {/* Evidence first: what the candidate did in the quiz, then what they
          told us, then the team's own blocks (scorecards, notes, interview),
          and the audit trails last. Flat sections split by dividers: the
          panel is the only card. */}
      {app.quiz_attempt && app.quiz_attempt.status === "completed" ? (
        <>
          <div id="panel-score" className="scroll-mt-4">
            <ScoreStrip result={app.quiz_attempt} answers={answers} scoreLine={scoreLine} />
          </div>
          <IntegrityCard result={app.quiz_attempt} applicationId={app.id} />
          <section
            id="panel-answers"
            aria-label="Answers"
            className="mt-5 scroll-mt-4 border-t border-divider pt-5"
          >
            <h3 className="font-mono text-[11px] tracking-[0.08em] text-g500 uppercase">
              Answers
            </h3>
            {answers === null ? (
              <div aria-busy="true" className="mt-2 space-y-2">
                {Array.from({ length: 3 }, (_, i) => (
                  <div key={i} className="h-14 animate-pulse rounded-sm bg-muted-fill" />
                ))}
              </div>
            ) : (
              <ol className="mt-2">
                {answers.map((review, index) => (
                  <AnswerRow
                    key={review.question_id}
                    index={index}
                    review={review}
                    requested={
                      requestedAnswer.applicationId === app.id &&
                      requestedAnswer.position === index + 1
                    }
                  />
                ))}
              </ol>
            )}
          </section>
        </>
      ) : app.quiz_attempt ? (
        <>
          <p className="mt-5 text-sm text-g500">
            {attemptStateLabel(app.quiz_attempt.status)}.
          </p>
          {inviteFailure !== null ? (
            <div
              role="group"
              aria-label="Assessment invite not delivered"
              className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-[12.5px] text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300"
            >
              <p className="flex items-start gap-1.5 font-medium">
                <AlertTriangle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  {inviteFailure === "address"
                    ? "The assessment invite did not reach the candidate: the provider reported a bounce or a spam complaint, so that address is now skipped. Correct the email under More actions, or reach the candidate another way."
                    : inviteFailure === "unconfigured"
                      ? "The assessment invite was not sent: email is not configured on this instance, so the candidate has no link to the quiz."
                      : "The assessment invite was not delivered after retries, so the candidate has no link to the quiz."}
                </span>
              </p>
              {inviteFailure !== "address" ? (
                <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 pl-5">
                  {canRemind && !reminded ? (
                    <button
                      type="button"
                      onClick={(event) => {
                        focusReturn.remember(event.currentTarget);
                        setDialog({ stage: "reminder" });
                      }}
                      className="font-semibold underline hover:no-underline"
                    >
                      Send the link again
                    </button>
                  ) : null}
                  <Link href="/admin/privacy" className="underline hover:no-underline">
                    Check email settings
                  </Link>
                </p>
              ) : null}
            </div>
          ) : null}
          {app.quiz_attempt.integrity.extra_time_requested &&
          app.quiz_attempt.status === "pending" &&
          (app.quiz_attempt.time_multiplier ?? 1) <= 1 ? (
            <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[12px] font-medium text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
              The candidate asked for extra time before starting.{" "}
              <Link
                href={integrityReviewHref(app.id, searchParams)}
                className="underline hover:no-underline"
              >
                Grant it on the review page
              </Link>
            </p>
          ) : null}
        </>
      ) : (
        <p className="mt-5 text-sm text-g500">This job did not include a screening quiz.</p>
      )}

      <ScreeningAnswers answers={app.screening_answers} />

      {app.message || Object.keys(app.candidate.links).length > 0 ? (
        <section
          aria-label="From the application"
          className="mt-5 scroll-mt-4 border-t border-divider pt-5"
        >
          <h3 className="font-mono text-[11px] tracking-[0.08em] text-g500 uppercase">
            From the application
          </h3>
          {app.message ? <p className="mt-2 text-sm text-g600">{app.message}</p> : null}
          {Object.keys(app.candidate.links).length > 0 ? (
            <p className="mt-2 flex flex-wrap gap-4 text-sm">
              {Object.entries(app.candidate.links).map(([kind, url]) => (
                <a
                  key={kind}
                  href={url}
                  rel="noopener noreferrer"
                  target="_blank"
                  className="text-g600 underline hover:text-accent-text"
                >
                  {kind}
                </a>
              ))}
            </p>
          ) : null}
        </section>
      ) : null}

      <ScorecardsCard
        key={`scorecards-${app.id}`}
        applicationId={app.id}
        autoOpen={searchParams.get("scorecard") === "1"}
      />
      <NotesCard key={app.id} applicationId={app.id} />

      {app.stage !== "rejected" && app.stage !== "withdrawn" ? (
        <div className="mt-5">
          <InterviewCard
            key={app.id}
            applicationId={app.id}
            canSchedule={app.stage !== "hired"}
          />
        </div>
      ) : null}
      {app.stage !== "rejected" && app.stage !== "withdrawn" && app.stage !== "hired" ? (
        <DecisionDateControl
          key={`decision-${app.id}`}
          value={app.decision_expected_on ?? null}
          appliedAt={app.created_at}
          windowDays={decisionWindowDays}
          onSave={onSetDecisionDate}
        />
      ) : null}

      <TimelineCard
        key={`timeline-${app.id}`}
        applicationId={app.id}
        now={now}
        refreshKey={trailTick}
        onChanged={onTimelineChanged}
      />
      <AccessTrailCard key={`access-${app.id}`} applicationId={app.id} now={now} />
    </div>
  );
}

function ApplicantsContent() {
  // The URL is the state (card "Applicant list"): every filter, the sort
  // and the open applicant live in the query string so a view can be
  // shared, survives a refresh and works with the back button: a stage,
  // filter or sort change is a history entry, typing in the search and
  // opening an applicant only rewrite the current one. Deep links
  // (dashboard queue, emails) name the applicant to open as ?selected=<id>;
  // the list is paginated, so one outside the first page is fetched on its
  // own and pinned to the top.
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [requestedId] = useState(() => searchParams.get("selected"));
  const requestHandled = useRef(false);
  const [filters, setFilters] = useState<ApplicantFilters>(() => parseFilters(searchParams));
  const lastWritten = useRef<string | null>(null);
  const [items, setItems] = useState<ApplicationOut[] | null>(null);
  const [total, setTotal] = useState(0);
  const [stageCounts, setStageCounts] = useState<Partial<Record<ApplicationStage, number>>>({});
  const [sources, setSources] = useState<string[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [jobs, setJobs] = useState<JobOut[]>([]);
  // rows and the panel name the job and draw its score line: both wait for
  // the job list so neither is laid out twice
  const [jobsSettled, setJobsSettled] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(requestedId);
  // the row the reviewer picked by hand: only that pick moves focus to the
  // panel heading, never a first load or a reload that changes the open row
  const [pickedId, setPickedId] = useState<string | null>(null);
  // below lg the list and the panel are one screen at a time: a picked row
  // (or a ?selected= deep link) shows the applicant in place of the list.
  // At lg and up both are always visible and this changes nothing.
  const [narrowPicked, setNarrowOpen] = useState(requestedId !== null);
  // where the list was when the row was picked, restored by "Back to list"
  const listScroll = useRef<number | null>(null);
  const returnTo = useRef<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  // set by a sort or filter change: the next list keeps the open row in view
  const revealOpenRow = useRef(false);
  // checked rows by id, with the name and stage each had when checked, so
  // the bulk bar can still name them once another view hides them
  const [checked, setChecked] = useState<Map<string, { name: string; stage: ApplicationStage }>>(
    new Map(),
  );
  // the row the arrow keys last landed on: the list is one tab stop, and
  // Tab comes back to this row (else the open one, else the first)
  const [rovingId, setRovingId] = useState<string | null>(null);
  const [selectingAll, setSelectingAll] = useState(false);
  const [answersById, setAnswersById] = useState<Record<string, QuizAnswerReview[]>>({});
  const loadingAnswersFor = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // bumps after panel actions that write a timeline row, so the trail refetches
  const [trailTick, setTrailTick] = useState(0);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  // A failed action on the open applicant is said in the panel, beside the
  // controls; the page-level error above the list is for the list itself.
  const [panelError, setPanelError] = useState<{ id: string; text: string } | null>(null);
  // The decision window every role may read: the panel shows the date the
  // candidate sees. null = not known, the panel then names the default only.
  const [decisionWindowDays, setDecisionWindowDays] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    companyApi
      .summary()
      .then((summary) => {
        if (!cancelled) setDecisionWindowDays(summary.decision_window_days ?? null);
      })
      .catch(() => {
        // stays null
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (notice === null) return;
    const id = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(id);
  }, [notice]);

  // back/forward: a query string we did not write ourselves wins
  useEffect(() => {
    const current = searchParams.toString();
    if (current === lastWritten.current) return;
    lastWritten.current = current;
    setFilters(parseFilters(searchParams));
    // the entry we went back to names the applicant that was open in it
    const restored = searchParams.get("selected");
    setSelectedId((open) => restored ?? open);
  }, [searchParams]);

  const writeUrl = useCallback(
    (next: ApplicantFilters, selected: string | null, mode: "push" | "replace") => {
      const qs = filtersToParams(next, selected ? { selected } : {}).toString();
      if (qs === lastWritten.current) return;
      lastWritten.current = qs;
      const url = qs ? `${pathname}?${qs}` : pathname;
      if (mode === "push") router.push(url, { scroll: false });
      else router.replace(url, { scroll: false });
    },
    [router, pathname],
  );

  function updateFilters(change: Partial<ApplicantFilters>) {
    const next = { ...filters, ...change };
    setFilters(next);
    if (change.job !== undefined && change.job !== filters.job) setChecked(new Map());
    setPickedId(null);
    // not while typing a search: scrolling the list would take the search
    // box out of view mid-word
    revealOpenRow.current = change.q === undefined;
    // a view change drops ?selected=: the open row is whatever the new
    // list puts first, and a shared link should not carry a stale pin.
    // A view change is a step Back can undo; the debounced search is not,
    // or every pause while typing would be a history entry.
    const typing = Object.keys(change).every((key) => key === "q");
    writeUrl(next, null, typing ? "replace" : "push");
  }

  function selectApplicant(id: string) {
    listScroll.current = window.scrollY;
    setSelectedId(id);
    setPickedId(id);
    setNarrowOpen(true);
    writeUrl(filters, id, "replace");
  }

  function backToList() {
    returnTo.current = selectedId;
    setNarrowOpen(false);
    // the same row picked again must move focus to the heading again
    setPickedId(null);
  }

  // after "Back to list" put the list where it was and focus on the row
  useEffect(() => {
    if (narrowPicked || returnTo.current === null) return;
    const id = returnTo.current;
    returnTo.current = null;
    if (listScroll.current !== null) window.scrollTo(0, listScroll.current);
    listScroll.current = null;
    Array.from(list.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])
      .find((row) => row.dataset.row === id)
      ?.focus({ preventScroll: true });
  }, [narrowPicked]);

  // a phone opens the applicant from its top, whatever the list scroll was;
  // at lg and up the list stays where it is
  useEffect(() => {
    if (!narrowPicked || pickedId === null) return;
    if (window.matchMedia?.("(max-width: 1023.98px)").matches) window.scrollTo(0, 0);
  }, [narrowPicked, pickedId]);

  // one string is the whole query: the effect below reruns only when the
  // query actually changes, not on every object identity
  const filterKey = filtersToParams(filters).toString();

  const reload = useCallback(() => {
    applications
      .list({
        ...toApiFilters(parseFilters(new URLSearchParams(filterKey))),
        limit: LIST_PAGE_SIZE,
      })
      .then(async (page) => {
        let rows = page.items;
        const firstLoad = !requestHandled.current;
        requestHandled.current = true;
        if (firstLoad && requestedId !== null && !rows.some((row) => row.id === requestedId)) {
          const pinned = await applications.get(requestedId).catch(() => null);
          if (pinned !== null) rows = [pinned, ...rows];
        }
        setItems(rows);
        setTotal(page.total);
        setStageCounts(page.stage_counts);
        setSources(page.sources ?? []);
        setSelectedId((current) => {
          if (current && rows.some((row) => row.id === current)) return current;
          return rows[0]?.id ?? null;
        });
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to load applications"),
      );
  }, [filterKey, requestedId]);

  const loadMore = useCallback(() => {
    if (items === null) return;
    setLoadingMore(true);
    applications
      .list({
        ...toApiFilters(parseFilters(new URLSearchParams(filterKey))),
        limit: LIST_PAGE_SIZE,
        offset: items.length,
      })
      .then((page) => {
        setItems((prev) => [...(prev ?? []), ...page.items]);
        setTotal(page.total);
        setStageCounts(page.stage_counts);
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to load applications"),
      )
      .finally(() => setLoadingMore(false));
  }, [items, filterKey]);

  useEffect(reload, [reload]);

  // after a sort or filter the open applicant may sit far down the new list
  useEffect(() => {
    if (!revealOpenRow.current || items === null) return;
    revealOpenRow.current = false;
    list.current
      ?.querySelector('[aria-current="true"]')
      ?.closest("li")
      ?.scrollIntoView?.({ block: "nearest" });
  }, [items]);

  useEffect(() => {
    api.jobs
      .list()
      .then(setJobs)
      .catch(() => setJobs([]))
      .finally(() => setJobsSettled(true));
  }, []);

  useEffect(() => {
    if (
      selectedId === null ||
      answersById[selectedId] !== undefined ||
      loadingAnswersFor.current === selectedId
    ) {
      return;
    }
    const target = items?.find((app) => app.id === selectedId);
    if (!target || target.quiz_attempt?.status !== "completed") return;
    const id = selectedId;
    loadingAnswersFor.current = id;
    applications
      .quizAnswers(id)
      .then((reviews) => setAnswersById((prev) => ({ ...prev, [id]: reviews })))
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to load answers"),
      )
      .finally(() => {
        if (loadingAnswersFor.current === id) loadingAnswersFor.current = null;
      });
  }, [selectedId, items, answersById]);

  const jobLookup = useMemo(
    () => Object.fromEntries(jobs.map((job) => [job.id, job.title])),
    [jobs],
  );
  // each job's own score line, drawn as a marker on the chip and the panel
  // score. Display only: it never reaches a filter, the sort or a bulk action.
  const scoreLines = useMemo(
    () =>
      Object.fromEntries(jobs.map((job) => [job.id, job.score_line ?? null])) as Record<
        string,
        number | null
      >,
    [jobs],
  );

  const counts = useMemo(() => {
    // server-side whole-set counts (M5.7 H4): correct even when only one
    // page of rows is loaded
    const base: Record<StagePill["value"], number> = {
      all: 0,
      new: 0,
      screening: 0,
      interview: 0,
      offer: 0,
      hired: 0,
      rejected: 0,
      withdrawn: 0,
    };
    for (const [stage, count] of Object.entries(stageCounts)) {
      base[stage as ApplicationStage] = count ?? 0;
      base.all += count ?? 0;
    }
    return base;
  }, [stageCounts]);

  async function changeStage(
    id: string,
    stage: ApplicationStage,
    notify: boolean,
    fields?: StageFields,
  ) {
    setPanelError(null);
    const before = items?.find((row) => row.id === id) ?? null;
    try {
      // the reason only exists on a rejection; immediate moves send none
      await (fields
        ? applications.setStage(id, stage, notify, fields)
        : applications.setStage(id, stage, notify));
      setTrailTick((tick) => tick + 1);
      reload();
    } catch (err) {
      setPanelError({ id: id, text: err instanceof Error ? err.message : "Stage change failed" });
      // a 409 means a rejection mail exists after all: refresh the trail
      setTrailTick((tick) => tick + 1);
      return;
    }
    if (before === null) return;
    if (before.stage === stage) {
      // mail-only success (same stage, notify on): nothing to undo
      if (notify && stage === "rejected") {
        const at = fields?.sendAfter ?? null;
        setToast({
          id: Date.now(),
          text: at
            ? `Rejection email scheduled for ${formatSendAfter(at)}.`
            : "Rejection email sent.",
        });
      }
      return;
    }
    const previous = before.stage;
    const name = before.candidate.name;
    // an email that went out cannot be unsent; the toast says so and
    // undo moves the row back quietly. Only interview and rejection carry
    // a mail, so the checkbox alone does not make the claim.
    const emailed = notify && (stage === "interview" || stage === "rejected");
    // a delayed rejection mail: the toast names the time, undo cancels it
    const delayedAt = notify && stage === "rejected" ? (fields?.sendAfter ?? null) : null;
    const mailNote = delayedAt
      ? ` Email scheduled for ${formatSendAfter(delayedAt)}.`
      : emailed
        ? " Email sent."
        : "";
    setToast({
      id: Date.now(),
      text: `Moved ${name} to ${STAGE_LABELS[stage]}.${mailNote}`,
      action: {
        label: "Undo",
        run: async () => {
          setToast(null);
          try {
            await applications.setStage(id, previous, false);
            setTrailTick((tick) => tick + 1);
            reload();
            let note = delayedAt ? " Scheduled email cancelled." : "";
            if (previous === "rejected") {
              // the rejection mail is not restored by moving back: say so
              try {
                const rows = (await applications.emails(id))
                  .filter((row) => row.kind === "rejection")
                  .sort((a, b) => b.created_at.localeCompare(a.created_at));
                const live = rows.some((row) => ["scheduled", "queued", "sent"].includes(row.status));
                if (rows[0]?.status === "cancelled" && !live) {
                  note =
                    " The scheduled rejection email stays cancelled - send it again from the panel if needed.";
                }
              } catch {
                // keep the plain text
              }
            }
            setToast({
              id: Date.now(),
              text: `Moved ${name} back to ${STAGE_LABELS[previous]}.${note}`,
            });
          } catch (err) {
            setToast({
              id: Date.now(),
              tone: "error",
              text: err instanceof Error ? err.message : "Undo failed",
            });
          }
        },
      },
    });
  }

  async function remindCandidate(id: string, fields: StageFields): Promise<boolean> {
    setPanelError(null);
    try {
      await applications.remind(id, fields);
      setTrailTick((tick) => tick + 1);
      return true;
    } catch (err) {
      setPanelError({ id: id, text: err instanceof Error ? err.message : "Reminder failed" });
      return false;
    }
  }

  async function sendMessage(id: string, fields: MessageInput): Promise<string | null> {
    try {
      await applications.sendMessage(id, fields);
    } catch (err) {
      return err instanceof Error ? err.message : "Message failed";
    }
    setTrailTick((tick) => tick + 1);
    setToast({ id: Date.now(), text: "Message sent." });
    return null;
  }

  async function downloadCv(id: string) {
    setPanelError(null);
    try {
      const { download_url } = await applications.cvUrl(id);
      window.open(download_url, "_blank", "noopener");
    } catch (err) {
      setPanelError({ id: id, text: err instanceof Error ? err.message : "CV download failed" });
    }
  }

  async function downloadDsar(app: ApplicationOut) {
    setPanelError(null);
    try {
      const bundle = await applications.dsarExport(app.id);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `dsar-${app.candidate.email.replace(/[^a-z0-9.@_-]/gi, "_")}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setPanelError({ id: app.id, text: err instanceof Error ? err.message : "Export failed" });
    }
  }

  async function eraseCandidate(id: string): Promise<boolean> {
    setPanelError(null);
    try {
      const result = await applications.eraseCandidate(id);
      setNotice(
        result.google_event_failures > 0
          ? `Candidate data erased - ${result.google_event_failures} calendar event(s) could not be removed`
          : "Candidate data erased",
      );
      setChecked(new Map());
      // the erased applicant is gone: a phone goes back to the list
      setNarrowOpen(false);
      reload();
      return true;
    } catch (err) {
      setPanelError({ id: id, text: err instanceof Error ? err.message : "Erase failed" });
      return false;
    }
  }

  async function updateCandidateEmail(id: string, email: string): Promise<string | null> {
    try {
      await applications.updateCandidateEmail(id, email);
      reload();
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "Email update failed";
    }
  }

  async function setDecisionDate(id: string, date: string | null): Promise<string | null> {
    try {
      await applications.setDecisionDate(id, date);
      reload();
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "Saving the decision date failed";
    }
  }

  // the first paint of rows and panel waits for both requests
  const shown = jobsSettled ? items : null;
  const selected = shown?.find((app) => app.id === selectedId) ?? null;
  // never an empty screen with no list: without an applicant to show
  // (nothing matches, a dead deep link) a phone keeps the list
  const narrowOpen = narrowPicked && (shown === null || selected !== null);

  const bulkRows: BulkRow[] = Array.from(checked, ([id, row]) => {
    const live = items?.find((app) => app.id === id);
    return { id, name: row.name, stage: live?.stage ?? row.stage, visible: live !== undefined };
  });

  function toggleChecked(id: string, name: string, stage: ApplicationStage, isChecked: boolean) {
    setChecked((current) => {
      const next = new Map(current);
      if (isChecked) next.set(id, { name, stage });
      else next.delete(id);
      return next;
    });
  }

  const allLoadedChecked =
    !!items && items.length > 0 && items.every((app) => checked.has(app.id));

  /** "Select all N matching": the header checkbox only takes the loaded
   * rows. Fetches the rest of the view (up to the bulk cap), shows them in
   * the list and checks them, so the bar never acts on rows nobody saw. */
  function selectAllMatching() {
    if (items === null || selectingAll) return;
    setSelectingAll(true);
    applications
      .list({
        ...toApiFilters(parseFilters(new URLSearchParams(filterKey))),
        limit: BULK_CAP,
      })
      .then((page) => {
        const known = new Set(items.map((app) => app.id));
        const merged = [...items, ...page.items.filter((app) => !known.has(app.id))];
        setItems(merged);
        setTotal(page.total);
        setStageCounts(page.stage_counts);
        setChecked(
          new Map(
            merged
              .slice(0, BULK_CAP)
              .map((app) => [app.id, { name: app.candidate.name, stage: app.stage }]),
          ),
        );
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to load applications"),
      )
      .finally(() => setSelectingAll(false));
  }

  function rowButtons(): HTMLElement[] {
    return Array.from(list.current?.querySelectorAll<HTMLElement>("[data-row]") ?? []);
  }

  // one tab stop for the whole list: the row the arrows last reached, else
  // the open applicant, else the first row
  const tabStopId =
    shown === null || shown.length === 0
      ? null
      : shown.some((app) => app.id === rovingId)
        ? rovingId
        : shown.some((app) => app.id === selectedId)
          ? selectedId
          : shown[0].id;

  function onRowKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, app: ApplicationOut) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === " ") {
      // Space checks the row; Enter (the button's own click) opens it
      event.preventDefault();
      toggleChecked(app.id, app.candidate.name, app.stage, !checked.has(app.id));
      return;
    }
    const rows = rowButtons();
    const index = rows.indexOf(event.currentTarget);
    const target =
      event.key === "ArrowDown"
        ? rows[index + 1]
        : event.key === "ArrowUp"
          ? rows[index - 1]
          : event.key === "Home"
            ? rows[0]
            : event.key === "End"
              ? rows[rows.length - 1]
              : undefined;
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    target?.focus();
  }

  /** j / k: the next or previous applicant opens in the panel. Focus follows
   * only when it was already in the list; from the panel it stays put, so a
   * run of j presses reads applicant after applicant. */
  function stepApplicant(delta: 1 | -1) {
    if (shown === null || shown.length === 0) return;
    const index = shown.findIndex((app) => app.id === selectedId);
    const next = shown[Math.min(shown.length - 1, Math.max(0, index + delta))];
    if (!next || next.id === selectedId) return;
    setSelectedId(next.id);
    setPickedId(null);
    writeUrl(filters, next.id, "replace");
    const row = rowButtons().find((button) => button.dataset.row === next.id);
    if (list.current?.contains(document.activeElement)) row?.focus();
    else row?.scrollIntoView?.({ block: "nearest" });
  }

  function onShortcut(event: KeyboardEvent) {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (isTypingTarget(event.target)) return;
    if (document.querySelector(OVERLAY)) return;
    if (event.key === "/") {
      const box = document.querySelector<HTMLInputElement>(
        'input[type="search"][aria-label="Search applicants"]',
      );
      if (!box) return;
      event.preventDefault();
      box.focus();
    } else if (event.key === "j" || event.key === "k") {
      event.preventDefault();
      stepApplicant(event.key === "j" ? 1 : -1);
    } else if (event.key === "n") {
      const note = document.querySelector<HTMLInputElement>("[data-note-input]");
      if (!note) return;
      event.preventDefault();
      note.focus();
    }
  }
  // the listener is bound once; it always calls the latest closure
  const shortcut = useRef(onShortcut);
  useEffect(() => {
    shortcut.current = onShortcut;
  });
  useEffect(() => {
    const handler = (event: KeyboardEvent) => shortcut.current(event);
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  return (
    <section className="admin-focus space-y-4">
      <a
        href="#applicant-list"
        onClick={(event) => {
          event.preventDefault();
          rowButtons()
            .find((button) => button.tabIndex === 0)
            ?.focus();
        }}
        className="sr-only focus:not-sr-only focus:inline-flex focus:h-8 focus:items-center focus:rounded-md focus:border focus:border-edge focus:bg-surface focus:px-3 focus:text-[13px] focus:font-medium focus:text-g700"
      >
        Skip to applicants
      </a>
      {/* below lg: title and one Export menu, then the job select on its own
          full-width row; hidden while an applicant is open on a phone */}
      <div className={`flex-wrap items-center gap-x-2 gap-y-3 lg:flex ${narrowOpen ? "hidden" : "flex"}`}>
        <h1 className="mr-auto font-heading text-[22px] font-semibold tracking-[-0.01em]">Applicants</h1>
        <div className="hidden items-center gap-2 lg:flex">
          {(["csv", "json"] as const).map((format) => (
            <a
              key={format}
              href={applications.exportUrl(format, toApiFilters(filters))}
              download
              className="inline-flex h-[34px] items-center gap-1.5 rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
            >
              <Download aria-hidden className="h-3.5 w-3.5" />
              Export {format.toUpperCase()}
            </a>
          ))}
        </div>
        <Menu>
          <MenuTrigger className="inline-flex h-[34px] items-center gap-1.5 rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill data-[state=open]:bg-muted-fill lg:hidden">
            <Download aria-hidden className="h-3.5 w-3.5" />
            Export
            <ChevronDown aria-hidden className="h-3.5 w-3.5 text-g500" />
          </MenuTrigger>
          <MenuContent>
            {(["csv", "json"] as const).map((format) => (
              <MenuItem key={format} asChild>
                <a href={applications.exportUrl(format, toApiFilters(filters))} download>
                  Export {format.toUpperCase()}
                </a>
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
        <div className="relative w-full lg:w-auto">
          <select
            aria-label="Filter by job"
            value={filters.job}
            onChange={(event) => updateFilters({ job: event.target.value })}
            className="inline-flex h-[34px] w-full appearance-none items-center rounded-md border border-edge bg-surface pr-8 pl-3 text-[13px] text-g700 outline-none focus:border-g400 lg:w-auto"
          >
            <option value="">All jobs</option>
            {jobs.map((job) => (
              <option key={job.id} value={job.id}>
                {job.title}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden
            className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-g500"
          />
        </div>
      </div>

      <div className={`flex-wrap gap-1.5 lg:flex ${narrowOpen ? "hidden" : "flex"}`}>
        {STAGE_PILLS.map((pill) => (
          <button
            key={pill.value}
            type="button"
            aria-pressed={filters.stage === pill.value}
            onClick={() => updateFilters({ stage: pill.value })}
            className={`inline-flex h-7 items-center rounded-full px-[11px] text-[12.5px] font-medium ${
              filters.stage === pill.value
                ? "bg-inverse text-inverse-foreground"
                : "border border-edge bg-surface text-g700 hover:border-g400"
            }`}
          >
            {/* one inline run, not flex items: the spaces around the dot
                survive. No count before the first response, never a made-up
                0; the slot keeps its width so the row of pills does not
                rewrap when the counts land */}
            <span>
              {pill.label}
              {items === null ? (
                <span aria-hidden>
                  {" · "}
                  <span className={PILL_COUNT_SLOT}>
                    <span className="inline-block h-2 w-[1ch] animate-pulse rounded-xs bg-current opacity-30" />
                  </span>
                </span>
              ) : (
                <>
                  {" · "}
                  <span className={PILL_COUNT_SLOT}>{counts[pill.value]}</span>
                </>
              )}
            </span>
          </button>
        ))}
      </div>

      <div className={narrowOpen ? "hidden lg:block" : undefined}>
        <ApplicantFilterBar filters={filters} sources={sources} onChange={updateFilters} />
      </div>

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="text-sm font-medium text-emerald-700 dark:text-emerald-400"
        >
          {notice}
        </p>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[360px_1fr]">
        {/* overflow-clip, not overflow-hidden: hidden would make this card the
            sticky containing block and the bulk bar would never pin to the
            viewport; clip rounds the corners the same way */}
        <div className={`card min-w-0 overflow-clip lg:block ${narrowOpen ? "hidden" : ""}`}>
          <div className="flex items-center gap-3 border-b border-divider py-1.5 pr-2 pl-4">
            <input
              type="checkbox"
              aria-label="Select all on this page"
              disabled={!items || items.length === 0}
              checked={allLoadedChecked}
              ref={(el) => {
                if (el) el.indeterminate = checked.size > 0 && !!items && !items.every((app) => checked.has(app.id));
              }}
              onChange={(event) => {
                if (!items) return;
                if (event.target.checked) {
                  setChecked(
                    new Map(
                      items.map((app) => [app.id, { name: app.candidate.name, stage: app.stage }]),
                    ),
                  );
                } else {
                  setChecked(new Map());
                }
              }}
              className="h-[15px] w-[15px] shrink-0 cursor-pointer accent-[var(--color-accent)] disabled:cursor-default"
            />
            <span className="font-mono text-[11px] text-g500" aria-live="polite">
              {items === null
                ? "…"
                : countActive(filters) > 0
                  ? `${total} match`
                  : `${total} applicant${total === 1 ? "" : "s"}`}
            </span>
            <ChipLegend />
            <div className="relative ml-auto">
              <select
                aria-label="Sort applicants"
                value={filters.sort}
                onChange={(event) => updateFilters({ sort: event.target.value as SortKey })}
                className="h-7 appearance-none rounded-md border border-transparent bg-transparent pr-6 pl-2 text-[12px] text-g600 outline-none hover:border-edge focus:border-g400"
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden
                className="pointer-events-none absolute top-1/2 right-1.5 h-3.5 w-3.5 -translate-y-1/2 text-g500"
              />
            </div>
          </div>
          {/* keys need a keyboard: the hint shows where the split view does */}
          <p
            data-testid="shortcut-hint"
            className="hidden flex-wrap items-center gap-x-3 gap-y-1 border-b border-divider px-4 py-1.5 text-[11px] text-g500 lg:flex"
          >
            <span>
              <Kbd>/</Kbd> search
            </span>
            <span>
              <Kbd>j</Kbd> <Kbd>k</Kbd> next, previous
            </span>
            <span>
              <Kbd>n</Kbd> note
            </span>
            <span>
              <Kbd>Space</Kbd> select
            </span>
          </p>
          {allLoadedChecked && items !== null && items.length < total ? (
            <div
              role="status"
              className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-divider bg-muted-fill px-4 py-2 text-[12px] text-g600"
            >
              {items.length >= BULK_CAP ? (
                <span>
                  {checked.size} of {total} matching selected. Bulk actions take up to {BULK_CAP} at
                  a time.
                </span>
              ) : (
                <>
                  <span>
                    {items.length} loaded applicant{items.length === 1 ? " is" : "s are"} selected.
                  </span>
                  <button
                    type="button"
                    disabled={selectingAll}
                    onClick={selectAllMatching}
                    className="font-medium text-accent-text hover:underline disabled:opacity-50"
                  >
                    {total <= BULK_CAP
                      ? `Select all ${total} matching`
                      : `Select the first ${BULK_CAP} of ${total} matching`}
                  </button>
                  {total > BULK_CAP ? (
                    <span>Bulk actions take up to {BULK_CAP} at a time.</span>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
          {shown === null ? (
            <div aria-busy="true" className="p-3">
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="mb-2 h-14 animate-pulse rounded-sm bg-muted-fill" />
              ))}
            </div>
          ) : shown.length === 0 ? (
            countActive(filters) > 0 ? (
              <div className="flex flex-col items-start gap-2 p-4 text-sm text-g500">
                <span>No applicants match these filters.</span>
                <button
                  type="button"
                  onClick={() => updateFilters(clearNarrowing(filters))}
                  className="inline-flex h-7 items-center rounded-md border border-edge bg-surface px-2.5 text-[12.5px] font-medium text-g700 hover:bg-muted-fill"
                >
                  Clear filters
                </button>
              </div>
            ) : (
              <p className="p-4 text-sm text-g500">No applications match.</p>
            )
          ) : (
            <ul ref={list} id="applicant-list" aria-label="Applicants">
              {shown.map((app) => {
                const isSelected = selectedId === app.id;
                const flagCount = app.quiz_attempt?.integrity.flags?.length ?? 0;
                return (
                  <li
                    key={app.id}
                    className={`flex items-center gap-3 border-t border-divider first:border-t-0 ${
                      isSelected
                        ? "border-l-[3px] border-l-accent bg-accent/[0.06]"
                        : "border-l-[3px] border-l-transparent hover:bg-hover-fill"
                    }`}
                  >
                    {/* sibling of the row button - a checkbox nested inside a
                        button is invalid and unreachable for AT (H5 ledger) */}
                    <input
                      type="checkbox"
                      aria-label={`Select ${app.candidate.name}`}
                      checked={checked.has(app.id)}
                      // Space on the row checks it: the box is not a second
                      // tab stop per applicant
                      tabIndex={-1}
                      onChange={(event) =>
                        toggleChecked(app.id, app.candidate.name, app.stage, event.target.checked)
                      }
                      className="ml-4 h-[15px] w-[15px] shrink-0 cursor-pointer accent-[var(--color-accent)]"
                    />
                    <button
                      type="button"
                      onClick={() => selectApplicant(app.id)}
                      data-row={app.id}
                      tabIndex={tabStopId === app.id ? 0 : -1}
                      onFocus={() => setRovingId(app.id)}
                      onKeyDown={(event) => onRowKeyDown(event, app)}
                      onKeyUp={(event) => {
                        // a button clicks on Space keyup: Space only checks
                        if (event.key === " ") event.preventDefault();
                      }}
                      aria-current={isSelected ? "true" : undefined}
                      className="flex min-w-0 flex-1 items-center gap-3 py-[13px] pr-4 text-left"
                    >
                      <div className="min-w-0 flex-1">
                        <span
                          className={`block truncate text-sm ${isSelected ? "font-semibold" : "font-medium"}`}
                        >
                          {app.candidate.name}
                        </span>
                        {filters.job === "" ? (
                          <p className="mt-0.5 truncate text-[11.5px] text-g600">
                            {jobLookup[app.job_id] ?? "-"}
                          </p>
                        ) : null}
                        <p className="mt-0.5 font-mono text-[11px] text-g500">
                          applied {relativeTime(app.created_at, now)} · {STAGE_LABELS[app.stage]}
                        </p>
                      </div>
                      <span className="flex shrink-0 items-center gap-1.5">
                        <FlagChip count={flagCount} />
                        <ScreeningChip answers={app.screening_answers} />
                        <ScoreChip
                          result={app.quiz_attempt}
                          scoreLine={scoreLines[app.job_id] ?? null}
                        />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {items !== null && items.length < total ? (
            <div className="border-t border-divider p-2.5 text-center">
              <button
                aria-busy={loadingMore || undefined}
                type="button"
                onClick={loadMore}
                disabled={loadingMore}
                className="inline-flex h-8 items-center rounded-md px-3 text-[12.5px] font-medium text-g600 hover:bg-hover-fill disabled:opacity-50"
              >
                <BusyLabel busy={loadingMore}>{`Load more (${items.length} of ${total})`}</BusyLabel>
              </button>
            </div>
          ) : null}
          <BulkActionBar
            rows={bulkRows}
            onClear={() => setChecked(new Map())}
            onToast={(next) => setToast(next === null ? null : { id: Date.now(), ...next })}
            onChanged={() => {
              setChecked(new Map());
              reload();
              // an open panel's timeline and trail must not go stale
              setTrailTick((tick) => tick + 1);
            }}
          />
        </div>

        {selected ? (
          <DetailPanel
            key={selected.id}
            app={selected}
            jobTitle={jobLookup[selected.job_id] ?? "-"}
            scoreLine={scoreLines[selected.job_id] ?? null}
            answers={answersById[selected.id] ?? null}
            onStage={(stage, notify, fields) => changeStage(selected.id, stage, notify, fields)}
            onDownloadCv={() => downloadCv(selected.id)}
            onRemind={(fields) => remindCandidate(selected.id, fields)}
            onExport={() => void downloadDsar(selected)}
            onErase={() => eraseCandidate(selected.id)}
            onUpdateEmail={(email) => updateCandidateEmail(selected.id, email)}
            onSetDecisionDate={(date) => setDecisionDate(selected.id, date)}
            onSendMessage={(fields) => sendMessage(selected.id, fields)}
            actionError={panelError?.id === selected.id ? panelError.text : null}
            decisionWindowDays={decisionWindowDays}
            now={now}
            trailTick={trailTick}
            onTimelineChanged={() => setTrailTick((n) => n + 1)}
            focusHeading={pickedId === selected.id}
            narrowOpen={narrowOpen}
            onBackToList={backToList}
          />
        ) : shown === null ? (
          <div className={`card h-[540px] animate-pulse lg:block ${narrowOpen ? "" : "hidden"}`} />
        ) : (
          <div className="card hidden h-[540px] items-center justify-center p-6 text-sm text-g500 lg:flex">
            Select an applicant to review.
          </div>
        )}
      </div>
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </section>
  );
}

export default function ApplicantsPage() {
  return (
    <Suspense>
      <ApplicantsContent />
    </Suspense>
  );
}
