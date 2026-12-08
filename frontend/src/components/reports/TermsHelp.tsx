"use client";

import { useEffect, useId, useRef, useState } from "react";

import { CircleHelp } from "lucide-react";

/** The "?" beside a chart's table link: one-line definitions of the terms
 * the chart uses (reached, still here, completed stays). Same shape as the
 * applicants ChipLegend: a toggle button, a group panel, Escape and a click
 * outside close it, Escape hands focus back. */

export interface TermEntry {
  term: string;
  text: string;
}

export function TermsHelp({ label, entries }: { label: string; entries: TermEntry[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    function onPointer(event: PointerEvent) {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <span ref={root} className="relative inline-flex">
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-g500 hover:bg-muted-fill hover:text-g700 aria-expanded:bg-muted-fill"
      >
        <CircleHelp aria-hidden className="h-3.5 w-3.5" />
      </button>
      {open ? (
        <div
          id={panelId}
          role="group"
          aria-label={label}
          className="absolute top-full right-0 z-10 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-md border border-edge bg-surface p-3 text-left shadow-lg"
        >
          <dl className="space-y-2 text-[12.5px] leading-[18px]">
            {entries.map((entry) => (
              <div key={entry.term}>
                <dt className="font-medium text-foreground">{entry.term}</dt>
                <dd className="text-g600">{entry.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
    </span>
  );
}
