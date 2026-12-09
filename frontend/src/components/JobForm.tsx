"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { Bold, ChevronRight, ExternalLink, Heading2, Italic, Link2, List, X } from "lucide-react";

import { ApiError, questionnaires, questions, team } from "@/lib/api";
import { locationPolicyHint } from "@/lib/location-policy";
import { ScorecardTemplateEditor, hasBlankLabel } from "@/components/ScorecardTemplateEditor";
import {
  ScreeningQuestionsEditor,
  firstScreeningProblem,
  focusFirstScreeningProblem,
} from "@/components/ScreeningQuestionsEditor";
import { UnsavedChangesGuard } from "@/components/UnsavedChangesGuard";
import {
  CHECKED_FIELDS,
  COMMON_CURRENCIES,
  FIELD_NAMES,
  fieldErrorsFrom422,
  jobFieldProblems,
  plainServerMessage,
  todayIso,
  type CheckedField,
  type FieldErrors,
} from "@/components/job-form-checks";
import { Switch } from "@/components/ui/switch";
import type {
  ScorecardCriterion,
  ScreeningQuestion,
  Difficulty,
  EmploymentType,
  JobInput,
  JobOut,
  QuestionnaireListOut,
  QuizConfig,
  QuizMatch,
  RemotePolicy,
  SalaryPeriod,
  Seniority,
  TeamUser,
} from "@/lib/api";

/** Job form, handoff screen 08: two-column layout with a fields card and a
 * right rail holding the Skills assessment card (toggle, difficulty chips,
 * segmented per-question timer). The fields card reads top-down the way a
 * candidate does (title, place, description, tags), then the headed Pay and
 * Posting details groups, then a folded Team only group (owner, internal
 * note). Questionnaire attach lands with D4. */

const DIFFICULTIES: Difficulty[] = [1, 2, 3, 4, 5];
const TIMER_PRESETS = [20, 25, 30, 45, 60];
const DEFAULT_QUESTION_COUNT = 6;

/** Cache key for one match lookup: the effective quiz tags plus the allowed levels. */
function matchKey(tags: string[], difficulties: Difficulty[]): string {
  return JSON.stringify({ tags, difficulties: [...difficulties].sort() });
}

/** The match line's numbers, from one lookup and the form's current asks.
 * ``served`` is how many a candidate would actually get: the pool when it is
 * smaller than the Questions count (the engine never pads). */
export function describeMatch(
  match: QuizMatch,
  wanted: number,
  timeLimit: number | null,
): { served: number; minutes: number; easy: number; medium: number; hard: number } {
  const served = Math.min(wanted, match.total);
  const perQuestion =
    timeLimit ?? (match.total > 0 ? match.time_limit_seconds_total / match.total : 0);
  const minutes = served > 0 ? Math.max(1, Math.round((served * perQuestion) / 60)) : 0;
  const at = (level: number) => match.by_difficulty[String(level)] ?? 0;
  return {
    served,
    minutes,
    easy: at(1) + at(2),
    medium: at(3),
    hard: at(4) + at(5),
  };
}

/** "N of M matching questions, about X min, mix ..." plus the amber line
 * when the pool is smaller than the Questions count. */
function MatchLine({
  match,
  wanted,
  timeLimit,
}: {
  match: QuizMatch;
  wanted: number;
  timeLimit: number | null;
}) {
  const shape = describeMatch(match, wanted, timeLimit);
  return (
    <>
      <p className="font-mono text-[11px] text-g500">
        {shape.served} of {match.total} matching questions · about {shape.minutes} min · mix{" "}
        {shape.easy} easy · {shape.medium} medium · {shape.hard} hard
      </p>
      {match.total < wanted ? (
        <p className="text-xs leading-[18px] text-amber-700 dark:text-amber-400">
          Only {match.total} match, fewer than the {wanted} asked for: every candidate gets the
          same {match.total}. Add tags or allow more levels for a bigger pool.
        </p>
      ) : null}
    </>
  );
}

/** Chip input shared by the job tags and the quiz's own tags: Enter or a
 * comma adds the draft, Backspace on an empty draft removes the last chip. */
function TagChipInput({
  labelledBy,
  tags,
  onChange,
  placeholder,
  removeLabel,
  describedBy,
}: {
  labelledBy: string;
  tags: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  removeLabel: (tag: string) => string;
  describedBy?: string;
}) {
  const [draft, setDraft] = useState("");

  function add(raw: string) {
    const tag = raw.trim().toLowerCase();
    if (tag === "") return;
    if (!tags.includes(tag)) onChange([...tags, tag]);
    setDraft("");
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      add(draft);
    } else if (event.key === "Backspace" && draft === "" && tags.length > 0) {
      onChange(tags.slice(0, -1));
    }
  }

  return (
    <div
      data-field
      className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border border-edge px-2 py-1.5"
    >
      {tags.map((tag) => (
        <span
          key={tag}
          className="inline-flex h-6 items-center gap-1.5 rounded-[7px] bg-muted-fill px-2 font-mono text-[11.5px] text-g700"
        >
          {tag}
          <button
            type="button"
            aria-label={removeLabel(tag)}
            onClick={() => onChange(tags.filter((t) => t !== tag))}
            className="text-g500 hover:text-g700"
          >
            <X aria-hidden className="h-[11px] w-[11px]" />
          </button>
        </span>
      ))}
      <input
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        placeholder={placeholder}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => add(draft)}
        className="h-6 min-w-[90px] flex-1 bg-transparent px-1 text-[13px]"
      />
    </div>
  );
}

const REMOTE_POLICIES: { value: RemotePolicy; label: string }[] = [
  { value: "onsite", label: "On-site" },
  { value: "hybrid", label: "Hybrid" },
  { value: "remote", label: "Remote" },
];

const EMPLOYMENT_TYPES: { value: EmploymentType; label: string }[] = [
  { value: "full_time", label: "Full-time" },
  { value: "part_time", label: "Part-time" },
  { value: "contract", label: "Contract" },
  { value: "internship", label: "Internship" },
];

const SENIORITIES: { value: Seniority; label: string }[] = [
  { value: "intern", label: "Intern" },
  { value: "junior", label: "Junior" },
  { value: "mid", label: "Mid-level" },
  { value: "senior", label: "Senior" },
  { value: "lead", label: "Lead" },
  { value: "principal", label: "Principal" },
];

/** ISO 639-1 codes offered for the posting language; a stored code outside
 * the list is kept as an extra option. */
const LANGUAGES: { value: string; label: string }[] = [
  { value: "en", label: "English" },
  { value: "de", label: "German" },
  { value: "fr", label: "French" },
  { value: "es", label: "Spanish" },
  { value: "it", label: "Italian" },
  { value: "nl", label: "Dutch" },
  { value: "pl", label: "Polish" },
  { value: "pt", label: "Portuguese" },
  { value: "sv", label: "Swedish" },
  { value: "da", label: "Danish" },
  { value: "fi", label: "Finnish" },
  { value: "no", label: "Norwegian" },
  { value: "cs", label: "Czech" },
  { value: "uk", label: "Ukrainian" },
];

const SALARY_PERIODS: { value: SalaryPeriod; label: string }[] = [
  { value: "year", label: "per year" },
  { value: "month", label: "per month" },
  { value: "week", label: "per week" },
  { value: "day", label: "per day" },
  { value: "hour", label: "per hour" },
];

/** What the folded "Team only" group holds, so a saved owner or note is not
 * hidden by the fold. Candidates never see either field. */
export function teamOnlySummary(ownerSet: boolean, noteSet: boolean): string {
  const parts = [ownerSet ? "owner set" : null, noteSet ? "has a note" : null].filter(
    (part): part is string => part !== null,
  );
  if (parts.length === 0) return "Owner and internal note. Never shown to candidates.";
  const joined = parts.join(", ");
  return `${joined[0].toUpperCase()}${joined.slice(1)}. Never shown to candidates.`;
}

const inputCls =
  "h-9 w-full rounded-md border border-edge bg-transparent px-3 text-sm focus:border-g400";
const labelCls = "text-[13.5px] font-medium";
const invalidCls = " border-red-500 dark:border-red-400";
const fieldErrorCls = "text-xs leading-[18px] text-red-600 dark:text-red-400";

/** Every named field of the form as one string, for the unsaved-changes
 * comparison against the values the form started with. */
function serializeFields(form: HTMLFormElement): string {
  return JSON.stringify(
    Array.from(new FormData(form).entries(), ([name, value]) => [name, String(value)]),
  );
}

function ToolbarButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] text-g700 hover:bg-divider"
    >
      {children}
    </button>
  );
}

export function JobForm({
  initial,
  submitLabel,
  onSubmit,
  rail,
  defaultScreening,
  cancelHref,
}: {
  initial?: JobOut;
  submitLabel: string;
  onSubmit: (values: JobInput) => Promise<void>;
  /** Extra right-rail content (e.g. the Status card on the edit page). The
   * function form is told whether the form holds unsaved edits. */
  rail?: React.ReactNode | ((form: { dirty: boolean }) => React.ReactNode);
  /** Where Cancel goes. The leave warning asks first when there are unsaved
   * edits. No Cancel without it. */
  cancelHref?: string;
  /** The company's default screening questions: a new job starts from a copy
   * of them, and "Reset to company defaults" restores them. */
  defaultScreening?: ScreeningQuestion[];
}) {
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  // the scorecard is edited on existing jobs only; a new job omits it so the
  // server copies the company default
  const [scorecard, setScorecard] = useState<ScorecardCriterion[]>(
    initial?.scorecard_template ?? [],
  );
  const [showBlank, setShowBlank] = useState(false);
  const [screening, setScreening] = useState<ScreeningQuestion[]>(
    initial?.screening_questions ?? defaultScreening ?? [],
  );
  const [showScreeningProblems, setShowScreeningProblems] = useState(false);
  const [busy, setBusy] = useState(false);
  // tracked only for the location vs remote policy hint; the submit still reads FormData
  const [location, setLocation] = useState(initial?.location ?? "");
  const [remotePolicy, setRemotePolicy] = useState<RemotePolicy>(
    initial?.remote_policy ?? "onsite",
  );
  const policyHint = locationPolicyHint(location, remotePolicy);
  const [closesOn, setClosesOn] = useState(initial?.closes_at?.slice(0, 10) ?? "");
  const [teammates, setTeammates] = useState<TeamUser[]>([]);
  // only for the folded "Team only" summary; the submit still reads FormData
  const [ownerSet, setOwnerSet] = useState(Boolean(initial?.owner_user_id));
  const [noteSet, setNoteSet] = useState(Boolean(initial?.internal_note?.trim()));
  const teamOnlyHint = teamOnlySummary(ownerSet, noteSet);
  const languageOptions =
    initial?.language && !LANGUAGES.some((l) => l.value === initial.language)
      ? [...LANGUAGES, { value: initial.language, label: initial.language }]
      : LANGUAGES;
  const [tags, setTags] = useState<string[]>(initial?.tags ?? []);
  const [quizEnabled, setQuizEnabled] = useState(initial?.quiz_config.enabled ?? false);
  // empty = the quiz draws from the job's own tags (what the server does too)
  const [quizTags, setQuizTags] = useState<string[]>(initial?.quiz_config.tags ?? []);
  const [questionCount, setQuestionCount] = useState<number>(
    initial?.quiz_config.question_count ?? DEFAULT_QUESTION_COUNT,
  );
  // null = the lookup failed; undefined (absent) = not fetched yet
  const [matchCache, setMatchCache] = useState<Record<string, QuizMatch | null>>({});
  const [difficulties, setDifficulties] = useState<Difficulty[]>(
    initial?.quiz_config.difficulties ?? [],
  );
  const [timeLimit, setTimeLimit] = useState<number | null>(
    initial ? initial.quiz_config.time_limit_seconds : 20,
  );
  const [questionnaireId, setQuestionnaireId] = useState<string | null>(
    initial?.quiz_config.questionnaire_id ?? null,
  );
  const [availableQuestionnaires, setAvailableQuestionnaires] = useState<
    QuestionnaireListOut[] | null
  >(null);
  const [mixCache, setMixCache] = useState<
    Record<string, { easy: number; medium: number; hard: number; total: number; seconds: number }>
  >({});
  const descriptionRef = useRef<HTMLTextAreaElement>(null);

  // Unsaved-changes tracking against the starting values. Nothing is stored
  // in the browser (owner decision 2026-12-07): this only feeds the leave
  // warning and the "Save changes first" lock on the Status card. State-held
  // values compare during render; the uncontrolled fields compare against a
  // snapshot of the form taken on mount, re-read on every edit.
  const formRef = useRef<HTMLFormElement>(null);
  const baselineFields = useRef<string | null>(null);
  const stateSnapshot = JSON.stringify({
    tags,
    quizTags,
    screening,
    scorecard,
    quizEnabled,
    difficulties: [...difficulties].sort(),
    timeLimit,
    questionnaireId,
  });
  const [baselineState] = useState(stateSnapshot);
  const stateDirty = stateSnapshot !== baselineState;
  const stateDirtyRef = useRef(false);
  const [fieldsDirty, setFieldsDirty] = useState(false);
  const dirty = stateDirty || fieldsDirty;

  useEffect(() => {
    if (formRef.current) baselineFields.current = serializeFields(formRef.current);
  }, []);
  useEffect(() => {
    stateDirtyRef.current = stateDirty;
  }, [stateDirty]);

  const fieldsChanged = useCallback(
    () =>
      formRef.current !== null &&
      baselineFields.current !== null &&
      serializeFields(formRef.current) !== baselineFields.current,
    [],
  );
  // read at the moment of leaving, so it never lags behind the last keystroke
  const isDirty = useCallback(() => stateDirtyRef.current || fieldsChanged(), [fieldsChanged]);
  const syncFieldsDirty = () => setFieldsDirty(fieldsChanged());

  /** Shows the inline messages and moves focus to the first field named. */
  function showFieldErrors(errors: FieldErrors) {
    setFieldErrors(errors);
    const first = CHECKED_FIELDS.find((name) => errors[name]);
    const element = first ? formRef.current?.elements.namedItem(first) : null;
    if (element instanceof HTMLElement) element.focus();
  }

  /** An edit to a field clears its message; the rest wait for the next save. */
  function onFormInput(event: React.FormEvent<HTMLFormElement>) {
    syncFieldsDirty();
    const name = (event.target as HTMLInputElement).name as CheckedField;
    if (fieldErrors[name]) {
      setFieldErrors((current) => {
        const next = { ...current };
        delete next[name];
        return next;
      });
    }
  }

  /** aria wiring and border for a field that may carry an inline message. */
  function invalidProps(name: CheckedField, describedBy?: string) {
    const invalid = Boolean(fieldErrors[name]);
    const ids = [invalid ? `${name}-error` : null, describedBy].filter(Boolean).join(" ");
    return {
      "aria-invalid": invalid || undefined,
      "aria-describedby": ids === "" ? undefined : ids,
    };
  }

  function fieldError(name: CheckedField) {
    const message = fieldErrors[name];
    return message ? (
      <span id={`${name}-error`} className={fieldErrorCls}>
        {message}
      </span>
    ) : null;
  }

  const closesInPast = closesOn !== "" && closesOn < todayIso();
  const invalidNames = CHECKED_FIELDS.filter((name) => fieldErrors[name]).map(
    (name) => FIELD_NAMES[name],
  );

  // Owner picker: active teammates; best-effort, the field stays optional
  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => team.list())
      .then((users) => {
        if (!cancelled && Array.isArray(users)) {
          setTeammates(users.filter((user) => user.is_active));
        }
      })
      .catch(() => {
        // no options beyond the current owner; the form still submits
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load the list once the assessment section is expanded - populates the picker
  // and lets us look up the attached one by name without another fetch.
  useEffect(() => {
    if (!quizEnabled || availableQuestionnaires !== null) return;
    questionnaires
      .list()
      .then(setAvailableQuestionnaires)
      .catch(() => setAvailableQuestionnaires([]));
  }, [quizEnabled, availableQuestionnaires]);

  // Fetch the difficulty mix for the attached questionnaire once; cache by
  // id so switching between attach targets doesn't re-fetch every time. All
  // state updates live inside the resolve promise handler (lint rule
  // `react-hooks/set-state-in-effect`).
  useEffect(() => {
    if (questionnaireId === null) return;
    if (mixCache[questionnaireId] !== undefined) return;
    const attached = availableQuestionnaires?.find((q) => q.id === questionnaireId);
    if (!attached) return;
    let cancelled = false;
    const refs = attached.question_refs;
    const total = refs.length;
    const fetchMix = total === 0 ? Promise.resolve([]) : questions.resolve(refs);
    fetchMix
      .then((rows) => {
        if (cancelled) return;
        setMixCache((current) => ({
          ...current,
          [questionnaireId]: {
            easy: rows.filter((r) => r.difficulty <= 2).length,
            medium: rows.filter((r) => r.difficulty === 3).length,
            hard: rows.filter((r) => r.difficulty >= 4).length,
            total,
            seconds: rows.reduce((sum, r) => sum + r.time_limit_seconds, 0),
          },
        }));
      })
      .catch(() => {
        // best-effort - the card falls back to the "no mix yet" branch
      });
    return () => {
      cancelled = true;
    };
  }, [questionnaireId, availableQuestionnaires, mixCache]);

  // Count what the bank can serve for the current tags and levels. Cached by
  // key so toggling a chip back and forth does not refetch; state updates
  // live inside the promise handlers (lint rule `react-hooks/set-state-in-effect`).
  const effectiveQuizTags = quizTags.length > 0 ? quizTags : tags;
  const currentMatchKey = matchKey(effectiveQuizTags, difficulties);
  useEffect(() => {
    if (!quizEnabled || questionnaireId !== null || effectiveQuizTags.length === 0) return;
    if (matchCache[currentMatchKey] !== undefined) return;
    let cancelled = false;
    questions
      .match({ tags: effectiveQuizTags, difficulties })
      .then((result) => {
        if (cancelled) return;
        setMatchCache((current) => ({ ...current, [currentMatchKey]: result }));
      })
      .catch(() => {
        if (cancelled) return;
        setMatchCache((current) => ({ ...current, [currentMatchKey]: null }));
      });
    return () => {
      cancelled = true;
    };
  }, [quizEnabled, questionnaireId, effectiveQuizTags, difficulties, currentMatchKey, matchCache]);
  const match = effectiveQuizTags.length === 0 ? undefined : matchCache[currentMatchKey];

  const attachedQuestionnaire =
    questionnaireId === null
      ? null
      : (availableQuestionnaires?.find((q) => q.id === questionnaireId) ?? null);
  const attachedMix = questionnaireId === null ? null : (mixCache[questionnaireId] ?? null);

  const timerOptions: { value: number | null; label: string }[] = TIMER_PRESETS.map(
    (seconds) => ({ value: seconds, label: `${seconds}s` }),
  );
  if (timeLimit === null || !TIMER_PRESETS.includes(timeLimit)) {
    timerOptions.push(
      timeLimit === null
        ? { value: null, label: "Per question (bank default)" }
        : { value: timeLimit, label: `${timeLimit}s` },
    );
  }

  function wrapSelection(before: string, after: string, placeholder: string) {
    const textarea = descriptionRef.current;
    if (!textarea) return;
    const { selectionStart, selectionEnd, value } = textarea;
    const selected = value.slice(selectionStart, selectionEnd) || placeholder;
    const next =
      value.slice(0, selectionStart) + before + selected + after + value.slice(selectionEnd);
    textarea.value = next;
    textarea.focus();
    const cursor = selectionStart + before.length + selected.length;
    textarea.setSelectionRange(selectionStart + before.length, cursor);
    // a programmatic edit fires no input event
    syncFieldsDirty();
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (initial && hasBlankLabel(scorecard)) {
      setShowBlank(true);
      return;
    }
    // the server would 422 the whole job; say which question before the round trip
    if (firstScreeningProblem(screening)) {
      // the message sits at the marked field; focus goes there, nothing repeats it
      const form = event.currentTarget;
      flushSync(() => setShowScreeningProblems(true));
      focusFirstScreeningProblem(form);
      return;
    }
    const data = new FormData(event.currentTarget);
    const problems = jobFieldProblems(data);
    if (Object.keys(problems).length > 0) {
      showFieldErrors(problems);
      return;
    }
    setFieldErrors({});
    setBusy(true);
    const str = (name: string) => String(data.get(name) ?? "").trim();
    const num = (name: string) => (str(name) === "" ? null : Number(str(name)));
    try {
      const quiz_config: QuizConfig = {
        enabled: quizEnabled,
        tags: quizTags.length > 0 ? quizTags : null,
        question_count: Number(str("quiz_question_count") || String(DEFAULT_QUESTION_COUNT)),
        include_company_questions: true,
        time_limit_seconds: timeLimit,
        difficulties: difficulties.length > 0 ? [...difficulties].sort() : null,
        // excludes are managed from the quiz preview panel; carry them through
        exclude_ids: initial?.quiz_config.exclude_ids ?? [],
        questionnaire_id: questionnaireId,
      };
      await onSubmit({
        title: str("title"),
        description_md: str("description_md"),
        location: str("location"),
        remote_policy: str("remote_policy") as RemotePolicy,
        employment_type: str("employment_type") as EmploymentType,
        salary_min: num("salary_min"),
        salary_max: num("salary_max"),
        salary_currency:
          str("salary_currency") === "" ? null : str("salary_currency").toUpperCase(),
        salary_period: str("salary_period") as SalaryPeriod,
        closes_at: str("closes_at") === "" ? null : str("closes_at"),
        auto_close: str("closes_at") !== "" && data.get("auto_close") === "on",
        department: str("department"),
        seniority: str("seniority") === "" ? null : (str("seniority") as Seniority),
        language: str("language") === "" ? null : str("language"),
        owner_user_id: str("owner_user_id") === "" ? null : str("owner_user_id"),
        internal_note: str("internal_note"),
        tags,
        quiz_config,
        // the field only renders with the quiz on; switched off, keep what
        // the job had so a toggle never drops the line
        score_line: data.has("score_line") ? num("score_line") : (initial?.score_line ?? null),
        screening_questions: screening,
        ...(initial ? { scorecard_template: scorecard } : {}),
      });
    } catch (err) {
      const refused =
        err instanceof ApiError && err.status === 422 ? fieldErrorsFrom422(err.body) : null;
      if (refused && Object.keys(refused.fields).length > 0) {
        showFieldErrors(refused.fields);
        setError(refused.other.length > 0 ? refused.other.join(" ") : null);
      } else {
        setError(
          err instanceof Error ? plainServerMessage(err.message) : "Something went wrong",
        );
      }
      setBusy(false);
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      onInput={onFormInput}
      onChange={syncFieldsDirty}
      noValidate
      aria-busy={busy || undefined}
      className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1fr_340px]"
    >
      <div className="card flex flex-col gap-5 p-6">
        {/* The role first, in the order a candidate reads it; then the headed
            Pay and Posting details groups; team-only fields fold away last. */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <span className="flex items-baseline justify-between gap-2">
              <label htmlFor="job-title" className={labelCls}>
                Job title
              </label>
              <span className="text-xs text-g500">Required</span>
            </span>
            <input
              id="job-title"
              name="title"
              required
              defaultValue={initial?.title}
              {...invalidProps("title")}
              className={inputCls + (fieldErrors.title ? invalidCls : "")}
            />
            {fieldError("title")}
          </div>
          <label className="flex flex-col gap-2">
            <span className={labelCls}>Location</span>
            <input
              name="location"
              defaultValue={initial?.location}
              onChange={(e) => setLocation(e.target.value)}
              aria-describedby={policyHint ? "location-policy-hint" : undefined}
              className={inputCls}
            />
          </label>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-2">
            <span className={labelCls}>Remote policy</span>
            <select
              name="remote_policy"
              defaultValue={initial?.remote_policy ?? "onsite"}
              onChange={(e) => setRemotePolicy(e.target.value as RemotePolicy)}
              aria-describedby={policyHint ? "location-policy-hint" : undefined}
              className={inputCls}
            >
              {REMOTE_POLICIES.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-2">
            <span className={labelCls}>Employment type</span>
            <select
              name="employment_type"
              defaultValue={initial?.employment_type ?? "full_time"}
              className={inputCls}
            >
              {EMPLOYMENT_TYPES.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {policyHint && (
          <p
            id="location-policy-hint"
            role="status"
            className="-mt-2 text-[12.5px] leading-[18px] text-amber-700 dark:text-amber-300"
          >
            {policyHint}
          </p>
        )}

        <div className="flex flex-col gap-2">
          <label htmlFor="description_md" className={labelCls}>
            Description
          </label>
          <div>
            <div className="flex items-center gap-0.5 rounded-t-md border border-edge bg-muted-fill px-2 py-1.5">
              <ToolbarButton label="Bold" onClick={() => wrapSelection("**", "**", "bold")}>
                <Bold aria-hidden className="h-3.5 w-3.5" />
              </ToolbarButton>
              <ToolbarButton label="Italic" onClick={() => wrapSelection("_", "_", "italic")}>
                <Italic aria-hidden className="h-3.5 w-3.5" />
              </ToolbarButton>
              <div aria-hidden className="mx-1 h-[18px] w-px bg-edge" />
              <ToolbarButton label="Heading" onClick={() => wrapSelection("\n## ", "\n", "Heading")}>
                <Heading2 aria-hidden className="h-3.5 w-3.5" />
              </ToolbarButton>
              <ToolbarButton label="Bullet list" onClick={() => wrapSelection("\n- ", "", "item")}>
                <List aria-hidden className="h-3.5 w-3.5" />
              </ToolbarButton>
              <ToolbarButton label="Insert link" onClick={() => wrapSelection("[", "](url)", "text")}>
                <Link2 aria-hidden className="h-3.5 w-3.5" />
              </ToolbarButton>
              <span className="ml-auto font-mono text-[11px] text-g500">markdown</span>
            </div>
            <textarea
              id="description_md"
              name="description_md"
              ref={descriptionRef}
              rows={10}
              defaultValue={initial?.description_md}
              className="min-h-[180px] w-full rounded-b-md border border-t-0 border-edge bg-transparent px-4 py-3.5 text-sm leading-[23px] focus:border-g400"
            />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span id="tags-label" className={labelCls}>
            Tags
          </span>
          <TagChipInput
            labelledBy="tags-label"
            tags={tags}
            onChange={setTags}
            placeholder="Add tag…"
            removeLabel={(tag) => `Remove tag ${tag}`}
          />
          <span className="text-xs text-g500">
            Shown on the careers page and used for quiz matching.
          </span>
        </div>

        <section aria-labelledby="pay-heading" className="flex flex-col gap-4 border-t border-edge pt-5">
          <h2 id="pay-heading" className="card-title">
            Pay
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-2">
                <span className={labelCls}>Salary min</span>
                <input
                  name="salary_min"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  defaultValue={initial?.salary_min ?? ""}
                  {...invalidProps("salary_min")}
                  className={inputCls + (fieldErrors.salary_min ? invalidCls : "")}
                />
              </label>
              {fieldError("salary_min")}
            </div>
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-2">
                <span className={labelCls}>Salary max</span>
                <input
                  name="salary_max"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  defaultValue={initial?.salary_max ?? ""}
                  {...invalidProps("salary_max")}
                  className={inputCls + (fieldErrors.salary_max ? invalidCls : "")}
                />
              </label>
              {fieldError("salary_max")}
            </div>
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-2">
                <span className={labelCls}>Currency (ISO)</span>
                <input
                  name="salary_currency"
                  maxLength={3}
                  placeholder="EUR"
                  list="currency-options"
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  defaultValue={initial?.salary_currency ?? ""}
                  {...invalidProps("salary_currency", "currency-hint")}
                  className={
                    inputCls + " uppercase" + (fieldErrors.salary_currency ? invalidCls : "")
                  }
                />
                <datalist id="currency-options">
                  {COMMON_CURRENCIES.map((code) => (
                    <option key={code} value={code} />
                  ))}
                </datalist>
              </label>
              {fieldError("salary_currency")}
              <span id="currency-hint" className="text-xs text-g500">
                Shown on the job page and to Google Jobs.
              </span>
            </div>
            <label className="flex flex-col gap-2">
              <span className={labelCls}>Period</span>
              <select
                name="salary_period"
                defaultValue={initial?.salary_period ?? "year"}
                className={inputCls}
              >
                {SALARY_PERIODS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>

        <section
          aria-labelledby="posting-heading"
          className="flex flex-col gap-4 border-t border-edge pt-5"
        >
          <h2 id="posting-heading" className="card-title">
            Posting details
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-2">
              <span className={labelCls}>Department</span>
              <input
                name="department"
                maxLength={100}
                placeholder="Engineering"
                defaultValue={initial?.department ?? ""}
                className={inputCls}
              />
            </label>
            <label className="flex flex-col gap-2">
              <span className={labelCls}>Seniority</span>
              <select name="seniority" defaultValue={initial?.seniority ?? ""} className={inputCls}>
                <option value="">Not set</option>
                {SENIORITIES.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-2">
                <span className={labelCls}>Closes on</span>
                <input
                  name="closes_at"
                  type="date"
                  value={closesOn}
                  onChange={(e) => setClosesOn(e.target.value)}
                  {...invalidProps("closes_at", closesInPast ? "closes-past-hint" : "closes-hint")}
                  className={inputCls + (fieldErrors.closes_at ? invalidCls : "")}
                />
              </label>
              {fieldError("closes_at")}
              {closesInPast ? (
                <span
                  id="closes-past-hint"
                  role="status"
                  className="text-xs leading-[18px] text-amber-700 dark:text-amber-300"
                >
                  This day has already passed. Search engines treat the posting as expired, and
                  with automatic close on the job closes within the hour.
                </span>
              ) : (
                <span id="closes-hint" className="text-xs text-g500">
                  Optional. Tells search engines when the posting expires.
                </span>
              )}
            </div>
            <div className="flex flex-col gap-2 sm:pt-7">
              <label className="flex items-start gap-2 text-[13.5px]">
                <input
                  type="checkbox"
                  name="auto_close"
                  defaultChecked={initial?.auto_close ?? false}
                  disabled={closesOn === ""}
                  aria-describedby="auto-close-hint"
                  className="mt-0.5 h-4 w-4"
                />
                <span>Close the job automatically after this day</span>
              </label>
              <span id="auto-close-hint" className="text-xs text-g500">
                {closesOn === ""
                  ? "Pick a closes-on date first. Off means the job stays open until you close it."
                  : "Closes when the day is over (UTC). Applicants already in the pipeline stay where they are."}
              </span>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-2">
                <span className={labelCls}>Posting language</span>
                <select
                  name="language"
                  defaultValue={initial?.language ?? ""}
                  aria-describedby="language-hint"
                  className={inputCls}
                >
                  <option value="">Not set</option>
                  {languageOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <span id="language-hint" className="text-xs text-g500">
                Shown on the job page and to Google Jobs.
              </span>
            </div>
            {initial ? (
              <div className="flex flex-col gap-2">
                <span className={labelCls}>URL slug</span>
                <div data-field className="flex h-9 items-center overflow-hidden rounded-md border border-edge">
                  <span className="flex h-full items-center border-r border-edge bg-muted-fill px-3 font-mono text-xs text-g500">
                    jobs/
                  </span>
                  <input
                    aria-label="URL slug"
                    readOnly
                    value={initial.slug}
                    className="h-full flex-1 bg-transparent px-3 font-mono text-[12.5px]"
                  />
                </div>
              </div>
            ) : null}
          </div>
        </section>

        <details className="group border-t border-edge pt-5">
          <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
            <ChevronRight
              aria-hidden
              className="h-4 w-4 shrink-0 text-g500 transition-transform group-open:rotate-90"
            />
            <h2 className="card-title">Team only</h2>
            <span className="text-xs text-g500">{teamOnlyHint}</span>
          </summary>
          <div className="mt-4 flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2">
                <span className={labelCls}>Owner</span>
                <select
                  key={teammates.length}
                  name="owner_user_id"
                  defaultValue={initial?.owner_user_id ?? ""}
                  onChange={(e) => setOwnerSet(e.target.value !== "")}
                  className={inputCls}
                >
                  <option value="">No owner</option>
                  {initial?.owner_user_id &&
                  !teammates.some((user) => user.id === initial.owner_user_id) ? (
                    <option value={initial.owner_user_id}>Current owner</option>
                  ) : null}
                  {teammates.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.display_label || user.display_name || user.email}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="flex flex-col gap-2">
              <span className={labelCls}>Internal note</span>
              <textarea
                name="internal_note"
                maxLength={5000}
                rows={2}
                defaultValue={initial?.internal_note ?? ""}
                onChange={(e) => setNoteSet(e.target.value.trim() !== "")}
                className="w-full rounded-md border border-edge bg-transparent px-3 py-2 text-sm focus:border-g400"
              />
              <span className="text-xs text-g500">Budget, approvals, who to ask.</span>
            </label>
          </div>
        </details>

        <div className="card px-5 py-[18px]">
          <span className="font-heading text-[15px] font-semibold">Screening questions</span>
          <p className="mt-1 mb-3.5 text-[12.5px] text-g500">
            Asked on the apply form, below the CV. Answers show on the applicant with a mark
            where they differ from your preferred answer; nobody is rejected by them.
          </p>
          <ScreeningQuestionsEditor
            value={screening}
            onChange={setScreening}
            showProblems={showScreeningProblems}
            onReset={
              defaultScreening ? () => setScreening(defaultScreening) : undefined
            }
          />
        </div>

        {initial ? (
          <div className="card px-5 py-[18px]">
            <h2 className="font-heading text-[15px] font-semibold">Scorecard</h2>
            <p className="mt-1 mb-3.5 text-[12.5px] text-g500">
              Reviewers rate each criterion from 1 to 4 in their portal. Saved with the job.
            </p>
            <ScorecardTemplateEditor
              value={scorecard}
              onChange={setScorecard}
              showBlank={showBlank}
              emptyHint="Rate candidates against the criteria you add here. New jobs start from the company default in Settings."
            />
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto lg:p-0.5">
        <div id="assessment" className="card scroll-mt-4 px-5 py-[18px]">
          <div className="flex items-center justify-between">
            <span className="font-heading text-[15px] font-semibold">Skills assessment</span>
            <Switch
              checked={quizEnabled}
              aria-label="Skills assessment"
              onCheckedChange={setQuizEnabled}
            />
          </div>
          <p className="mt-1 text-[12.5px] text-g500">
            Candidates take it right after applying (one attempt, timed per question).
          </p>

          {quizEnabled ? (
            <div className="mt-3.5 flex flex-col gap-3.5">
              {attachedQuestionnaire && attachedMix ? (
                <div className="rounded-md border border-edge p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold">
                      {attachedQuestionnaire.name}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-g500">
                      {attachedMix.seconds > 0
                        ? `~${Math.max(1, Math.round(attachedMix.seconds / 60))} min`
                        : ""}
                    </span>
                  </div>
                  {attachedMix.total > 0 ? (
                    <>
                      <div className="mt-2 flex h-1.5 overflow-hidden rounded-full">
                        <span
                          className="block bg-emerald-200 dark:bg-emerald-900"
                          style={{ width: `${(attachedMix.easy / attachedMix.total) * 100}%` }}
                        />
                        <span
                          className="block bg-amber-200 dark:bg-amber-900"
                          style={{ width: `${(attachedMix.medium / attachedMix.total) * 100}%` }}
                        />
                        <span
                          className="block bg-red-200 dark:bg-red-900"
                          style={{ width: `${(attachedMix.hard / attachedMix.total) * 100}%` }}
                        />
                      </div>
                      <p className="mt-2 font-mono text-[11px] text-g500">
                        {attachedMix.total} questions · {attachedMix.easy} easy ·{" "}
                        {attachedMix.medium} medium · {attachedMix.hard} hard
                      </p>
                    </>
                  ) : (
                    <p className="mt-2 font-mono text-[11px] text-amber-700 dark:text-amber-400">
                      empty questionnaire - no quiz will be served until it has questions
                    </p>
                  )}
                  <div className="mt-3 flex gap-1.5">
                    <label
                      htmlFor="questionnaire_picker"
                      className="inline-flex h-7 flex-1 cursor-pointer items-center justify-center rounded-sm border border-edge bg-surface text-[12.5px] font-medium text-g700 hover:bg-muted-fill"
                    >
                      Change
                    </label>
                    <Link
                      href={`/admin/questionnaires/${attachedQuestionnaire.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-sm border border-edge bg-surface text-[12.5px] font-medium text-g700 hover:bg-muted-fill"
                    >
                      Preview
                      <ExternalLink aria-hidden className="h-3 w-3" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => setQuestionnaireId(null)}
                      className="inline-flex h-7 items-center rounded-sm px-2.5 text-[12.5px] font-medium text-g500 hover:bg-muted-fill hover:text-red-600 dark:hover:text-red-400"
                    >
                      Detach
                    </button>
                  </div>
                </div>
              ) : null}

              {availableQuestionnaires !== null && availableQuestionnaires.length > 0 ? (
                <label className="flex flex-col gap-2">
                  <span className="text-[12.5px] font-medium text-g700">
                    {attachedQuestionnaire ? "Change questionnaire" : "Use a questionnaire"}
                  </span>
                  <select
                    id="questionnaire_picker"
                    aria-label="Attach questionnaire"
                    value={questionnaireId ?? ""}
                    onChange={(event) =>
                      setQuestionnaireId(event.target.value === "" ? null : event.target.value)
                    }
                    className={inputCls}
                  >
                    <option value="">Pick questions by tags (default)</option>
                    {availableQuestionnaires.map((option) => (
                      <option
                        key={option.id}
                        value={option.id}
                        // an empty set resolves to no pool: no quiz would be served
                        disabled={option.active_count === 0 && option.id !== questionnaireId}
                      >
                        {option.name}{" "}
                        {option.active_count === 0
                          ? "(empty - add questions first)"
                          : `(${option.active_count}q)`}
                      </option>
                    ))}
                  </select>
                </label>
              ) : availableQuestionnaires !== null ? (
                <p className="text-[12.5px] text-g500">
                  No questionnaires yet.{" "}
                  <Link
                    href="/admin/questionnaires"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-accent-text hover:underline"
                  >
                    Build one
                    <ExternalLink aria-hidden className="h-3 w-3" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </Link>{" "}
                  for a curated set of questions.
                </p>
              ) : null}

              {questionnaireId === null ? (
                <>
                  <div className="flex flex-col gap-2">
                    <label className="flex flex-col gap-2">
                      <span className="text-[12.5px] font-medium text-g700">Questions</span>
                      <input
                        name="quiz_question_count"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={20}
                        defaultValue={initial?.quiz_config.question_count ?? DEFAULT_QUESTION_COUNT}
                        onChange={(event) => setQuestionCount(Number(event.target.value))}
                        {...invalidProps("quiz_question_count")}
                        className={inputCls + (fieldErrors.quiz_question_count ? invalidCls : "")}
                      />
                    </label>
                    {fieldError("quiz_question_count")}
                  </div>
                  <div className="flex flex-col gap-2">
                    <span id="quiz-tags-label" className="text-[12.5px] font-medium text-g700">
                      Question tags
                    </span>
                    <TagChipInput
                      labelledBy="quiz-tags-label"
                      describedBy="quiz-tags-hint"
                      tags={quizTags}
                      onChange={setQuizTags}
                      placeholder={quizTags.length === 0 ? "Add other tags…" : "Add tag…"}
                      removeLabel={(tag) => `Remove question tag ${tag}`}
                    />
                    <span id="quiz-tags-hint" className="text-xs leading-[18px] text-g500">
                      {quizTags.length > 0
                        ? "Used instead of the job tags for the quiz only."
                        : tags.length > 0
                          ? `Using job tags: ${tags.join(", ")}`
                          : "Using job tags - add some above, or add tags here for the quiz only."}
                    </span>
                  </div>
                  <div className="flex flex-col gap-2">
                    <span id="difficulty-label" className="text-[12.5px] font-medium text-g700">
                      Difficulty
                    </span>
                    <div role="group" aria-labelledby="difficulty-label" className="flex gap-1.5">
                      <button
                        type="button"
                        aria-pressed={difficulties.length === 0}
                        onClick={() => setDifficulties([])}
                        className={`inline-flex h-[30px] items-center justify-center rounded-sm px-2 font-mono text-xs whitespace-nowrap ${
                          difficulties.length === 0
                            ? "border-[1.5px] border-accent font-semibold text-accent-text"
                            : "border border-edge text-g500 hover:border-g400"
                        }`}
                      >
                        All levels
                      </button>
                      {DIFFICULTIES.map((level) => (
                        <button
                          key={level}
                          type="button"
                          aria-pressed={difficulties.includes(level)}
                          aria-label={`Difficulty ${level} of 5`}
                          onClick={() =>
                            setDifficulties((current) =>
                              current.includes(level)
                                ? current.filter((d) => d !== level)
                                : [...current, level],
                            )
                          }
                          className={`inline-flex h-[30px] flex-1 items-center justify-center rounded-sm font-mono text-xs ${
                            difficulties.includes(level)
                              ? "border-[1.5px] border-accent font-semibold text-accent-text"
                              : "border border-edge text-g500 hover:border-g400"
                          }`}
                        >
                          {level}
                        </button>
                      ))}
                    </div>
                    <span className="flex justify-between text-xs text-g500">
                      <span>1 basic</span>
                      <span>5 expert</span>
                    </span>
                  </div>
                  <div aria-live="polite" className="flex flex-col gap-1">
                    {effectiveQuizTags.length === 0 ? (
                      <p className="text-xs leading-[18px] text-g500">
                        Add tags to see how many questions match.
                      </p>
                    ) : match === undefined ? (
                      <div aria-busy="true" className="h-4 w-3/4 animate-pulse rounded-sm bg-muted-fill" />
                    ) : match === null ? (
                      <p className="text-xs leading-[18px] text-g500">
                        Could not count matching questions right now.
                      </p>
                    ) : match.total === 0 ? (
                      <p className="text-xs leading-[18px] text-amber-700 dark:text-amber-400">
                        No questions match these tags and levels - no quiz would be served. Add
                        tags or allow more levels.
                      </p>
                    ) : (
                      <MatchLine match={match} wanted={questionCount} timeLimit={timeLimit} />
                    )}
                  </div>
                </>
              ) : null}

              <div className="flex flex-col gap-2">
                <span className="text-[12.5px] font-medium text-g700">Time per question</span>
                <div className="flex flex-wrap gap-1.5">
                  {timerOptions.map((option) => (
                    <button
                      key={option.label}
                      type="button"
                      aria-pressed={timeLimit === option.value}
                      onClick={() => setTimeLimit(option.value)}
                      className={`inline-flex h-[30px] flex-1 items-center justify-center rounded-sm px-2 font-mono text-xs whitespace-nowrap ${
                        timeLimit === option.value
                          ? "border-[1.5px] border-accent font-semibold text-accent-text"
                          : "border border-edge text-g500 hover:border-g400"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <label htmlFor="score_line" className="text-[12.5px] font-medium text-g700">
                  Score line (optional, visual only)
                </label>
                <span className="flex items-center gap-2">
                  <input
                    id="score_line"
                    name="score_line"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={100}
                    step={1}
                    placeholder="none"
                    defaultValue={initial?.score_line ?? ""}
                    {...invalidProps("score_line", "score-line-hint")}
                    className={`${inputCls} w-24 font-mono${fieldErrors.score_line ? invalidCls : ""}`}
                  />
                  <span aria-hidden className="font-mono text-[12.5px] text-g500">
                    %
                  </span>
                </span>
                {fieldError("score_line")}
                <span id="score-line-hint" className="text-xs leading-[18px] text-g500">
                  Your own line for this job, drawn as a marker beside each quiz score. Nothing is
                  filtered, sorted or rejected on it. Leave empty for no line.
                </span>
              </div>
            </div>
          ) : null}

          {quizEnabled ? (
            <p className="mt-3 text-xs leading-[18px] text-g500">
              Switch off to accept CV-only applications for this role.
            </p>
          ) : null}
        </div>

        {typeof rail === "function" ? rail({ dirty }) : rail}

        {invalidNames.length > 0 ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {invalidNames.length === 1
              ? `Check ${invalidNames[0]} before saving.`
              : `Check ${invalidNames.length} fields before saving: ${invalidNames.join(", ")}.`}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : null}

        <div className="flex gap-2">
          {cancelHref ? (
            <Link
              href={cancelHref}
              className="inline-flex h-8 items-center justify-center rounded-md border border-edge bg-surface px-3 text-[13.5px] font-medium text-g700 hover:bg-muted-fill"
            >
              Cancel
            </Link>
          ) : null}
          <button
            type="submit"
            disabled={busy}
            aria-busy={busy || undefined}
            className="inline-flex h-8 flex-1 items-center justify-center rounded-md bg-inverse px-3 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
          >
            {busy ? (initial ? "Saving…" : "Creating…") : submitLabel}
          </button>
        </div>
      </div>
      <UnsavedChangesGuard isDirty={isDirty} />
    </form>
  );
}
