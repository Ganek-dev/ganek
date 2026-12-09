"use client";

import { Suspense, useCallback, useEffect, useState } from "react";

import { useRouter, useSearchParams } from "next/navigation";

import { AlertTriangle } from "lucide-react";

import {
  billingApi,
  clearSharedGets,
  companyApi,
  type BillingInterval,
  type BillingOut,
  type PlanOut,
} from "@/lib/api";
import { useLocale } from "@/lib/i18n/locale";
import { INTL_LOCALES, type MessageKey } from "@/lib/i18n/messages";
import { trialDaysLeft } from "@/lib/trial";

/** Billing settings (card B1c). Exists only on a hosted instance with Stripe
 * configured (`billing_enabled`). Stripe holds the truth: choosing a plan
 * opens Stripe Checkout, everything after that (plan change, card,
 * invoices, cancel) opens the Stripe customer portal. No prices are shown
 * here: the repo only knows the Stripe Price ids, so Checkout shows what
 * the operator set up in Stripe. Without billing
 * the page sends the visitor to Branding instead of showing a dead end.
 * Copy and dates follow the admin language. */

type Translate = ReturnType<typeof useLocale>["t"];

const PLAN_LABEL: Record<PlanOut["plan"], MessageKey> = {
  free: "billing.planFree",
  starter: "billing.planStarter",
  team: "billing.planTeam",
  self_hosted: "billing.planSelfHosted",
};

const STATUS_LABEL: Record<string, MessageKey> = {
  active: "billing.statusActive",
  trialing: "billing.statusTrialing",
  past_due: "billing.statusPastDue",
  canceled: "billing.statusCanceled",
  unpaid: "billing.statusUnpaid",
  incomplete: "billing.statusIncomplete",
  incomplete_expired: "billing.statusIncomplete",
};

/** After Checkout the webhook flips the plan; poll this long for it. */
const POLL_INTERVAL_MS = 2_000;
const POLL_ATTEMPTS = 15;

const labelCls = "text-[13.5px] font-semibold";
const hintCls = "text-[12.5px] leading-[18px] text-g500";
const primaryCls =
  "inline-flex h-9 items-center rounded-md bg-accent px-4 text-[13.5px] font-semibold text-white hover:brightness-[0.94] disabled:opacity-50";
const secondaryCls =
  "inline-flex h-9 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50";

function limitText(t: Translate, plan: PlanOut): string {
  const max = plan.limits.max_live_jobs;
  if (max === null) return t("billing.limitNone", { live: plan.live_jobs });
  return t(max === 1 ? "billing.limitOne" : "billing.limitMany", { live: plan.live_jobs, max });
}

interface Loaded {
  plan: PlanOut;
  billing: BillingOut | null;
}

async function loadBilling(): Promise<Loaded> {
  clearSharedGets(); // the plan changes behind our back (webhook)
  const plan = await companyApi.plan();
  return { plan, billing: plan.billing_enabled ? await billingApi.get() : null };
}

function BillingSettings() {
  const { locale, t } = useLocale();
  const formatDate = (iso: string) => new Date(iso).toLocaleDateString(INTL_LOCALES[locale]);
  const searchParams = useSearchParams();
  const router = useRouter();
  const returnedFromCheckout = searchParams.get("checkout") === "success";
  const [plan, setPlan] = useState<PlanOut | null>(null);
  const [billing, setBilling] = useState<BillingOut | null>(null);
  const [interval, setInterval_] = useState<BillingInterval>("month");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // null = not waiting; true = waiting for the webhook; false = gave up
  const [waiting, setWaiting] = useState<boolean | null>(returnedFromCheckout ? true : null);

  const show = useCallback((next: Loaded) => {
    setPlan(next.plan);
    setBilling(next.billing);
  }, []);

  useEffect(() => {
    loadBilling()
      .then((next) => {
        if (!next.plan.billing_enabled) router.replace("/admin/branding");
        else show(next);
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : t("billing.loadFailed")),
      );
  }, [router, show, t]);

  useEffect(() => {
    if (!returnedFromCheckout) return;
    let cancelled = false;
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      loadBilling()
        .then((next) => {
          if (cancelled) return;
          show(next);
          if (next.plan.plan !== "free") {
            setWaiting(null);
            window.clearInterval(timer);
          } else if (attempts >= POLL_ATTEMPTS) {
            setWaiting(false);
            window.clearInterval(timer);
          }
        })
        .catch(() => {
          // a failed poll is retried on the next tick
        });
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [returnedFromCheckout, show]);

  async function startTrial() {
    setError(null);
    setBusy(true);
    try {
      await billingApi.startTrial();
      show(await loadBilling()); // the plan's limits now count the trial
    } catch (err) {
      setError(err instanceof Error ? err.message : t("billing.trialFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function go(open: () => Promise<{ url: string }>) {
    setError(null);
    setBusy(true);
    try {
      const { url } = await open();
      window.location.assign(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("billing.stripeFailed"));
      setBusy(false);
    }
  }

  if (error && !plan) {
    return (
      <section className="max-w-[680px] space-y-4">
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      </section>
    );
  }

  if (!plan) return <BillingSkeleton />;

  const paid = plan.plan === "starter" || plan.plan === "team";
  const trialLeft = billing?.trial_ends_at ? trialDaysLeft(billing.trial_ends_at) : 0;
  // an ended trial is no trial, even before the next load drops the date
  const trialEnd = trialLeft > 0 ? (billing?.trial_ends_at ?? null) : null;
  const pastDue = billing?.status === "past_due";
  const canManage = billing?.can_manage ?? false;
  const statusKey = billing?.status ? STATUS_LABEL[billing.status] : undefined;
  const status = billing?.status ? (statusKey ? t(statusKey) : billing.status) : null;

  return (
    <section className="max-w-[680px] space-y-4">
      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}

      {waiting === true ? (
        <p role="status" data-testid="billing-waiting" className="text-sm text-g700">
          {t("billing.waiting")}
        </p>
      ) : null}
      {waiting === false ? (
        <p role="status" data-testid="billing-slow" className="text-sm text-g700">
          {t("billing.slow")}
        </p>
      ) : null}

      {pastDue ? (
        <div
          role="status"
          data-testid="billing-past-due"
          className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300"
        >
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
          <div className="space-y-2">
            <p className="text-[13.5px] font-semibold">{t("billing.pastDueTitle")}</p>
            <p className="text-[12.5px] leading-[18px]">{t("billing.pastDueBody")}</p>
            {canManage ? (
              <button
                type="button"
                className={primaryCls}
                disabled={busy}
                onClick={() => go(billingApi.portal)}
              >
                {t("billing.updateCard")}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="card space-y-2 p-4">
        <p className={labelCls}>{t("billing.currentPlan")}</p>
        <p data-testid="billing-plan" className="text-[15px] font-semibold">
          {trialEnd ? t("billing.teamTrial") : t(PLAN_LABEL[plan.plan])}
        </p>
        <p className={hintCls}>{limitText(t, plan)}</p>
        {trialEnd ? (
          <p data-testid="billing-trial" className={hintCls}>
            {t("billing.trialLine", {
              left: t(trialLeft === 1 ? "shell.trialDayLeft" : "shell.trialDaysLeft", {
                days: trialLeft,
              }),
              date: formatDate(trialEnd),
            })}
          </p>
        ) : null}
        {status ? (
          <p data-testid="billing-status" className={hintCls}>
            {t("billing.subscription", { status })}
            {billing?.current_period_end && billing.status !== "canceled"
              ? t("billing.renews", { date: formatDate(billing.current_period_end) })
              : ""}
          </p>
        ) : null}
      </div>

      {paid ? (
        <div className="card space-y-3 p-4">
          <p className={hintCls}>
            {t("billing.portalHint")}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={secondaryCls}
              disabled={busy || !canManage}
              aria-describedby={canManage ? undefined : "billing-manage-reason"}
              onClick={() => go(billingApi.portal)}
            >
              {t("billing.manage")}
            </button>
            {canManage ? null : (
              <p id="billing-manage-reason" className={hintCls}>
                {t("billing.manageUnavailable")}
              </p>
            )}
          </div>
        </div>
      ) : (
        <>
        {billing?.can_start_trial ? (
          <div className="card space-y-3 p-4">
            <div>
              <p className={labelCls}>{t("billing.tryTeam")}</p>
              <p className={hintCls}>
                {t("billing.tryTeamHint")}
              </p>
            </div>
            <button
              type="button"
              className={secondaryCls}
              disabled={busy}
              onClick={startTrial}
            >
              {t("billing.startTrial")}
            </button>
          </div>
        ) : null}
        <div className="card space-y-3 p-4">
          <div>
            <p className={labelCls}>{t("billing.upgrade")}</p>
            <p className={hintCls}>
              {t("billing.upgradeHint")}
            </p>
          </div>
          <fieldset className="flex gap-4 text-[13px]">
            <legend className="sr-only">{t("billing.interval")}</legend>
            {(["month", "year"] as const).map((value) => (
              <label key={value} className="inline-flex items-center gap-1.5">
                <input
                  type="radio"
                  name="interval"
                  value={value}
                  checked={interval === value}
                  onChange={() => setInterval_(value)}
                />
                {value === "month" ? t("billing.monthly") : t("billing.yearly")}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primaryCls}
              disabled={busy}
              onClick={() => go(() => billingApi.checkout("team", interval))}
            >
              {t("billing.chooseTeam")}
            </button>
            <button
              type="button"
              className={secondaryCls}
              disabled={busy}
              onClick={() => go(() => billingApi.checkout("starter", interval))}
            >
              {t("billing.chooseStarter")}
            </button>
          </div>
          {canManage ? (
            <button
              type="button"
              className={secondaryCls}
              disabled={busy}
              onClick={() => go(billingApi.portal)}
            >
              {t("billing.pastInvoices")}
            </button>
          ) : null}
        </div>
        </>
      )}
    </section>
  );
}

function BillingSkeleton() {
  return (
    <section className="max-w-[680px] space-y-4">
      <div aria-busy="true" className="h-24 animate-pulse rounded-lg bg-muted-fill" />
    </section>
  );
}

export default function BillingSettingsPage() {
  return (
    <Suspense fallback={<BillingSkeleton />}>
      <BillingSettings />
    </Suspense>
  );
}
