import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";

/** A button's label while its action runs: the label stays (so the
 * button keeps its accessible name) and a spinner sits in front of it.
 * Pair it with `aria-busy={busy || undefined}` on the button. */
export function BusyLabel({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <>
      {busy ? (
        <Loader2
          aria-hidden
          className="mr-1.5 inline-block h-3.5 w-3.5 shrink-0 animate-spin align-[-2px]"
        />
      ) : null}
      {children}
    </>
  );
}
