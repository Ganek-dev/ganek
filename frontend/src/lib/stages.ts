import type { ApplicationStage } from "@/lib/api";

/** The one place a pipeline stage gets its words: tabs, the Stage menu,
 * the stage pill, list meta, the dashboard, the activity feed and the
 * timeline all read from here, so "new" never shows raw next to "New". */
export const STAGE_LABELS: Record<ApplicationStage, string> = {
  new: "New",
  screening: "Screening",
  interview: "Interview",
  offer: "Offer",
  hired: "Hired",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

/** The label for a stage key; an unknown key (a newer backend, a payload
 * from before a rename) reads with spaces for underscores, never "undefined". */
export function stageLabel(value: string): string {
  return (STAGE_LABELS as Record<string, string>)[value] ?? value.replace(/_/g, " ");
}
