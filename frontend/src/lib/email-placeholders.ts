/** What each email placeholder means, for the template editor's chips
 * (card "Candidate emails", PR 3). Mirrors the backend `PLACEHOLDERS`
 * names; the computed phrases list their possible values so a template
 * can keep today's conditional copy without conditionals. */

import { DEFAULT_LOCALE, translate, type MessageKey } from "@/lib/i18n/messages";

type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

const english: Translate = (key, vars) => translate(DEFAULT_LOCALE, key, vars);

export const PLACEHOLDER_HELP: Record<string, { label: MessageKey; example: MessageKey }> = {
  candidate_name: { label: "placeholder.candidateName", example: "placeholder.candidateNameEx" },
  candidate_first_name: {
    label: "placeholder.candidateFirstName",
    example: "placeholder.candidateFirstNameEx",
  },
  job_title: { label: "placeholder.jobTitle", example: "placeholder.jobTitleEx" },
  company_name: { label: "placeholder.companyName", example: "placeholder.companyNameEx" },
  question_count: { label: "placeholder.questionCount", example: "placeholder.questionCountEx" },
  time_per_question: {
    label: "placeholder.timePerQuestion",
    example: "placeholder.timePerQuestionEx",
  },
  assessment_duration: {
    label: "placeholder.assessmentDuration",
    example: "placeholder.assessmentDurationEx",
  },
  valid_until: { label: "placeholder.validUntil", example: "placeholder.validUntilEx" },
  days_left: { label: "placeholder.daysLeft", example: "placeholder.daysLeftEx" },
  expires_phrase: { label: "placeholder.expiresPhrase", example: "placeholder.expiresPhraseEx" },
  days_left_phrase: {
    label: "placeholder.daysLeftPhrase",
    example: "placeholder.daysLeftPhraseEx",
  },
  assessment_thanks: {
    label: "placeholder.assessmentThanks",
    example: "placeholder.assessmentThanksEx",
  },
};

/** The label and example for one placeholder in the admin language
 * (English without a translator); an unknown name is its own label. */
export function placeholderHelp(
  name: string,
  t: Translate = english,
): { label: string; example: string } {
  const keys = PLACEHOLDER_HELP[name];
  return keys ? { label: t(keys.label), example: t(keys.example) } : { label: name, example: "" };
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
  t: Translate = english,
): PlaceholderIssue | null {
  const blanked = text.replace(TOKEN, (match) => " ".repeat(match.length));
  const stray = /\{\{|\}\}/.exec(blanked);
  if (stray) {
    if (stray[0] === "{{") {
      const near = text.slice(stray.index).split(/\s+/)[0].slice(0, 40);
      return {
        kind: "syntax",
        message: t(field === "subject" ? "emails.unclosedSubject" : "emails.unclosedBody", { near }),
      };
    }
    const end = stray.index + 2;
    const near = text.slice(0, end).split(/\s+/).filter(Boolean).slice(-2).join(" ").slice(-40);
    return {
      kind: "syntax",
      message: t(field === "subject" ? "emails.straySubject" : "emails.strayBody", { near }),
    };
  }
  for (const match of text.matchAll(TOKEN)) {
    const name = match[1];
    if (!valid.includes(name)) {
      return {
        kind: "unknown",
        message: t("emails.unknownPlaceholder", { name }),
        token: match[0],
        suggestion: suggestPlaceholder(name, valid),
      };
    }
  }
  return null;
}
