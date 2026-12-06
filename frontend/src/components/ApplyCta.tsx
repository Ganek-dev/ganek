"use client";

import { useEffect, useState } from "react";

/** Fired on `document` by the apply form once an application is in. */
export const APPLIED_EVENT = "ganek:applied";

/** True once the apply form has been submitted on this page. */
function useApplied(): boolean {
  const [applied, setApplied] = useState(false);

  useEffect(() => {
    const onApplied = () => setApplied(true);
    document.addEventListener(APPLIED_EVENT, onApplied);
    return () => document.removeEventListener(APPLIED_EVENT, onApplied);
  }, []);

  return applied;
}

/** The job page's "Apply for this position" jump link. It leaves the page
 * once the form below it has been submitted: there is nothing left to
 * apply to, and the success panel is the next thing to read. */
export function ApplyCta() {
  const applied = useApplied();

  if (applied) return null;
  return (
    <a
      href="#apply"
      className="mt-6 flex h-[46px] w-full items-center justify-center rounded-md bg-brand text-[15px] font-semibold text-brand-foreground hover:brightness-[0.94]"
    >
      Apply for this position
    </a>
  );
}

/** Apply action inside the brand hero, from the `sm` breakpoint up (phones
 * get the sticky bar instead). An inverse button: the computed brand
 * foreground as fill and the brand as text, so it keeps the contrast the
 * hero text already has. `effort` is the "three fields, about two minutes"
 * line next to it. */
export function HeroApplyCta({ effort }: { effort: string }) {
  const applied = useApplied();

  if (applied) return null;
  return (
    <div className="mt-6 hidden flex-wrap items-center gap-x-3.5 gap-y-2 sm:flex">
      <a
        href="#apply"
        className="inline-flex h-11 items-center rounded-md bg-brand-foreground px-5 text-[15px] font-semibold text-brand hover:opacity-90"
      >
        Apply now
      </a>
      <span className="font-mono text-[11.5px] opacity-80">{effort}</span>
    </div>
  );
}

/** Phones only: a slim bar pinned to the bottom of the job page, so an
 * apply action is on screen before any scrolling. It is server-rendered
 * and `fixed`, so it never moves the page (no layout shift), and it is a
 * plain anchor, so it works without JS. With JS it steps aside once the
 * form (`#apply`) is on screen or already scrolled past, and for good once
 * the application is in. */
export function StickyApplyBar({ minutes }: { minutes: number }) {
  const applied = useApplied();
  const [formReached, setFormReached] = useState(false);

  useEffect(() => {
    const form = document.getElementById("apply");
    if (!form || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      // on screen, or above the viewport (the candidate is already past it)
      setFormReached(entry.isIntersecting || entry.boundingClientRect.top < 0);
    });
    observer.observe(form);
    return () => observer.disconnect();
  }, []);

  if (applied || formReached) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-edge bg-surface px-5 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] sm:hidden">
      <a
        href="#apply"
        className="flex h-11 w-full items-center justify-center rounded-md bg-brand text-[15px] font-semibold text-brand-foreground hover:brightness-[0.94]"
      >
        Apply - about {minutes} min
      </a>
    </div>
  );
}
