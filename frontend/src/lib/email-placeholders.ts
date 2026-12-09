/** What each email placeholder means, for the template editor's chips
 * (card "Candidate emails", PR 3). Mirrors the backend `PLACEHOLDERS`
 * names; the computed phrases list their possible values so a template
 * can keep today's conditional copy without conditionals. */

export const PLACEHOLDER_HELP: Record<string, { label: string; example: string }> = {
  candidate_name: { label: "Candidate name", example: "Alex Example" },
  candidate_first_name: { label: "Candidate first name", example: "Alex" },
  job_title: { label: "Job title", example: "Backend Engineer" },
  company_name: { label: "Company name", example: "your workspace name" },
  question_count: { label: "Question count", example: "8" },
  time_per_question: { label: "Time per question", example: "25s" },
  assessment_duration: {
    label: "Assessment duration",
    example: "about 4 minutes (questions x time per question), or a few minutes",
  },
  valid_until: { label: "Valid until", example: "Thu, Nov 6" },
  days_left: { label: "Days left", example: "3" },
  expires_phrase: { label: "Expires phrase", example: "today / in 1 day / in 3 days" },
  days_left_phrase: { label: "Days left phrase", example: "last day / 1 day left / 3 days left" },
  assessment_thanks: {
    label: "Assessment thanks",
    example: "the thank-you sentence when the candidate completed the assessment, else empty",
  },
};

export function placeholderHelp(name: string): { label: string; example: string } {
  return PLACEHOLDER_HELP[name] ?? { label: name, example: "" };
}

/** What is wrong with one field of a template, found in the browser so the
 * error sits under that field (the server check stays the authority). */
export type PlaceholderIssue =
  | { kind: "syntax"; message: string }
  | { kind: "unknown"; message: string; token: string; suggestion: string | null };

const TOKEN = /\{\{\s*([a-z_]+)\s*\}\}/g;

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length];
}

/** The valid placeholder an unknown name most likely meant: one that ends
 * with or contains it ("first_name" -> "candidate_first_name"), else the
 * closest spelling within a few edits; null when nothing is close. */
export function suggestPlaceholder(name: string, valid: string[]): string | null {
  const containing = valid.filter((v) => v.endsWith(name) || v.includes(name));
  if (containing.length > 0) {
    return [...containing].sort((a, b) => a.length - b.length)[0];
  }
  let best: string | null = null;
  let bestDistance = Math.max(2, Math.floor(name.length / 3)) + 1;
  for (const candidate of valid) {
    const d = distance(name, candidate);
    if (d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best;
}

/** Mirrors backend email_render._check_braces + validate for one field:
 * an unclosed `{{` or stray `}}` first, then the first unknown name. */
export function placeholderIssue(
  field: "subject" | "body",
  text: string,
  valid: string[],
): PlaceholderIssue | null {
  const blanked = text.replace(TOKEN, (match) => " ".repeat(match.length));
  const stray = /\{\{|\}\}/.exec(blanked);
  if (stray) {
    if (stray[0] === "{{") {
      const near = text.slice(stray.index).split(/\s+/)[0].slice(0, 40);
      return { kind: "syntax", message: `Unclosed placeholder in the ${field} near ${near}` };
    }
    const end = stray.index + 2;
    const near = text.slice(0, end).split(/\s+/).filter(Boolean).slice(-2).join(" ").slice(-40);
    return { kind: "syntax", message: `Stray }} in the ${field} near ${near}` };
  }
  for (const match of text.matchAll(TOKEN)) {
    const name = match[1];
    if (!valid.includes(name)) {
      return {
        kind: "unknown",
        message: `Unknown placeholder: ${name}`,
        token: match[0],
        suggestion: suggestPlaceholder(name, valid),
      };
    }
  }
  return null;
}
