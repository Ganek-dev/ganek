"use client";

import { useEffect, useState } from "react";

import { companyApi } from "@/lib/api";
import { useLocale } from "@/lib/i18n/locale";

/** Email delivery status and the test send, at the top of Settings >
 * Emails (moved from Privacy, decision 2026-12-08): "I reworded the email"
 * and "it actually arrives" live in one place. Reads smtp_configured from
 * the company; the test send goes to the signed-in admin. */
export function EmailDeliveryCard() {
  const { t } = useLocale();
  // undefined = still loading, null = the company could not be loaded
  const [smtpConfigured, setSmtpConfigured] = useState<boolean | null | undefined>(undefined);
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    companyApi
      .get()
      .then((company) => setSmtpConfigured(company.smtp_configured))
      .catch(() => setSmtpConfigured(null));
  }, []);

  async function sendTest() {
    setTestResult(null);
    setTestBusy(true);
    try {
      await companyApi.testEmail();
      setTestResult({ ok: true, message: t("emails.testSent") });
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : t("emails.testFailed"),
      });
    } finally {
      setTestBusy(false);
    }
  }

  // the status is unknown when the company failed to load; the templates
  // below still work, so the card simply stays out of the way
  if (smtpConfigured === null) return null;

  return (
    <div className="card space-y-3 p-4" data-testid="email-delivery">
      <div>
        <h2 className="card-title">{t("emails.deliveryTitle")}</h2>
        {smtpConfigured === undefined ? (
          <div aria-hidden className="mt-1 h-[18px] w-3/4 animate-pulse rounded bg-muted-fill" />
        ) : (
          <p className="text-[12.5px] leading-[18px] text-g500">
            {smtpConfigured ? t("emails.smtpOn") : t("emails.smtpOff")}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={sendTest}
          disabled={testBusy || smtpConfigured !== true}
          aria-busy={testBusy || undefined}
          className="inline-flex min-h-9 items-center rounded-md border border-edge bg-surface px-3 py-1.5 text-left text-[13px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50"
        >
          {testBusy ? t("emails.sending") : t("emails.sendTest")}
        </button>
        {testResult ? (
          <p
            role="status"
            className={`text-[12.5px] ${
              testResult.ok
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-red-600 dark:text-red-400"
            }`}
          >
            {testResult.message}
          </p>
        ) : null}
      </div>
    </div>
  );
}
