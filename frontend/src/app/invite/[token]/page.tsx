"use client";

import { Eye, EyeOff } from "lucide-react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";

import { AuthShell } from "@/components/AuthShell";
import { GoogleButton } from "@/components/GoogleButton";
import { SsoButton } from "@/components/SsoButton";
import Link from "next/link";

import {
  ApiError,
  api,
  clearSharedGets,
  publicInvites,
  type PublicInvite,
  type UserOut,
} from "@/lib/api";
import { homePath } from "@/lib/home";
import { joinedHome } from "@/lib/joined";
import { useHeldTitle } from "@/lib/use-held-title";

/** Team-invite accept page (magic link from the D6 invite email): shows
 * who's invited where, takes a password, and lands the new user in /admin
 * already logged in. Invalid/revoked links 404, past-deadline links 410.
 * An email that already has an account (in another company) signs in and
 * joins instead (card "SSO + multi-company user membership", slice 7). A new
 * account can also be created through Google or the instance's OpenID
 * Connect provider (slice 11), which must vouch for the invited email.
 * Every dead end (expired, used, already a member, load failure, wrong
 * account) offers a way on: a link or a button. The password rule stays
 * visible under the field, a short password gets a field error instead of the
 * browser's own bubble, and the page area carries the admin focus ring. */

const MIN_PASSWORD = 10;
const MAX_PASSWORD = 128;

const primaryCls =
  "inline-flex h-[42px] w-full items-center justify-center rounded-md bg-inverse text-[14.5px] font-semibold text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50";
const secondaryCls =
  "inline-flex h-[42px] w-full items-center justify-center rounded-md border-[1.5px] border-edge text-[14.5px] font-semibold hover:bg-muted-fill disabled:opacity-50";

const inputCls =
  "h-10 w-full rounded-md border-[1.5px] border-edge bg-surface px-3.5 text-sm outline-none focus:border-accent";

const ROLE_LABELS: Record<PublicInvite["role"], string> = {
  admin: "an Admin",
  member: "a Member",
  reviewer: "a Reviewer",
};

// what the role can do, said to the invitee (the Team page's role hints)
const ROLE_MEANINGS: Record<PublicInvite["role"], string> = {
  admin:
    "As an Admin you can do everything a Member does, plus jobs, questions, team and branding.",
  member: "As a Member you run day-to-day recruiting and review applicants.",
  reviewer: "As a Reviewer you see only the candidates you are asked to score.",
};

/** "Wed, Dec 16" in the reader's time zone, or null when unknown. */
function validUntil(expiresAt: string | null | undefined): string | null {
  if (!expiresAt) return null;
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** Who invited you where as what; the old line when the inviter is unknown. */
function InvitedLine({ invite }: { invite: PublicInvite }) {
  if (invite.inviter_label) {
    return (
      <>
        <span className="font-medium text-g600">{invite.inviter_label}</span>{" "}
        invited you to join {invite.company_name} as {ROLE_LABELS[invite.role]}.
      </>
    );
  }
  return <>You&apos;ve been invited as {ROLE_LABELS[invite.role]}.</>;
}

/** The role meaning and the deadline, under the subtitle. */
function InviteDetails({ invite }: { invite: PublicInvite }) {
  const until = validUntil(invite.expires_at);
  return (
    <div className="flex flex-col gap-1 text-center text-[12.5px] leading-[18px] text-g500">
      <p>{ROLE_MEANINGS[invite.role]}</p>
      {until ? <p>Invite valid until {until}</p> : null}
    </div>
  );
}

/** Login that comes back here, naming and prefilling the invited email. */
function signInHref(token: string, email: string): string {
  const query = new URLSearchParams({ next: `/invite/${token}`, email });
  return `/login?${query.toString()}`;
}

const SIGN_IN_ERRORS: Record<string, string> = {
  "google-email-mismatch":
    "That Google account doesn't match this invite. Use the Google account for the invited email, or set a password instead.",
  "email-taken": "An account with this email already exists.",
  "google-invalid":
    "Google sign-in didn't complete. Try again or set a password below.",
  "oidc-email-mismatch":
    "Your single sign-on account didn't confirm the invited email. Sign in there as the invited address, or set a password instead.",
  "oidc-invalid":
    "Single sign-on didn't complete. Try again or set a password below.",
  "oidc-linked":
    "That single sign-on account already belongs to another Ganek account. Sign in with it instead, or set a password below.",
};

function InviteAcceptForm() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [invite, setInvite] = useState<PublicInvite | null>(null);
  const [dead, setDead] = useState<"invalid" | "expired" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // bumps to load the invite again after a network or server failure
  const [attempt, setAttempt] = useState(0);
  // Join answered 409: this account already has a seat there
  const [joinedAlready, setJoinedAlready] = useState(false);
  const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState(false);
  // the OpenID Connect button label, or null when the instance has none
  const [sso, setSso] = useState<string | null>(null);
  // existing-account invites: who is signed in here (null = nobody)
  const [me, setMe] = useState<UserOut | null | undefined>(undefined);
  // providers answered (or failed): only then is "password only" known
  const [providersKnown, setProvidersKnown] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const signInError = SIGN_IN_ERRORS[searchParams.get("error") ?? ""] ?? null;
  useHeldTitle(invite ? `Join ${invite.company_name} - Ganek` : null);

  useEffect(() => {
    let cancelled = false;
    api
      .providers()
      .then((p) => {
        if (cancelled) return;
        setGoogle(p.google);
        setSso(p.oidc ? (p.oidc_name ?? "SSO") : null);
        setProvidersKnown(true);
      })
      .catch(() => {
        /* flags stay off - password accept is unaffected */
        if (!cancelled) setProvidersKnown(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // the signed-in account matters for existing-account invites and for a
  // used link (which then points the reader at their workspace)
  const needsMe = Boolean(invite?.existing_account) || dead === "invalid";
  useEffect(() => {
    if (!needsMe) return;
    let cancelled = false;
    api
      .me()
      .then((user) => {
        if (!cancelled) setMe(user);
      })
      .catch(() => {
        if (!cancelled) setMe(null);
      });
    return () => {
      cancelled = true;
    };
  }, [needsMe]);

  useEffect(() => {
    let cancelled = false;
    publicInvites
      .get(token)
      .then((loaded) => {
        if (!cancelled) setInvite(loaded);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 410) setDead("expired");
        else if (err instanceof ApiError && err.status === 404)
          setDead("invalid");
        else
          setError(
            err instanceof Error ? err.message : "Failed to load invite",
          );
      });
    return () => {
      cancelled = true;
    };
  }, [token, attempt]);

  // the password field is the only input: put the cursor in it
  const passwordOnly =
    invite !== null &&
    !invite.existing_account &&
    providersKnown &&
    !google &&
    !sso;
  useEffect(() => {
    if (passwordOnly) passwordRef.current?.focus();
  }, [passwordOnly]);

  function retryLoad() {
    setError(null);
    setAttempt((n) => n + 1);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const password = String(
      new FormData(event.currentTarget).get("password") ?? "",
    );
    const tooShort = password.length < MIN_PASSWORD;
    if (tooShort || password.length > MAX_PASSWORD) {
      setPasswordError(
        tooShort
          ? `Use at least ${MIN_PASSWORD} characters`
          : `Use ${MAX_PASSWORD} characters or fewer`,
      );
      passwordRef.current?.focus();
      return;
    }
    setPasswordError(null);
    setBusy(true);
    try {
      const user = await publicInvites.accept(token, password);
      router.push(joinedHome(homePath(user)));
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) {
        setDead("expired");
      } else if (err instanceof ApiError && err.status === 404) {
        setDead("invalid");
      } else {
        setError(
          err instanceof Error ? err.message : "Failed to accept invite",
        );
        setBusy(false);
      }
    }
  }

  async function handleJoin() {
    setError(null);
    setBusy(true);
    try {
      const user = await publicInvites.join(token);
      clearSharedGets(); // the cached /me still names the previous company
      router.push(joinedHome(homePath(user)));
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) {
        setDead("expired");
      } else if (err instanceof ApiError && err.status === 404) {
        setDead("invalid");
      } else if (err instanceof ApiError && err.status === 409) {
        setJoinedAlready(true);
        setBusy(false);
      } else {
        setError(err instanceof Error ? err.message : "Failed to join");
        setBusy(false);
      }
    }
  }

  /** Open the inviting company: make its seat active when it is not. */
  async function handleGoToCompany(companyName: string, user: UserOut) {
    setError(null);
    setBusy(true);
    try {
      const seats = await api.companies();
      const seat = seats.find((s) => s.name === companyName);
      const landed = seat ? await api.switchCompany(seat.company_id) : user;
      clearSharedGets(); // the cached /me may name the previous company
      router.push(homePath(landed));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Couldn't open the workspace",
      );
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    try {
      await api.logout();
    } catch {
      /* the session may already be gone */
    }
    clearSharedGets();
    setMe(null);
    setBusy(false);
  }

  if (dead === "expired") {
    const inviter = invite?.inviter_label;
    return (
      <AuthShell
        title="This invite has expired"
        subtitle={
          <>
            Ask{" "}
            {inviter ? (
              <span className="font-medium text-g600">{inviter}</span>
            ) : (
              "the person who invited you"
            )}{" "}
            to resend it - invites stop working after 7 days.
          </>
        }
        footer={
          <>
            Already have an account?{" "}
            <Link
              href="/login"
              className="font-medium text-foreground underline"
            >
              Log in
            </Link>
          </>
        }
      >
        {null}
      </AuthShell>
    );
  }

  if (dead === "invalid") {
    return (
      <AuthShell
        title="Invite not found"
        subtitle={
          me
            ? "This invite link was already used or withdrawn. If you used it, you're already in."
            : "This invite link is not valid anymore. It may have been withdrawn or already used."
        }
      >
        {me === undefined ? (
          <div
            aria-busy="true"
            className="h-[42px] animate-pulse rounded-md bg-muted-fill"
          />
        ) : me ? (
          <Link href={homePath(me)} className={primaryCls}>
            Go to your workspace
          </Link>
        ) : (
          <p className="text-center text-[13.5px] text-g500">
            Already joined?{" "}
            <Link
              href="/login"
              className="font-medium text-foreground underline"
            >
              Log in
            </Link>
          </p>
        )}
      </AuthShell>
    );
  }

  if (invite === null) {
    if (error) {
      return (
        <AuthShell title="Couldn't load your invite">
          <p
            role="alert"
            className="text-center text-sm text-red-600 dark:text-red-400"
          >
            {error}
          </p>
          <button type="button" onClick={retryLoad} className={primaryCls}>
            Retry
          </button>
        </AuthShell>
      );
    }
    return (
      <AuthShell title="Checking your invite…">
        {
          <div aria-busy="true" className="space-y-3">
            <div className="h-10 animate-pulse rounded-md bg-muted-fill" />
            <div className="h-10 animate-pulse rounded-md bg-muted-fill" />
          </div>
        }
      </AuthShell>
    );
  }

  if (invite.existing_account && (invite.already_member || joinedAlready)) {
    const signedInAsInvitee =
      me != null && me.email.toLowerCase() === invite.email.toLowerCase();
    return (
      <AuthShell
        title={`You're already on ${invite.company_name}`}
        subtitle={
          <>
            <span className="font-mono text-[12.5px] text-g600">
              {invite.email}
            </span>{" "}
            already has a seat there, so there is nothing to join.
          </>
        }
      >
        {error ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : null}
        {me === undefined ? (
          <div
            aria-busy="true"
            className="h-[42px] animate-pulse rounded-md bg-muted-fill"
          />
        ) : signedInAsInvitee ? (
          <button
            type="button"
            onClick={() => handleGoToCompany(invite.company_name, me)}
            disabled={busy}
            aria-busy={busy || undefined}
            className={primaryCls}
          >
            {busy ? "Opening…" : `Go to ${invite.company_name}`}
          </button>
        ) : me ? (
          <>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={busy}
              className={primaryCls}
            >
              Sign out to continue as {invite.email}
            </button>
            <Link href={homePath(me)} className={secondaryCls}>
              Back to my workspace
            </Link>
          </>
        ) : (
          <Link href={signInHref(token, invite.email)} className={primaryCls}>
            Sign in to go to {invite.company_name}
          </Link>
        )}
      </AuthShell>
    );
  }

  if (invite.existing_account) {
    const signedInAsInvitee =
      me != null && me.email.toLowerCase() === invite.email.toLowerCase();
    return (
      <AuthShell
        title={`Join ${invite.company_name}`}
        subtitle={
          <>
            <InvitedLine invite={invite} />{" "}
            <span className="font-mono text-[12.5px] text-g600">
              {invite.email}
            </span>{" "}
            already has a Ganek account, so you join with it.
          </>
        }
      >
        <InviteDetails invite={invite} />
        {me === undefined ? (
          <div
            aria-busy="true"
            className="h-[42px] animate-pulse rounded-md bg-muted-fill"
          />
        ) : signedInAsInvitee ? (
          <>
            {error ? (
              <p
                role="alert"
                className="text-sm text-red-600 dark:text-red-400"
              >
                {error}
              </p>
            ) : null}
            {/* back from sign-in, joining is one deliberate press away */}
            <button
              type="button"
              onClick={handleJoin}
              disabled={busy}
              aria-busy={busy || undefined}
              autoFocus
              className="inline-flex h-[42px] w-full items-center justify-center rounded-md bg-inverse text-[14.5px] font-semibold text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
            >
              {busy ? "Joining…" : `Join ${invite.company_name}`}
            </button>
            <p className="text-center text-[12.5px] text-g500">
              Your other companies stay. Switch between them from the sidebar.
            </p>
          </>
        ) : me ? (
          <>
            <p className="text-sm text-g600">
              You&apos;re signed in as{" "}
              <span className="font-mono text-[12.5px]">{me.email}</span>. Sign
              out and sign in as{" "}
              <span className="font-mono text-[12.5px]">{invite.email}</span> to
              join.
            </p>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={busy}
              className={primaryCls}
            >
              Sign out to continue as {invite.email}
            </button>
            <Link href={homePath(me)} className={secondaryCls}>
              Back to my workspace
            </Link>
          </>
        ) : (
          <Link
            href={signInHref(token, invite.email)}
            className="inline-flex h-[42px] w-full items-center justify-center rounded-md bg-inverse text-[14.5px] font-semibold text-inverse-foreground hover:brightness-[0.94]"
          >
            Sign in to join
          </Link>
        )}
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={`Join ${invite.company_name}`}
      subtitle={
        <>
          <InvitedLine invite={invite} /> Continue as{" "}
          <span className="font-mono text-[12.5px] text-g600">
            {invite.email}
          </span>{" "}
          to get started.
        </>
      }
    >
      <InviteDetails invite={invite} />
      {signInError ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {signInError}
        </p>
      ) : null}

      {google || sso ? (
        <>
          {sso ? (
            <SsoButton
              name={sso}
              href={`/api/v1/auth/oidc/start?invite=${encodeURIComponent(token)}`}
            />
          ) : null}
          {google ? (
            <GoogleButton
              href={`/api/v1/auth/google/start?invite=${encodeURIComponent(token)}`}
            />
          ) : null}
          <div className="flex items-center gap-3 pt-2">
            <span aria-hidden className="h-px flex-1 bg-edge" />
            <span className="font-mono text-[11px] tracking-wide text-g500 uppercase">
              or set a password
            </span>
            <span aria-hidden className="h-px flex-1 bg-edge" />
          </div>
        </>
      ) : null}

      <form
        onSubmit={handleSubmit}
        noValidate
        aria-busy={busy || undefined}
        className="flex flex-col gap-3.5"
      >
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
              minLength={MIN_PASSWORD}
              maxLength={MAX_PASSWORD}
              required
              aria-invalid={passwordError ? true : undefined}
              aria-describedby={
                passwordError ? "password-hint password-error" : "password-hint"
              }
              onChange={() => setPasswordError(null)}
              className={`${inputCls} pr-11`}
            />
            <button
              type="button"
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((shown) => !shown)}
              className="absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center rounded-r-md text-g500 hover:text-accent-text"
            >
              {showPassword ? (
                <EyeOff aria-hidden className="h-4 w-4" />
              ) : (
                <Eye aria-hidden className="h-4 w-4" />
              )}
            </button>
          </div>
          <p
            id="password-hint"
            className="text-[12.5px] leading-[18px] text-g600"
          >
            At least {MIN_PASSWORD} characters
          </p>
          {passwordError ? (
            <p
              id="password-error"
              className="text-[12.5px] leading-[18px] text-red-600 dark:text-red-400"
            >
              {passwordError}
            </p>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={busy}
          className="mt-1 inline-flex h-[42px] w-full items-center justify-center rounded-md bg-inverse text-[14.5px] font-semibold text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
        >
          {busy ? "Creating your account…" : "Accept invite"}
        </button>
      </form>
      <p className="text-center font-mono text-[11px] leading-4 text-g500">
        Joining {invite.company_name}&apos;s hiring workspace on Ganek
      </p>
    </AuthShell>
  );
}

export default function InviteAcceptPage() {
  return (
    // the admin focus ring and placeholder colour on every control here
    <div className="admin-focus">
      <Suspense>
        <InviteAcceptForm />
      </Suspense>
    </div>
  );
}
