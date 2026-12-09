"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { CopyButton } from "@/components/CopyButton";
import { UnsavedChangesGuard } from "@/components/UnsavedChangesGuard";
import { useLocale } from "@/lib/i18n/locale";

/** The shown-once secret of a new API key or webhook. The whole value is
 * visible and selectable (no truncation), focus lands on the banner so a
 * screen reader hears it, a failed copy says so, and leaving the page warns
 * until the admin confirms the secret is stored. */
export function SecretRevealBanner({
  title,
  secret,
  copyLabel,
  onAcknowledge,
}: {
  title: string;
  secret: string;
  copyLabel: string;
  onAcknowledge: () => void;
}) {
  const { t } = useLocale();
  const [copyFailed, setCopyFailed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const isDirty = useCallback(() => true, []);

  useEffect(() => {
    ref.current?.focus();
  }, [secret]);

  return (
    <div
      ref={ref}
      role="status"
      tabIndex={-1}
      data-testid="secret-banner"
      className="mt-3 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2.5 text-[12.5px] text-emerald-900 outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200"
    >
      <p className="font-medium">{title}</p>
      <div className="mt-1.5 flex items-start gap-2">
        <code
          data-testid="secret-value"
          className="min-w-0 flex-1 select-all break-all font-mono text-[12px] leading-[18px]"
        >
          {secret}
        </code>
        <CopyButton text={secret} label={copyLabel} onError={() => setCopyFailed(true)} />
      </div>
      {copyFailed ? (
        <p role="alert" className="mt-1.5 text-[12px] text-red-700 dark:text-red-300">
          {t("secret.copyFailed")}
        </p>
      ) : null}
      <button
        type="button"
        onClick={onAcknowledge}
        className="mt-2 inline-flex h-7 items-center rounded-md border border-emerald-400 bg-surface px-2.5 text-[12px] font-medium text-g700 hover:bg-muted-fill dark:border-emerald-500/50"
      >
        {t("secret.stored")}
      </button>
      <UnsavedChangesGuard
        isDirty={isDirty}
        labels={{
          title: t("secret.leaveTitle"),
          body: t("secret.leaveBody"),
          stay: t("secret.leaveStay"),
          leave: t("secret.leaveLeave"),
        }}
      />
    </div>
  );
}
