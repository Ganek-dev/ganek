"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

/** Leave warning for a form with unsaved edits. Nothing is stored in the
 * browser: the guard only asks before the work is lost. A reload, tab close
 * or outside link gets the browser's own prompt (`beforeunload`); a click on
 * an in-app link is held back and answered with "Leave without saving?".
 * `isDirty` is read at the moment of leaving, so a form put back to its
 * starting values never prompts. Links that open a new tab, modified clicks
 * and programmatic navigation (the redirect after Save) pass through. */

/** The in-app destination a plain click on `anchor` would navigate to, or
 * null when the click leaves this tab alone or leaves the app (the browser
 * prompt covers that). */
function inAppDestination(anchor: HTMLAnchorElement): string | null {
  if (anchor.hasAttribute("download")) return null;
  if (anchor.target !== "" && anchor.target !== "_self") return null;
  let url: URL;
  try {
    url = new URL(anchor.href, window.location.href);
  } catch {
    return null;
  }
  if (url.origin !== window.location.origin) return null;
  // a jump within the page keeps the form mounted
  if (url.pathname === window.location.pathname && url.search === window.location.search) {
    return null;
  }
  return url.pathname + url.search + url.hash;
}

export interface UnsavedChangesLabels {
  title: string;
  body: string;
  stay: string;
  leave: string;
}

/** The dialog's English copy; a translated screen passes its own. */
export const UNSAVED_CHANGES_LABELS: UnsavedChangesLabels = {
  title: "Leave without saving?",
  body: "Your changes are not saved yet. If you leave now they are lost.",
  stay: "Keep editing",
  leave: "Leave without saving",
};

export function UnsavedChangesGuard({
  isDirty,
  labels = UNSAVED_CHANGES_LABELS,
}: {
  isDirty: () => boolean;
  labels?: UnsavedChangesLabels;
}) {
  const router = useRouter();
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const stayRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!isDirty()) return;
      event.preventDefault();
      // older browsers only prompt when returnValue is set
      event.returnValue = "";
    }
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!(event.target instanceof Element)) return;
      const anchor = event.target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const destination = inAppDestination(anchor);
      if (destination === null || !isDirty()) return;
      // capture phase: stops the link before next/link starts the navigation
      event.preventDefault();
      event.stopPropagation();
      setPendingHref(destination);
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [isDirty]);

  return (
    <Dialog
      open={pendingHref !== null}
      onOpenChange={(open) => {
        if (!open) setPendingHref(null);
      }}
    >
      {pendingHref !== null ? (
        <DialogContent
          showClose={false}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            stayRef.current?.focus();
          }}
        >
          <DialogTitle>{labels.title}</DialogTitle>
          <DialogDescription>{labels.body}</DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <button
              ref={stayRef}
              type="button"
              onClick={() => setPendingHref(null)}
              className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
            >
              {labels.stay}
            </button>
            <button
              type="button"
              onClick={() => {
                const href = pendingHref;
                setPendingHref(null);
                router.push(href);
              }}
              className="inline-flex h-8 items-center rounded-md bg-inverse px-3.5 text-[13px] font-semibold text-inverse-foreground hover:brightness-[0.94]"
            >
              {labels.leave}
            </button>
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
