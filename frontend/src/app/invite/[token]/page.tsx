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
import { LocaleProvider, richText, useLocale } from "@/lib/i18n/locale";
import { INTL_LOCALES, type Locale, type MessageKey } from "@/lib/i18n/messages";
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
 * browser's own bubble, and the page area carries the admin focus ring.
 * The page speaks the admin language: the stored choice, or for a first
 * visit the browser language (de* gives German), and `<html lang>` follows. */

const MIN_PASSWORD = 10;
const MAX_PASSWORD = 128;

const primaryCls =
  "inline-flex h-[42px] w-full items-center justify-center rounded-md bg-inverse text-[14.5px] font-semibold text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50";
const secondaryCls =
  "inline-flex h-[42px] w-full items-center justify-center rounded-md border-[1.5px] border-edge text-[14.5px] font-semibold hover:bg-muted-fill disabled:opacity-50";

const inputCls =
  "h-10 w-full rounded-md border-[1.5px] border-edge bg-surface px-3.5 text-sm outline-none focus:border-accent";

const ROLE_LABELS: Record<PublicInvite["role"], MessageKey> = {
  admin: "invite.roleAdmin",
  member: "invite.roleMember",
  reviewer: "invite.roleReviewer",
};

// what the role can do, said to the invitee (the Team page's role hints)
const ROLE_MEANINGS: Record<PublicInvite["role"], MessageKey> = {
  admin: "invite.meaningAdmin",
  member: "invite.meaningMember",
  reviewer: "invite.meaningReviewer",
};

/** "Wed, Dec 16" ("Mi., 16. Dez.") in the reader's time zone, or null when unknown. */
function validUntil(
  expiresAt: string | null | undefined,
  locale: Locale,
): string | null {
  if (!expiresAt) return null;
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(INTL_LOCALES[locale], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** Who invited you where as what; the old line when the inviter is unknown. */
function InvitedLine({ invite }: { invite: PublicInvite }) {
  const { t } = useLocale();
  const role = t(ROLE_LABELS[invite.role]);
  if (invite.inviter_label) {
    return (
      <>
        {richText(t("invite.invitedBy"), {
          inviter: (
            <span className="font-medium text-g600">{invite.inviter_label}</span>
          ),
          company: invite.company_name,
          role,
        })}
      </>
    );
  }
  return <>{t("invite.invitedAs", { role })}</>;
}

/** The role meaning and the deadline, under the subtitle. */
function InviteDetails({ invite }: { invite: PublicInvite }) {
  const { locale, t } = useLocale();
  const until = validUntil(invite.expires_at, locale);
  return (
    <div className="flex flex-col gap-1 text-center text-[12.5px] leading-[18px] text-g500">
      <p>{t(ROLE_MEANINGS[invite.role])}</p>
      {until ? <p>{t("invite.validUntil", { date: until })}</p> : null}
    </div>
  );
}

/** Login that comes back here, naming and prefilling the invited email. */
function signInHref(token: string, email: string): string {
  const query = new URLSearchParams({ next: `/invite/${token}`, email });
  return `/login?${query.toString()}`;
}

const SIGN_IN_ERRORS: Record<string, MessageKey> = {
  "google-email-mismatch": "invite.errorGoogleMismatch",
  "email-taken": "invite.errorEmailTaken",
  "google-invalid": "invite.errorGoogleInvalid",
  "oidc-email-mismatch": "invite.errorOidcMismatch",
  "oidc-invalid": "invite.errorOidcInvalid",
  "oidc-linked": "invite.errorOidcLinked",
};

/** The page language on `<html lang>` while the page is open. */
function useDocumentLang(locale: Locale) {
  useEffect(() => {
    document.documentElement.lang = locale;
    return () => {
      document.documentElement.lang = "en";
    };
  }, [locale]);
}

function InviteAcceptForm() {
  const { locale, t } = useLocale();
  useDocumentLang(locale);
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

  const signInErrorKey: MessageKey | undefined =
    SIGN_IN_ERRORS[searchParams.get("error") ?? ""];
  const signInError = signInErrorKey ? t(signInErrorKey) : null;
  useHeldTitle(
    invite ? t("invite.tabTitle", { company: invite.company_name }) : null,
  );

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
            err instanceof Error ? err.message : t("invite.loadFailed"),
          );
      });
    return () => {
      cancelled = true;
    };
    // t only changes with the language; reloading the invite for it is not needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
          ? t("invite.passwordTooShort", { min: MIN_PASSWORD })
          : t("invite.passwordTooLong", { max: MAX_PASSWORD }),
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
          err instanceof Error ? err.message : t("invite.acceptFailed"),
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
        setError(err instanceof Error ? err.message : t("invite.joinFailed"));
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
        err instanceof Error ? err.message : t("invite.openFailed"),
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
        title={t("invite.expiredTitle")}
        subtitle={
          <>
            {richText(t("invite.expiredBody"), {
              inviter: inviter ? (
                <span className="font-medium text-g600">{inviter}</span>
              ) : (
                t("invite.expiredInviterFallback")
              ),
            })}
          </>
        }
        footer={
          <>
            {t("invite.haveAccount")}{" "}
            <Link
              href="/login"
              className="font-medium text-foreground underline"
            >
              {t("invite.logIn")}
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
        title={t("invite.notFoundTitle")}
        subtitle={
          me ? t("invite.notFoundUsed") : t("invite.notFoundInvalid")
        }
      >
        {me === undefined ? (
          <div
            aria-busy="true"
            className="h-[42px] animate-pulse rounded-md bg-muted-fill"
          />
        ) : me ? (
          <Link href={homePath(me)} className={primaryCls}>
            {t("invite.goToWorkspace")}
          </Link>
        ) : (
          <p className="text-center text-[13.5px] text-g500">
            {t("invite.alreadyJoined")}{" "}
            <Link
              href="/login"
              className="font-medium text-foreground underline"
            >
              {t("invite.logIn")}
            </Link>
          </p>
        )}
      </AuthShell>
    );
  }

  if (invite === null) {
    if (error) {
      return (
        <AuthShell title={t("invite.loadFailedTitle")}>
          <p
            role="alert"
            className="text-center text-sm text-red-600 dark:text-red-400"
          >
            {error}
          </p>
          <button type="button" onClick={retryLoad} className={primaryCls}>
            {t("invite.retry")}
          </button>
        </AuthShell>
      );
    }
    return (
      <AuthShell title={t("invite.checking")}>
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
        title={t("invite.alreadyOnTitle", { company: invite.company_name })}
        subtitle={
          <>
            {richText(t("invite.alreadyOnBody"), {
              email: (
                <span className="font-mono text-[12.5px] text-g600">
                  {invite.email}
                </span>
              ),
            })}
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
            {busy
              ? t("invite.opening")
              : t("invite.goToCompany", { company: invite.company_name })}
          </button>
        ) : me ? (
          <>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={busy}
              className={primaryCls}
            >
              {t("invite.signOutContinue", { email: invite.email })}
            </button>
            <Link href={homePath(me)} className={secondaryCls}>
              {t("invite.backToWorkspace")}
            </Link>
          </>
        ) : (
          <Link href={signInHref(token, invite.email)} className={primaryCls}>
            {t("invite.signInToGo", { company: invite.company_name })}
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
        title={t("invite.joinTitle", { company: invite.company_name })}
        subtitle={
          <>
            <InvitedLine invite={invite} />{" "}
            {richText(t("invite.existingBody"), {
              email: (
                <span className="font-mono text-[12.5px] text-g600">
                  {invite.email}
                </span>
              ),
            })}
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
              {busy
                ? t("invite.joining")
                : t("invite.joinTitle", { company: invite.company_name })}
            </button>
            <p className="text-center text-[12.5px] text-g500">
              {t("invite.otherCompaniesStay")}
            </p>
          </>
        ) : me ? (
          <>
            <p className="text-sm text-g600">
              {richText(t("invite.signedInAs"), {
                me: <span className="font-mono text-[12.5px]">{me.email}</span>,
                email: (
                  <span className="font-mono text-[12.5px]">{invite.email}</span>
                ),
              })}
            </p>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={busy}
              className={primaryCls}
            >
              {t("invite.signOutContinue", { email: invite.email })}
            </button>
            <Link href={homePath(me)} className={secondaryCls}>
              {t("invite.backToWorkspace")}
            </Link>
          </>
        ) : (
          <Link
            href={signInHref(token, invite.email)}
            className="inline-flex h-[42px] w-full items-center justify-center rounded-md bg-inverse text-[14.5px] font-semibold text-inverse-foreground hover:brightness-[0.94]"
          >
            {t("invite.signInToJoin")}
          </Link>
        )}
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={t("invite.joinTitle", { company: invite.company_name })}
      subtitle={
        <>
          <InvitedLine invite={invite} />{" "}
          {richText(t("invite.continueAs"), {
            email: (
              <span className="font-mono text-[12.5px] text-g600">
                {invite.email}
              </span>
            ),
          })}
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
              label={t("invite.continueWith", { name: sso })}
              href={`/api/v1/auth/oidc/start?invite=${encodeURIComponent(token)}`}
            />
          ) : null}
          {google ? (
            <GoogleButton
              label={t("invite.continueWithGoogle")}
              href={`/api/v1/auth/google/start?invite=${encodeURIComponent(token)}`}
            />
          ) : null}
          <div className="flex items-center gap-3 pt-2">
            <span aria-hidden className="h-px flex-1 bg-edge" />
            <span className="font-mono text-[11px] tracking-wide text-g500 uppercase">
              {t("invite.orPassword")}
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
            {t("invite.password")}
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
              aria-label={
                showPassword ? t("invite.hidePassword") : t("invite.showPassword")
              }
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
            {t("invite.passwordHint", { min: MIN_PASSWORD })}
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
          {busy ? t("invite.creating") : t("invite.accept")}
        </button>
      </form>
      <p className="text-center font-mono text-[11px] leading-4 text-g500">
        {t("invite.workspaceNote", { company: invite.company_name })}
      </p>
    </AuthShell>
  );
}

export default function InviteAcceptPage() {
  return (
    // the admin focus ring and placeholder colour on every control here
    <div className="admin-focus">
      <LocaleProvider browserFallback>
        <Suspense>
          <InviteAcceptForm />
        </Suspense>
      </LocaleProvider>
    </div>
  );
}
