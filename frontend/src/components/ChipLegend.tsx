"use client";

import { useEffect, useId, useRef, useState } from "react";

import { CircleHelp } from "lucide-react";

/** The "?" beside the applicant count: what the chips on a row mean. Plain
 * wording on purpose - every chip is evidence for the recruiter to weigh,
 * none of them is a verdict, and nothing filters or moves a stage on them. */

const ENTRIES: Array<{ term: string; text: string }> = [
  {
    term: "Score",
    text: "Share of quiz questions answered correctly. Shading only tracks the number - there is no pass line, and nothing is rejected on it. A job can show its own line beside the score (set on the job form): a marker to read against, never a filter.",
  },
  {
    term: "Flag",
    text: "Something happened during the quiz that is worth a look, like leaving the tab or pasting. Often innocent - open the applicant to see what and where.",
  },
  {
    term: "Mismatch",
    text: "A screening answer differs from the answer this job prefers. Information only.",
  },
  {
    term: "Waiting (-)",
    text: "No score yet: the quiz has not been finished.",
  },
];

export function ChipLegend() {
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
        aria-label="What the chips mean"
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
          aria-label="What the chips mean"
          className="absolute top-full left-0 z-10 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-md border border-edge bg-surface p-3 text-left shadow-lg"
        >
          <dl className="space-y-2 text-[12.5px] leading-[18px]">
            {ENTRIES.map((entry) => (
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
