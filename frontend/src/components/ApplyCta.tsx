"use client";

import { useEffect, useState } from "react";

/** Fired on `document` by the apply form once an application is in. */
export const APPLIED_EVENT = "ganek:applied";

/** The job page's "Apply for this position" jump link. It leaves the page
 * once the form below it has been submitted: there is nothing left to
 * apply to, and the success panel is the next thing to read. */
export function ApplyCta() {
  const [applied, setApplied] = useState(false);

  useEffect(() => {
    const onApplied = () => setApplied(true);
    document.addEventListener(APPLIED_EVENT, onApplied);
    return () => document.removeEventListener(APPLIED_EVENT, onApplied);
  }, []);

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
