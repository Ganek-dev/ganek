"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { CircleHelp } from "lucide-react";
import { createPortal } from "react-dom";

import { QUIZ_STATE_COPY } from "@/lib/quiz-state";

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
    term: QUIZ_STATE_COPY.legend.term,
    text: QUIZ_STATE_COPY.legend.text,
  },
];

/** Panel width and the gap kept to the viewport edge. */
const PANEL_WIDTH = 288;
const EDGE = 16;

/** Where the panel sits: just under the trigger, left-aligned with it, but
 * pulled back so it never runs past the viewport edge (a phone at 390). */
export function legendPosition(
  trigger: Pick<DOMRect, "left" | "bottom">,
  viewportWidth: number,
): { top: number; left: number; width: number } {
  const width = Math.min(PANEL_WIDTH, viewportWidth - EDGE * 2);
  const left = Math.max(
    EDGE,
    Math.min(trigger.left, viewportWidth - EDGE - width),
  );
  return { top: trigger.bottom + 4, left, width };
}

export function ChipLegend() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  // The applicant list card clips its overflow, so the panel lives in a
  // portal on <body> and is placed against the trigger instead.
  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      if (!trigger.current) return;
      setPosition(
        legendPosition(
          trigger.current.getBoundingClientRect(),
          window.innerWidth,
        ),
      );
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    function onPointer(event: PointerEvent) {
      const target = event.target as Node;
      if (root.current?.contains(target) || panel.current?.contains(target))
        return;
      setOpen(false);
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
      {open && position
        ? createPortal(
            <div
              ref={panel}
              id={panelId}
              role="group"
              aria-label="What the chips mean"
              style={{
                top: position.top,
                left: position.left,
                width: position.width,
              }}
              className="fixed z-50 rounded-md border border-edge bg-surface p-3 text-left shadow-lg"
            >
              <dl className="space-y-2 text-[12.5px] leading-[18px]">
                {ENTRIES.map((entry) => (
                  <div key={entry.term}>
                    <dt className="font-medium text-foreground">
                      {entry.term}
                    </dt>
                    <dd className="text-g600">{entry.text}</dd>
                  </div>
                ))}
              </dl>
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}
