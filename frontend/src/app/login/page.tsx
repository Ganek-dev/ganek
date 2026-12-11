"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FlaskConical } from "lucide-react";
import { Suspense, useEffect, useState } from "react";

import { AuthShell } from "@/components/AuthShell";
import { GoogleButton } from "@/components/GoogleButton";
import { SsoButton } from "@/components/SsoButton";
import { api, publicInvites, type PublicInvite } from "@/lib/api";
import { homePath, isReviewNext, safeNext } from "@/lib/home";
import { BusyLabel } from "@/components/BusyLabel";

/** Login, handoff screen 13a. Google and single sign-on (OpenID Connect)
 * appear when the instance has them configured (providers flags); the
 * backend redirects back here with ?error=<code> when a flow can't complete.
 * A set-up single-mode instance names its company and drops the "create a
 * workspace" link (registration is closed there); a signed-in visitor goes
 * home. Opened from a team invite (`?next=/invite/<token>&email=<invited>`)
 * it names the invited account and the company, prefills the email and
 * offers no new workspace; "Forgot?" keeps `next` so a reset finds the way
 * back. */

// placeholder: the --placeholder token (4.5:1); the browser default was 3.7:1
const inputCls =
  "h-10 w-full rounded-md border-[1.5px] border-edge bg-surface px-3.5 text-sm outline-none placeholder:text-(--placeholder) focus:border-accent";

const OAUTH_ERRORS: Record<string, string> = {
  "use-password":
    "An account with this email already exists - log in with your password below.",
  "account-disabled": "Your account is deactivated. Contact your workspace admin.",
  "google-failed": "Google sign-in didn't complete. Please try again.",
  "oidc-failed": "Single sign-on didn't complete. Please try again.",
  "oidc-no-account":
    "No account here matches that single sign-on. Log in with your email, or ask your admin for an invite.",
};

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState(false);
  const [ssoName, setSsoName] = useState<string | null>(null);
  const [demoLogin, setDemoLogin] = useState<{ email: string; password: string } | null>(null);
  const [setupComplete, setSetupComplete] = useState(false);
  const [companyName, setCompanyName] = useState<string | null>(null);
  // card A6: the password (or Google) passed; a code is needed. Google
  // sign-ins with 2FA land here as /login?mfa=<token>.
  const [mfaToken, setMfaToken] = useState<string | null>(searchParams.get("mfa"));

  const oauthError = OAUTH_ERRORS[searchParams.get("error") ?? ""] ?? null;
  const next = safeNext(searchParams.get("next"));
  const reviewing = isReviewNext(next);
  // safeNext only lets a team-invite path through with this prefix
  const inviteToken = next?.startsWith("/invite/") ? next.slice("/invite/".length) : null;
  const [invite, setInvite] = useState<PublicInvite | null>(null);
  const [email, setEmail] = useState(() =>
    inviteToken ? (searchParams.get("email") ?? "").trim() : "",
  );

  useEffect(() => {
    if (!inviteToken) return;
    let cancelled = false;
    publicInvites
      .get(inviteToken)
      .then((loaded) => {
        if (cancelled || !loaded) return;
        setInvite(loaded);
        setEmail((current) => current || loaded.email);
      })
      .catch(() => {
        /* the invite page itself explains a dead link; keep the plain form */
      });
    return () => {
      cancelled = true;
    };
  }, [inviteToken]);

  useEffect(() => {
    let cancelled = false;
    api
      .providers()
      .then((p) => {
        if (cancelled) return;
        setGoogle(p.google);
        setSsoName(p.oidc ? p.oidc_name || "SSO" : null);
        setDemoLogin(p.demo && p.demo_login ? p.demo_login : null);
        if (p.mode === "single" && p.setup_complete) {
          setSetupComplete(true);
          setCompanyName(p.company_name || null);
        }
      })
      .catch(() => {
        /* flag stays false - password login is unaffected */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then((user) => {
        if (!cancelled) router.replace(next ?? homePath(user));
      })
      .catch(() => {
        /* signed out: show the form */
      });
    return () => {
      cancelled = true;
    };
  }, [router, next]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    await signIn(String(data.get("email") ?? "").trim(), String(data.get("password") ?? ""));
  }

  async function signIn(email: string, password: string) {
    setError(null);
    setBusy(true);
    try {
      const user = await api.login({ email, password });
      if (user.mfa_required && user.mfa_token) {
        setMfaToken(user.mfa_token);
        setBusy(false);
        return;
      }
      router.push(next ?? homePath(user));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
      setBusy(false);
    }
  }

  async function handleCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!mfaToken) return;
    setError(null);
    setBusy(true);
    const code = String(new FormData(event.currentTarget).get("code") ?? "");
    try {
      const user = await api.mfaVerify({ mfa_token: mfaToken, code });
      router.push(next ?? homePath(user));
    } catch (err) {
      const message = err instanceof Error ? err.message : "Wrong code";
      if (/sign in again/i.test(message)) setMfaToken(null); // token expired
      setError(message);
      setBusy(false);
    }
  }

  if (mfaToken) {
    return (
      <AuthShell
        title="Enter your code"
        footer={
          <button
            type="button"
            onClick={() => setMfaToken(null)}
            className="font-medium text-accent-text hover:underline"
          >
            Back to login
          </button>
        }
      >
        {/* keyed: without it React reuses the email input's DOM node for the
            code field and the typed email bleeds into it */}
        <form key="mfa-step" onSubmit={handleCode} className="flex flex-col gap-3.5">
          <label className="flex flex-col gap-2">
            <span className="text-[13.5px] font-medium">Authenticator code</span>
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              required
              placeholder="123 456"
              className={inputCls}
            />
          </label>
          <span className="text-[12.5px] text-g500">
            Lost the app? A recovery code works here too.
          </span>
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <button
            aria-busy={busy || undefined}
            type="submit"
            disabled={busy}
            className="mt-1 inline-flex h-[42px] w-full items-center justify-center rounded-md bg-inverse text-[14.5px] font-semibold text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
          >
            <BusyLabel busy={busy}>Continue</BusyLabel>
          </button>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={
        invite
          ? `Sign in as ${invite.email} to ${invite.already_member ? "go to" : "join"} ${invite.company_name}`
          : inviteToken
            ? "Sign in to join"
            : reviewing
              ? "Sign in to review a candidate"
              : companyName
                ? `Log in to ${companyName}`
                : "Log in to your workspace"
      }
      footer={
        setupComplete || reviewing || inviteToken ? undefined : (
          <>
            New to Ganek?{" "}
            <Link href="/setup" className="font-medium text-accent-text hover:underline">
              Create a workspace
            </Link>
          </>
        )
      }
    >
      {oauthError ? (
        <p role="alert" className="text-sm text-danger">
          {oauthError}
        </p>
      ) : null}

      {demoLogin ? (
        <div role="note" className="rounded-md border border-edge bg-muted-fill/40 p-3.5">
          <div className="flex items-center gap-2 text-[13.5px] font-semibold">
            <FlaskConical aria-hidden className="h-4 w-4 text-g500" />
            Demo workspace
          </div>
          <p className="mt-1 text-[12.5px] leading-[18px] text-g500">
            Shared login, fictional data, resets nightly. Sign in as the demo admin{" "}
            <span className="font-mono text-[12px] text-g600">{demoLogin.email}</span>.
          </p>
          <button
            aria-busy={busy || undefined}
            type="button"
            disabled={busy}
            onClick={() => signIn(demoLogin.email, demoLogin.password)}
            className="mt-3 inline-flex h-9 w-full items-center justify-center rounded-md bg-inverse text-[13.5px] font-semibold text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
          >
            <BusyLabel busy={busy}>Sign in to the demo</BusyLabel>
          </button>
        </div>
      ) : null}

      {google || ssoName ? (
        <>
          {ssoName ? (
            <SsoButton
              name={ssoName}
              href={
                next
                  ? `/api/v1/auth/oidc/start?next=${encodeURIComponent(next)}`
                  : "/api/v1/auth/oidc/start"
              }
            />
          ) : null}
          {google ? (
            <GoogleButton
              href={
                next
                  ? `/api/v1/auth/google/start?next=${encodeURIComponent(next)}`
                  : "/api/v1/auth/google/start"
              }
            />
          ) : null}
          <div className="flex items-center gap-3 pt-2">
            <span aria-hidden className="h-px flex-1 bg-edge" />
            <span className="font-mono text-[11px] tracking-wide text-g500 uppercase">
              or with email
            </span>
            <span aria-hidden className="h-px flex-1 bg-edge" />
          </div>
        </>
      ) : null}

      <form key="password-step" onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        <label className="flex flex-col gap-2">
          <span className="text-[13.5px] font-medium">Email</span>
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@company.com"
            className={inputCls}
          />
        </label>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <label htmlFor="password" className="text-[13.5px] font-medium">
              Password
            </label>
            <Link
              href={next ? `/reset?next=${encodeURIComponent(next)}` : "/reset"}
              className="text-xs text-accent-text hover:underline"
            >
              Forgot?
            </Link>
          </div>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className={inputCls}
          />
        </div>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <button
          aria-busy={busy || undefined}
          type="submit"
          disabled={busy}
          className="mt-1 inline-flex h-[42px] w-full items-center justify-center rounded-md bg-inverse text-[14.5px] font-semibold text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
        >
          <BusyLabel busy={busy}>Log in</BusyLabel>
        </button>
      </form>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
