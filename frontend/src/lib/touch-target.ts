/** Candidate pages keep 44px targets on touch screens (DESIGN.md). On a
 * coarse pointer a control grows to at least 44px tall; a mouse keeps the
 * compact desktop size. */
export const TOUCH_TARGET = "pointer-coarse:min-h-11";

/** An inline text link inside running copy: the padding grows the hit area
 * to about 44px on a touch screen without moving the line it sits on. */
export const TOUCH_TEXT_LINK = "pointer-coarse:py-[14px]";

/** The candidate's main action on the interview and status pages. */
export const CANDIDATE_PRIMARY_ACTION = `inline-flex h-9 items-center gap-1.5 rounded-md bg-brand px-4 text-[13.5px] font-semibold text-brand-foreground hover:brightness-[0.94] ${TOUCH_TARGET}`;

/** The quieter companion action next to it. */
export const CANDIDATE_SECONDARY_ACTION = `inline-flex h-9 items-center gap-1.5 rounded-md border border-edge px-4 text-[13.5px] font-medium hover:bg-muted-fill/50 ${TOUCH_TARGET}`;
