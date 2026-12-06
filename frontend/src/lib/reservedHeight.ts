import { useEffect, useRef, useState, type RefObject } from "react";

/** Remembers how tall an optional dashboard card was the last time this
 * browser rendered it, so the next load can hold that space while the card's
 * data is in flight instead of pushing the page down when it arrives. 0 means
 * "was not shown". Storage is best effort: private mode or a blocked store
 * just means no reservation. */

const PREFIX = "ganek.reserve.";

function isNarrow(): boolean {
  return typeof window !== "undefined" && window.innerWidth < 640;
}

function key(name: string): string {
  // the cards wrap differently on a phone, so the two widths keep their own height
  return `${PREFIX}${name}.${isNarrow() ? "s" : "l"}`;
}

export function readReservedHeight(name: string): number {
  if (typeof window === "undefined") return 0;
  try {
    const value = Number(window.localStorage.getItem(key(name)));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

/** False on a browser that has never recorded this card at this width:
 * nothing is known yet, not even "was not shown". */
export function hasReservedHeight(name: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(key(name)) !== null;
  } catch {
    return false;
  }
}

export function writeReservedHeight(name: string, height: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key(name), String(Math.max(0, Math.round(height))));
  } catch {
    // no storage, no reservation
  }
}

/** Reads the remembered height once on mount and, once `settled`, records
 * what the element behind `ref` actually measures (0 when it is not on the
 * page). `version` re-measures when the content changes. */
export function useReservedHeight<T extends HTMLElement>(
  name: string,
  settled: boolean,
  version?: unknown,
): { ref: RefObject<T | null>; reserved: number } {
  const ref = useRef<T>(null);
  const [reserved] = useState(() => readReservedHeight(name));
  useEffect(() => {
    if (settled) writeReservedHeight(name, ref.current?.offsetHeight ?? 0);
  }, [name, settled, version]);
  return { ref, reserved };
}
