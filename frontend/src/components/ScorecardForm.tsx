"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

import { type Recommendation, type Scorecard, type ScorecardCriterion } from "@/lib/api";
import { useLocale } from "@/lib/i18n/locale";
import type { MessageKey } from "@/lib/i18n/messages";

import { RECOMMENDATION_KEYS } from "./ScorecardParts";
import { UnsavedChangesGuard } from "./UnsavedChangesGuard";

/** The scorecard form: one rating row per criterion (four cells plus "Not
 * assessed", a sixth cell), a shared anchor legend, a rated counter, a recommendation and a comment. Shared by the candidate panel
 * and the reviewer page, so it knows nothing about who is filling it in. A
 * failed submit keeps everything the user typed and shows the error inline.
 * With a `draftKey` the typed work is kept in sessionStorage (this tab only,
 * nothing on the server), restored on mount and cleared after a successful
 * submit, decline or Cancel; leaving with unsaved work asks first. Submit
 * stays enabled: without a recommendation it says why and focuses that
 * group. Declining is final, so it asks inline before anything is sent.
 * Copy follows the locale provider (reviewer portal translated, the admin
 * candidate panel pins English). */

const RECOMMENDATIONS: Recommendation[] = ["strong_no", "no", "yes", "strong_yes"];
const CELLS = [1, 2, 3, 4];

/** One shared meaning per rating, so two reviewers mean the same by "3". */
const RATING_ANCHORS: Record<number, MessageKey> = {
  1: "scorecard.anchor1",
  2: "scorecard.anchor2",
  3: "scorecard.anchor3",
  4: "scorecard.anchor4",
};

const CELL_BASE =
  "inline-flex h-11 cursor-pointer items-center justify-center rounded-md border text-[12.5px] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent sm:h-8";
const CELL_ON = "border-inverse bg-inverse text-inverse-foreground";
const CELL_OFF = "border-edge bg-surface text-g600 hover:bg-muted-fill";

interface Draft {
  ratings: Record<string, number>;
  recommendation: Recommendation | null;
  comment: string;
}

const DRAFT_PREFIX = "ganek.scorecard-draft.";

/** Mirrors the backend's comment limit (schemas/scorecards.py). */
export const COMMENT_MAX = 4000;
const COMMENT_COUNTER_FROM = 3500;

function readDraft(key: string): Draft | null {
  try {
    const raw = window.sessionStorage.getItem(DRAFT_PREFIX + key);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as Partial<Draft>;
    const ratings: Record<string, number> = {};
    if (parsed.ratings && typeof parsed.ratings === "object") {
      for (const [id, value] of Object.entries(parsed.ratings)) {
        if (typeof value === "number" && CELLS.includes(value)) ratings[id] = value;
      }
    }
    const recommendation =
      typeof parsed.recommendation === "string" &&
      (RECOMMENDATIONS as string[]).includes(parsed.recommendation)
        ? (parsed.recommendation as Recommendation)
        : null;
    const comment = typeof parsed.comment === "string" ? parsed.comment : "";
    return { ratings, recommendation, comment };
  } catch {
    return null;
  }
}

function writeDraft(key: string, draft: Draft | null) {
  try {
    if (draft === null) window.sessionStorage.removeItem(DRAFT_PREFIX + key);
    else window.sessionStorage.setItem(DRAFT_PREFIX + key, JSON.stringify(draft));
  } catch {
    // storage full or blocked: the leave warning still guards the work
  }
}

/** Whether a kept draft exists for `key` (the reviewer page reopens edit
 * mode after a reload when one does). */
export function hasScorecardDraft(key: string): boolean {
  return readDraft(key) !== null;
}

function sameDraft(a: Draft, b: Draft): boolean {
  const aKeys = Object.keys(a.ratings);
  if (aKeys.length !== Object.keys(b.ratings).length) return false;
  if (aKeys.some((id) => a.ratings[id] !== b.ratings[id])) return false;
  return a.recommendation === b.recommendation && a.comment === b.comment;
}

export interface ScorecardFormBody {
  ratings: Record<string, number>;
  recommendation: Recommendation;
  comment: string | null;
}

export function ScorecardForm({
  criteria,
  initial,
  onSubmit,
  onDecline,
  submitLabel,
  busyLabel,
  declinePrompt,
  draftKey,
  onCancel,
}: {
  criteria: ScorecardCriterion[];
  initial?: Pick<Scorecard, "ratings" | "recommendation" | "comment">;
  onSubmit: (body: ScorecardFormBody) => Promise<void>;
  onDecline?: () => Promise<void>;
  submitLabel: string;
  /** Shown on the submit button while the request runs. */
  busyLabel?: string;
  /** The inline question asked before a decline is sent. */
  declinePrompt?: string;
  /** Keep typed work in sessionStorage under this key and guard leaving. */
  draftKey?: string;
  /** Show a Cancel button; the kept draft is dropped before it runs. */
  onCancel?: () => void;
}) {
  const { t } = useLocale();
  const uid = useId();
  const [start] = useState<Draft>(() => ({
    ratings: initial?.ratings ?? {},
    recommendation: initial?.recommendation ?? null,
    comment: initial?.comment ?? "",
  }));
  // the form only mounts in the browser, after the page's data has loaded
  const [restored] = useState<Draft | null>(() =>
    draftKey && typeof window !== "undefined" ? readDraft(draftKey) : null,
  );
  const [ratings, setRatings] = useState<Record<string, number>>(
    restored?.ratings ?? start.ratings,
  );
  const [recommendation, setRecommendation] = useState<Recommendation | null>(
    restored ? restored.recommendation : start.recommendation,
  );
  const [comment, setComment] = useState(restored?.comment ?? start.comment);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recommendationError, setRecommendationError] = useState(false);
  const [confirmingDecline, setConfirmingDecline] = useState(false);
  const recommendationRef = useRef<HTMLDivElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const declineRef = useRef<HTMLButtonElement>(null);
  // after Keep scorecard, hand focus back to the decline control
  const returnFocus = useRef(false);
  // set once the work is saved or dropped, so nothing is written back
  const [settled, setSettled] = useState(false);

  const current: Draft = { ratings, recommendation, comment };
  const dirty = !settled && !sameDraft(current, start);

  useEffect(() => {
    if (!draftKey || settled) return;
    const draft = { ratings, recommendation, comment };
    writeDraft(draftKey, sameDraft(draft, start) ? null : draft);
  }, [draftKey, settled, ratings, recommendation, comment, start]);

  const isDirty = useCallback(() => dirty, [dirty]);

  function settle() {
    setSettled(true);
    if (draftKey) writeDraft(draftKey, null);
  }

  async function run(action: () => Promise<void>, fallback: string) {
    setError(null);
    setBusy(true);
    try {
      await action();
      settle();
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  function setRating(criterionId: string, value: number | null) {
    setRatings((prev) => {
      const next = { ...prev };
      if (value === null) delete next[criterionId];
      else next[criterionId] = value;
      return next;
    });
  }

  const ratedCount = criteria.filter((c) => ratings[c.id] !== undefined).length;

  useEffect(() => {
    if (confirmingDecline) keepRef.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      declineRef.current?.focus();
    }
  }, [confirmingDecline]);

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        if (recommendation === null) {
          setRecommendationError(true);
          recommendationRef.current?.focus();
          return;
        }
        const picked = recommendation;
        const trimmed = comment.trim();
        void run(
          () =>
            onSubmit({
              ratings,
              recommendation: picked,
              comment: trimmed === "" ? null : trimmed,
            }),
          t("scorecard.saveFailed"),
        );
      }}
    >
      {criteria.length > 0 ? (
        <p data-testid="rating-legend" className="text-[11.5px] text-g500">
          {CELLS.map((value, index) => (
            <span key={value}>
              {index > 0 ? " - " : null}
              <span className="font-mono text-g600">{value}</span> {t(RATING_ANCHORS[value])}
            </span>
          ))}
        </p>
      ) : null}
      {criteria.map((criterion) => {
        const name = `${uid}-${criterion.id}`;
        const current = ratings[criterion.id];
        return (
          <div key={criterion.id}>
            <p id={`${name}-label`} className="text-[13px] font-medium">
              {criterion.label}
            </p>
            {criterion.hint ? <p className="text-[11.5px] text-g500">{criterion.hint}</p> : null}
            <div
              role="radiogroup"
              aria-labelledby={`${name}-label`}
              className="mt-1.5 flex flex-wrap items-center gap-1.5"
            >
              {CELLS.map((value) => (
                <label
                  key={value}
                  className={`${CELL_BASE} w-11 font-mono sm:w-8 ${current === value ? CELL_ON : CELL_OFF}`}
                >
                  <input
                    type="radio"
                    name={name}
                    aria-label={t("scorecard.ofFour", { value })}
                    checked={current === value}
                    onChange={() => setRating(criterion.id, value)}
                    className="sr-only"
                  />
                  {value}
                </label>
              ))}
              <label
                className={`${CELL_BASE} px-2.5 font-medium ${current === undefined ? CELL_ON : CELL_OFF}`}
              >
                <input
                  type="radio"
                  name={name}
                  checked={current === undefined}
                  onChange={() => setRating(criterion.id, null)}
                  className="sr-only"
                />
                {t("scorecard.notAssessed")}
              </label>
            </div>
            <p
              data-testid={`anchor-${criterion.id}`}
              className="mt-1 h-4 text-[11.5px] text-g500"
            >
              {current !== undefined ? t(RATING_ANCHORS[current]) : ""}
            </p>
          </div>
        );
      })}

      <div>
        <p id={`${uid}-recommendation`} className="text-[13px] font-medium">
          {t("scorecard.recommendation")}{" "}
          <span className="font-normal text-g500">{t("scorecard.required")}</span>
        </p>
        <div
          ref={recommendationRef}
          role="group"
          tabIndex={-1}
          aria-labelledby={`${uid}-recommendation`}
          aria-describedby={recommendationError ? `${uid}-recommendation-error` : undefined}
          className="mt-1.5 flex flex-wrap gap-1.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {RECOMMENDATIONS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={recommendation === value}
              onClick={() => {
                setRecommendation(value);
                setRecommendationError(false);
              }}
              className={`inline-flex h-11 items-center rounded-md border px-3 text-[12.5px] font-medium sm:h-8 ${
                recommendation === value
                  ? "border-inverse bg-inverse text-inverse-foreground"
                  : "border-edge bg-surface text-g600 hover:bg-muted-fill"
              }`}
            >
              {t(RECOMMENDATION_KEYS[value])}
            </button>
          ))}
        </div>
        {recommendationError ? (
          <p
            id={`${uid}-recommendation-error`}
            role="alert"
            className="mt-1 text-[12px] text-red-600 dark:text-red-400"
          >
            {t("scorecard.pickRecommendation")}
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor={`${uid}-comment`} className="text-[13px] font-medium">
          {t("scorecard.notes")}{" "}
          <span className="font-normal text-g500">{t("scorecard.optional")}</span>
        </label>
        <p id={`${uid}-comment-hint`} className="text-[11.5px] text-g500">
          {t("scorecard.notesHint")}
        </p>
        <textarea
          id={`${uid}-comment`}
          aria-describedby={`${uid}-comment-hint`}
          value={comment}
          maxLength={COMMENT_MAX}
          onChange={(event) => setComment(event.target.value)}
          rows={3}
          className="mt-1.5 w-full rounded-md border border-edge bg-surface px-2.5 py-2 text-[13px] outline-none focus:border-accent"
        />
        {comment.length >= COMMENT_COUNTER_FROM ? (
          <p aria-live="polite" className="text-right text-[11.5px] text-g500">
            {t("scorecard.characters", { count: comment.length, max: COMMENT_MAX })}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-11 items-center sm:h-8 rounded-md bg-inverse px-3 text-[12.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
        >
          {busy ? (busyLabel ?? t("scorecard.submitting")) : submitLabel}
        </button>
        {onCancel ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              settle();
              onCancel();
            }}
            className="inline-flex h-11 items-center rounded-md border border-edge bg-surface px-3 text-[12.5px] font-medium text-g700 sm:h-8 hover:bg-muted-fill disabled:opacity-50"
          >
            {t("common.cancel")}
          </button>
        ) : null}
        <span aria-live="polite" className="text-[12px] text-g500">
          {t("scorecard.rated", { rated: ratedCount, total: criteria.length })}
        </span>
      </div>

      {onDecline ? (
        <div className="border-t border-divider pt-3">
          {confirmingDecline ? (
            <div role="group" aria-labelledby={`${uid}-decline`} className="space-y-2">
              <p id={`${uid}-decline`} className="text-[13px] font-medium">
                {declinePrompt ?? t("scorecard.declinePrompt")}
              </p>
              <p className="text-[12px] text-g500">{t("scorecard.declineFinal")}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await onDecline();
                      setConfirmingDecline(false);
                    }, t("scorecard.declineFailed"))
                  }
                  className="inline-flex h-11 items-center rounded-md bg-inverse px-3 text-[12.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50 sm:h-8"
                >
                  {t("scorecard.confirm")}
                </button>
                <button
                  ref={keepRef}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setConfirmingDecline(false);
                    returnFocus.current = true;
                  }}
                  className="inline-flex h-11 items-center rounded-md border border-edge bg-surface px-3 text-[12.5px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50 sm:h-8"
                >
                  {t("scorecard.keep")}
                </button>
              </div>
            </div>
          ) : (
            <button
              ref={declineRef}
              type="button"
              disabled={busy}
              onClick={() => setConfirmingDecline(true)}
              className="inline-flex h-11 items-center text-[12.5px] text-g600 hover:underline disabled:opacity-50"
            >
              {t("scorecard.didNotAssess")}
            </button>
          )}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-[12.5px] text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      {draftKey ? <UnsavedChangesGuard isDirty={isDirty} /> : null}
    </form>
  );
}
