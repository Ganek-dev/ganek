"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { ScorecardTemplateEditor, hasBlankLabel } from "@/components/ScorecardTemplateEditor";
import { UnsavedChangesGuard } from "@/components/UnsavedChangesGuard";
import {
  ScreeningQuestionsEditor,
  firstScreeningProblem,
  focusFirstScreeningProblem,
} from "@/components/ScreeningQuestionsEditor";
import { companyApi, type ScorecardCriterion, type ScreeningQuestion } from "@/lib/api";

/** Hiring behavior settings (D6): what happens when a candidate's expired
 * assessment link asks for a re-issue (27c). Companion to the branding tab;
 * more hiring settings land here as they ship.
 *
 * One save model: every card holds its edits until its own Save, shows
 * "Unsaved changes" with a Discard while it differs from what is stored, and
 * reports Saving / Saved / the error next to that Save, never at the top of
 * the page. Leaving with any dirty card asks first. */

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

type SaveStatus = { kind: "saving" } | { kind: "saved" } | { kind: "error"; message: string } | null;

const SAVE_BUTTON =
  "inline-flex h-8 items-center justify-center rounded-md bg-inverse px-3 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50";

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Failed to save";
}

/** The card title row: the heading, and "Unsaved changes" while the card
 * differs from what is stored. */
function CardHeader({ id, title, dirty }: { id: string; title: string; dirty: boolean }) {
  return (
    <div className="flex min-h-5 flex-wrap items-center justify-between gap-2">
      <h2 id={id} className="card-title">
        {title}
      </h2>
      {dirty ? (
        <span className="text-[12.5px] font-medium text-amber-700 dark:text-amber-300">
          Unsaved changes
        </span>
      ) : null}
    </div>
  );
}

/** Save, Discard and the card's own status, on one row that never changes
 * height. Save is enabled only while there is something to save. */
function CardFooter({
  saveLabel,
  saveName,
  dirty,
  ready,
  status,
  onSave,
  onDiscard,
}: {
  saveLabel: string;
  saveName: string;
  dirty: boolean;
  ready: boolean;
  status: SaveStatus;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const saving = status?.kind === "saving";
  return (
    <div className="mt-3 flex min-h-8 flex-wrap items-center gap-3">
      <button
        type="button"
        aria-label={saveName}
        disabled={!ready || !dirty || saving}
        onClick={onSave}
        className={SAVE_BUTTON}
      >
        {saveLabel}
      </button>
      {dirty && !saving ? (
        <button
          type="button"
          aria-label={`Discard ${saveName.replace(/^Save /, "")} changes`}
          onClick={onDiscard}
          className="text-[12.5px] font-medium text-g700 underline underline-offset-2 hover:text-foreground"
        >
          Discard
        </button>
      ) : null}
      <span role="status" className="text-[12.5px] text-emerald-700 dark:text-emerald-400">
        {status?.kind === "saving" ? "Saving..." : status?.kind === "saved" ? "Saved" : ""}
      </span>
      {status?.kind === "error" ? (
        <span role="alert" className="text-[12.5px] text-red-600 dark:text-red-400">
          {status.message}
        </span>
      ) : null}
    </div>
  );
}

export default function HiringSettingsPage() {
  const [loadError, setLoadError] = useState<string | null>(null);
  // expired-link re-issue: picked option and the stored one
  const [mode, setMode] = useState<ReissueMode | null>(null);
  const [savedMode, setSavedMode] = useState<ReissueMode | null>(null);
  const [modeStatus, setModeStatus] = useState<SaveStatus>(null);
  // the company default screening questions: new jobs start with a copy
  const [defaults, setDefaults] = useState<ScreeningQuestion[] | null>(null);
  const [savedDefaults, setSavedDefaults] = useState<ScreeningQuestion[] | null>(null);
  const [defaultsStatus, setDefaultsStatus] = useState<SaveStatus>(null);
  const [showScreeningProblems, setShowScreeningProblems] = useState(false);
  // the company default scorecard: new jobs copy it
  const [scorecard, setScorecard] = useState<ScorecardCriterion[] | null>(null);
  const [savedScorecard, setSavedScorecard] = useState<ScorecardCriterion[] | null>(null);
  const [scorecardStatus, setScorecardStatus] = useState<SaveStatus>(null);
  const [showBlank, setShowBlank] = useState(false);
  // the overdue threshold: typed text, last saved value, inline range error
  const [limit, setLimit] = useState(String(DEFAULT_STAGE_LIMIT));
  const [savedLimit, setSavedLimit] = useState<number | null>(null);
  const [limitError, setLimitError] = useState<string | null>(null);
  const [limitStatus, setLimitStatus] = useState<SaveStatus>(null);
  // the decision window: same typed / saved / inline-error trio
  const [decisionWindow, setDecisionWindow] = useState(String(DEFAULT_DECISION_WINDOW));
  const [savedWindow, setSavedWindow] = useState(DEFAULT_DECISION_WINDOW);
  const [windowError, setWindowError] = useState<string | null>(null);
  const [windowStatus, setWindowStatus] = useState<SaveStatus>(null);

  useEffect(() => {
    companyApi
      .get()
      .then((company) => {
        const storedMode = company.settings.quiz_expired_reissue ?? "manual";
        setMode(storedMode);
        setSavedMode(storedMode);
        const stored = company.settings.stage_limit_days ?? DEFAULT_STAGE_LIMIT;
        setSavedLimit(stored);
        setLimit(String(stored));
        const storedWindow = company.settings.decision_window_days ?? DEFAULT_DECISION_WINDOW;
        setSavedWindow(storedWindow);
        setDecisionWindow(String(storedWindow));
        setDefaults(company.screening_questions);
        setSavedDefaults(company.screening_questions);
        setScorecard(company.scorecard_template ?? []);
        setSavedScorecard(company.scorecard_template ?? []);
      })
      .catch((err: unknown) =>
        setLoadError(err instanceof Error ? err.message : "Failed to load settings"),
      );
  }, []);

  const limitDirty = savedLimit !== null && limit !== String(savedLimit);
  const modeDirty = savedMode !== null && mode !== savedMode;
  const defaultsDirty =
    savedDefaults !== null && JSON.stringify(defaults) !== JSON.stringify(savedDefaults);
  const scorecardDirty =
    savedScorecard !== null && JSON.stringify(scorecard) !== JSON.stringify(savedScorecard);
  const windowDirty = decisionWindow !== String(savedWindow);
  const anyDirty = limitDirty || modeDirty || defaultsDirty || scorecardDirty || windowDirty;

  // read at the moment of leaving, so cards put back to their saved values
  // never prompt
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = anyDirty;
  }, [anyDirty]);
  const isDirty = useCallback(() => dirtyRef.current, []);

  async function saveMode() {
    if (mode === null) return;
    setModeStatus({ kind: "saving" });
    try {
      await companyApi.updateSettings({
        quiz_expired_reissue: mode === "manual" ? null : mode,
      });
      setSavedMode(mode);
      setModeStatus({ kind: "saved" });
    } catch (err) {
      setModeStatus({ kind: "error", message: errorMessage(err) });
    }
  }

  async function saveLimit() {
    const value = Number(limit);
    if (limit.trim() === "" || !Number.isInteger(value) || value < 1 || value > 60) {
      setLimitStatus(null);
      setLimitError("Enter a whole number from 1 to 60.");
      return;
    }
    setLimitError(null);
    if (value === savedLimit) return;
    setLimitStatus({ kind: "saving" });
    try {
      await companyApi.updateSettings({ stage_limit_days: value });
      setSavedLimit(value);
      setLimit(String(value));
      setLimitStatus({ kind: "saved" });
    } catch (err) {
      setLimitStatus({ kind: "error", message: errorMessage(err) });
    }
  }

  async function saveWindow() {
    const value = Number(decisionWindow);
    if (
      decisionWindow.trim() === "" ||
      !Number.isInteger(value) ||
      value < 1 ||
      value > 90
    ) {
      setWindowStatus(null);
      setWindowError("Enter a whole number from 1 to 90.");
      return;
    }
    setWindowError(null);
    if (value === savedWindow) return;
    setWindowStatus({ kind: "saving" });
    try {
      // the default goes back as null so a later default change reaches it
      await companyApi.updateSettings({
        decision_window_days: value === DEFAULT_DECISION_WINDOW ? null : value,
      });
      setSavedWindow(value);
      setDecisionWindow(String(value));
      setWindowStatus({ kind: "saved" });
    } catch (err) {
      setWindowStatus({ kind: "error", message: errorMessage(err) });
    }
  }

  async function saveDefaults() {
    if (defaults === null) return;
    if (firstScreeningProblem(defaults)) {
      // the message sits at the marked field; focus goes there, nothing repeats it
      flushSync(() => {
        setShowScreeningProblems(true);
        setDefaultsStatus(null);
      });
      focusFirstScreeningProblem();
      return;
    }
    setDefaultsStatus({ kind: "saving" });
    try {
      const saved = await companyApi.updateSettings({ screening_questions: defaults });
      setDefaults(saved.screening_questions);
      setSavedDefaults(saved.screening_questions);
      setDefaultsStatus({ kind: "saved" });
    } catch (err) {
      setDefaultsStatus({ kind: "error", message: errorMessage(err) });
    }
  }

  async function saveScorecard() {
    if (scorecard === null) return;
    if (hasBlankLabel(scorecard)) {
      setShowBlank(true);
      setScorecardStatus(null);
      return;
    }
    setScorecardStatus({ kind: "saving" });
    try {
      const saved = await companyApi.updateSettings({ scorecard_template: scorecard });
      const next = saved.scorecard_template ?? scorecard;
      setScorecard(next);
      setSavedScorecard(next);
      setScorecardStatus({ kind: "saved" });
    } catch (err) {
      setScorecardStatus({ kind: "error", message: errorMessage(err) });
    }
  }

  return (
    <section className="max-w-[680px] space-y-4">
      <UnsavedChangesGuard isDirty={isDirty} />
      {loadError ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {loadError}
        </p>
      ) : null}

      <section aria-labelledby="hiring-pipeline-title" className="card p-4">
        <CardHeader id="hiring-pipeline-title" title="Pipeline" dirty={limitDirty} />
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
            disabled={savedLimit === null}
            aria-invalid={limitError !== null}
            aria-describedby={
              limitError
                ? "stage-limit-error stage-limit-scope stage-limit-help"
                : "stage-limit-scope stage-limit-help"
            }
            onChange={(event) => {
              setLimit(event.target.value);
              setLimitStatus(null);
            }}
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
        <p id="stage-limit-scope" className="mt-2 text-[12.5px] leading-[18px] text-g600">
          Applies right away to all jobs and current applicants.
        </p>
        <p id="stage-limit-help" className="mt-1 text-[12.5px] leading-[18px] text-g500">
          Used for the Overdue tile, the Needs attention chip and the stalled-role queue item.
        </p>
        <CardFooter
          saveLabel="Save"
          saveName="Save overdue threshold"
          dirty={limitDirty}
          ready={savedLimit !== null}
          status={limitStatus}
          onSave={() => void saveLimit()}
          onDiscard={() => {
            if (savedLimit !== null) setLimit(String(savedLimit));
            setLimitError(null);
            setLimitStatus(null);
          }}
        />
      </section>

      <section aria-labelledby="hiring-promise-title" className="card p-4">
        <CardHeader
          id="hiring-promise-title"
          title="What candidates are promised"
          dirty={windowDirty}
        />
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
            onChange={(event) => {
              setDecisionWindow(event.target.value);
              setWindowStatus(null);
            }}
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
            disabled={windowStatus?.kind === "saving"}
            aria-label="Save decision window"
            onClick={() => void saveWindow()}
            className={`ml-1 ${SAVE_BUTTON}`}
          >
            Save
          </button>
          <span role="status" className="text-[12.5px] text-emerald-700 dark:text-emerald-400">
            {windowStatus?.kind === "saving"
              ? "Saving..."
              : windowStatus?.kind === "saved"
                ? "Saved"
                : ""}
          </span>
        </div>
        {windowError ? (
          <p
            id="decision-window-error"
            className="mt-1.5 text-[12.5px] text-red-600 dark:text-red-400"
          >
            {windowError}
          </p>
        ) : null}
        {windowStatus?.kind === "error" ? (
          <p role="alert" className="mt-1.5 text-[12.5px] text-red-600 dark:text-red-400">
            {windowStatus.message}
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
      </section>

      <section aria-labelledby="hiring-screening-title" className="card p-4">
        <CardHeader
          id="hiring-screening-title"
          title="Default screening questions"
          dirty={defaultsDirty}
        />
        <p className="mt-1 text-[12.5px] leading-[18px] text-g500">
          New jobs start with these. Existing jobs keep their own list.
        </p>
        {defaults === null ? (
          <div aria-busy="true" className="mt-3 h-16 animate-pulse rounded-md bg-muted-fill" />
        ) : (
          <div className="mt-3">
            <ScreeningQuestionsEditor
              value={defaults}
              onChange={(next) => {
                setDefaults(next);
                setDefaultsStatus(null);
              }}
              showProblems={showScreeningProblems}
            />
          </div>
        )}
        <CardFooter
          saveLabel="Save default questions"
          saveName="Save default questions"
          dirty={defaultsDirty}
          ready={defaults !== null}
          status={defaultsStatus}
          onSave={() => void saveDefaults()}
          onDiscard={() => {
            setDefaults(savedDefaults);
            setShowScreeningProblems(false);
            setDefaultsStatus(null);
          }}
        />
      </section>

      <section aria-labelledby="hiring-scorecard-title" className="card p-4">
        <CardHeader
          id="hiring-scorecard-title"
          title="Default scorecard"
          dirty={scorecardDirty}
        />
        <p className="mt-1 text-[12.5px] leading-[18px] text-g500">
          New jobs copy these. Reviewers rate each criterion from 1 to 4 in their portal.
          Existing jobs keep their own list.
        </p>
        {scorecard === null ? (
          <div aria-busy="true" className="mt-3 h-16 animate-pulse rounded-md bg-muted-fill" />
        ) : (
          <div className="mt-3">
            <ScorecardTemplateEditor
              value={scorecard}
              onChange={(next) => {
                setScorecard(next);
                setScorecardStatus(null);
              }}
              showBlank={showBlank}
              emptyHint="No criteria yet."
            />
          </div>
        )}
        <CardFooter
          saveLabel="Save default scorecard"
          saveName="Save default scorecard"
          dirty={scorecardDirty}
          ready={scorecard !== null}
          status={scorecardStatus}
          onSave={() => void saveScorecard()}
          onDiscard={() => {
            setScorecard(savedScorecard);
            setShowBlank(false);
            setScorecardStatus(null);
          }}
        />
      </section>

      <section aria-labelledby="hiring-reissue-title" className="card p-4">
        <CardHeader
          id="hiring-reissue-title"
          title="Expired assessment links"
          dirty={modeDirty}
        />
        <p className="mt-1 text-[12.5px] leading-[18px] text-g500">
          When a candidate&apos;s link runs out and they ask for a new one from the expired
          screen.
        </p>
        {/* the options render while loading too (none picked, disabled), so
            the card keeps its height when the stored choice arrives */}
        <div
          role="radiogroup"
          aria-label="Expired-link re-issue"
          aria-describedby="reissue-scope"
          aria-busy={mode === null ? true : undefined}
          className="mt-3 space-y-2"
        >
          {OPTIONS.map((option) => (
            <label
              key={option.value}
              className={`block w-full rounded-md border p-3 text-left ${
                mode === null ? "cursor-default opacity-60" : "cursor-pointer"
              } ${
                mode === option.value
                  ? "border-accent bg-accent/5"
                  : "border-edge hover:bg-muted-fill"
              }`}
            >
              <input
                type="radio"
                name="hiring-reissue"
                value={option.value}
                checked={mode === option.value}
                disabled={mode === null}
                onChange={() => {
                  setMode(option.value);
                  setModeStatus(null);
                }}
                className="sr-only"
              />
              <span className="block text-[13.5px] font-medium">{option.title}</span>
              <span className="mt-0.5 block text-[12.5px] leading-[18px] text-g500">
                {option.description}
              </span>
            </label>
          ))}
        </div>
        <p id="reissue-scope" className="mt-2 text-[12.5px] leading-[18px] text-g600">
          Applies to every job from the next expired link.
        </p>
        <CardFooter
          saveLabel="Save"
          saveName="Save link re-issue"
          dirty={modeDirty}
          ready={mode !== null}
          status={modeStatus}
          onSave={() => void saveMode()}
          onDiscard={() => {
            setMode(savedMode);
            setModeStatus(null);
          }}
        />
      </section>
    </section>
  );
}
