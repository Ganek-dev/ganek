"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Check, Clock, FileText, Info, Timer, Upload } from "lucide-react";

import { ApiError, publicApply } from "@/lib/api";
import { applyEffort } from "@/lib/apply-duration";
import { assessmentDuration } from "@/lib/assessment-duration";
import { normalizeLink } from "@/lib/normalize-link";
import type { PublicScreeningQuestion } from "@/lib/public-api";


import { APPLIED_EVENT } from "./ApplyCta";
import { Captcha, isCaptchaError } from "./Captcha";
import { CopyButton } from "./CopyButton";

/** Apply flow, screens 03 (form + CV upload states) and 04 (assessment
 * invite). The CV uploads as soon as it is picked; submit stays disabled
 * until the upload finishes. The assessment facts come from the apply
 * response (question count, seconds per question) plus the platform's 24h
 * start TTL, so the panel and the invite email print the same duration. */

type CvState =
  | { status: "empty" }
  | { status: "uploading"; file: File; fraction: number }
  | { status: "ready"; file: File; objectKey: string };

const inputCls =
  "h-11 w-full rounded-md border-[1.5px] border-edge bg-transparent px-3.5 text-[15px] text-foreground aria-[invalid=true]:border-[var(--danger)]";
const labelCls = "text-sm font-medium";
// Thumb-sized (44px) hit areas for the small text links. An inline link grows
// by vertical padding, which never moves the lines around it.
const inlineLinkTapCls = "py-[15px]";

/** Fields whose keyboard Enter key reads "next" (enterKeyHint). The label has
 * to be true: Enter moves to the following field instead of submitting a
 * half-filled form. The message box and the submit button keep their own Enter. */
function advanceOnEnter(event: React.KeyboardEvent<HTMLFormElement>) {
  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.getAttribute("enterkeyhint") !== "next") return;
  const controls = Array.from(event.currentTarget.elements).filter(
    (el): el is HTMLElement =>
      el instanceof HTMLElement &&
      !(el instanceof HTMLFieldSetElement) &&
      !(el as HTMLInputElement).disabled &&
      (el as HTMLInputElement).type !== "hidden" &&
      (el.tabIndex >= 0 || el === target),
  );
  const next = controls[controls.indexOf(target) + 1];
  if (!next) return;
  event.preventDefault();
  next.focus();
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A CV's size as a candidate reads it: whole KB under 1 MB (a 40 KB file
 * never prints "0.0 MB"), one decimal of MB from there. */
export function formatFileSize(bytes: number): string {
  const MB = 1024 * 1024;
  if (bytes < MB) {
    // rounding up to "1024 KB" would read as a typo for 1 MB
    return `${Math.min(1023, Math.max(1, Math.round(bytes / 1024)))} KB`;
  }
  return `${(bytes / MB).toFixed(1)} MB`;
}

/** "2026-12-20" -> "December 20". A promise is a day: built from its parts
 * so it never shifts with the reader's time zone. */
function formatDecisionDay(day: string): string {
  const [year, month, date] = day.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, date).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
  });
}

/** Everything the candidate should know before starting, in one list: how
 * long, the rules, the window, and what the quiz records. */
function assessmentFacts(
  questionCount: number | null,
  secondsPerQuestion: number | null,
): [React.ReactNode, string][] {
  const duration = assessmentDuration(questionCount, secondsPerQuestion);
  return [
    questionCount
      ? [
          String(questionCount),
          `question${questionCount === 1 ? "" : "s"} - set aside ${duration}`,
        ]
      : [<Clock key="clock" aria-hidden className="h-3.5 w-3.5" />, `set aside ${duration}`],
    ["1×", "one attempt - no going back between questions"],
    [
      secondsPerQuestion !== null ? (
        `${secondsPerQuestion}s`
      ) : (
        <Timer aria-hidden className="h-3.5 w-3.5" />
      ),
      secondsPerQuestion !== null
        ? "per question - each locks itself when its time is up"
        : "each question locks itself when its time is up",
    ],
    ["24h", "start any time in the next 24 hours"],
    [
      <Info key="info" aria-hidden className="h-3.5 w-3.5" />,
      "tab switches, pastes & resizes are recorded",
    ],
  ];
}

/** The posted answer for one question: null when an optional one was left
 * blank; a ticked acknowledgment is `true`. Required ones never reach here
 * empty: the form's own validation stops the submit first. */
function screeningAnswer(
  question: PublicScreeningQuestion,
  data: FormData,
): { question_id: string; answer: string | boolean | null } {
  const raw = data.get(`sq_${question.id}`);
  if (question.type === "acknowledgment") {
    return { question_id: question.id, answer: raw === "true" ? true : null };
  }
  const text = typeof raw === "string" ? raw.trim() : "";
  return { question_id: question.id, answer: text === "" ? null : text };
}

/** Field name -> message. One system for every problem on the form: the
 * message renders under its own field and the field points at it with
 * aria-describedby. */
type FieldErrors = Record<string, string>;

const LINK_FIELDS = ["github", "linkedin", "portfolio"] as const;
// deliberately loose: the server has the final word on what an address is
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function missingAnswerMessage(question: PublicScreeningQuestion): string {
  if (question.type === "acknowledgment") return "Tick this box to continue.";
  if (question.type === "short_text") return "Answer this question.";
  return "Choose an option.";
}

/** Everything the browser used to check with its own bubbles, in the order
 * the fields appear on the page (the first key is the first invalid field). */
function validateForm(
  data: FormData,
  options: { demo: boolean; cv: CvState; screeningQuestions: PublicScreeningQuestion[] },
): FieldErrors {
  const errors: FieldErrors = {};
  const str = (name: string) => String(data.get(name) ?? "").trim();
  if (str("name") === "") errors.name = "Enter your name.";
  if (str("email") === "") errors.email = "Enter your email address.";
  else if (!EMAIL_SHAPE.test(str("email"))) {
    errors.email = "Enter an email address like name@example.com.";
  }
  if (options.cv.status === "uploading") errors.cv = "Please wait for the CV upload to finish.";
  else if (!options.demo && options.cv.status !== "ready") {
    errors.cv = "Please attach your CV as a PDF.";
  }
  for (const question of options.screeningQuestions) {
    if (question.required && screeningAnswer(question, data).answer === null) {
      errors[`sq_${question.id}`] = missingAnswerMessage(question);
    }
  }
  for (const field of LINK_FIELDS) {
    if (normalizeLink(str(field)) === "invalid") {
      errors[field] = "Enter a link like example.com/you.";
    }
  }
  return errors;
}

const SERVER_FIELD_MESSAGES: Record<string, string> = {
  name: "Enter your name.",
  email: "Enter an email address like name@example.com.",
  github: "Enter a link like example.com/you.",
  linkedin: "Enter a link like example.com/you.",
  portfolio: "Enter a link like example.com/you.",
};

/** A 422 from the apply route, sorted onto the form. Two shapes arrive:
 * the route's own list of `{question_id, reason}` for screening answers, and
 * FastAPI's `{loc: ["body", field], msg}` list for the typed fields. Known
 * fields get their inline message. A question id this page does not know
 * means the recruiter changed the questions after the page loaded, and the
 * honest advice is to reload. Returns null when the body is neither shape. */
export function serverFieldErrors(
  body: unknown,
  questions: PublicScreeningQuestion[],
): { fields: FieldErrors } | { form: string } | null {
  if (!Array.isArray(body) || body.length === 0) return null;
  const known = new Set(questions.map((q) => q.id));
  const fields: FieldErrors = {};
  for (const item of body as unknown[]) {
    if (typeof item !== "object" || item === null) return null;
    const { question_id: questionId, loc } = item as { question_id?: unknown; loc?: unknown };
    if (typeof questionId === "string") {
      if (!known.has(questionId)) {
        return {
          form: "The questions on this form changed since you opened it - please reload the page and apply again.",
        };
      }
      fields[`sq_${questionId}`] = "Please check this answer and submit again.";
      continue;
    }
    const field = Array.isArray(loc) && loc[0] === "body" ? loc[1] : null;
    if (typeof field !== "string" || !(field in SERVER_FIELD_MESSAGES)) return null;
    fields[field] = SERVER_FIELD_MESSAGES[field];
  }
  return { fields };
}

function without(errors: FieldErrors, key: string): FieldErrors {
  return Object.fromEntries(Object.entries(errors).filter(([name]) => name !== key));
}

function errorId(key: string): string {
  return `apply-error-${key}`;
}

/** aria wiring for a control with (or without) a problem */
function invalidProps(errors: FieldErrors, key: string) {
  return errors[key]
    ? { "aria-invalid": true as const, "aria-describedby": errorId(key) }
    : {};
}

/** The message under a field. Not a live region by default: on submit the
 * first invalid field takes focus and reads its description. `live` is for a
 * problem that appears without a submit (a rejected or failed CV upload). */
function FieldError({ errors, name, live = false }: { errors: FieldErrors; name: string; live?: boolean }) {
  const message = errors[name];
  if (!message) return null;
  return (
    <p
      id={errorId(name)}
      role={live ? "alert" : undefined}
      className="mt-1.5 text-[13px] leading-[19px]"
      style={{ color: "var(--danger)" }}
    >
      {message}
    </p>
  );
}

// One convention for the whole form: a field is required unless its label says
// "(optional)". The marker is real label text, so assistive tech reads it too.
const OptionalMark = () => (
  <>
    {" "}
    <span className="font-normal text-g500">(optional)</span>
  </>
);

function ScreeningField({
  question,
  errors,
}: {
  question: PublicScreeningQuestion;
  errors: FieldErrors;
}) {
  const name = `sq_${question.id}`;
  const radioCls = "h-4 w-4 accent-[var(--brand-primary)]";
  const invalid = invalidProps(errors, name);
  if (question.type === "acknowledgment") {
    return (
      <div>
        <label className="flex min-h-11 cursor-pointer items-start gap-2.5 py-[11px] text-[14.5px] leading-[22px]">
          <input
            type="checkbox"
            name={name}
            value="true"
            required
            {...invalid}
            className={`mt-1 ${radioCls}`}
          />
          <span>{question.prompt}</span>
        </label>
        <FieldError errors={errors} name={name} />
      </div>
    );
  }
  if (question.type === "short_text") {
    return (
      <div>
        <label className="block space-y-2">
          <span className={labelCls}>
            {question.prompt}
            {question.required ? null : <OptionalMark />}
          </span>
          <input
            name={name}
            maxLength={500}
            required={question.required}
            enterKeyHint="next"
            {...invalid}
            className={inputCls}
          />
        </label>
        <FieldError errors={errors} name={name} />
      </div>
    );
  }
  const choices =
    question.type === "yes_no"
      ? [
          { value: "yes", label: "Yes" },
          { value: "no", label: "No" },
        ]
      : (question.options ?? []).map((option) => ({ value: option, label: option }));
  if (question.type === "single_choice" && choices.length > 5) {
    return (
      <div>
        <label className="block space-y-2">
          <span className={labelCls}>
            {question.prompt}
            {question.required ? null : <OptionalMark />}
          </span>
          <select
            name={name}
            required={question.required}
            defaultValue=""
            {...invalid}
            className={inputCls}
          >
            <option value="">Choose...</option>
            {choices.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </label>
        <FieldError errors={errors} name={name} />
      </div>
    );
  }
  return (
    <fieldset
      className="space-y-2"
      aria-describedby={errors[name] ? errorId(name) : undefined}
    >
      <legend className={labelCls}>
        {question.prompt}
        {question.required ? null : <OptionalMark />}
      </legend>
      {/* every option is a 44px row, tappable edge to edge; yes/no sits side
          by side as two segments */}
      <div className={question.type === "yes_no" ? "grid grid-cols-2 gap-2" : "flex flex-col gap-2"}>
        {choices.map((choice) => (
          <label
            key={choice.value}
            className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md border-[1.5px] border-edge px-3.5 py-2.5 text-[14.5px] leading-[21px] has-[:checked]:border-brand-text"
          >
            <input
              type="radio"
              name={name}
              value={choice.value}
              required={question.required}
              // the group's message is read when focus lands on a radio
              aria-describedby={errors[name] ? errorId(name) : undefined}
              className={`shrink-0 ${radioCls}`}
            />
            {choice.label}
          </label>
        ))}
      </div>
      <FieldError errors={errors} name={name} />
    </fieldset>
  );
}

export function ApplyForm({
  apiBasePath,
  jobTitle,
  companyName,
  privacyHref,
  demo = false,
  source = null,
  screeningQuestions = [],
  cvMaxSizeMb = null,
}: {
  apiBasePath: string;
  jobTitle?: string;
  companyName?: string;
  privacyHref?: string;
  /** demo instance: no CV field (the backend attaches its sample), nothing typed is kept */
  demo?: boolean;
  /** where the visit came from, resolved by the page (lib/source.ts); never typed here */
  source?: string | null;
  /** the job's screening questions (never carry the preferred answer); rendered
   * between the links and the message, answers posted as screening_answers */
  screeningQuestions?: PublicScreeningQuestion[];
  /** the instance's CV size limit (public instance info), printed under the
   * picker; null prints the format alone. The upload ticket stays the check. */
  cvMaxSizeMb?: number | null;
}) {
  const [error, setError] = useState<string | null>(null);
  // a duplicate application is not a mistake to fix: the server has mailed
  // the candidate's private links again, so it reads as a notice, not an error
  const [duplicateNotice, setDuplicateNotice] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  // true when the CV message came from picking a file, not from a submit:
  // nothing takes focus then, so the message announces itself
  const [cvErrorLive, setCvErrorLive] = useState(false);
  const [altcha, setAltcha] = useState<string | null>(null);
  const [captchaError, setCaptchaError] = useState<ReturnType<typeof isCaptchaError>>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{
    firstName: string;
    quizToken: string | null;
    statusToken: string | null;
    questionCount: number | null;
    secondsPerQuestion: number | null;
    decisionBy: string | null;
  } | null>(
    null,
  );
  const [cv, setCv] = useState<CvState>({ status: "empty" });
  const fileRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const uploadSeq = useRef(0);
  // set when a submit was refused: once the messages are on the page, the
  // first invalid field takes focus and scrolls into view
  const focusFirstInvalid = useRef(false);
  const donePanel = useRef<HTMLDivElement>(null);
  const doneHeading = useRef<HTMLHeadingElement>(null);

  // the panel replaces the form: move focus to its heading so a screen
  // reader announces it and the keyboard continues from there, bring it
  // into view, and tell the page (its apply button has nothing left to do)
  useEffect(() => {
    if (!done) return;
    doneHeading.current?.focus({ preventScroll: true });
    donePanel.current?.scrollIntoView?.({ block: "start" });
    document.dispatchEvent(new CustomEvent(APPLIED_EVENT));
  }, [done]);

  useEffect(() => {
    if (!focusFirstInvalid.current) return;
    focusFirstInvalid.current = false;
    const first = Object.keys(errors)[0];
    if (!first) return;
    const field = formRef.current?.elements.namedItem(first);
    const control = field instanceof RadioNodeList ? field[0] : field;
    if (control instanceof HTMLElement) {
      control.focus();
      control.scrollIntoView?.({ block: "center" });
    }
  }, [errors]);

  function showFieldErrors(next: FieldErrors) {
    focusFirstInvalid.current = true;
    setCvErrorLive(false);
    setErrors(next);
  }

  function setCvError(message: string | null) {
    setCvErrorLive(message !== null);
    setErrors((current) => {
      const rest = without(current, "cv");
      return message === null ? rest : { ...rest, cv: message };
    });
  }

  /** A field stops being marked as soon as the candidate changes it. The CV
   * input manages its own message (handleFileChange). */
  function handleFieldChange(event: React.FormEvent<HTMLFormElement>) {
    const name = (event.target as { name?: unknown }).name;
    if (typeof name !== "string" || name === "cv" || !(name in errors)) return;
    setErrors((current) => without(current, name));
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    setError(null);
    setCvError(null);
    if (!file || file.size === 0) {
      setCv({ status: "empty" });
      return;
    }
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      input.value = "";
      setCv({ status: "empty" });
      setCvError("Your CV must be a PDF file.");
      return;
    }

    const seq = ++uploadSeq.current;
    setCv({ status: "uploading", file, fraction: 0 });
    try {
      const ticket = await publicApply.uploadTicket(apiBasePath);
      if (file.size > ticket.max_size_mb * 1024 * 1024) {
        throw new ApiError(413, `Your CV exceeds the ${ticket.max_size_mb} MB limit.`);
      }
      await publicApply.uploadCv(ticket, file, (fraction) => {
        if (uploadSeq.current === seq) setCv({ status: "uploading", file, fraction });
      });
      if (uploadSeq.current === seq) {
        setCv({ status: "ready", file, objectKey: ticket.object_key });
      }
    } catch (err) {
      if (uploadSeq.current === seq) {
        input.value = "";
        setCv({ status: "empty" });
        setCvError(
          err instanceof Error ? err.message : "CV upload failed - please try again",
        );
      }
    }
  }

  /** Back to the empty picker. Bumping the sequence drops a late answer from
   * an upload that is still in flight; focus moves to the picker because the
   * button that had it is gone. */
  function removeCv() {
    uploadSeq.current += 1;
    const input = fileRef.current;
    if (input) input.value = "";
    setError(null);
    setCvError(null);
    setCv({ status: "empty" });
    input?.focus();
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setDuplicateNotice(null);

    const data = new FormData(event.currentTarget);
    const invalid = validateForm(data, { demo, cv, screeningQuestions });
    if (Object.keys(invalid).length > 0) {
      showFieldErrors(invalid);
      return;
    }
    setErrors({});

    const str = (name: string) => String(data.get(name) ?? "").trim();
    const opt = (name: string) => (str(name) === "" ? null : str(name));
    // validated above, so never "invalid" here
    const link = (name: string) => normalizeLink(str(name)) as string | null;

    setBusy(true);
    try {
      const received = await publicApply.submit(apiBasePath, {
        name: str("name"),
        email: str("email"),
        message: opt("message"),
        github: link("github"),
        linkedin: link("linkedin"),
        portfolio: link("portfolio"),
        ...(cv.status === "ready" ? { cv_object_key: cv.objectKey, cv_filename: cv.file.name } : {}),
        altcha,
        source,
        ...(screeningQuestions.length > 0
          ? { screening_answers: screeningQuestions.map((q) => screeningAnswer(q, data)) }
          : {}),
      });
      setDone({
        firstName: str("name").split(/\s+/)[0] ?? "",
        quizToken: received.quiz_token,
        statusToken: received.status_token,
        questionCount: received.question_count ?? null,
        secondsPerQuestion: received.seconds_per_question ?? null,
        decisionBy: received.decision_expected_by ?? null,
      });
    } catch (err) {
      const sorted =
        err instanceof ApiError && err.status === 422
          ? serverFieldErrors(err.body, screeningQuestions)
          : null;
      setBusy(false);
      if (sorted && "fields" in sorted) {
        showFieldErrors(sorted.fields);
        return;
      }
      if (err instanceof ApiError && err.status === 409) {
        setCaptchaError(null);
        setDuplicateNotice(err.message);
        return;
      }
      const message =
        sorted?.form ??
        (err instanceof Error ? err.message : "Something went wrong - please try again");
      const captcha = isCaptchaError(message);
      setCaptchaError(captcha);
      if (!captcha) setError(message);
    }
  }

  if (done) {
    const quizPath = done.quizToken ? `/quiz/${done.quizToken}` : null;
    const quizUrl =
      quizPath && typeof window !== "undefined"
        ? new URL(quizPath, window.location.origin).toString()
        : (quizPath ?? "");
    return (
      <div ref={donePanel} className="mx-auto max-w-[560px] scroll-mt-6 text-center">
        <div
          className="mx-auto flex h-11 w-11 items-center justify-center rounded-full"
          style={{ background: "var(--ok-soft)" }}
        >
          <Check
            aria-hidden
            className="h-5 w-5"
            strokeWidth={2.5}
            style={{ color: "var(--ok)" }}
          />
        </div>
        <h2
          ref={doneHeading}
          tabIndex={-1}
          className="mt-5 font-heading text-[27px] leading-[1.2] font-semibold tracking-[-0.01em] outline-none"
        >
          Application received{done.firstName ? `, ${done.firstName}` : ""}
        </h2>
        {quizPath ? (
          <>
            <p className="mx-auto mt-3 max-w-[420px] text-[15px] leading-[23px] text-g600 [text-wrap:pretty]">
              One step left: a short skills assessment. It&apos;s how this team
              shortlists - your CV alone won&apos;t be filtered out by keywords.
            </p>
            <div className="mx-auto mt-7 max-w-[440px] rounded-xl border border-edge p-5 text-left sm:p-[22px]">
              <span className="font-heading text-[16px] font-semibold">
                Skills assessment
              </span>
              <div className="mt-3.5 flex flex-col gap-2 text-sm leading-5 text-g700">
                {assessmentFacts(done.questionCount, done.secondsPerQuestion).map(([marker, fact]) => (
                  <div key={fact} className="flex gap-2.5">
                    <span className="flex w-[34px] shrink-0 items-start pt-0.5 font-mono text-xs leading-4 font-semibold text-brand-text">
                      {marker}
                    </span>
                    <span>{fact}</span>
                  </div>
                ))}
              </div>
              <Link
                href={quizPath}
                className="mt-[18px] flex h-11 w-full items-center justify-center rounded-md bg-brand text-[15px] font-semibold text-brand-foreground hover:brightness-[0.94]"
              >
                Start assessment now
              </Link>
              <p className="mt-2.5 text-center text-[13px] text-g500">
                {demo
                  ? "On the demo your link appears here instead of in an inbox:"
                  : "Or start later. We've emailed this link to you too:"}
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  readOnly
                  aria-label="Assessment link"
                  value={quizUrl}
                  onFocus={(event) => event.currentTarget.select()}
                  className="h-11 min-w-0 flex-1 rounded-sm border border-edge bg-transparent px-2.5 font-mono text-[11.5px] text-g600"
                />
                <CopyButton
                  text={quizUrl}
                  label="Copy assessment link"
                  className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-sm border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
                />
              </div>
            </div>
          </>
        ) : (
          <p className="mx-auto mt-3 max-w-[420px] text-[15px] leading-[23px] text-g600 [text-wrap:pretty]">
            {done.decisionBy
              ? `Thanks for applying. You'll hear from ${companyName ?? "the team"} by ${formatDecisionDay(done.decisionBy)}.`
              : "Thanks for applying - the team will be in touch."}
          </p>
        )}
        {done.statusToken ? (
          <p className="mt-4 text-[13px] text-g500">
            <Link
              href={`/application/${done.statusToken}`}
              className={`${inlineLinkTapCls} text-brand-text hover:underline`}
            >
              Track your application
            </Link>{" "}
            - private link, no account needed.
          </p>
        ) : null}
      </div>
    );
  }

  const uploading = cv.status === "uploading";
  const pct = uploading ? Math.round(cv.fraction * 100) : 0;

  return (
    <form
      ref={formRef}
      // one validation system: the browser's own bubbles are off, every
      // problem renders under its field (validateForm)
      noValidate
      onSubmit={handleSubmit}
      onChange={handleFieldChange}
      onKeyDown={advanceOnEnter}
      className="mx-auto max-w-[560px]"
    >
      <h2 className="font-heading text-[26px] leading-[1.2] font-semibold tracking-[-0.01em]">
        Apply{jobTitle ? ` - ${jobTitle}` : " for this position"}
      </h2>
      <p className="mt-2.5 text-[14.5px] leading-[22px] text-g600">
        {capitalize(applyEffort({ demo, screeningQuestions }))}.
      </p>
      {demo ? (
        <p
          role="note"
          className="mt-4 rounded-md border border-edge bg-muted-fill/40 px-3.5 py-2.5 text-[13px] leading-[19px] text-g600"
        >
          This is a demo workspace. Nothing you type is kept: the application is stored
          with a fictional name, email and links, and a sample CV is attached instead of an
          upload. You still get the real assessment.
        </p>
      ) : null}

      <p className="mt-6 text-[13px] leading-[19px] text-g500">
        Every field is required unless it is marked optional.
      </p>

      <div className="mt-4 flex flex-col gap-[18px]">
        <div>
          <label className="block space-y-2">
            <span className={labelCls}>Name</span>
            <input
              name="name"
              required
              maxLength={200}
              autoComplete="name"
              enterKeyHint="next"
              {...invalidProps(errors, "name")}
              className={inputCls}
            />
          </label>
          <FieldError errors={errors} name="name" />
        </div>
        <div>
          <label className="block space-y-2">
            <span className={labelCls}>Email</span>
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              autoCapitalize="none"
              enterKeyHint="next"
              {...invalidProps(errors, "email")}
              className={inputCls}
            />
          </label>
          <FieldError errors={errors} name="email" />
        </div>

        {demo ? (
          <div className="flex items-center gap-3 rounded-lg border-[1.5px] border-dashed border-edge px-4 py-3.5">
            <FileText aria-hidden className="h-[18px] w-[18px] shrink-0 text-g500" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">CV upload is off on the demo</div>
              <div className="mt-0.5 text-[12.5px] text-g500">
                A sample CV is attached to every demo application.
              </div>
            </div>
          </div>
        ) : (
        <div className="space-y-2">
          <label htmlFor="apply-cv" className={labelCls}>
            CV (PDF)
          </label>
          {/* no native `required`: validateForm owns the "attach your CV" message */}
          {/* the native input is always visually hidden and stays the real
              control (label, validation focus, tab stop while empty); the
              styled label below is what a candidate sees and clicks */}
          <div className="relative flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <input
              id="apply-cv"
              ref={fileRef}
              name="cv"
              type="file"
              accept="application/pdf,.pdf"
              onChange={handleFileChange}
              aria-invalid={errors.cv ? true : undefined}
              // a problem replaces the format hint as the description
              aria-describedby={
                errors.cv ? errorId("cv") : cv.status === "empty" ? "apply-cv-hint" : undefined
              }
              // once a file is picked, Replace and Remove are the way back in
              tabIndex={cv.status === "empty" ? undefined : -1}
              className="peer sr-only"
            />
            {cv.status === "empty" ? (
              <>
                {/* the invalid border follows the hidden input; so does the focus
                    ring, drawn by the .candidate-focus rule in globals.css */}
                <label
                  htmlFor="apply-cv"
                  className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-md border-[1.5px] border-edge px-3.5 text-[15px] font-medium hover:bg-divider peer-aria-[invalid=true]:border-[var(--danger)]"
                >
                  <Upload aria-hidden className="h-4 w-4 shrink-0 text-g500" />
                  Choose PDF
                </label>
                <span id="apply-cv-hint" className="text-[13px] text-g500">
                  {cvMaxSizeMb ? `PDF, up to ${cvMaxSizeMb} MB` : "PDF only"}
                </span>
              </>
            ) : null}
          </div>
          {cv.status !== "empty" ? (
            <div className="rounded-lg border-[1.5px] border-edge px-4 py-3.5">
              <div className="flex items-center gap-3">
                {uploading ? (
                  <FileText aria-hidden className="h-[18px] w-[18px] shrink-0 text-g500" />
                ) : (
                  <Check
                    aria-hidden
                    data-testid="cv-uploaded-check"
                    className="h-[18px] w-[18px] shrink-0 text-ok"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{cv.file.name}</div>
                  <div className="mt-0.5 font-mono text-[11px] text-g500">
                    {uploading
                      ? `uploading - ${pct}% of ${formatFileSize(cv.file.size)}`
                      : `uploaded · ${formatFileSize(cv.file.size)}`}
                  </div>
                </div>
                {uploading ? (
                  <span className="shrink-0 font-mono text-xs text-brand-text">{pct}%</span>
                ) : (
                  <div className="-my-3 -mr-2 flex shrink-0 items-center">
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      className="inline-flex min-h-11 items-center px-2 text-[13px] text-g500 underline hover:text-foreground"
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      onClick={removeCv}
                      aria-label={`Remove ${cv.file.name}`}
                      className="inline-flex min-h-11 items-center px-2 text-[13px] text-g500 underline hover:text-foreground"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
              {uploading ? (
                <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-divider">
                  <div className="h-full bg-brand" style={{ width: `${pct}%` }} />
                </div>
              ) : null}
            </div>
          ) : null}
          {/* CV problems sit under the CV control, not next to the submit button */}
          <FieldError errors={errors} name="cv" live={cvErrorLive} />
        </div>
        )}
      </div>

      {screeningQuestions.length > 0 ? (
        <div className="mt-8">
          <span className="label-overline text-g500">
            A few questions from {companyName ?? "the company"}
          </span>
          <div className="mt-3 flex flex-col gap-4">
            {screeningQuestions.map((question) => (
              <ScreeningField key={question.id} question={question} errors={errors} />
            ))}
          </div>
        </div>
      ) : null}

      {/* a real group: the legend makes every field inside read as optional */}
      <fieldset className="mt-8">
        <legend className="label-overline text-g500">Optional</legend>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {/* text + inputMode url: "github.com/me" is fine, https:// is added on submit */}
          {(
            [
              ["github", "GitHub", "github.com/you"],
              ["linkedin", "LinkedIn", "linkedin.com/in/you"],
              ["portfolio", "Portfolio", "example.com"],
            ] as const
          ).map(([name, label, placeholder]) => (
            <div key={name}>
              <label className="block space-y-2">
                <span className={labelCls}>{label}</span>
                <input
                  name={name}
                  type="text"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete="url"
                  enterKeyHint="next"
                  placeholder={placeholder}
                  {...invalidProps(errors, name)}
                  className={inputCls}
                />
              </label>
              <FieldError errors={errors} name={name} />
            </div>
          ))}
        </div>
        <label className="mt-4 block space-y-2">
          <span className={labelCls}>Message</span>
          <textarea
            name="message"
            rows={4}
            maxLength={5000}
            className="w-full rounded-md border-[1.5px] border-edge bg-transparent px-3.5 py-2.5 text-[15px] text-foreground"
          />
          {/* Art. 9 minimization nudge - special-category data is not sought */}
          <span className="block text-[12.5px] leading-[18px] text-g500">
            Please leave out sensitive personal details (health, beliefs, family situation) -
            they play no part in the review.
          </span>
        </label>
      </fieldset>

      <Captcha onChange={setAltcha} error={captchaError} />

      {error ? (
        <p role="alert" className="mt-4 text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      ) : null}

      {duplicateNotice ? (
        <div
          role="alert"
          className="mt-4 rounded-md border-[1.5px] border-edge px-3.5 py-3 text-sm leading-[21px] text-foreground"
        >
          <p className="font-semibold">{duplicateNotice}</p>
          <p className="mt-1 text-g500">
            Check the inbox of the address you applied with, and its spam folder. The links
            open your application status and, while it is open, your assessment.
          </p>
        </div>
      ) : null}

      {privacyHref ? (
        // Art. 13 short layer at the point of collection. Deliberately a
        // notice, not a consent checkbox - the basis is 6(1)(b).
        <p className="mt-6 text-[12.5px] leading-[18px] text-g500">
          By applying, {companyName ?? "the company"} processes your details to consider
          you for this role. How it&apos;s handled, how long it&apos;s kept, and your
          rights:{" "}
          <a
            href={privacyHref}
            target="_blank"
            rel="noreferrer"
            className={`${inlineLinkTapCls} underline`}
          >
            privacy notice
          </a>
          .
        </p>
      ) : null}

      <button
        type="submit"
        disabled={busy || uploading}
        className="mt-7 flex h-[46px] w-full items-center justify-center rounded-md bg-brand text-[15px] font-semibold text-brand-foreground hover:brightness-[0.94] disabled:bg-muted-fill disabled:text-g500 disabled:hover:brightness-100"
      >
        {busy ? "Submitting…" : "Submit application"}
      </button>
      {uploading ? (
        <p className="mt-3 text-center font-mono text-xs text-g500">
          Waiting for upload to finish…
        </p>
      ) : null}
    </form>
  );
}
