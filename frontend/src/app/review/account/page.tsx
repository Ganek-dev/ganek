"use client";

import { ArrowLeft, ChevronDown } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { AvailabilityCard } from "@/components/AvailabilityCard";
import { LanguageCard } from "@/components/LanguageCard";
import { TwoFactorCard } from "@/components/TwoFactorCard";
import { api, review, type UserOut } from "@/lib/api";
import { useLocale } from "@/lib/i18n/locale";

/** Reviewer account (scorecards spec 5.2): display name, 2FA and
 * sign-out-other-devices, language, then the availability card behind a
 * disclosure: many reviewers only rate, so the hours open by default only
 * when the reviewer is the interviewer on a scheduled interview. The
 * disclosure is the last block, so opening it (or the 2FA placeholder
 * swapping to the card) never moves anything below. The
 * /admin/account page cannot serve a reviewer - the admin layout sends them
 * away - so this reuses its cards without the settings tabs and the
 * password form (the reviewer reset flow covers a lost password). The
 * language card is the admin one: the choice is per browser and shared. */

const inputCls =
  "h-9 w-full rounded-md border border-edge bg-transparent px-3 text-sm outline-none focus:border-g400";

export default function ReviewAccountPage() {
  const { t } = useLocale();
  const [user, setUser] = useState<UserOut | null>(null);
  const [demo, setDemo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  // null until the reviewer list says whether they run an interview; a
  // click before that wins over the default
  const [availabilityOpen, setAvailabilityOpen] = useState<boolean | null>(null);

  useEffect(() => {
    api
      .me()
      .then(setUser)
      .catch(() => {
        /* the layout handles the 401 redirect */
      });
    api
      .providers()
      .then((p) => setDemo(p.demo === true))
      .catch(() => {
        /* the demo lock stays off */
      });
    review
      .list()
      .then((items) => {
        const interviews = items.some((item) => item.interview_start !== null);
        setAvailabilityOpen((open) => (open === null ? interviews : open));
      })
      .catch(() => {
        /* stays collapsed; the reviewer can still open it */
      });
  }, []);

  async function saveName(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("display_name") ?? "").trim();
    setBusy(true);
    setSaved(false);
    try {
      setUser(await api.updateProfile(value || null));
      setSaved(true);
    } catch {
      /* the field keeps the typed value; a retry re-submits */
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="max-w-[680px] space-y-5">
      <Link
        href="/review"
        className="inline-flex items-center gap-1.5 text-[13px] text-g500 hover:text-g700"
      >
        <ArrowLeft size={14} aria-hidden />
        {t("review.backToCandidates")}
      </Link>
      <h1 className="font-heading text-[22px] font-semibold tracking-[-0.01em]">
        {t("account.title")}
      </h1>

      <div className="card flex flex-col gap-4 p-5">
        <div>
          <p className="text-sm font-semibold">{t("account.profileTitle")}</p>
          <p className="mt-0.5 text-[12.5px] text-g500">{t("review.profileDescription")}</p>
        </div>
        <form onSubmit={saveName} className="flex flex-col gap-1.5 sm:flex-row sm:items-end sm:gap-3">
          <label className="flex flex-1 flex-col gap-1.5">
            <span className="text-[13px] font-medium">{t("account.displayName")}</span>
            <input
              key={user?.id ?? "anon"}
              name="display_name"
              type="text"
              maxLength={100}
              defaultValue={user?.display_name ?? ""}
              onChange={() => setSaved(false)}
              placeholder={user?.display_label ?? ""}
              className={inputCls}
            />
          </label>
          <button
            type="submit"
            disabled={busy || !user}
            className="inline-flex h-9 items-center self-start whitespace-nowrap rounded-md border sm:self-auto border-edge px-3.5 text-[13px] font-medium hover:bg-muted-fill/50 disabled:opacity-50"
          >
            {busy ? t("review.saving") : saved ? t("account.saved") : t("account.saveName")}
          </button>
        </form>
      </div>

      {user ? (
        <TwoFactorCard user={user} onUserChange={setUser} locked={demo} />
      ) : (
        <SecuritySkeleton />
      )}

      <LanguageCard descriptionKey="review.languageDescription" partialNote={false} />

      <div className="card">
        <button
          type="button"
          aria-expanded={availabilityOpen === true}
          aria-controls="review-availability"
          onClick={() => setAvailabilityOpen((open) => open !== true)}
          className="flex w-full items-center justify-between gap-3 p-5 text-left"
        >
          <span className="min-w-0">
            <span className="block text-sm font-semibold">{t("review.availabilityToggle")}</span>
            <span className="mt-0.5 block text-[12.5px] text-g500">
              {t("review.availabilityToggleHint")}
            </span>
          </span>
          <ChevronDown
            aria-hidden
            size={16}
            className={`shrink-0 text-g500 transition-transform ${availabilityOpen ? "rotate-180" : ""}`}
          />
        </button>
      </div>
      <div id="review-availability">
        {availabilityOpen ? <AvailabilityCard headingLevel={2} /> : null}
      </div>
    </section>
  );
}

/** Holds the 2FA card's idle height (header row, divider, sessions row)
 * while /me loads, so the cards below do not jump when it arrives. */
function SecuritySkeleton() {
  return (
    <div className="card p-5" aria-busy="true">
      <div className="flex flex-col items-start gap-x-4 gap-y-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="w-full min-w-0 sm:w-auto">
          <div className="h-5 w-40 animate-pulse rounded bg-muted-fill" />
          <div className="mt-0.5 h-[18px] w-64 max-w-full animate-pulse rounded bg-muted-fill" />
        </div>
        <div className="h-8 w-20 animate-pulse rounded-md bg-muted-fill" />
      </div>
      <div className="mt-5 flex flex-col items-start gap-x-4 gap-y-2 border-t border-divider pt-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="w-full min-w-0 sm:w-auto">
          <div className="h-5 w-24 animate-pulse rounded bg-muted-fill" />
          <div className="mt-0.5 h-[36px] w-72 max-w-full animate-pulse rounded bg-muted-fill sm:h-[18px]" />
        </div>
        <div className="h-8 w-44 animate-pulse rounded-md bg-muted-fill" />
      </div>
    </div>
  );
}
