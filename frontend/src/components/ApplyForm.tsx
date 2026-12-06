"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import { Check, FileText, Timer } from "lucide-react";

import { ApiError, publicApply } from "@/lib/api";
import { applyEffort } from "@/lib/apply-duration";
import { assessmentDuration } from "@/lib/assessment-duration";
import type { PublicScreeningQuestion } from "@/lib/public-api";


import { Captcha, isCaptchaError } from "./Captcha";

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
  "h-[42px] w-full rounded-md border-[1.5px] border-edge bg-transparent px-3.5 text-[15px] text-foreground";
const labelCls = "text-sm font-medium";

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function assessmentFacts(secondsPerQuestion: number | null): [React.ReactNode, string][] {
  return [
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
  ];
}

/** The posted answer for one question: null when an optional one was left
 * blank; a ticked acknowledgment is `true`. Required ones never reach here
 * empty: the browser's own validation stops the submit first. */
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

/** The apply route's 422 for screening answers is a list of
 * `{question_id, reason}`. Name the question for ids this page knows; an id
 * it does not know means the recruiter changed the questions after the page
 * loaded, and the honest advice is to reload. */
export function screeningErrorMessage(
  body: unknown,
  questions: PublicScreeningQuestion[],
): string | null {
  if (!Array.isArray(body) || body.length === 0) return null;
  const items = body.filter(
    (item): item is { question_id: string; reason?: string } =>
      typeof item === "object" && item !== null && typeof (item as { question_id?: unknown }).question_id === "string",
  );
  if (items.length !== body.length) return null;
  const known = new Map(questions.map((q) => [q.id, q.prompt]));
  if (items.some((item) => !known.has(item.question_id))) {
    return "The questions on this form changed since you opened it - please reload the page and apply again.";
  }
  const prompts = items.map((item) => `"${known.get(item.question_id)}"`);
  return `Please check your answer to ${prompts.join(" and ")} and submit again.`;
}

// One convention for the whole form: a field is required unless its label says
// "(optional)". The marker is real label text, so assistive tech reads it too.
const OptionalMark = () => (
  <>
    {" "}
    <span className="font-normal text-g500">(optional)</span>
  </>
);

function ScreeningField({ question }: { question: PublicScreeningQuestion }) {
  const name = `sq_${question.id}`;
  const radioCls = "h-4 w-4 accent-[var(--brand-primary)]";
  if (question.type === "acknowledgment") {
    return (
      <label className="flex items-start gap-2.5 text-[14.5px] leading-[22px]">
        <input type="checkbox" name={name} value="true" required className={`mt-1 ${radioCls}`} />
        <span>{question.prompt}</span>
      </label>
    );
  }
  if (question.type === "short_text") {
    return (
      <label className="block space-y-2">
        <span className={labelCls}>
          {question.prompt}
          {question.required ? null : <OptionalMark />}
        </span>
        <input name={name} maxLength={500} required={question.required} className={inputCls} />
      </label>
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
      <label className="block space-y-2">
        <span className={labelCls}>
          {question.prompt}
          {question.required ? null : <OptionalMark />}
        </span>
        <select name={name} required={question.required} defaultValue="" className={inputCls}>
          <option value="">Choose...</option>
          {choices.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <fieldset className="space-y-2">
      <legend className={labelCls}>
        {question.prompt}
        {question.required ? null : <OptionalMark />}
      </legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {choices.map((choice) => (
          <label key={choice.value} className="flex items-center gap-2 text-[14.5px]">
            <input
              type="radio"
              name={name}
              value={choice.value}
              required={question.required}
              className={radioCls}
            />
            {choice.label}
          </label>
        ))}
      </div>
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
}) {
  const [error, setError] = useState<string | null>(null);
  const [altcha, setAltcha] = useState<string | null>(null);
  const [captchaError, setCaptchaError] = useState<ReturnType<typeof isCaptchaError>>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{
    firstName: string;
    quizToken: string | null;
    statusToken: string | null;
    questionCount: number | null;
    secondsPerQuestion: number | null;
  } | null>(
    null,
  );
  const [cv, setCv] = useState<CvState>({ status: "empty" });
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadSeq = useRef(0);

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    setError(null);
    if (!file || file.size === 0) {
      setCv({ status: "empty" });
      return;
    }
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      input.value = "";
      setCv({ status: "empty" });
      setError("Your CV must be a PDF file.");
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
        setError(
          err instanceof Error ? err.message : "CV upload failed - please try again",
        );
      }
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (cv.status === "uploading") {
      setError("Please wait for the CV upload to finish.");
      return;
    }
    if (!demo && cv.status !== "ready") {
      setError("Please attach your CV as a PDF.");
      return;
    }

    const data = new FormData(event.currentTarget);
    const str = (name: string) => String(data.get(name) ?? "").trim();
    const opt = (name: string) => (str(name) === "" ? null : str(name));

    setBusy(true);
    try {
      const received = await publicApply.submit(apiBasePath, {
        name: str("name"),
        email: str("email"),
        message: opt("message"),
        github: opt("github"),
        linkedin: opt("linkedin"),
        portfolio: opt("portfolio"),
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
      });
    } catch (err) {
      const screening =
        err instanceof ApiError && err.status === 422
          ? screeningErrorMessage(err.body, screeningQuestions)
          : null;
      const message =
        screening ??
        (err instanceof Error ? err.message : "Something went wrong - please try again");
      const captcha = isCaptchaError(message);
      setCaptchaError(captcha);
      if (!captcha) setError(message);
      setBusy(false);
    }
  }

  if (done) {
    const quizPath = done.quizToken ? `/quiz/${done.quizToken}` : null;
    const quizUrl =
      quizPath && typeof window !== "undefined"
        ? new URL(quizPath, window.location.origin).toString()
        : (quizPath ?? "");
    return (
      <div className="mx-auto max-w-[560px] text-center">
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
        <h2 className="mt-5 font-heading text-[27px] leading-[1.2] font-semibold tracking-[-0.01em]">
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
                {assessmentFacts(done.secondsPerQuestion).map(([marker, fact]) => (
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
                  : "or later - save your personal link:"}
              </p>
              <input
                readOnly
                aria-label="Assessment link"
                value={quizUrl}
                onFocus={(event) => event.currentTarget.select()}
                className="mt-1.5 h-9 w-full rounded-sm border border-edge bg-transparent px-2.5 text-center font-mono text-[11.5px] text-g600"
              />
            </div>
            <p className="mt-6 font-mono text-[11px] text-g400">
              Set aside {assessmentDuration(done.questionCount, done.secondsPerQuestion)} - tab
              switches, pastes &amp; resizes are recorded
            </p>
          </>
        ) : (
          <p className="mx-auto mt-3 max-w-[420px] text-[15px] leading-[23px] text-g600">
            Thanks for applying - the team will be in touch.
          </p>
        )}
        {done.statusToken ? (
          <p className="mt-4 text-[13px] text-g500">
            <Link
              href={`/application/${done.statusToken}`}
              className="text-brand-text hover:underline"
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
    <form onSubmit={handleSubmit} className="mx-auto max-w-[560px]">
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
        <label className="block space-y-2">
          <span className={labelCls}>Name</span>
          <input name="name" required maxLength={200} className={inputCls} />
        </label>
        <label className="block space-y-2">
          <span className={labelCls}>Email</span>
          <input name="email" type="email" required className={inputCls} />
        </label>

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
          {/* no native `required`: jsdom cannot validate file inputs and the JS guard gives a friendlier message */}
          <input
            id="apply-cv"
            ref={fileRef}
            name="cv"
            type="file"
            accept="application/pdf,.pdf"
            onChange={handleFileChange}
            // once a file is picked the input is visually hidden: keep it out
            // of the tab order, the Replace button opens it
            tabIndex={cv.status === "empty" ? undefined : -1}
            className={cv.status === "empty" ? inputCls + " py-2" : "sr-only"}
          />
          {cv.status !== "empty" ? (
            <div className="rounded-lg border-[1.5px] border-edge px-4 py-3.5">
              <div className="flex items-center gap-3">
                <FileText aria-hidden className="h-[18px] w-[18px] shrink-0 text-g500" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{cv.file.name}</div>
                  <div className="mt-0.5 font-mono text-[11px] text-g500">
                    {uploading
                      ? `uploading - ${pct}% of ${formatMB(cv.file.size)}`
                      : `uploaded · ${formatMB(cv.file.size)}`}
                  </div>
                </div>
                {uploading ? (
                  <span className="shrink-0 font-mono text-xs text-brand-text">{pct}%</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="shrink-0 text-[13px] text-g500 underline hover:text-foreground"
                  >
                    Replace
                  </button>
                )}
              </div>
              {uploading ? (
                <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-divider">
                  <div className="h-full bg-brand" style={{ width: `${pct}%` }} />
                </div>
              ) : null}
            </div>
          ) : null}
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
              <ScreeningField key={question.id} question={question} />
            ))}
          </div>
        </div>
      ) : null}

      {/* a real group: the legend makes every field inside read as optional */}
      <fieldset className="mt-8">
        <legend className="label-overline text-g500">Optional</legend>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="block space-y-2">
            <span className={labelCls}>GitHub</span>
            <input name="github" type="url" placeholder="https://" className={inputCls} />
          </label>
          <label className="block space-y-2">
            <span className={labelCls}>LinkedIn</span>
            <input name="linkedin" type="url" placeholder="https://" className={inputCls} />
          </label>
          <label className="block space-y-2">
            <span className={labelCls}>Portfolio</span>
            <input name="portfolio" type="url" placeholder="https://" className={inputCls} />
          </label>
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

      {privacyHref ? (
        // Art. 13 short layer at the point of collection. Deliberately a
        // notice, not a consent checkbox - the basis is 6(1)(b).
        <p className="mt-6 text-[12.5px] leading-[18px] text-g500">
          By applying, {companyName ?? "the company"} processes your details to consider
          you for this role. How it&apos;s handled, how long it&apos;s kept, and your
          rights:{" "}
          <a href={privacyHref} target="_blank" rel="noreferrer" className="underline">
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
