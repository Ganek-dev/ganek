"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";

import { Check, Eye, EyeOff, Loader2 } from "lucide-react";

import { AuthShell } from "@/components/AuthShell";
import { Captcha, isCaptchaError } from "@/components/Captcha";
import { GoogleButton } from "@/components/GoogleButton";
import { ApiError, api, type InstanceLimits } from "@/lib/api";
import { careersDisplay, careersSlugPreview } from "@/lib/careers";
import { homePath } from "@/lib/home";

/** Signup / first-run setup, handoff screen 13b. Company name gets a live
 * slug preview underneath. With ?google=pending (arriving from the Google
 * callback, which parked the signed account token in an httponly cookie)
 * this becomes the name-your-company onboarding step: Google already
 * vouched for the email, so no password is collected. In single mode the
 * backend refuses a second company, so once the instance is set up the page
 * says so instead of offering a form; a signed-in visitor goes home. */

const inputCls =
  "h-10 w-full rounded-md border-[1.5px] border-edge bg-surface px-3.5 text-sm outline-none focus:border-accent";

type Field = "display_name" | "email" | "password" | "company_name";
type FieldErrors = Partial<Record<Field, string>>;

const FIELD_ORDER: Field[] = ["display_name", "email", "password", "company_name"];

/** Plain copy per field for a 422, instead of the validator's own text
 * ("value is not a valid email address: The part after the @-sign..."). */
function plainFieldError(field: Field, type: string): string {
  if (field === "display_name") return "Use 100 characters or fewer";
  if (field === "email") return "Enter a full email address like name@company.com";
  if (field === "password") {
    return type === "string_too_long" ? "Use 128 characters or fewer" : "Use at least 10 characters";
  }
  return type === "string_too_long" ? "Use 200 characters or fewer" : "Enter your company name";
}

/** Maps FastAPI's validation list (`[{loc: ["body", "email"], type}]`) to
 * the inputs it is about. Errors on fields the form does not show stay out. */
function fieldErrorsFrom(err: unknown): FieldErrors {
  if (!(err instanceof ApiError) || err.status !== 422 || !Array.isArray(err.body)) return {};
  const errors: FieldErrors = {};
  for (const entry of err.body as { loc?: unknown; type?: unknown }[]) {
    const loc: unknown[] = Array.isArray(entry?.loc) ? entry.loc : [];
    const field = loc[loc.length - 1];
    if (typeof field === "string" && (FIELD_ORDER as string[]).includes(field)) {
      const key = field as Field;
      errors[key] ??= plainFieldError(key, typeof entry.type === "string" ? entry.type : "");
    }
  }
  return errors;
}

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <p id={id} className="text-[12.5px] leading-[18px] text-red-600 dark:text-red-400">
      {message}
    </p>
  );
}

function toSlug(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** "Up to 50 open jobs, 100 applications an hour and 500 candidate emails a
 * day" from the instance limits; guards that are off (0) drop out. */
function limitsSentence(limits: InstanceLimits): string {
  const parts = [
    limits.active_jobs > 0 ? `${limits.active_jobs} open jobs` : null,
    limits.applications_per_hour > 0 ? `${limits.applications_per_hour} applications an hour` : null,
    limits.emails_per_day > 0 ? `${limits.emails_per_day} candidate emails a day` : null,
  ].filter((part): part is string => part !== null);
  if (parts.length === 0) return "No usage limits on this instance";
  const last = parts.pop();
  return `Up to ${parts.length > 0 ? `${parts.join(", ")} and ${last}` : last}`;
}

/** Multi-mode only: what a stranger is signing up for (card B3). Single
 * mode is the operator's own instance; they set these limits themselves. */
function WhatYouGet({ limits }: { limits: InstanceLimits }) {
  const items = [
    "A branded careers page and apply flow, server-rendered for search engines",
    "Skill quizzes from the curated question bank, timed and scored on the server",
    limitsSentence(limits),
    "No candidate accounts and no trackers on candidate pages",
  ];
  return (
    <section
      aria-labelledby="what-you-get"
      className="rounded-md border border-edge bg-muted-fill/40 px-3.5 py-3"
    >
      <h2
        id="what-you-get"
        className="font-mono text-[11px] font-medium tracking-wide text-g500 uppercase"
      >
        What you get
      </h2>
      <ul className="mt-2 space-y-1.5">
        {items.map((item) => (
          <li key={item} className="flex gap-2 text-[12.5px] leading-[18px] text-g600">
            <Check
              aria-hidden
              className="mt-[3px] h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400"
            />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Single mode serves the careers page at the instance root, so the preview
 * shows the same URL the checklist and Branding show; multi mode previews
 * the slug-bearing /c/ path as the name is typed. */
function SlugPreview({ slug, single }: { slug: string; single: boolean }) {
  if (single) {
    return (
      <p className="mt-0.5 flex items-center gap-1.5 font-mono text-[11.5px] text-g600">
        <Check aria-hidden className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
        <span>{careersDisplay("single", slug)} - your careers page</span>
      </p>
    );
  }
  if (slug === "") {
    return (
      <p className="mt-0.5 font-mono text-[11.5px] text-g500">
        your careers page URL will show here
      </p>
    );
  }
  return (
    <p className="mt-0.5 flex items-center gap-1.5 font-mono text-[11.5px] text-g600">
      <Check aria-hidden className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
      <span>{careersSlugPreview(slug)} - your careers page</span>
    </p>
  );
}

function SetupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [altcha, setAltcha] = useState<string | null>(null);
  const [captchaError, setCaptchaError] = useState<ReturnType<typeof isCaptchaError>>(null);
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [google, setGoogle] = useState(false);
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [limits, setLimits] = useState<InstanceLimits | null>(null);
  const [setupComplete, setSetupComplete] = useState(false);
  const [single, setSingle] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [showPassword, setShowPassword] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const companyRef = useRef<HTMLInputElement>(null);

  function clearFieldError(field: Field) {
    setFieldErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  const googlePending = searchParams.get("google") === "pending";
  const slug = toSlug(companyName);

  useEffect(() => {
    let cancelled = false;
    api
      .providers()
      .then((p) => {
        if (cancelled) return;
        setGoogle(p.google);
        if (p.mode === "single" && p.setup_complete) setSetupComplete(true);
        else if (p.mode === "single") setSingle(true);
        // the panel is for strangers on a multi-company instance only
        if (p.mode === "multi" && p.limits) setLimits(p.limits);
      })
      .catch(() => {
        /* flag stays false and the panel stays hidden; password signup is unaffected */
      });
    if (googlePending) {
      // the account token sits in an httponly cookie; the server tells us
      // which email it vouched for (or 410 when the session expired)
      api
        .googleSignupPending()
        .then((p) => {
          if (!cancelled) setGoogleEmail(p.email);
        })
        .catch((err: unknown) => {
          if (!cancelled && err instanceof ApiError && err.status === 410) setExpired(true);
          /* other failures: the banner falls back to "your Google account" */
        });
    }
    return () => {
      cancelled = true;
    };
  }, [googlePending]);

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then((user) => {
        if (!cancelled) router.replace(homePath(user));
      })
      .catch(() => {
        /* signed out: this page is for them */
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    setBusy(true);
    const data = new FormData(event.currentTarget);
    const company_name = String(data.get("company_name") ?? "").trim();
    try {
      if (googlePending) {
        await api.googleSignup({ company_name });
      } else {
        const email = String(data.get("email") ?? "").trim();
        // optional: left empty, the backend derives a name from the email
        const display_name = String(data.get("display_name") ?? "").trim();
        const created = await api.register({
          company_name,
          email,
          password: String(data.get("password") ?? ""),
          ...(display_name ? { display_name } : {}),
          altcha,
        });
        if (created.pending_verification) {
          // multi-mode instances verify the inbox before the workspace goes live
          setPendingEmail(email);
          return;
        }
      }
      router.push("/admin");
    } catch (err) {
      const byField = fieldErrorsFrom(err);
      const first = FIELD_ORDER.find((field) => byField[field] !== undefined);
      if (first) {
        // each message sits under its own input; focus goes to the first one
        setFieldErrors(byField);
        setCaptchaError(null);
        setBusy(false);
        const refs = {
          display_name: nameRef,
          email: emailRef,
          password: passwordRef,
          company_name: companyRef,
        };
        refs[first].current?.focus();
        return;
      }
      const message = err instanceof Error ? err.message : "Signup failed";
      const captcha = isCaptchaError(message);
      setCaptchaError(captcha);
      if (captcha) {
        // the widget shows the hint; nothing else went wrong
      } else if (googlePending && /expired/i.test(message)) {
        setExpired(true);
      } else {
        setError(message);
      }
      setBusy(false);
    }
  }

  if (setupComplete) {
    return (
      <AuthShell
        title="This instance is already set up"
        subtitle="Ask your admin for an invite to join the team."
      >
        <Link
          href="/login"
          className="inline-flex h-[42px] w-full items-center justify-center rounded-md bg-inverse text-[14.5px] font-semibold text-inverse-foreground hover:brightness-[0.94]"
        >
          Log in
        </Link>
      </AuthShell>
    );
  }

  if (pendingEmail) {
    return (
      <AuthShell
        title="Check your inbox"
        subtitle={`We sent a verification link to ${pendingEmail}. Your workspace activates when you click it.`}
        footer={
          <Link href="/login" className="font-medium text-accent-text hover:underline">
            ← Back to log in
          </Link>
        }
      >
        <p className="text-[13px] leading-[20px] text-g600">
          Unverified signups are removed after a week. Nothing arriving? Check spam, or
          resend the link.
        </p>
        <button
          type="button"
          disabled={resent}
          onClick={() => {
            setResent(true);
            void api.resendVerification({ email: pendingEmail }).catch(() => {
              /* quiet by design - reveals nothing about which signups exist */
            });
          }}
          className="inline-flex h-9 items-center justify-center rounded-md border-[1.5px] border-edge px-4 text-[13.5px] font-semibold hover:border-accent hover:text-accent-text disabled:opacity-50"
        >
          {resent ? "Link resent" : "Resend the link"}
        </button>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={single ? "Set up Ganek" : "Create your workspace"}
      subtitle={
        single
          ? "One-time setup: create the admin account for this instance. Sign-up closes afterwards."
          : limits
            ? "Name your company and we email you a link to activate it."
            : undefined
      }
      footer={
        single ? undefined : (
          <>
            Already have one?{" "}
            <Link href="/login" className="font-medium text-accent-text hover:underline">
              Log in
            </Link>
          </>
        )
      }
    >
      {googlePending && !expired ? (
        <p className="rounded-md border border-edge bg-muted-fill/40 px-3 py-2 text-[12.5px] text-g500">
          Signing up with Google as{" "}
          <span className="font-medium text-g600">{googleEmail ?? "your Google account"}</span>.
          Just name your company to finish.
        </p>
      ) : null}

      {expired ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          This Google signup session expired.{" "}
          <Link href="/login" className="font-medium underline">
            Sign in with Google again
          </Link>{" "}
          to restart.
        </p>
      ) : null}

      {!googlePending && google ? (
        <>
          <GoogleButton label="Sign up with Google" />
          <div className="flex items-center gap-3 pt-2">
            <span aria-hidden className="h-px flex-1 bg-edge" />
            <span className="font-mono text-[11px] tracking-wide text-g500 uppercase">
              or with email
            </span>
            <span aria-hidden className="h-px flex-1 bg-edge" />
          </div>
        </>
      ) : null}

      <form onSubmit={handleSubmit} aria-busy={busy} className="flex flex-col gap-3.5">
        {googlePending ? null : (
          <>
            <div className="flex flex-col gap-2">
              <label htmlFor="display_name" className="text-[13.5px] font-medium">
                Your name
              </label>
              <input
                ref={nameRef}
                id="display_name"
                name="display_name"
                type="text"
                autoComplete="name"
                maxLength={100}
                placeholder="Ines Berg"
                aria-invalid={fieldErrors.display_name ? true : undefined}
                aria-describedby={
                  fieldErrors.display_name
                    ? "display_name-hint display_name-error"
                    : "display_name-hint"
                }
                onChange={() => clearFieldError("display_name")}
                className={inputCls}
              />
              <p id="display_name-hint" className="text-[12.5px] leading-[18px] text-g600">
                Optional. Your team and reviewers see this name
              </p>
              <FieldError id="display_name-error" message={fieldErrors.display_name} />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="email" className="text-[13.5px] font-medium">
                Work email
              </label>
              <input
                ref={emailRef}
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                placeholder="you@company.com"
                aria-invalid={fieldErrors.email ? true : undefined}
                aria-describedby={fieldErrors.email ? "email-error" : undefined}
                onChange={() => clearFieldError("email")}
                className={inputCls}
              />
              <FieldError id="email-error" message={fieldErrors.email} />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="password" className="text-[13.5px] font-medium">
                Password
              </label>
              <div className="relative">
                <input
                  ref={passwordRef}
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={10}
                  required
                  aria-invalid={fieldErrors.password ? true : undefined}
                  aria-describedby={
                    fieldErrors.password ? "password-hint password-error" : "password-hint"
                  }
                  onChange={() => clearFieldError("password")}
                  className={`${inputCls} pr-11`}
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((shown) => !shown)}
                  className="absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center rounded-r-md text-g500 hover:text-accent-text focus-visible:outline-2 focus-visible:outline-accent"
                >
                  {showPassword ? (
                    <EyeOff aria-hidden className="h-4 w-4" />
                  ) : (
                    <Eye aria-hidden className="h-4 w-4" />
                  )}
                </button>
              </div>
              <p id="password-hint" className="text-[12.5px] leading-[18px] text-g600">
                At least 10 characters
              </p>
              <FieldError id="password-error" message={fieldErrors.password} />
            </div>
          </>
        )}
        <div className="flex flex-col gap-2">
          <label htmlFor="company_name" className="text-[13.5px] font-medium">
            Company name
          </label>
          <input
            ref={companyRef}
            id="company_name"
            name="company_name"
            type="text"
            required
            placeholder="Acme Labs"
            value={companyName}
            aria-invalid={fieldErrors.company_name ? true : undefined}
            aria-describedby={fieldErrors.company_name ? "company_name-error" : undefined}
            onChange={(event) => {
              setCompanyName(event.target.value);
              clearFieldError("company_name");
            }}
            className={inputCls}
          />
          <FieldError id="company_name-error" message={fieldErrors.company_name} />
          <SlugPreview slug={slug} single={single} />
        </div>
        {googlePending ? null : <Captcha onChange={setAltcha} error={captchaError} />}
        {error ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : null}
        <p role="status" className="sr-only">
          {busy ? "Creating your workspace" : ""}
        </p>
        <button
          type="submit"
          disabled={busy || expired}
          className="mt-1 inline-flex h-[42px] w-full items-center justify-center rounded-md bg-inverse text-[14.5px] font-semibold text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
        >
          {busy ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
              Creating...
            </span>
          ) : (
            "Create workspace"
          )}
        </button>
      </form>
      {limits ? <WhatYouGet limits={limits} /> : null}
      <p className="text-center font-mono text-[11px] leading-4 text-g500">
        Open source · self-hostable · no candidate accounts, ever
      </p>
    </AuthShell>
  );
}

export default function SetupPage() {
  return (
    <Suspense>
      <SetupForm />
    </Suspense>
  );
}
