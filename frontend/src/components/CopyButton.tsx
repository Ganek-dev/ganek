"use client";

import { useRef, useState } from "react";

import { Check, Copy } from "lucide-react";

import { useLocale } from "@/lib/i18n/locale";

/** Small copy-to-clipboard button with a 1.5s "copied" confirmation. The
 * clipboard call failing is silent by default - every call site keeps the
 * text visible and selectable right next to the button. */
export function CopyButton({
  text,
  label,
  children,
  className = "",
  onError,
}: {
  text: string;
  label: string;
  children?: React.ReactNode;
  className?: string;
  onError?: () => void;
}) {
  const { locale, t } = useLocale();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // WCAG 2.5.3: the accessible name must contain the word on the button. The
  // default face is the locale's "Copy" while `label` may be in another
  // language, so the visible word leads the name when the label lacks it.
  const visible = t("copy.copy");
  const name =
    children || label.toLowerCase().includes(visible.toLowerCase())
      ? label
      : `${visible}: ${label}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      onError?.();
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label={name}
        onClick={copy}
        className={
          className ||
          "inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-edge bg-surface px-2 text-[12px] font-medium text-g700 hover:bg-muted-fill"
        }
      >
        {copied ? (
          <>
            <Check aria-hidden className="h-3 w-3 text-ok" />
            <span lang={locale}>{t("copy.copied")}</span>
          </>
        ) : (
          <>
            <Copy aria-hidden className="h-3 w-3" />
            {children ?? <span lang={locale}>{t("copy.copy")}</span>}
          </>
        )}
      </button>
      {/* the name above stays put, so the confirmation is said here. A
          polite live region, not role=status: the page's own status line
          stays the one status on the page. */}
      <span
        aria-live="polite"
        aria-atomic="true"
        lang={locale}
        className="sr-only"
      >
        {copied ? t("copy.copied") : ""}
      </span>
    </>
  );
}
