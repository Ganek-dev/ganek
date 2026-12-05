/** Candidate-facing progress line for a finished assessment.
 *
 * Only locked answers count as answered; a question whose deadline passed
 * is listed separately so the count matches what the hiring team sees.
 */
export function answeredSummary(progress: {
  answered: number;
  timed_out: number;
  total: number;
}): string {
  if (progress.timed_out > 0) {
    return `${progress.answered} answered, ${progress.timed_out} timed out`;
  }
  return `${progress.answered} of ${progress.total} answered`;
}

/** Finished-screen line: how many questions are done, then how many were
 * answered in time. Never an answered/total pair - next to "submitted"
 * that pair reads as a score. */
export function finishedSummary(progress: {
  answered: number;
  timed_out: number;
  total: number;
}): string {
  const done = `${progress.total} ${progress.total === 1 ? "question" : "questions"} done`;
  if (progress.answered === 0) return done;
  if (progress.timed_out === 0 && progress.answered >= progress.total) {
    return `${done} - all answered in time`;
  }
  return `${done} - ${progress.answered} answered in time`;
}

/** A server day (YYYY-MM-DD) as that calendar day wherever the reader is,
 * e.g. "Friday 18 December". */
export function formatPromisedDay(day: string): string {
  const [year, month, date] = day.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, date).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}
