/** Field checks for the job form, run before the round trip, and the mapping
 * of the server's 422 `loc` paths back onto the same fields, so a refused
 * save names the field in plain words instead of echoing pydantic. */

/** The form fields that carry their own inline message, in page order: the
 * first one with a problem gets focus. */
export const CHECKED_FIELDS = [
  "title",
  "salary_min",
  "salary_max",
  "salary_currency",
  "closes_at",
  "quiz_question_count",
  "score_line",
] as const;

export type CheckedField = (typeof CHECKED_FIELDS)[number];
export type FieldErrors = Partial<Record<CheckedField, string>>;

/** Short names for the error summary beside the save button. */
export const FIELD_NAMES: Record<CheckedField, string> = {
  title: "Job title",
  salary_min: "Salary min",
  salary_max: "Salary max",
  salary_currency: "Currency",
  closes_at: "Closes on",
  quiz_question_count: "Questions",
  score_line: "Score line",
};

/** Offered in the currency field's suggestion list; any 3-letter code is accepted. */
export const COMMON_CURRENCIES = [
  "EUR",
  "USD",
  "GBP",
  "CHF",
  "PLN",
  "SEK",
  "NOK",
  "DKK",
  "CZK",
  "UAH",
  "CAD",
  "AUD",
  "JPY",
  "INR",
];

const COPY = {
  title: "Add a job title.",
  wholeNumber: "Enter a whole number, 0 or more.",
  salaryRange: "Salary max must be at least the min.",
  currency: "Use a 3-letter currency code, like EUR or USD.",
  date: "Pick a valid date.",
  questionCount: "Pick between 1 and 20 questions.",
  scoreLine: "Enter a whole number from 0 to 100, or leave it empty.",
} as const;

const SERVER_COPY: Record<CheckedField, string> = {
  title: COPY.title,
  salary_min: COPY.wholeNumber,
  salary_max: COPY.wholeNumber,
  salary_currency: COPY.currency,
  closes_at: COPY.date,
  quiz_question_count: COPY.questionCount,
  score_line: COPY.scoreLine,
};

function wholeNumberIn(raw: string, min: number, max: number): boolean {
  if (!/^\d+$/.test(raw)) return false;
  const value = Number(raw);
  return value >= min && value <= max;
}

/** Problems with the values as they stand. Fields not on the form (the quiz
 * fields when the quiz is off) are skipped. */
export function jobFieldProblems(data: FormData): FieldErrors {
  const str = (name: string) => String(data.get(name) ?? "").trim();
  const problems: FieldErrors = {};

  if (str("title") === "") problems.title = COPY.title;

  const min = str("salary_min");
  const max = str("salary_max");
  if (min !== "" && !wholeNumberIn(min, 0, Number.MAX_SAFE_INTEGER)) {
    problems.salary_min = COPY.wholeNumber;
  }
  if (max !== "" && !wholeNumberIn(max, 0, Number.MAX_SAFE_INTEGER)) {
    problems.salary_max = COPY.wholeNumber;
  } else if (min !== "" && max !== "" && !problems.salary_min && Number(max) < Number(min)) {
    problems.salary_max = COPY.salaryRange;
  }

  const currency = str("salary_currency");
  if (currency !== "" && !/^[A-Za-z]{3}$/.test(currency)) {
    problems.salary_currency = COPY.currency;
  }

  if (data.has("quiz_question_count")) {
    const count = str("quiz_question_count");
    if (count !== "" && !wholeNumberIn(count, 1, 20)) {
      problems.quiz_question_count = COPY.questionCount;
    }
  }

  if (data.has("score_line")) {
    const line = str("score_line");
    if (line !== "" && !wholeNumberIn(line, 0, 100)) problems.score_line = COPY.scoreLine;
  }

  return problems;
}

/** Today as YYYY-MM-DD in the browser's own day, to compare with a date input. */
export function todayIso(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function isCheckedField(value: unknown): value is CheckedField {
  return typeof value === "string" && (CHECKED_FIELDS as readonly string[]).includes(value);
}

/** Drops pydantic's "Value error, " prefix from a message we cannot place. */
export function plainServerMessage(message: string): string {
  return message.replace(/^Value error,\s*/i, "");
}

/** Splits a FastAPI 422 `detail` list into messages for known fields and
 * the rest. Returns null when the body is not a validation list. */
export function fieldErrorsFrom422(
  body: unknown,
): { fields: FieldErrors; other: string[] } | null {
  if (!Array.isArray(body)) return null;
  const fields: FieldErrors = {};
  const other: string[] = [];
  for (const item of body as { loc?: unknown; msg?: unknown }[]) {
    const msg = typeof item?.msg === "string" ? item.msg : "";
    const loc = Array.isArray(item?.loc) ? item.loc : [];
    // only the top-level body field counts: a nested "title" is not the job's
    const path = loc[0] === "body" ? loc.slice(1) : loc;
    const field: CheckedField | null =
      path[0] === "quiz_config" && path[1] === "question_count"
        ? "quiz_question_count"
        : isCheckedField(path[0])
          ? path[0]
          : null;
    if (field) {
      fields[field] ??= SERVER_COPY[field];
    } else if (msg.includes("salary_min cannot exceed salary_max")) {
      // a model-level check, so its loc is just ["body"]
      fields.salary_max ??= COPY.salaryRange;
    } else if (msg !== "") {
      other.push(plainServerMessage(msg));
    }
  }
  return { fields, other };
}
