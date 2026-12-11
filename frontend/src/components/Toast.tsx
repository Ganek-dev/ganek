"use client";

import { useEffect, useRef, useState } from "react";

import { CircleAlert, X } from "lucide-react";

/** One transient confirmation with an optional action (board card
 * "Candidate timeline": "Moved Erika to Screening. Undo"). The live region
 * is always mounted so screen readers announce the text when it changes;
 * the timer pauses while the pointer or focus is on the toast so the
 * action stays reachable. Never the only way back: the panel keeps its
 * stage controls.
 *
 * An error (`tone: "error"`) is an alert with an icon and a danger border
 * and stays until dismissed. A toast with an action is not lost when the
 * page shows the next message before its window ends: it stays above the
 * new one with its own timer, so a pending bulk-reject Undo (which also
 * cancels the scheduled emails) is never dropped silently. */

export interface ToastMessage {
  id: number;
  text: string;
  tone?: "error";
  action?: { label: string; run: () => void | Promise<void> };
}

/** The one undo window, everywhere a toast offers a way back. */
export const TOAST_MS = 8000;

/** How many displaced action toasts stay up at once (oldest goes first). */
const MAX_KEPT = 2;

export function Toast({
  message,
  onDismiss,
}: {
  message: ToastMessage | null;
  onDismiss: () => void;
}) {
  // action toasts the page replaced while they were still up
  const [kept, setKept] = useState<ToastMessage[]>([]);
  // ids whose action ran, that were dismissed or timed out: never kept
  const spent = useRef(new Set<number>());
  const shown = useRef<ToastMessage | null>(null);
  // a kept toast's action is running: its run clears the page's current
  // toast (the page thinks it is undoing that one), which must stay
  const keptActing = useRef(0);

  useEffect(() => {
    const previous = shown.current;
    shown.current = message;
    if (
      previous !== null &&
      previous.id !== message?.id &&
      (message !== null || keptActing.current > 0) &&
      previous.action !== undefined &&
      previous.tone !== "error" &&
      !spent.current.has(previous.id)
    ) {
      setKept((list) => [...list.filter((item) => item.id !== previous.id), previous].slice(-MAX_KEPT));
    }
  }, [message]);

  function drop(id: number) {
    spent.current.add(id);
    setKept((list) => list.filter((item) => item.id !== id));
  }

  const error = message?.tone === "error" ? message : null;
  const status = message !== null && message.tone !== "error" ? message : null;

  return (
    // over the content column at md and up: the admin sidebar is w-56
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex flex-col items-center gap-2 px-4 md:left-56">
      {kept.map((item) => (
        <ToastItem
          key={item.id}
          message={item}
          onSpent={drop}
          onRun={async (run) => {
            keptActing.current += 1;
            try {
              await run();
            } finally {
              keptActing.current -= 1;
            }
          }}
          onDismiss={() => drop(item.id)}
        />
      ))}
      {error !== null ? (
        <div role="alert" className="flex max-w-full justify-center">
          <ToastItem
            key={error.id}
            message={error}
            onSpent={(id) => spent.current.add(id)}
            onDismiss={onDismiss}
          />
        </div>
      ) : null}
      <div role="status" aria-live="polite" className="flex max-w-full justify-center">
        {status !== null ? (
          <ToastItem
            key={status.id}
            message={status}
            onSpent={(id) => spent.current.add(id)}
            onDismiss={() => {
              spent.current.add(status.id);
              onDismiss();
            }}
          />
        ) : null}
      </div>
    </div>
  );
}

function ToastItem({
  message,
  onDismiss,
  onSpent,
  onRun = (run) => run(),
}: {
  message: ToastMessage;
  onDismiss: () => void;
  /** The action ran: this message must not come back as a kept toast. */
  onSpent: (id: number) => void;
  onRun?: (run: () => void | Promise<void>) => Promise<void> | void;
}) {
  const isError = message.tone === "error";
  const [held, setHeld] = useState(false);
  const [busy, setBusy] = useState(false);
  // latest onDismiss without restarting the timer on every parent render
  const dismiss = useRef(onDismiss);
  useEffect(() => {
    dismiss.current = onDismiss;
  });

  useEffect(() => {
    if (held || isError) return;
    const id = setTimeout(() => dismiss.current(), TOAST_MS);
    return () => clearTimeout(id);
  }, [held, isError]);

  async function act() {
    if (!message.action) return;
    onSpent(message.id);
    setBusy(true);
    try {
      await onRun(message.action.run);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      data-tone={isError ? "error" : "info"}
      className={`pointer-events-auto flex max-w-full items-center gap-3 rounded-md px-3.5 py-2.5 text-[13px] shadow-lg ${
        isError
          ? "border-[1.5px] border-danger bg-surface text-g700"
          : "border border-inverse bg-inverse text-inverse-foreground"
      }`}
    >
      {isError ? <CircleAlert aria-hidden className="h-4 w-4 shrink-0 text-danger" /> : null}
      <span>{message.text}</span>
      {message.action ? (
        <button
          type="button"
          onClick={act}
          disabled={busy}
          className={`font-semibold underline underline-offset-2 disabled:opacity-50 ${
            isError ? "text-accent-text" : "text-inverse-foreground"
          }`}
        >
          {message.action.label}
        </button>
      ) : null}
      <button
        type="button"
        aria-label="Dismiss"
        onClick={onDismiss}
        className={`-mr-1 inline-flex h-6 w-6 items-center justify-center rounded-sm ${
          isError ? "text-g500 hover:bg-muted-fill/60" : "text-inverse-foreground/70 hover:bg-white/10"
        }`}
      >
        <X aria-hidden className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
