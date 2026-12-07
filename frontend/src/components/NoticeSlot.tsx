"use client";

import { TriangleAlert, X } from "lucide-react";
import { useRef, useState } from "react";

import { useLocale } from "@/lib/i18n/locale";

/** One thing the admin shell has to say above the page.
 *  `strong` is kept for states that reach candidates (no email); everything
 *  else is `quiet`, so a plan or trial line never looks like an outage.
 *  `own` renders a banner that brings its own box (impersonation, demo). */
export interface ShellNotice {
  id: string;
  tone: "strong" | "quiet" | "own";
  /** Can be put away for this browser session. Never for a state that
   *  reaches candidates or for the operator's impersonation. */
  dismissible?: boolean;
  testId?: string;
  body: React.ReactNode;
}

const STORAGE_KEY = "ganek.shell.notices.dismissed";

function readDismissed(): string[] {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return []; // private window or blocked storage: nothing is dismissed
  }
}

function writeDismissed(ids: string[]): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // the dismissal then lasts until the next reload, which is fine
  }
}

const TONE = {
  strong:
    "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200",
  quiet: "border-edge bg-surface text-g700",
} as const;

/** The admin shell's single notice slot. `notices` arrive in priority order;
 *  the first one that was not dismissed is shown and the rest sit behind a
 *  "N more notices" toggle, so five full-width boxes never stack on a page.
 *  Notices are persistent states, so each is a polite `role="status"`: an
 *  assertive alert would be read out again on every page. */
export function NoticeSlot({ notices }: { notices: readonly ShellNotice[] }) {
  const { t } = useLocale();
  const [dismissed, setDismissed] = useState<string[]>(readDismissed);
  const [expanded, setExpanded] = useState(false);
  const slot = useRef<HTMLDivElement>(null);

  const active = notices.filter((notice) => !(notice.dismissible && dismissed.includes(notice.id)));
  if (active.length === 0) return null;
  const shown = expanded ? active : active.slice(0, 1);
  const hidden = active.length - 1;

  const dismiss = (id: string) => {
    const next = [...dismissed.filter((other) => other !== id), id];
    setDismissed(next);
    writeDismissed(next);
    slot.current?.focus(); // the button under the pointer is gone; stay in the slot
  };

  return (
    <div ref={slot} tabIndex={-1} data-testid="notice-slot" className="outline-none">
      {shown.map((notice) =>
        notice.tone === "own" ? (
          <div key={notice.id}>{notice.body}</div>
        ) : (
          <div
            key={notice.id}
            role="status"
            data-testid={notice.testId}
            className={`mb-5 flex items-start gap-2.5 rounded-md border px-4 py-2.5 text-[13px] ${TONE[notice.tone]}`}
          >
            {notice.tone === "strong" ? (
              <TriangleAlert aria-hidden className="mt-[2px] h-[15px] w-[15px] shrink-0" />
            ) : null}
            <div className="min-w-0 flex-1">{notice.body}</div>
            {notice.dismissible ? (
              <button
                type="button"
                aria-label={t("shell.dismissNotice")}
                onClick={() => dismiss(notice.id)}
                className="-my-1 -mr-2 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-g500 hover:bg-muted-fill hover:text-g700"
              >
                <X size={14} aria-hidden />
              </button>
            ) : null}
          </div>
        ),
      )}
      {hidden > 0 ? (
        <p className="-mt-3 mb-4 text-[12.5px] leading-[18px]">
          <button
            type="button"
            aria-expanded={expanded}
            data-testid="notice-more"
            onClick={() => setExpanded((open) => !open)}
            className="font-medium text-g600 underline underline-offset-2 hover:text-accent-text"
          >
            {expanded
              ? t("shell.fewerNotices")
              : t(hidden === 1 ? "shell.moreNotice" : "shell.moreNotices", { count: hidden })}
          </button>
        </p>
      ) : null}
    </div>
  );
}
