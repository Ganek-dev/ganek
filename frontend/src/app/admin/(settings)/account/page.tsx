"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";

import { AvailabilityCard } from "@/components/AvailabilityCard";
import { CompaniesCard } from "@/components/CompaniesCard";
import { LanguageCard } from "@/components/LanguageCard";
import { SignInMethodsCard } from "@/components/SignInMethodsCard";
import { TwoFactorCard } from "@/components/TwoFactorCard";
import { api, type UserOut } from "@/lib/api";
import { useLocale } from "@/lib/i18n/locale";
import { initials } from "@/lib/initials";
import type { MessageKey } from "@/lib/i18n/messages";
import { BusyLabel } from "@/components/BusyLabel";
import { SaveStatus } from "@/components/SaveStatus";

/** Account settings, handoff screen 15, in three groups: Profile (name,
 * language, role), Sign-in and security (password, sign-in methods, 2FA and
 * sessions) and Interviews (availability). The page waits for api.me() and
 * api.providers() before it renders, behind a skeleton of the same shape, so
 * no card pops in above another one (CLS, impeccable critique 2026-12-08). */

const inputCls =
  "h-9 w-full rounded-md border border-edge bg-transparent px-3 text-sm outline-none focus:border-g400";
const labelCls = "text-[13px] font-medium";

type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** How a passwordless account gets in, for the Password card's note. */
function passwordlessVia(user: UserOut, t: Translate, oidcName?: string): string {
  const sso = oidcName || t("account.viaSso");
  if (user.sso_linked && user.google_linked) return t("account.viaGoogleOr", { sso });
  if (user.sso_linked) return sso;
  return t("account.viaGoogle");
}

const ROLE_KEYS: Record<UserOut["role"], MessageKey> = {
  admin: "account.roleAdmin",
  member: "account.roleMember",
  reviewer: "account.roleReviewer",
};

const subheadCls = "text-[15px] font-semibold tracking-tight";

/** A page group: an h2 subhead over its cards. */
function Group({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className={subheadCls}>
        {title}
      </h2>
      {children}
    </section>
  );
}

const bar = "animate-pulse rounded bg-muted-fill";

/** Same groups and card heights as the loaded page (password-account case). */
function AccountSkeleton() {
  return (
    <div aria-busy="true" className="space-y-8">
      {[
        ["h-[218px]", "h-[156px]"],
        ["h-[360px]", "h-[170px]"],
      ].map((cards, index) => (
        <div key={index} className="space-y-3">
          <div className={`h-5 w-40 ${bar}`} />
          {cards.map((height) => (
            <div key={height} className={`card p-5 ${height}`}>
              <div className={`h-5 w-36 ${bar}`} />
              <div className={`mt-2 h-4 w-64 max-w-full ${bar}`} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function AccountContent() {
  const { t } = useLocale();
  const [user, setUser] = useState<UserOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [nameBusy, setNameBusy] = useState(false);
  const [nameSaved, setNameSaved] = useState(false);
  const [nameError, setNameError] = useState(false);
  const [ready, setReady] = useState(false);
  const [demo, setDemo] = useState(false);
  const [google, setGoogle] = useState(false);
  const [oidcName, setOidcName] = useState<string | undefined>(undefined);

  useEffect(() => {
    let live = true;
    void Promise.allSettled([
      api.me().then((me) => {
        if (live) setUser(me);
      }),
      // a failed providers call leaves the sign-in methods card hidden
      api.providers().then((p) => {
        if (!live) return;
        setDemo(p.demo === true);
        setGoogle(p.google === true);
        setOidcName(p.oidc ? p.oidc_name || "Single sign-on" : undefined);
      }),
    ]).then(() => {
      // a failed me() is the layout's 401 redirect; render the empty page meanwhile
      if (live) setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);

  async function saveName(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("display_name") ?? "").trim();
    setNameBusy(true);
    setNameSaved(false);
    setNameError(false);
    try {
      setUser(await api.updateProfile(value || null));
      setNameSaved(true);
    } catch {
      // the field keeps the typed value; a retry re-submits
      setNameError(true);
    } finally {
      setNameBusy(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setDone(false);
    const form = event.currentTarget;
    const data = new FormData(form);
    const current = String(data.get("current") ?? "");
    const next = String(data.get("next") ?? "");
    const confirm = String(data.get("confirm") ?? "");
    if (next !== confirm) {
      setError(t("account.passwordMismatch"));
      return;
    }
    setBusy(true);
    try {
      await api.changePassword(current, next);
      form.reset();
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("account.passwordFailed"));
    } finally {
      setBusy(false);
    }
  }

  if (!ready) {
    return (
      <section className="max-w-[680px]">
        <AccountSkeleton />
      </section>
    );
  }

  return (
    <section className="max-w-[680px] space-y-8">
      <Group id="account-profile" title={t("account.profileTitle")}>
        <div className="card flex flex-col gap-4 p-5">
          <div className="flex items-center gap-4">
            <div
              aria-hidden
              className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full text-lg font-bold text-accent-text"
              style={{ background: "color-mix(in oklab, var(--accent) 15%, var(--surface))" }}
            >
              {user ? initials(user.email, user.display_name) : "· ·"}
            </div>
            <p className="min-w-0 flex-1 text-[12.5px] text-g500">
              {t("account.profileDescription")}
            </p>
          </div>
          <form onSubmit={saveName} className="flex flex-col gap-1.5">
            <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end sm:gap-3">
              <label className="flex flex-1 flex-col gap-1.5">
                <span className={labelCls}>{t("account.displayName")}</span>
                <input
                  key={user?.id ?? "anon"}
                  name="display_name"
                  type="text"
                  maxLength={100}
                  defaultValue={user?.display_name ?? ""}
                  placeholder={user?.display_label ?? ""}
                  aria-invalid={nameError || undefined}
                  aria-describedby={nameError ? "account-name-error" : undefined}
                  className={inputCls}
                />
              </label>
              <button
                type="submit"
                disabled={nameBusy || !user}
                aria-busy={nameBusy || undefined}
                className="inline-flex h-9 items-center self-start rounded-md border border-edge px-3.5 text-[13px] font-medium hover:bg-muted-fill/50 disabled:opacity-50 sm:self-auto"
              >
                <BusyLabel busy={nameBusy}>{t("account.saveName")}</BusyLabel>
              </button>
            </div>
            <SaveStatus saved={nameSaved ? t("account.saved") : null} />
            {nameError ? (
              <p
                id="account-name-error"
                role="alert"
                className="text-[12.5px] text-danger"
              >
                {t("account.nameFailed")}
              </p>
            ) : null}
          </form>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className={labelCls}>{t("account.email")}</span>
              <input
                aria-label={t("account.email")}
                type="email"
                value={user?.email ?? ""}
                readOnly
                className={`${inputCls} font-mono text-[12.5px] text-g600`}
              />
            </label>
            <div className="flex flex-col gap-1.5">
              <span className={labelCls}>{t("account.role")}</span>
              <p className="flex min-h-9 flex-wrap items-center gap-x-2 rounded-md border border-edge bg-muted-fill/40 px-3 py-1.5 text-[12.5px] text-g500">
                <span className="font-medium text-foreground">
                  {user ? t(ROLE_KEYS[user.role]) : "-"}
                </span>
                {user?.role === "admin" ? (
                  <Link href="/admin/team" className="text-accent-text underline-offset-2 hover:underline">
                    {t("account.roleManage")}
                  </Link>
                ) : (
                  <span>{t("account.roleSetBy")}</span>
                )}
              </p>
            </div>
          </div>
        </div>
        <LanguageCard headingLevel={3} />
      </Group>

      <Group id="account-security" title={t("account.groupSecurity")}>
        <div className="card p-5">
          <h3 className="card-title">{t("account.passwordTitle")}</h3>
          <p className="mt-0.5 text-[12.5px] text-g500">
            {user && !user.has_password ? t("account.passwordAccess") : t("account.passwordSessions")}
          </p>
          {user && !user.has_password ? (
            <p className="mt-4 rounded-md border border-edge bg-muted-fill/40 px-3 py-2.5 text-[12.5px] text-g500">
              {t("account.passwordless", { via: passwordlessVia(user, t, oidcName) })}
            </p>
          ) : demo ? (
            <p
              role="note"
              className="mt-4 rounded-md border border-edge bg-muted-fill/40 px-3 py-2.5 text-[12.5px] text-g500"
            >
              {t("account.demoPassword")}
            </p>
          ) : (
            <form onSubmit={submit} className="mt-4 flex max-w-[360px] flex-col gap-3.5">
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>{t("account.currentPassword")}</span>
                <input name="current" type="password" required className={inputCls} />
              </label>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="account-new-password" className={labelCls}>
                  {t("account.newPassword")}
                </label>
                <input
                  id="account-new-password"
                  name="next"
                  type="password"
                  minLength={10}
                  required
                  aria-describedby="account-new-password-hint"
                  className={inputCls}
                />
                <p id="account-new-password-hint" className="text-[12px] text-g500">
                  {t("account.passwordHint")}
                </p>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>{t("account.confirmPassword")}</span>
                <input name="confirm" type="password" minLength={10} required className={inputCls} />
              </label>
              <div>
                {error ? (
                  <p role="alert" className="mb-2 text-sm text-danger">
                    {error}
                  </p>
                ) : null}
                {done ? (
                  <p className="mb-2 text-sm text-emerald-700 dark:text-emerald-400">
                    {t("account.passwordChanged")}
                  </p>
                ) : null}
                <button
                  aria-busy={busy || undefined}
                  type="submit"
                  disabled={busy}
                  className="inline-flex min-h-8 items-center rounded-md bg-inverse px-3.5 py-1 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
                >
                  <BusyLabel busy={busy}>{t("account.updatePassword")}</BusyLabel>
                </button>
              </div>
            </form>
          )}
        </div>

        {user ? (
          <SignInMethodsCard
            user={user}
            google={google}
            oidcName={oidcName}
            locked={demo || Boolean(user.impersonation_expires_at)}
            onUserChange={setUser}
            headingLevel={3}
          />
        ) : null}

        {user ? (
          <TwoFactorCard user={user} onUserChange={setUser} locked={demo} headingLevel={3} />
        ) : null}
      </Group>

      <Group id="account-interviews" title={t("account.groupInterviews")}>
        <AvailabilityCard headingLevel={3} />
      </Group>

      {user ? <CompaniesCard impersonating={Boolean(user.impersonation_expires_at)} /> : null}
    </section>
  );
}

export default function AccountPage() {
  return (
    <Suspense>
      <AccountContent />
    </Suspense>
  );
}
