"use client";

import { useCallback, useEffect, useId, useState } from "react";

import {
  RECOMMENDATION_LABELS,
  type Recommendation,
  type Scorecard,
  type ScorecardCriterion,
} from "@/lib/api";

import { UnsavedChangesGuard } from "./UnsavedChangesGuard";

/** The scorecard form: one rating row per criterion (four cells plus "Not
 * assessed"), a recommendation and a comment. Shared by the candidate panel
 * and the reviewer page, so it knows nothing about who is filling it in. A
 * failed submit keeps everything the user typed and shows the error inline.
 * With a `draftKey` the typed work is kept in sessionStorage (this tab only,
 * nothing on the server), restored on mount and cleared after a successful
 * submit, decline or Cancel; leaving with unsaved work asks first. */

const RECOMMENDATIONS: Recommendation[] = ["strong_no", "no", "yes", "strong_yes"];
const CELLS = [1, 2, 3, 4];

interface Draft {
  ratings: Record<string, number>;
  recommendation: Recommendation | null;
  comment: string;
}

const DRAFT_PREFIX = "ganek.scorecard-draft.";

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
  draftKey,
  onCancel,
}: {
  criteria: ScorecardCriterion[];
  initial?: Pick<Scorecard, "ratings" | "recommendation" | "comment">;
  onSubmit: (body: ScorecardFormBody) => Promise<void>;
  onDecline?: () => Promise<void>;
  submitLabel: string;
  /** Keep typed work in sessionStorage under this key and guard leaving. */
  draftKey?: string;
  /** Show a Cancel button; the kept draft is dropped before it runs. */
  onCancel?: () => void;
}) {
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

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (recommendation === null || busy) return;
        const picked = recommendation;
        const trimmed = comment.trim();
        void run(
          () =>
            onSubmit({
              ratings,
              recommendation: picked,
              comment: trimmed === "" ? null : trimmed,
            }),
          "Failed to save scorecard",
        );
      }}
    >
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
                  className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border font-mono text-[12.5px] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent ${
                    current === value
                      ? "border-inverse bg-inverse text-inverse-foreground"
                      : "border-edge bg-surface text-g600 hover:bg-muted-fill"
                  }`}
                >
                  <input
                    type="radio"
                    name={name}
                    aria-label={`${value} of 4`}
                    checked={current === value}
                    onChange={() => setRating(criterion.id, value)}
                    className="sr-only"
                  />
                  {value}
                </label>
              ))}
              <label className="ml-1 inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-g500">
                <input
                  type="radio"
                  name={name}
                  checked={current === undefined}
                  onChange={() => setRating(criterion.id, null)}
                />
                Not assessed
              </label>
            </div>
          </div>
        );
      })}

      <div>
        <p className="text-[13px] font-medium">Recommendation</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {RECOMMENDATIONS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={recommendation === value}
              onClick={() => setRecommendation(value)}
              className={`inline-flex h-8 items-center rounded-md border px-3 text-[12.5px] font-medium ${
                recommendation === value
                  ? "border-inverse bg-inverse text-inverse-foreground"
                  : "border-edge bg-surface text-g600 hover:bg-muted-fill"
              }`}
            >
              {RECOMMENDATION_LABELS[value]}
            </button>
          ))}
        </div>
      </div>

      <textarea
        aria-label="Comment"
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        rows={3}
        placeholder="Comment (optional)"
        className="w-full rounded-md border border-edge bg-surface px-2.5 py-2 text-[13px] outline-none focus:border-accent"
      />

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={busy || recommendation === null}
          className="inline-flex h-8 items-center rounded-md bg-inverse px-3 text-[12.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
        >
          {submitLabel}
        </button>
        {onCancel ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              settle();
              onCancel();
            }}
            className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[12.5px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50"
          >
            Cancel
          </button>
        ) : null}
        {onDecline ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(onDecline, "Failed to decline")}
            className="text-[12px] text-g500 hover:underline disabled:opacity-50"
          >
            I did not assess this candidate
          </button>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="text-[12.5px] text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      {draftKey ? <UnsavedChangesGuard isDirty={isDirty} /> : null}
    </form>
  );
}
