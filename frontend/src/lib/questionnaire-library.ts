import type { Difficulty, QuestionOut } from "@/lib/api";

/** Pure helpers for the questionnaire builder's "Add from library" card. */

/** The tag most of the attached questions share (first seen wins a tie):
 * the library's starting filter, so the next question is from the same
 * ground as the set. */
export function dominantTag(items: { tags: string[] }[]): string | null {
  const counts = new Map<string, number>();
  for (const item of items) {
    for (const tag of item.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [tag, count] of counts) {
    if (count > bestCount) {
      best = tag;
      bestCount = count;
    }
  }
  return best;
}

/** The company's own questions as the library sees them: active only, then
 * the same filters the bank endpoint applies (tag, difficulty, a plain
 * case-insensitive search of the prompt). */
export function filterCompanyQuestions(
  rows: QuestionOut[],
  filters: { tag: string; difficulty: Difficulty | ""; q: string },
): QuestionOut[] {
  const needle = filters.q.trim().toLowerCase();
  return rows.filter(
    (row) =>
      row.status === "active" &&
      (filters.tag === "" || row.tags.includes(filters.tag)) &&
      (filters.difficulty === "" || row.difficulty === filters.difficulty) &&
      (needle === "" || row.prompt_md.toLowerCase().includes(needle)),
  );
}
