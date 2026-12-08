"use client";

import { useEffect, useState } from "react";

import { ScorecardTemplateEditor, hasBlankLabel } from "@/components/ScorecardTemplateEditor";
import {
  ScreeningQuestionsEditor,
  firstScreeningProblem,
} from "@/components/ScreeningQuestionsEditor";
import { companyApi, type ScorecardCriterion, type ScreeningQuestion } from "@/lib/api";

/** Hiring behavior settings (D6): what happens when a candidate's expired
 * assessment link asks for a re-issue (27c). Companion to the branding tab;
 * more hiring settings land here as they ship. */

const DEFAULT_STAGE_LIMIT = 7;
// the decision date the candidate status page promises, in days after applying
const DEFAULT_DECISION_WINDOW = 14;

type ReissueMode = "manual" | "auto";

const OPTIONS: { value: ReissueMode; title: string; description: string }[] = [
  {
    value: "manual",
    title: "Ask the team first",
    description:
      "Requests show up on the applicant for a recruiter to re-issue - nothing goes out automatically.",
  },
  {
    value: "auto",
    title: "Re-issue automatically, once",
    description:
      "The first request emails a fresh link right away; any further requests still need a recruiter. The lateness stays visible on the applicant either way.",
  },
];

export default function HiringSettingsPage() {
  const [mode, setMode] = useState<ReissueMode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // the company default screening questions: new jobs start with a copy
  const [defaults, setDefaults] = useState<ScreeningQuestion[] | null>(null);
  const [savingDefaults, setSavingDefaults] = useState(false);
  const [showScreeningProblems, setShowScreeningProblems] = useState(false);
  // the company default scorecard: new jobs copy it
  const [scorecard, setScorecard] = useState<ScorecardCriterion[] | null>(null);
  const [savingScorecard, setSavingScorecard] = useState(false);
  const [showBlank, setShowBlank] = useState(false);
  // the overdue threshold: typed text, last saved value, inline range error
  const [limit, setLimit] = useState("7");
  const [savedLimit, setSavedLimit] = useState(7);
  const [limitError, setLimitError] = useState<string | null>(null);
  // the decision window: same typed / saved / inline-error trio
  const [decisionWindow, setDecisionWindow] = useState(String(DEFAULT_DECISION_WINDOW));
  const [savedWindow, setSavedWindow] = useState(DEFAULT_DECISION_WINDOW);
  const [windowError, setWindowError] = useState<string | null>(null);
  const [savingWindow, setSavingWindow] = useState(false);

  useEffect(() => {
    companyApi
      .get()
      .then((company) => {
        setMode(company.settings.quiz_expired_reissue ?? "manual");
        const stored = company.settings.stage_limit_days ?? DEFAULT_STAGE_LIMIT;
        setSavedLimit(stored);
        setLimit(String(stored));
        const storedWindow = company.settings.decision_window_days ?? DEFAULT_DECISION_WINDOW;
        setSavedWindow(storedWindow);
        setDecisionWindow(String(storedWindow));
        setDefaults(company.screening_questions);
        setScorecard(company.scorecard_template ?? []);
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to load settings"),
      );
  }, []);

  async function pick(next: ReissueMode) {
    const previous = mode;
    setError(null);
    setNotice(null);
    setMode(next);
    try {
      await companyApi.updateSettings({
        quiz_expired_reissue: next === "manual" ? null : next,
      });
      setNotice("Saved");
    } catch (err) {
      setMode(previous);
      setError(err instanceof Error ? err.message : "Failed to save");
    }
  }

  async function saveLimit() {
    const value = Number(limit);
    setError(null);
    setNotice(null);
    if (limit.trim() === "" || !Number.isInteger(value) || value < 1 || value > 60) {
      setLimitError("Enter a whole number from 1 to 60.");
      return;
    }
    setLimitError(null);
    if (value === savedLimit) return;
    try {
      await companyApi.updateSettings({ stage_limit_days: value });
      setSavedLimit(value);
      setNotice("Saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    }
  }

  async function saveWindow() {
    const value = Number(decisionWindow);
    setError(null);
    setNotice(null);
    if (
      decisionWindow.trim() === "" ||
      !Number.isInteger(value) ||
      value < 1 ||
      value > 90
    ) {
      setWindowError("Enter a whole number from 1 to 90.");
      return;
    }
    setWindowError(null);
    if (value === savedWindow) return;
    setSavingWindow(true);
    try {
      // the default goes back as null so a later default change reaches it
      await companyApi.updateSettings({
        decision_window_days: value === DEFAULT_DECISION_WINDOW ? null : value,
      });
      setSavedWindow(value);
      setNotice("Saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSavingWindow(false);
    }
  }

  return (
    <section className="max-w-[680px] space-y-4">
      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
          {notice}
        </p>
      ) : null}

      <div className="card p-4">
        <h2 className="text-[13.5px] font-semibold">Pipeline</h2>
        <label htmlFor="stage-limit" className="mt-3 block text-[13px] font-medium">
          Flag a candidate as overdue after
        </label>
        <div className="mt-1.5 flex items-center gap-2">
          <input
            id="stage-limit"
            type="number"
            min={1}
            max={60}
            value={limit}
            aria-invalid={limitError !== null}
            aria-describedby={limitError ? "stage-limit-error stage-limit-help" : "stage-limit-help"}
            onChange={(event) => setLimit(event.target.value)}
            onBlur={saveLimit}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void saveLimit();
              }
            }}
            className="h-8 w-[72px] rounded-md border border-edge bg-surface px-2 font-mono text-[13px] outline-none focus:border-g400"
          />
          <span className="text-[13px] text-g600">days</span>
        </div>
        {limitError ? (
          <p id="stage-limit-error" className="mt-1.5 text-[12.5px] text-red-600 dark:text-red-400">
            {limitError}
          </p>
        ) : null}
        <p id="stage-limit-help" className="mt-2 text-[12.5px] leading-[18px] text-g500">
          Used for the Overdue tile, the Needs attention chip and the stalled-role queue item.
        </p>
      </div>

      <div className="card p-4">
        <h2 className="text-[13.5px] font-semibold">What candidates are promised</h2>
        <label htmlFor="decision-window" className="mt-3 block text-[13px] font-medium">
          Decision expected within
        </label>
        <div className="mt-1.5 flex items-center gap-2">
          <input
            id="decision-window"
            type="number"
            min={1}
            max={90}
            value={decisionWindow}
            aria-invalid={windowError !== null}
            aria-describedby={
              windowError
                ? "decision-window-error decision-window-scope decision-window-help"
                : "decision-window-scope decision-window-help"
            }
            onChange={(event) => setDecisionWindow(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void saveWindow();
              }
            }}
            className="h-8 w-[72px] rounded-md border border-edge bg-surface px-2 font-mono text-[13px] outline-none focus:border-g400"
          />
          <span className="text-[13px] text-g600">days of applying</span>
          {/* an explicit Save, never on blur: the window is a promise to
              new applicants, so changing it is a deliberate step */}
          <button
            type="button"
            disabled={savingWindow}
            aria-label="Save decision window"
            onClick={() => void saveWindow()}
            className="ml-1 inline-flex h-8 items-center justify-center rounded-md bg-inverse px-3 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
          >
            Save
          </button>
        </div>
        {windowError ? (
          <p
            id="decision-window-error"
            className="mt-1.5 text-[12.5px] text-red-600 dark:text-red-400"
          >
            {windowError}
          </p>
        ) : null}
        <p id="decision-window-scope" className="mt-2 text-[12.5px] leading-[18px] text-g600">
          Applies to people who apply from now on. Applicants already waiting keep their date.
        </p>
        <p id="decision-window-help" className="mt-2 text-[12.5px] leading-[18px] text-g500">
          The candidate status page shows this date. Change it for one candidate from their
          panel; once it passes without a decision the page says you are running late instead
          of showing an expired promise.
        </p>
        <p className="mt-3 text-[12.5px] leading-[18px] text-g500">
          Extra-time requests from the assessment intro always go to the team first: they show
          up in your queue and on the applicant, and you grant them from the review page.
        </p>
      </div>

      <div className="card p-4">
        <p className="text-[13.5px] font-semibold">Default screening questions</p>
        <p className="mt-1 text-[12.5px] leading-[18px] text-g500">
          New jobs start with these. Existing jobs keep their own list.
        </p>
        {defaults === null ? (
          <div aria-busy="true" className="mt-3 h-16 animate-pulse rounded-md bg-muted-fill" />
        ) : (
          <div className="mt-3">
            <ScreeningQuestionsEditor
              value={defaults}
              onChange={setDefaults}
              showProblems={showScreeningProblems}
            />
            <button
              type="button"
              disabled={savingDefaults}
              onClick={async () => {
                setError(null);
                setNotice(null);
                const problem = firstScreeningProblem(defaults);
                if (problem) {
                  setShowScreeningProblems(true);
                  setError(problem);
                  return;
                }
                setSavingDefaults(true);
                try {
                  const saved = await companyApi.updateSettings({ screening_questions: defaults });
                  setDefaults(saved.screening_questions);
                  setNotice("Saved");
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Failed to save");
                } finally {
                  setSavingDefaults(false);
                }
              }}
              className="mt-3 inline-flex h-8 items-center justify-center rounded-md bg-inverse px-3 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
            >
              Save default questions
            </button>
          </div>
        )}
      </div>

      <div className="card p-4">
        <h2 className="text-[13.5px] font-semibold">Default scorecard</h2>
        <p className="mt-1 text-[12.5px] leading-[18px] text-g500">
          The criteria reviewers rate. Existing jobs keep their own list.
        </p>
        {scorecard === null ? (
          <div aria-busy="true" className="mt-3 h-16 animate-pulse rounded-md bg-muted-fill" />
        ) : (
          <div className="mt-3">
            <ScorecardTemplateEditor
              value={scorecard}
              onChange={setScorecard}
              showBlank={showBlank}
              emptyHint="New jobs copy these criteria."
            />
            <button
              type="button"
              disabled={savingScorecard}
              onClick={async () => {
                setError(null);
                setNotice(null);
                if (hasBlankLabel(scorecard)) {
                  setShowBlank(true);
                  return;
                }
                setSavingScorecard(true);
                try {
                  const saved = await companyApi.updateSettings({ scorecard_template: scorecard });
                  setScorecard(saved.scorecard_template ?? scorecard);
                  setNotice("Saved");
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Failed to save");
                } finally {
                  setSavingScorecard(false);
                }
              }}
              className="mt-3 inline-flex h-8 items-center justify-center rounded-md bg-inverse px-3 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
            >
              Save default scorecard
            </button>
          </div>
        )}
      </div>

      <div className="card p-4">
        <p className="text-[13.5px] font-semibold">Expired assessment links</p>
        <p className="mt-1 text-[12.5px] leading-[18px] text-g500">
          When a candidate&apos;s link runs out and they ask for a new one from the expired
          screen.
        </p>
        {mode === null ? (
          <div aria-busy="true" className="mt-3 space-y-2">
            <div className="h-16 animate-pulse rounded-md bg-muted-fill" />
            <div className="h-16 animate-pulse rounded-md bg-muted-fill" />
          </div>
        ) : (
          <div role="radiogroup" aria-label="Expired-link re-issue" className="mt-3 space-y-2">
            {OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={mode === option.value}
                onClick={() => pick(option.value)}
                className={`block w-full rounded-md border p-3 text-left ${
                  mode === option.value
                    ? "border-accent bg-accent/5"
                    : "border-edge hover:bg-muted-fill"
                }`}
              >
                <span className="block text-[13.5px] font-medium">{option.title}</span>
                <span className="mt-0.5 block text-[12.5px] leading-[18px] text-g500">
                  {option.description}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
