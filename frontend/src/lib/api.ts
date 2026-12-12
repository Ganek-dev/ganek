import type { PublicCompanyPage, PublicJobDetail } from "@/lib/public-api";
import type { RejectionReason } from "@/lib/rejection-reasons";

/** Minimal typed wrapper around the Ganek API (proxied same-origin via Next rewrites). */

export interface UserOut {
  id: string;
  company_id: string;
  email: string;
  role: "admin" | "member" | "reviewer";
  /** false = no password set: signs in only through Google or SSO. */
  has_password: boolean;
  /** A Google / SSO (generic OIDC) identity can sign this account in. */
  google_linked?: boolean;
  sso_linked?: boolean;
  /** Own display name (card D14); display_label is the server's fallback-applied label. */
  display_name?: string | null;
  display_label?: string;
  /** Only in the register response: multi-mode signup awaiting the inbox click. */
  pending_verification?: boolean;
  /** Second factor (card A6): on, and how many recovery codes are unused. */
  mfa_enabled?: boolean;
  recovery_codes_left?: number;
  /** Login response only: the password passed, a code is needed next. */
  mfa_required?: boolean;
  mfa_token?: string | null;
  /** GET /auth/me only: the instance operator is viewing this account
   * (read-only) until this time; the admin shell shows a banner. */
  impersonation_expires_at?: string | null;
}

/** An outside identity the Account page can unlink. */
export type SignInMethod = "google" | "sso";

/** GET /auth/companies: one company the signed-in user holds a seat in,
 * with the role they have there. The active seat comes first. */
export interface CompanySeat {
  company_id: string;
  name: string;
  slug: string;
  role: UserOut["role"];
  active: boolean;
}

/** Per-tenant guards this instance enforces (GANEK_QUOTA_*); 0 = off. */
export interface InstanceLimits {
  active_jobs: number;
  applications_per_hour: number;
  emails_per_day: number;
}

/** GET /auth/providers: optional sign-in methods, deployment mode and the
 * limits the signup page lists under "what you get" (card B3). */
export interface Providers {
  google: boolean;
  /** generic OpenID Connect sign-in (GANEK_OIDC_*) and its button label */
  oidc?: boolean;
  oidc_name?: string;
  mode: "single" | "multi";
  limits?: InstanceLimits;
  /** largest CV the instance accepts, in MB (GANEK_CV_MAX_SIZE_MB) */
  cv_max_size_mb?: number;
  /** public demo instance (GANEK_DEMO_MODE): banner, locked account actions */
  demo?: boolean;
  /** the shared demo admin login, present only while demo is true */
  demo_login?: { email: string; password: string };
  /** single mode only: the one-time setup already ran, so /setup is closed */
  setup_complete?: boolean;
  /** single mode, once set up: the instance's company, named on /login */
  company_name?: string;
}

export type RemotePolicy = "onsite" | "hybrid" | "remote";
export type EmploymentType =
  "full_time" | "part_time" | "contract" | "internship";
export type SalaryPeriod = "hour" | "day" | "week" | "month" | "year";
export type JobStatus = "draft" | "published" | "closed";
export type Seniority =
  "intern" | "junior" | "mid" | "senior" | "lead" | "principal";

export interface QuizConfig {
  enabled: boolean;
  tags: string[] | null;
  question_count: number;
  include_company_questions: boolean;
  /** Seconds per question; null = each question's own limit. */
  time_limit_seconds: number | null;
  /** Allowed difficulties; null/empty = all. */
  difficulties: Difficulty[] | null;
  /** Question ids excluded from this job's quiz. */
  exclude_ids: string[];
  /** Attached questionnaire - its ordered refs replace tag-auto selection. */
  questionnaire_id: string | null;
}

/** Per-job screening questions (board card "Per-job screening questions").
 * `preferred` is recruiter-internal: the public job detail never carries it
 * and an answer never moves, mails or scores a candidate. */
export type ScreeningQuestionType =
  "yes_no" | "single_choice" | "short_text" | "acknowledgment";

export interface ScreeningQuestion {
  /** `sq_` + 8 hex; the server keeps a client-made id. */
  id: string;
  type: ScreeningQuestionType;
  prompt: string;
  /** single_choice only, 2 to 10 entries. */
  options: string[] | null;
  /** "yes" | "no" for yes_no, an option for single_choice, else null. */
  preferred: string | null;
  /** Always true for an acknowledgment. */
  required: boolean;
}

/** One stored answer with the question as it was asked (write-once snapshot). */
export interface ScreeningAnswer {
  question_id: string;
  type: ScreeningQuestionType;
  prompt: string;
  options: string[] | null;
  preferred: string | null;
  /** null = skipped optional question; true = acknowledgment accepted. */
  answer: string | boolean | null;
  /** null when there is no preferred answer or the question was skipped. */
  match: boolean | null;
}

export type ScreeningFilter = "match" | "mismatch" | "unanswered";

export interface JobOut {
  id: string;
  slug: string;
  title: string;
  description_md: string;
  location: string;
  remote_policy: RemotePolicy;
  employment_type: EmploymentType;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  salary_period: SalaryPeriod;
  closes_at: string | null;
  /** Close the posting once the closes-on day is over. */
  auto_close?: boolean;
  department?: string;
  seniority?: Seniority | null;
  /** ISO 639-1 code of the posting ("en", "pl"). */
  language?: string | null;
  /** A teammate; never shown to candidates. */
  owner_user_id?: string | null;
  /** Team-only note; never shown to candidates. */
  internal_note?: string;
  tags: string[];
  status: JobStatus;
  quiz_config: QuizConfig;
  /** The team's own line for this job, 0-100 percent; null = none. Drawn as
   * a marker next to a quiz score and nothing else. */
  score_line?: number | null;
  screening_questions: ScreeningQuestion[];
  scorecard_template?: ScorecardCriterion[];
  published_at: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface JobInput {
  /** Omit on create to inherit the company default; a list replaces on update. */
  scorecard_template?: ScorecardCriterion[];
  title: string;
  description_md: string;
  location: string;
  remote_policy: RemotePolicy;
  employment_type: EmploymentType;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  salary_period: SalaryPeriod;
  closes_at: string | null;
  auto_close?: boolean;
  department?: string;
  seniority?: Seniority | null;
  language?: string | null;
  owner_user_id?: string | null;
  internal_note?: string;
  tags: string[];
  quiz_config: QuizConfig;
  /** null removes the line; left out leaves it as it is. */
  score_line?: number | null;
  screening_questions: ScreeningQuestion[];
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public detail: string,
    /** The response's raw `detail` when it was not a string (FastAPI's
     * validation list, the apply route's per-question errors). */
    public body?: unknown,
  ) {
    super(detail);
  }
}

/** Hard-load dedupe (board card "Admin: dedupe API calls on hard page loads"):
 * the admin shell and the cards it mounts each read the same session-scoped
 * GETs (auth/me, company, stats overview, providers, usage), so one hard load
 * fired them two or three times. These reads go through sharedGet, which hands
 * every caller the same in-flight or just-settled response for a few seconds.
 * A failure is never kept, and any write clears the memo so a save is never
 * followed by a stale read. Browser only: the module cache must not be shared
 * between users on the server. */
const SHARED_GET_TTL_MS = 5_000;

interface SharedEntry {
  promise: Promise<unknown>;
  /** null while the request is still in flight. */
  settledAt: number | null;
}

const sharedGets = new Map<string, SharedEntry>();

/** Drops every memoized read (writes call this; tests reset with it). */
export function clearSharedGets(): void {
  sharedGets.clear();
}

function sharedGet<T>(path: string): Promise<T> {
  if (typeof window === "undefined") return request<T>(path);
  const hit = sharedGets.get(path);
  if (
    hit &&
    (hit.settledAt === null || Date.now() - hit.settledAt < SHARED_GET_TTL_MS)
  ) {
    return hit.promise as Promise<T>;
  }
  const promise = request<T>(path);
  const entry: SharedEntry = { promise, settledAt: null };
  sharedGets.set(path, entry);
  promise.then(
    () => {
      entry.settledAt = Date.now();
    },
    () => {
      if (sharedGets.get(path) === entry) sharedGets.delete(path);
    },
  );
  return promise;
}

function isWrite(init?: RequestInit): boolean {
  const method = (init?.method ?? "GET").toUpperCase();
  return method !== "GET" && method !== "HEAD";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const write = isWrite(init);
  if (write) clearSharedGets();
  try {
    return await send<T>(path, init);
  } finally {
    // a read that started while this write was in flight may hold old data
    if (write) clearSharedGets();
  }
}

async function send<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(path, {
    credentials: "same-origin",
    // FormData bodies must set their own multipart boundary header
    headers:
      init?.body instanceof FormData
        ? undefined
        : { "Content-Type": "application/json" },
    ...init,
  });
  if (!resp.ok) {
    let detail = resp.statusText;
    let rawDetail: unknown;
    try {
      const body = (await resp.json()) as { detail?: unknown };
      rawDetail = body.detail;
      if (typeof body.detail === "string") {
        detail = body.detail;
      } else if (Array.isArray(body.detail)) {
        // FastAPI validation errors (422) arrive as a list - surface the
        // first message instead of the bare "Unprocessable Content"
        const first = body.detail[0] as { msg?: unknown } | undefined;
        if (typeof first?.msg === "string") detail = first.msg;
      } else if (
        typeof body.detail === "object" &&
        body.detail !== null &&
        typeof (body.detail as { message?: unknown }).message === "string"
      ) {
        // structured errors (the 402 plan limit) carry a readable message
        detail = (body.detail as { message: string }).message;
      }
    } catch {
      // non-JSON error body; keep statusText
    }
    // mid-session expiry anywhere in the admin app: back to login instead
    // of raw error strings sprinkled over whatever surface made the call
    if (
      resp.status === 401 &&
      typeof window !== "undefined" &&
      window.location.pathname.startsWith("/admin")
    ) {
      window.location.assign("/login");
    }
    throw new ApiError(resp.status, detail, rawDetail);
  }
  if (resp.status === 204) return undefined as T;
  return (await resp.json()) as T;
}

export interface DayWindow {
  start: string;
  end: string;
}

export type DayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export interface Availability {
  /** "" when the recruiter hasn't set one - falls back to the company/UTC default. */
  timezone: string;
  days: Partial<Record<DayKey, DayWindow>>;
  is_default: boolean;
  /** Default room or video link for this user's interviews; "" when none. */
  location: string;
}

export interface AvailabilityIn {
  timezone: string;
  days: Partial<Record<DayKey, DayWindow>>;
  location: string;
}

export const api = {
  register: (payload: {
    company_name: string;
    email: string;
    password: string;
    display_name?: string;
    altcha?: string | null;
  }) =>
    request<UserOut>("/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  login: (payload: { email: string; password: string }) =>
    request<UserOut>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  logout: () => request<void>("/api/v1/auth/logout", { method: "POST" }),
  /** Operator plane: leave a read-only impersonation, back to the operator's own account. */
  endImpersonation: () =>
    request<void>("/api/v1/ops/impersonation", { method: "DELETE" }),
  /** Login step two: the authenticator code or a recovery code. */
  mfaVerify: (payload: { mfa_token: string; code: string }) =>
    request<UserOut>("/api/v1/auth/mfa", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  mfa: {
    enrol: () =>
      request<{ secret: string; otpauth_uri: string }>(
        "/api/v1/auth/mfa/enrol",
        {
          method: "POST",
        },
      ),
    confirm: (code: string) =>
      request<{ recovery_codes: string[] }>("/api/v1/auth/mfa/confirm", {
        method: "POST",
        body: JSON.stringify({ code }),
      }),
    disable: (payload: { password?: string; code?: string }) =>
      request<void>("/api/v1/auth/mfa/disable", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  },
  signOutEverywhere: () =>
    request<void>("/api/v1/auth/sign-out-everywhere", { method: "POST" }),
  verifyEmail: (payload: { token: string }) =>
    request<UserOut>("/api/v1/auth/verify-email", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  resendVerification: (payload: { email: string }) =>
    request<void>("/api/v1/auth/resend-verification", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  forgotPassword: (payload: { email: string }) =>
    request<void>("/api/v1/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  resetPassword: (payload: { token: string; new_password: string }) =>
    request<UserOut>("/api/v1/auth/reset-password", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  me: () => sharedGet<UserOut>("/api/v1/auth/me"),
  providers: () => sharedGet<Providers>("/api/v1/auth/providers"),
  /** The user's company seats (feeds the company switcher). */
  companies: () => sharedGet<CompanySeat[]>("/api/v1/auth/companies"),
  /** Make another seat the active company; its role comes with it. */
  switchCompany: (companyId: string) =>
    request<UserOut>("/api/v1/auth/switch-company", {
      method: "POST",
      body: JSON.stringify({ company_id: companyId }),
    }),
  /** Give up your own seat in a company; the user comes back with the
   * active company and role after leaving (another seat when it was this). */
  leaveCompany: (companyId: string) =>
    request<UserOut>(
      `/api/v1/auth/companies/${encodeURIComponent(companyId)}`,
      {
        method: "DELETE",
      },
    ),
  /** Forget the linked Google or SSO identity; 409 while it is the only
   * way to sign in. Returns the updated user. */
  unlinkSignInMethod: (method: SignInMethod) =>
    request<UserOut>(`/api/v1/auth/sign-in-methods/${method}`, {
      method: "DELETE",
    }),
  availability: {
    get: () => request<Availability>("/api/v1/users/me/availability"),
    set: (payload: AvailabilityIn) =>
      request<Availability>("/api/v1/users/me/availability", {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
  },
  // the signed Google account token rides an httponly cookie, not the body
  googleSignup: (payload: { company_name: string }) =>
    request<UserOut>("/api/v1/auth/google/signup", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  googleSignupPending: () =>
    request<{ email: string }>("/api/v1/auth/google/signup/pending"),
  updateProfile: (displayName: string | null) =>
    request<UserOut>("/api/v1/users/me", {
      method: "PATCH",
      body: JSON.stringify({ display_name: displayName }),
    }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<void>("/api/v1/auth/change-password", {
      method: "POST",
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
      }),
    }),

  jobs: {
    list: () => request<JobOut[]>("/api/v1/jobs"),
    get: (id: string) => request<JobOut>(`/api/v1/jobs/${id}`),
    create: (payload: JobInput) =>
      request<JobOut>("/api/v1/jobs", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    update: (id: string, payload: Partial<JobInput>) =>
      request<JobOut>(`/api/v1/jobs/${id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    publish: (id: string) =>
      request<JobOut>(`/api/v1/jobs/${id}/publish`, { method: "POST" }),
    close: (id: string) =>
      request<JobOut>(`/api/v1/jobs/${id}/close`, { method: "POST" }),
    /** A draft copy: posting, quiz, screening and scorecard; no closes-on date. */
    duplicate: (id: string) =>
      request<JobOut>(`/api/v1/jobs/${id}/duplicate`, { method: "POST" }),
    delete: (id: string) =>
      request<void>(`/api/v1/jobs/${id}`, { method: "DELETE" }),
    quizPreview: (id: string) =>
      request<QuizPreview>(`/api/v1/jobs/${id}/quiz-preview`),
    stats: (id: string) => request<JobStats>(`/api/v1/jobs/${id}/stats`),
    /** 7-day signed link that renders the job as candidates will see it,
     * published or not; shareable with someone who has no login */
    previewLink: (id: string) =>
      request<PreviewLink>(`/api/v1/jobs/${id}/preview-link`, {
        method: "POST",
      }),
    /** CSV import: rows mapped in the browser; `dry_run` is the preview
     * (counts only, nothing written or mailed) */
    importCandidates: (id: string, body: CandidateImportIn) =>
      request<CandidateImportOut>(`/api/v1/jobs/${id}/import`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
  },
};

export interface QuizPreviewQuestion {
  id: string;
  source: "seed" | "company";
  tags: string[];
  difficulty: Difficulty;
  prompt_md: string;
  options: Record<string, string>;
  correct_key: string;
  excluded: boolean;
  blocked: boolean;
}

export interface QuizPreview {
  enabled: boolean;
  tags: string[];
  question_count: number;
  time_limit_seconds: number | null;
  difficulties: Difficulty[];
  pool: QuizPreviewQuestion[];
  eligible_count: number;
  eligible_by_tag: Record<string, number>;
  sample_question_ids: string[];
}

export interface CvUploadTicket {
  upload_url: string;
  /** Presigned POST policy fields; sent before the file as multipart/form-data. */
  upload_fields: Record<string, string>;
  object_key: string;
  content_type: string;
  max_size_mb: number;
}

export interface ApplicationPayload {
  name: string;
  email: string;
  message: string | null;
  github: string | null;
  linkedin: string | null;
  portfolio: string | null;
  /** both omitted on a demo instance, which attaches its sample CV instead */
  cv_object_key?: string;
  cv_filename?: string;
  /** solved proof-of-work payload; only when the instance renders the widget */
  altcha?: string | null;
  /** where the candidate came from (lib/source.ts grammar); null when unknown */
  source?: string | null;
  /** Answers to the job's screening questions; null = skipped optional. */
  screening_answers?: {
    question_id: string;
    answer: string | boolean | null;
  }[];
}

export const publicApply = {
  uploadTicket: (basePath: string) =>
    request<CvUploadTicket>(`${basePath}/apply/upload-url`, { method: "POST" }),
  submit: (basePath: string, payload: ApplicationPayload) =>
    request<{
      status: string;
      quiz_token: string | null;
      status_token: string | null;
      /** Assessment length for the success panel; absent without a quiz. */
      question_count?: number | null;
      seconds_per_question?: number | null;
      /** The day the status page promises a decision by ("2026-12-20"). */
      decision_expected_by?: string | null;
    }>(`${basePath}/apply`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  /** POST the CV to the presigned URL as multipart/form-data (policy fields
   * first, file last; the signed policy caps the size). Uses XHR so callers
   * can observe upload progress (screen 03's mono % + progress bar); fetch
   * has no upload events. */
  uploadCv: (
    ticket: CvUploadTicket,
    file: File,
    onProgress?: (fraction: number) => void,
  ): Promise<void> =>
    new Promise((resolve, reject) => {
      const form = new FormData();
      for (const [name, value] of Object.entries(ticket.upload_fields)) {
        form.append(name, value);
      }
      form.append("file", file, file.name);
      const xhr = new XMLHttpRequest();
      xhr.open("POST", ticket.upload_url);
      if (onProgress) {
        xhr.upload.addEventListener("progress", (event) => {
          if (event.lengthComputable && event.total > 0) {
            onProgress(event.loaded / event.total);
          }
        });
      }
      xhr.addEventListener("load", () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else if (
          xhr.status === 400 &&
          /EntityTooLarge/.test(xhr.responseText)
        ) {
          // the bucket enforced the policy cap (client pre-check was bypassed)
          reject(
            new ApiError(
              413,
              `Your CV exceeds the ${ticket.max_size_mb} MB limit.`,
            ),
          );
        } else
          reject(
            new ApiError(xhr.status, "CV upload failed - please try again"),
          );
      });
      xhr.addEventListener("error", () =>
        reject(new ApiError(0, "CV upload failed - please try again")),
      );
      xhr.send(form);
    }),
};

export interface JobsFeedItem {
  title: string;
  slug: string;
  location: string;
  remote_policy: RemotePolicy;
  employment_type: EmploymentType;
  department?: string;
  seniority?: Seniority | null;
  language?: string | null;
  tags: string[];
  apply_url: string;
  posted_at: string | null;
}

export interface JobsFeed {
  company: string;
  brand_primary: string | null;
  jobs: JobsFeedItem[];
}

/** Public jobs feed (screen 25): CORS-open JSON for third-party sites. */
export const publicJobsFeed = (slug: string) =>
  request<JobsFeed>(`/api/v1/public/companies/${slug}/jobs-feed`);

export type ApplicationStage =
  | "new"
  | "screening"
  | "interview"
  | "offer"
  | "hired"
  | "rejected"
  | "withdrawn"; // candidate-initiated via the status page; recruiters never set it

export interface CandidateOut {
  id: string;
  name: string;
  email: string;
  links: Record<string, string>;
}

export interface IntegrityFlag {
  code: string;
  summary: string;
  detail: string;
  question_ids: string[];
}

export interface QuizIntegrity {
  blur_count?: number;
  blur_total_ms?: number;
  paste_count?: number;
  resize_count?: number;
  avg_answer_ms?: number;
  flags?: IntegrityFlag[];
  /** Set on a RE-ISSUED attempt: where it came from and why (D6). */
  reissue?: {
    from_attempt_id: string;
    reason: "expired" | "integrity" | "accommodation";
    mode: "auto" | "manual";
    by_user_id: string | null;
    at: string;
  };
  /** Extra-time accommodation a recruiter granted (1.5 or 2); carried over on re-issue. */
  accommodation?: {
    time_multiplier: number;
    by_user_id: string | null;
    at: string;
  };
  /** Human review of the flags ("Mark reviewed - no concern"), with the
   * reviewer's optional one-line note. */
  review?: { decision: string; by_user_id: string; at: string; note?: string };
  /** Candidate asked for a new link from the expired screen (27c). */
  reissue_requested?: { at: string; count: number };
  /** Candidate asked for extra time from the quiz intro; no reason is stored. */
  extra_time_requested?: { at: string; count: number };
}

export interface QuizResult {
  status: "pending" | "in_progress" | "completed" | "expired" | "invalidated";
  score: number | null;
  per_tag_scores: Record<string, { correct: number; total: number }>;
  completed_at: string | null;
  question_ids: string[];
  /** Frozen extra-time multiplier for this attempt: 1 (none), 1.5 or 2. */
  time_multiplier: number;
  integrity: QuizIntegrity;
}

/** ClamAV verdict on a CV (migration 0055, services.cv_scan). Only
 * "infected" blocks the download; "pending" and "error" stay downloadable so
 * a scanner that is down or still loading signatures never locks CVs away. */
export type CvScanStatus = "pending" | "clean" | "infected" | "error";

export interface ApplicationOut {
  id: string;
  job_id: string;
  candidate: CandidateOut;
  /** null for an application created without a CV (CSV import, screen link, connectors) */
  cv_filename: string | null;
  cv_size: number | null;
  /** null = never scanned (no scanner configured, or no CV) */
  cv_scan_status?: CvScanStatus | null;
  /** The ClamAV signature name when infected, e.g. "Eicar-Test-Signature". */
  cv_scan_signature?: string | null;
  message: string | null;
  stage: ApplicationStage;
  source: string | null;
  quiz_attempt: QuizResult | null;
  created_at: string;
  /** When the row entered its current stage (sort "Longest in stage"). */
  stage_changed_at: string;
  /** Internal rejection reason and note (card "Candidate emails", PR 2):
   * set while the row is rejected or withdrawn, never shown to candidates. */
  rejection_reason: RejectionReason | null;
  rejection_note: string | null;
  /** Screening answer snapshots with preferred + match: recruiter-facing only. */
  screening_answers: ScreeningAnswer[];
  /** The team's own decision date (YYYY-MM-DD); null = the Hiring settings window. */
  decision_expected_on?: string | null;
}

/** The optional internal reason sent with a rejection; a key left
 * undefined is not sent at all. */
export interface RejectionFields {
  rejectionReason?: RejectionReason | null;
  rejectionNote?: string | null;
}

/** What a stage move may carry besides the stage: the internal rejection
 * fields and the email template for the mail it sends (card "Candidate
 * emails", PR 3): a template id, "builtin" for the Ganek default, null
 * for the kind's default. Undefined keys are not sent at all. */
export interface StageFields extends RejectionFields {
  templateId?: string | null;
  /** One-off edit of this send (PR 4): literal text, both or neither,
   * never saved to the template. Single moves only; bulk ignores them. */
  subject?: string;
  body?: string;
  /** Delayed rejection mail: an ISO instant with offset; null or undefined
   * means send now and the key is not sent. */
  sendAfter?: string | null;
}

function rejectionBody(fields: StageFields): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (fields.rejectionReason !== undefined)
    body.rejection_reason = fields.rejectionReason;
  if (fields.rejectionNote !== undefined)
    body.rejection_note = fields.rejectionNote;
  if (fields.templateId !== undefined) body.template_id = fields.templateId;
  if (fields.subject !== undefined) body.subject = fields.subject;
  if (fields.body !== undefined) body.body = fields.body;
  if (fields.sendAfter != null) body.send_after = fields.sendAfter;
  return body;
}

/** One row of the applicant timeline (card "Candidate timeline"): an
 * activity type or applied / quiz.invited / quiz.started / quiz.completed /
 * quiz.expired / email, with the facts the copy needs in `payload`. */
export interface TimelineEvent {
  id: string;
  kind: string;
  at: string;
  actor_label: string | null;
  actor_email: string | null;
  payload: Record<string, unknown>;
}

/** One read of a candidate (read-access audit trail), newest first. */
export interface AccessEntry {
  id: string;
  action: "view" | "cv_download" | "quiz_answers" | "dsar_export" | string;
  actor_email: string | null;
  actor_label: string | null;
  api_key_name: string | null;
  created_at: string;
}

/** Company-wide access log row: the entry plus who the candidate was. */
export interface AccessLogRow extends AccessEntry {
  application_id: string;
  candidate_name: string;
  job_title: string;
}

export interface AccessLogFilters {
  actor_user_id?: string;
  api_key_id?: string;
  application_id?: string;
  action?: string;
  /** Name or email fragment, case-insensitive. */
  candidate?: string;
  /** YYYY-MM-DD, whole UTC days, both ends inclusive. */
  date_from?: string;
  date_to?: string;
}

export const accessLogApi = {
  /** Admins only (403 for members); newest first. */
  list: (
    params: AccessLogFilters & { limit?: number; offset?: number } = {},
  ) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") query.set(key, String(value));
    }
    const suffix = query.toString();
    return request<{ items: AccessLogRow[]; total: number }>(
      `/api/v1/access-log${suffix ? `?${suffix}` : ""}`,
    );
  },
  exportUrl: (filters: AccessLogFilters = {}) => {
    const params = new URLSearchParams({ format: "csv" });
    for (const [key, value] of Object.entries(filters)) {
      if (value) params.set(key, value);
    }
    return `/api/v1/access-log/export?${params.toString()}`;
  },
};

export interface ApplicationPage {
  items: ApplicationOut[];
  total: number;
  /** The whole set the other filters match - the stage filter never narrows these. */
  stage_counts: Partial<Record<ApplicationStage, number>>;
  /** Source facet for the filter control: company-wide, NULL folded into "direct". */
  sources: string[];
}

export type ApplicationSortKey =
  | "applied_desc"
  | "applied_asc"
  | "score_desc"
  | "score_asc"
  | "name_asc"
  | "stage_age_desc"
  | "stage_age_asc";

/** Latest-attempt state; "expired" also covers a pending link past its expiry. */
export type ApplicationQuizState =
  "none" | "pending" | "in_progress" | "completed" | "expired";

/** Filters the applicants list and its export share (one query grammar on
 * both routes, so the file is always the rows on screen). */
export interface ApplicationFilters {
  job_id?: string;
  stage?: ApplicationStage;
  /** Candidate name or email, substring, case-insensitive. */
  q?: string;
  /** Percent of the latest attempt, 0..100. */
  score_min?: number;
  quiz?: ApplicationQuizState;
  /** "direct" also matches applications without a recorded source. */
  source?: string;
  flagged?: boolean;
  /** Applied within the last N days, 1..365. */
  since_days?: number;
  screening?: ScreeningFilter;
  /** Live applications waiting on the team or on the candidate. */
  waiting?: "team" | "candidate";
  sort?: ApplicationSortKey;
  /** Export only: a selection (the bulk bar), at most 100. */
  ids?: string[];
}

function applicationParams(
  filters: ApplicationFilters | undefined,
): URLSearchParams {
  const params = new URLSearchParams();
  if (!filters) return params;
  if (filters.job_id) params.set("job_id", filters.job_id);
  if (filters.stage) params.set("stage", filters.stage);
  if (filters.q) params.set("q", filters.q);
  if (filters.score_min !== undefined)
    params.set("score_min", String(filters.score_min));
  if (filters.quiz) params.set("quiz", filters.quiz);
  if (filters.source) params.set("source", filters.source);
  if (filters.flagged !== undefined)
    params.set("flagged", String(filters.flagged));
  if (filters.since_days !== undefined)
    params.set("since_days", String(filters.since_days));
  if (filters.screening) params.set("screening", filters.screening);
  if (filters.waiting) params.set("waiting", filters.waiting);
  if (filters.sort) params.set("sort", filters.sort);
  if (filters.ids && filters.ids.length > 0)
    params.set("ids", filters.ids.join(","));
  return params;
}

/** The stage mails a recruiter sends from the stage dialog. */
export type EmailKind =
  "quiz_invite" | "quiz_reminder" | "stage_advance" | "rejection";
/** Every kind a workspace can template in Settings > Emails: the stage
 * mails plus the application confirmation (sent on apply, never from the
 * stage dialog). */
export type TemplateKind = EmailKind | "application_received";
/** A preview can also be a one-off message (PR 4). */
export type PreviewKind = TemplateKind | "message";

export interface EmailPreview {
  kind: PreviewKind;
  subject: string;
  text: string;
  html: string;
  /** The template part alone, before the fixed action block: what "Edit
   * this email" prefills. */
  body: string;
}

/** The settings editor's sample preview: also what every placeholder of
 * the kind turned into, so the chip examples match the preview. */
export interface EmailTemplatePreview extends EmailPreview {
  sample: Record<string, string>;
}

/** One outbox row as the cancel endpoint answers it. */
export interface EmailDelivery {
  id: string;
  kind: string;
  status: string;
  attempts: number;
  last_error: string | null;
  created_at: string;
  sent_at: string | null;
  send_after: string | null;
  cancelled_at: string | null;
  subject: string | null;
  text: string | null;
}

export interface MessageInput {
  subject: string;
  body: string;
}

export const applications = {
  /** GET /applications/export as a plain download URL (card D9): a link
   * with the session cookie is enough, so no fetch and no blob juggling. */
  exportUrl: (format: "csv" | "json", filters?: ApplicationFilters) => {
    const params = new URLSearchParams({ format });
    for (const [key, value] of applicationParams(filters))
      params.set(key, value);
    return `/api/v1/applications/export?${params.toString()}`;
  },
  list: (
    filters?: ApplicationFilters & { limit?: number; offset?: number },
  ) => {
    const params = applicationParams(filters);
    if (filters?.limit !== undefined)
      params.set("limit", String(filters.limit));
    if (filters?.offset !== undefined)
      params.set("offset", String(filters.offset));
    const qs = params.toString();
    return request<ApplicationPage>(
      `/api/v1/applications${qs ? `?${qs}` : ""}`,
    );
  },
  setStage: (
    id: string,
    stage: ApplicationStage,
    notifyCandidate = false,
    fields: StageFields = {},
  ) =>
    request<ApplicationOut>(`/api/v1/applications/${id}/stage`, {
      method: "PATCH",
      body: JSON.stringify({
        stage,
        notify_candidate: notifyCandidate,
        ...rejectionBody(fields),
      }),
    }),
  /** The stage mail rendered for this candidate, exactly what the sender
   * delivers (card "Candidate emails"); nothing is queued. */
  emailPreview: (id: string, kind: EmailKind, templateId?: string) =>
    request<EmailPreview>(
      `/api/v1/applications/${id}/email-preview?kind=${kind}` +
        (templateId ? `&template_id=${encodeURIComponent(templateId)}` : ""),
    ),
  /** A one-off message to the candidate (PR 4); replies go to the sender.
   * `queued` is false on a demo instance, where nothing is mailed. */
  sendMessage: (id: string, payload: MessageInput) =>
    request<{ queued: boolean }>(`/api/v1/applications/${id}/message`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  /** The one-off message as the candidate would receive it; nothing is queued. */
  messagePreview: (id: string, payload: MessageInput) =>
    request<EmailPreview>(`/api/v1/applications/${id}/message/preview`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  cvUrl: (id: string) =>
    request<{ download_url: string }>(`/api/v1/applications/${id}/cv-url`),
  /** Manual assessment reminder (17b): the template picked in the email
   * dialog and an optional one-off edit; no fields sends the default. */
  remind: (
    id: string,
    fields: Pick<StageFields, "templateId" | "subject" | "body"> = {},
  ) =>
    request<{ sent: boolean }>(`/api/v1/applications/${id}/remind`, {
      method: "POST",
      body: JSON.stringify(rejectionBody(fields)),
    }),
  quizAnswers: (id: string) =>
    request<QuizAnswerReview[]>(`/api/v1/applications/${id}/quiz-answers`),
  /** What happened to this application, newest first (card "Candidate timeline"). */
  timeline: (id: string) =>
    request<TimelineEvent[]>(`/api/v1/applications/${id}/timeline`),
  /** The delivery trail: every mail queued for this application, newest first. */
  emails: (id: string) =>
    request<EmailDelivery[]>(`/api/v1/applications/${id}/emails`),
  /** Cancels a rejection mail still waiting for its send time (409 once sent). */
  cancelEmail: (id: string, emailId: string) =>
    request<EmailDelivery>(
      `/api/v1/applications/${id}/emails/${emailId}/cancel`,
      {
        method: "POST",
      },
    ),
  /** Who looked at this candidate; admins only (403 for members). */
  accessLog: (id: string) =>
    request<AccessEntry[]>(`/api/v1/applications/${id}/access-log`),
  get: (id: string) => request<ApplicationOut>(`/api/v1/applications/${id}`),
  reissueQuiz: (id: string) =>
    request<QuizResult>(`/api/v1/applications/${id}/quiz/reissue`, {
      method: "POST",
    }),
  /** Extra-time accommodation: 1 removes it, 1.5 and 2 grant it. A pending
   * attempt keeps its link; anything started is re-issued with the multiplier. */
  grantExtraTime: (id: string, timeMultiplier: number) =>
    request<QuizResult>(`/api/v1/applications/${id}/quiz/extra-time`, {
      method: "POST",
      body: JSON.stringify({ time_multiplier: timeMultiplier }),
    }),
  /** "Mark reviewed - no concern": only for an attempt with flags (409 otherwise). */
  dismissFlags: (id: string, note?: string) =>
    request<QuizResult>(`/api/v1/applications/${id}/quiz/dismiss-flags`, {
      method: "POST",
      body: JSON.stringify({ note: note || null }),
    }),
  /** "Reopen review": the flags need a human again. */
  reopenReview: (id: string) =>
    request<QuizResult>(`/api/v1/applications/${id}/quiz/reopen-review`, {
      method: "POST",
    }),
  bulkReject: (
    applicationIds: string[],
    notifyCandidates: boolean,
    fields: StageFields = {},
  ) =>
    request<{ rejected: number; skipped: number }>(
      "/api/v1/applications/bulk-reject",
      {
        method: "POST",
        body: JSON.stringify({
          application_ids: applicationIds,
          notify_candidates: notifyCandidates,
          ...rejectionBody(fields),
        }),
      },
    ),
  /** Bulk bar "Move to": rows already there, withdrawn, foreign or unknown
   * are skipped and counted; each moved row gets its own activity entry. */
  bulkStage: (
    applicationIds: string[],
    stage: ApplicationStage,
    notifyCandidates: boolean,
    fields: StageFields = {},
  ) =>
    request<{ updated: number; skipped: number }>(
      "/api/v1/applications/bulk-stage",
      {
        method: "POST",
        body: JSON.stringify({
          application_ids: applicationIds,
          stage,
          notify_candidates: notifyCandidates,
          ...rejectionBody(fields),
        }),
      },
    ),
  /** Art. 17: erases the whole candidate (every application), admin-only. */
  eraseCandidate: (id: string) =>
    request<{ applications: number; google_event_failures: number }>(
      `/api/v1/applications/${id}/erase-candidate`,
      { method: "POST" },
    ),
  /** Art. 15/20: candidate-destined JSON bundle, admin-only. */
  dsarExport: (id: string) =>
    request<Record<string, unknown>>(`/api/v1/applications/${id}/dsar-export`),
  /** The decision date the candidate's status page shows; null = the settings window. */
  setDecisionDate: (id: string, date: string | null) =>
    request<ApplicationOut>(`/api/v1/applications/${id}/decision-date`, {
      method: "PUT",
      body: JSON.stringify({ decision_expected_on: date }),
    }),
  /** Art. 16: rectify the delivery address for every candidate link. */
  updateCandidateEmail: (id: string, email: string) =>
    request<ApplicationOut>(`/api/v1/applications/${id}/candidate-email`, {
      method: "PATCH",
      body: JSON.stringify({ email }),
    }),
};

export interface Note {
  id: string;
  body: string;
  /** null once the author's account is gone (e.g. removed teammate). */
  author_email: string | null;
  created_at: string;
}

/** A scorecard criterion; new ones are sent with id "" and the server assigns
 * one. Saved ids must round-trip unchanged (submitted snapshots match on them). */
export interface ScorecardCriterion {
  id: string;
  label: string;
  hint: string;
}
export type Recommendation = "strong_no" | "no" | "yes" | "strong_yes";
export type ScorecardState = "open" | "submitted" | "dismissed" | "declined";

export interface Scorecard {
  id: string;
  application_id: string;
  reviewer_user_id: string | null;
  reviewer_label: string;
  requested_by_label: string | null;
  interview_id: string | null;
  requested_at: string;
  due_from: string;
  submitted_at: string | null;
  dismissed_at: string | null;
  declined_at: string | null;
  state: ScorecardState;
  waiting_days: number;
  criteria: ScorecardCriterion[];
  ratings: Record<string, number>;
  recommendation: Recommendation | null;
  comment: string | null;
  edited: boolean;
  can_edit: boolean;
}

export interface MyScorecard {
  id: string;
  application_id: string;
  candidate_name: string;
  job_title: string;
  requested_by_label: string | null;
  requested_at: string;
  due_from: string;
  waiting_days: number;
  state: ScorecardState;
  submitted_at: string | null;
  href: string;
}

export const RECOMMENDATION_LABELS: Record<Recommendation, string> = {
  strong_no: "Strong no",
  no: "No",
  yes: "Yes",
  strong_yes: "Strong yes",
};

/** "Waiting on Jane Doe for 4 days" / "for 1 day" / ", requested today". */
export function waitingCopy(
  label: string,
  days: number,
  dueFrom?: string,
): string {
  if (dueFrom && new Date(dueFrom).getTime() > Date.now()) {
    return `Waiting on ${label} after the interview`;
  }
  if (days <= 0) return `Waiting on ${label}, requested today`;
  return `Waiting on ${label} for ${days} ${days === 1 ? "day" : "days"}`;
}

/** What a reviewer may read about a candidate (GET /review/*, spec 4.5).
 * Mirrors backend/app/schemas/review.py: no email, notes, correct key or
 * integrity telemetry exists on this surface. */
export type ReviewQuizOutcome =
  "correct" | "wrong" | "timed_out" | "unanswered";

export interface ReviewQuizSummary {
  /** 0-1 fraction */
  score: number | null;
  correct: number;
  total: number;
  timed_out: number;
  /** tag = the question's topic (first tag), difficulty 1-5; never the
   * options or the correct key */
  questions: {
    prompt: string;
    tag: string | null;
    difficulty: number;
    outcome: ReviewQuizOutcome;
  }[];
}

export interface ReviewInterview {
  scheduled_start: string | null;
  duration_minutes: number;
  location: string | null;
  timezone: string;
}

export interface ReviewApplicationListItem {
  application_id: string;
  candidate_name: string;
  job_title: string;
  stage_label: string;
  scorecard_state: ScorecardState | null;
  scorecard_due_from: string | null;
  scorecard_submitted_at: string | null;
  /** who asked, as a display label */
  scorecard_requested_by: string | null;
  scorecard_reminded_at: string | null;
  interview_start: string | null;
}

export interface ReviewApplicationOut {
  application_id: string;
  candidate_name: string;
  job_title: string;
  /** the public job page while the job is published, else null */
  job_url: string | null;
  stage_label: string;
  /** the link itself is minted on click by review.cv, never at page load */
  has_cv: boolean;
  screening_answers: { prompt: string; answer: string | boolean | null }[];
  /** null until the attempt completed */
  quiz: ReviewQuizSummary | null;
  interview: ReviewInterview | null;
  mine: Scorecard | null;
  /** who asked for the caller's own scorecard, as a display label */
  scorecard_requested_by: string | null;
  scorecard_reminded_at: string | null;
  others: Scorecard[];
  hidden_until_submitted: boolean;
}

export const review = {
  list: () =>
    request<ReviewApplicationListItem[]>("/api/v1/review/applications"),
  get: (applicationId: string) =>
    request<ReviewApplicationOut>(
      `/api/v1/review/applications/${applicationId}`,
    ),
  /** A fresh presigned CV link; each call is one CV_DOWNLOAD in the access log. */
  cv: (applicationId: string) =>
    request<{ download_url: string }>(
      `/api/v1/review/applications/${applicationId}/cv`,
    ),
};

export const scorecards = {
  mine: (state: "open" | "all" = "open") =>
    request<MyScorecard[]>(`/api/v1/scorecards/mine?state=${state}`),
  list: (applicationId: string) =>
    request<Scorecard[]>(`/api/v1/scorecards/applications/${applicationId}`),
  requestFrom: (applicationId: string, reviewerUserId: string) =>
    request<Scorecard>(`/api/v1/scorecards/applications/${applicationId}`, {
      method: "POST",
      body: JSON.stringify({ reviewer_user_id: reviewerUserId }),
    }),
  dismiss: (scorecardId: string) =>
    request<void>(`/api/v1/scorecards/${scorecardId}/dismiss`, {
      method: "POST",
    }),
  submit: (
    applicationId: string,
    body: {
      ratings: Record<string, number>;
      recommendation: Recommendation;
      comment: string | null;
    },
  ) =>
    request<Scorecard>(
      `/api/v1/scorecards/applications/${applicationId}/mine`,
      {
        method: "PUT",
        body: JSON.stringify(body),
      },
    ),
  decline: (applicationId: string) =>
    request<void>(
      `/api/v1/scorecards/applications/${applicationId}/mine/decline`,
      {
        method: "POST",
      },
    ),
};

export const notes = {
  list: (applicationId: string) =>
    request<Note[]>(`/api/v1/applications/${applicationId}/notes`),
  add: (applicationId: string, body: string) =>
    request<Note>(`/api/v1/applications/${applicationId}/notes`, {
      method: "POST",
      body: JSON.stringify({ body }),
    }),
  remove: (applicationId: string, noteId: string) =>
    request<void>(`/api/v1/applications/${applicationId}/notes/${noteId}`, {
      method: "DELETE",
    }),
};

export interface ReviewIntegrityEvent {
  type: string;
  duration_ms: number | null;
}

export interface QuizAnswerReview {
  question_id: string;
  prompt_md: string;
  options: Record<string, string>;
  correct_key: string;
  explanation_md: string;
  tags: string[];
  answer_key: string | null;
  is_correct: boolean;
  response_ms: number | null;
  /** Seconds this candidate had for the question, extra time included. */
  time_limit_seconds: number;
  integrity_events: ReviewIntegrityEvent[];
}

export interface QuizOption {
  key: string;
  text_md: string;
}

export interface QuizQuestion {
  id: string;
  prompt_md: string;
  options: QuizOption[];
  time_limit_seconds: number;
  deadline_at: string;
  // server clock when this payload was built; the client measures its skew
  // against it so the ring never shows time the server has already spent
  server_now: string;
  index: number;
  total: number;
}

export interface QuizState {
  status: "pending" | "in_progress" | "completed" | "expired";
  answered: number;
  timed_out: number;
  total: number;
  candidate_name: string;
  company_name: string;
  job_title: string;
  brand_primary: string | null;
  /** The branding page's logo: the header shows it instead of the letter chip. */
  logo_url?: string | null;
  /** The branding page's corner radius (brandStyle radius scale). */
  brand_radius?: "sharp" | "default" | "round" | null;
  seconds_per_question: number | null;
  expires_at: string;
  practice_available: boolean;
  status_token: string;
  privacy_url: string;
  /** The intro's "Need more time?" link: unstarted and no extra time granted yet. */
  can_request_extra_time?: boolean;
  /** The candidate already asked the team for extra time. */
  extra_time_requested?: boolean;
  /** YYYY-MM-DD the candidate hears back by (status page date); null once closed. */
  decision_expected_by?: string | null;
}

export interface PracticeQuestion {
  id: string;
  prompt_md: string;
  options: QuizOption[];
  time_limit_seconds: number;
}

export interface QuizNext {
  done: boolean;
  question: QuizQuestion | null;
}

export interface StatusQuiz {
  status: "pending" | "in_progress" | "completed" | "expired";
  answered: number;
  timed_out: number;
  total: number;
  completed_at: string | null;
  /** The candidate's own assessment link while it can be taken (open
   * application, not completed, not expired). */
  url?: string | null;
  /** An expired link that is still the latest attempt: its page asks for a
   * new link. */
  reissue_url?: string | null;
}

export interface ApplicationStatus {
  company_name: string;
  brand_primary: string | null;
  /** The branding page's logo: the header shows it instead of the letter tile. */
  logo_url?: string | null;
  /** The branding page's corner radius (brandStyle radius scale). */
  brand_radius?: "sharp" | "default" | "round" | null;
  job_title: string;
  candidate_name: string;
  cv_filename: string | null;
  /** The virus scanner flagged the CV and the application is open: the page
   * asks for a new file (the signature itself is for the team only). */
  cv_reupload_requested?: boolean;
  applied_at: string;
  stage: string;
  quiz: StatusQuiz | null;
  /** A day (YYYY-MM-DD): the team's date, else applied + the decision window. */
  decision_expected_by: string;
  /** That day passed without a decision: say the team is running late. */
  decision_overdue?: boolean;
  /** Effective retention window (server-resolved default) for the honest copy. */
  retention_months: number;
  /** Absolute link to the company's privacy notice. */
  privacy_url: string;
  /** The company's careers page: the header name links back to it. */
  careers_url: string;
  /** The company's privacy contact when set: questions go there, else a
   * reply to any of its emails. */
  contact_email?: string | null;
  /** Non-cancelled interview rounds, oldest first. */
  interviews?: StatusInterview[];
}

export interface StatusInterview {
  round_number: number;
  status: "pending" | "booked";
  /** Booked and its end has passed. */
  completed: boolean;
  title: string;
  scheduled_start: string | null;
  duration_minutes: number;
  /** The booking page (pick a time or reschedule) while the round is not
   * over and the application is open. */
  url?: string | null;
  /** Where to meet (a room or a video-call link); booked rounds only. */
  location?: string | null;
  /** The booked round as a calendar file, same lifetime as url. */
  calendar_url?: string | null;
}

export interface InterviewPublic {
  company_name: string;
  brand_primary: string | null;
  logo_url: string | null;
  /** The branding page's corner radius (brandStyle radius scale). */
  brand_radius?: "sharp" | "default" | "round" | null;
  job_title: string;
  candidate_first_name: string;
  title: string;
  description: string;
  duration_minutes: number;
  timezone: string;
  status: "pending" | "booked" | "cancelled";
  interviewer_display: string;
  available_slots: string[];
  scheduled_start: string | null;
  /** Room or video link; "" when the interviewer set none. */
  location: string;
  /** Booked and its end has passed: the page shows the past state only. */
  completed: boolean;
  /** Booked, started and not yet over: "Happening now", join link only. */
  started?: boolean;
  /** Set when completed or cancelled: the candidate's status page token. */
  status_token: string | null;
  /** Set only when cancelled: who cancelled it. */
  cancelled_by?: "candidate" | "team" | null;
  /** The company's candidate privacy notice, for the footer line. */
  privacy_url?: string;
}

export const publicInterviews = {
  get: (token: string) =>
    request<InterviewPublic>(`/api/v1/public/interviews/${token}`),
  /** `timezone`: the browser's IANA zone and `hour12` its hour cycle, so the
   * candidate's mails read in their own zone and clock. */
  book: (token: string, start: string, timezone?: string, hour12?: boolean) =>
    request<InterviewPublic>(`/api/v1/public/interviews/${token}/book`, {
      method: "POST",
      body: JSON.stringify({ start, timezone, hour12 }),
    }),
  reschedule: (
    token: string,
    start: string,
    timezone?: string,
    hour12?: boolean,
  ) =>
    request<InterviewPublic>(`/api/v1/public/interviews/${token}/reschedule`, {
      method: "POST",
      body: JSON.stringify({ start, timezone, hour12 }),
    }),
  cancel: (token: string) =>
    request<InterviewPublic>(`/api/v1/public/interviews/${token}/cancel`, {
      method: "POST",
    }),
};

export interface InterviewAdmin {
  id: string;
  /** 1-based interview round within the application. */
  round_number: number;
  status: "pending" | "booked" | "cancelled";
  /** Booked and its end has passed: the next round may be requested. */
  completed: boolean;
  interviewer_user_id: string;
  interviewer_email: string;
  title: string;
  description: string;
  duration_minutes: number;
  timezone: string;
  scheduled_start: string | null;
  location: string;
  created_at: string;
}

export interface SlotPreview {
  schedule_summary: string;
  open_slot_count: number;
  /** The interviewer's default location, prefilled into the dialog. */
  default_location: string;
}

export const interviews = {
  preview: (
    applicationId: string,
    body: {
      interviewer_user_id: string;
      duration_minutes: number;
      timezone: string;
    },
  ) =>
    request<SlotPreview>(
      `/api/v1/applications/${applicationId}/interview/slot-preview`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
  create: (
    applicationId: string,
    body: {
      interviewer_user_id: string;
      duration_minutes: number;
      timezone: string;
      description: string;
      location: string;
    },
  ) =>
    request<InterviewAdmin>(`/api/v1/applications/${applicationId}/interview`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  /** The active round's interview; null once it is over or cancelled. */
  get: (applicationId: string) =>
    request<InterviewAdmin | null>(
      `/api/v1/applications/${applicationId}/interview`,
    ),
  /** Every round, cancelled requests included, oldest round first. */
  list: (applicationId: string) =>
    request<InterviewAdmin[]>(
      `/api/v1/applications/${applicationId}/interviews`,
    ),
  cancel: (applicationId: string) =>
    request<InterviewAdmin>(
      `/api/v1/applications/${applicationId}/interview/cancel`,
      {
        method: "POST",
      },
    ),
};

export const publicApplications = {
  status: (token: string) =>
    request<ApplicationStatus>(`/api/v1/public/applications/${token}`),
  withdraw: (token: string) =>
    request<{ withdrawn: boolean }>(
      `/api/v1/public/applications/${token}/withdraw`,
      {
        method: "POST",
      },
    ),
  /** Upload ticket for a replacement CV; 409 unless the page asks for one. */
  cvUploadTicket: (token: string) =>
    request<CvUploadTicket>(
      `/api/v1/public/applications/${token}/cv/upload-url`,
      {
        method: "POST",
      },
    ),
  /** Swap the flagged CV for the uploaded replacement; it is scanned again. */
  replaceCv: (
    token: string,
    body: { cv_object_key: string; cv_filename: string },
  ) =>
    request<{ replaced: boolean }>(`/api/v1/public/applications/${token}/cv`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  /** Expired or cut-off link: mails fresh links to the address on file.
   * Always the same answer, whether or not there was an application. */
  requestLinks: (token: string, email: string) =>
    request<{ status: string }>(`/api/v1/public/applications/${token}/links`, {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  /** The privacy notice's recovery form: no token, the company is in the
   * path (``/api/v1/public/companies/<slug>/privacy/links`` or the
   * single-mode ``/api/v1/public/company/privacy/links``). Same answer
   * whether or not there was an application. */
  privacyLinks: (linksPath: string, email: string) =>
    request<{ status: string }>(linksPath, {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  /** Art. 15: asks the company for a copy - notify-only, never a download. */
  requestData: (token: string) =>
    request<{ status: string }>(
      `/api/v1/public/applications/${token}/request-data`,
      {
        method: "POST",
      },
    ),
  /** Art. 17: asks the company to delete - notify-only, the controller decides. */
  requestDeletion: (token: string) =>
    request<{ status: string }>(
      `/api/v1/public/applications/${token}/request-deletion`,
      {
        method: "POST",
      },
    ),
};

export const publicQuiz = {
  state: (token: string) => request<QuizState>(`/api/v1/public/quiz/${token}`),
  next: (token: string) =>
    request<QuizNext>(`/api/v1/public/quiz/${token}/next`, { method: "POST" }),
  practice: (token: string) =>
    request<{ question: PracticeQuestion | null }>(
      `/api/v1/public/quiz/${token}/practice`,
      {
        method: "POST",
      },
    ),
  answer: (token: string, questionId: string, answerKey: string) =>
    request<{ recorded: boolean }>(`/api/v1/public/quiz/${token}/answer`, {
      method: "POST",
      body: JSON.stringify({ question_id: questionId, answer_key: answerKey }),
    }),
  events: (
    token: string,
    events: {
      type: "blur" | "paste" | "resize";
      duration_ms?: number;
      question_id?: string;
    }[],
  ) =>
    request<{ recorded: boolean }>(`/api/v1/public/quiz/${token}/events`, {
      method: "POST",
      body: JSON.stringify({ events }),
    }),
  /** Expired-link screen (27c): ask for a fresh link. reissued=true means a
   * new link was auto-emailed; false means the team was notified. */
  requestExtraTime: (token: string) =>
    request<{ requested: boolean }>(
      `/api/v1/public/quiz/${token}/request-extra-time`,
      {
        method: "POST",
      },
    ),
  requestReissue: (token: string, altcha?: string | null) =>
    request<{ reissued: boolean }>(
      `/api/v1/public/quiz/${token}/request-reissue`,
      {
        method: "POST",
        body: JSON.stringify({ altcha: altcha ?? null }),
      },
    ),
};

/** Difficulty is a 1-5 scale (5-dot UI); legacy "easy/medium/hard" bands were migrated. */
export type Difficulty = number;

export interface QuestionStats {
  served: number;
  correct_rate: number;
  timeout_rate: number;
  avg_response_ms: number | null;
  /** Fixed rule (20+ answers, more than 10 points outside the rating's band). */
  hint: "easier" | "harder" | null;
}

export interface QuestionOut {
  id: string;
  prompt_md: string;
  options: Record<string, string>;
  correct_key: string;
  explanation_md: string;
  tags: string[];
  difficulty: Difficulty;
  time_limit_seconds: number;
  status: "active" | "retired";
  created_at: string;
  /** a candidate has been served it: Edit becomes Duplicate and edit */
  answered: boolean;
}

export interface QuestionInput {
  prompt_md: string;
  options: Record<string, string>;
  correct_key: string;
  explanation_md: string;
  tags: string[];
  difficulty: Difficulty;
  time_limit_seconds: number;
}

export interface BankQuestion {
  id: string;
  domain: string;
  prompt_md: string;
  options: Record<string, string>;
  correct_key: string;
  explanation_md: string;
  tags: string[];
  difficulty: Difficulty;
  time_limit_seconds: number;
  blocked: boolean;
}

/** How deep the open bank goes for one tag, level by level. The whole active
 * bank, so the numbers say whether it covers a role; `blocked` says how many
 * of them this company has turned off. */
export interface TagCoverage {
  tag: string;
  total: number;
  /** level "1".."5" -> questions at that level; absent = 0 */
  by_difficulty: Record<string, number>;
  blocked: number;
}

export interface BankPage {
  items: BankQuestion[];
  total: number;
  tags: string[];
  /** one row per tag, same order as `tags` */
  coverage: TagCoverage[];
}

export interface ResolvedQuestion {
  id: string;
  prompt_md: string;
  tags: string[];
  difficulty: Difficulty;
  time_limit_seconds: number;
  source: "seed" | "company";
  status: "active" | "retired";
  blocked: boolean;
  /** Option texts by key, for the builder's candidate preview. The answer
   * key is never part of this shape. */
  options?: Record<string, string>;
}

/** What a tag-auto quiz with these tags and levels can draw from right now
 * (active bank + this company's questions, blocklist applied). A count for
 * the job form's match line; nothing is drawn or saved. */
export interface QuizMatch {
  total: number;
  /** level "1".."5" -> matching questions at that level; absent = 0 */
  by_difficulty: Record<string, number>;
  /** sum of the pool's own per-question limits, for the time estimate when no per-job limit is set */
  time_limit_seconds_total: number;
}

export const questions = {
  list: () => request<QuestionOut[]>("/api/v1/questions"),
  create: (payload: QuestionInput) =>
    request<QuestionOut>("/api/v1/questions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  /** Edit in place; the server answers 409 once a candidate has answered the
   * question (owner decision 2026-12-08), then `duplicate` is the way. */
  update: (id: string, payload: QuestionInput) =>
    request<QuestionOut>(`/api/v1/questions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  /** Duplicate and edit: a new question with this content, the old one retired
   * with its results kept, questionnaires swapped to the new id in position. */
  duplicate: (id: string, payload: QuestionInput) =>
    request<QuestionOut>(`/api/v1/questions/${id}/duplicate`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  retire: (id: string) =>
    request<QuestionOut>(`/api/v1/questions/${id}`, { method: "DELETE" }),
  /** The undo for Retire: the question is served again, nothing else changes. */
  unretire: (id: string) =>
    request<QuestionOut>(`/api/v1/questions/${id}/unretire`, {
      method: "POST",
    }),
  bank: (filters?: {
    tag?: string;
    difficulty?: Difficulty;
    q?: string;
    /** true: only this company's blocked questions; false: only the ones still served */
    blocked?: boolean;
    limit?: number;
    offset?: number;
  }) => {
    const params = new URLSearchParams();
    if (filters?.tag) params.set("tag", filters.tag);
    if (filters?.difficulty !== undefined)
      params.set("difficulty", String(filters.difficulty));
    if (filters?.q) params.set("q", filters.q);
    if (filters?.blocked !== undefined)
      params.set("blocked", String(filters.blocked));
    if (filters?.limit !== undefined)
      params.set("limit", String(filters.limit));
    if (filters?.offset !== undefined)
      params.set("offset", String(filters.offset));
    const qs = params.toString();
    return request<BankPage>(`/api/v1/questions/bank${qs ? `?${qs}` : ""}`);
  },
  match: (filters: { tags: string[]; difficulties?: Difficulty[] }) => {
    const params = new URLSearchParams({ tags: filters.tags.join(",") });
    if (filters.difficulties && filters.difficulties.length > 0) {
      params.set("difficulties", filters.difficulties.join(","));
    }
    return request<QuizMatch>(`/api/v1/questions/match?${params.toString()}`);
  },
  block: (id: string) =>
    request<void>(`/api/v1/questions/bank/${id}/block`, { method: "PUT" }),
  unblock: (id: string) =>
    request<void>(`/api/v1/questions/bank/${id}/block`, { method: "DELETE" }),
  resolve: (ids: string[]) => {
    if (ids.length === 0) return Promise.resolve([] as ResolvedQuestion[]);
    const qs = new URLSearchParams({ ids: ids.join(",") }).toString();
    return request<ResolvedQuestion[]>(`/api/v1/questions/resolve?${qs}`);
  },
  usage: (ids: string[]) => {
    if (ids.length === 0) return Promise.resolve({} as Record<string, number>);
    const qs = new URLSearchParams({ ids: ids.join(",") }).toString();
    return request<Record<string, number>>(`/api/v1/questions/usage?${qs}`);
  },
  /** Difficulty calibration from this workspace's completed quizzes; ids
   * never served here are absent. A report only, nothing in scoring reads it. */
  stats: (ids: string[]) => {
    if (ids.length === 0)
      return Promise.resolve({} as Record<string, QuestionStats>);
    const qs = new URLSearchParams({ ids: ids.join(",") }).toString();
    return request<Record<string, QuestionStats>>(
      `/api/v1/questions/stats?${qs}`,
    );
  },
};

export interface QuestionnaireOut {
  id: string;
  name: string;
  description: string;
  shuffle: boolean;
  question_refs: string[];
  created_at: string;
  updated_at: string;
}

/** A job whose quiz is attached to a questionnaire. */
export interface QuestionnaireJobRef {
  id: string;
  title: string;
  status: "draft" | "published" | "closed";
}

/** List row: the stored set plus what it serves today. `active_count` counts
 * refs that resolve to an active, visible, unblocked question (the quiz
 * engine's filter), so it can be lower than `question_refs.length`; the
 * difficulty split and `total_seconds` (each question's own limit summed)
 * come from the same rows. `used_by` lists the jobs attached to it. */
export interface QuestionnaireListOut extends QuestionnaireOut {
  active_count: number;
  easy_count: number;
  medium_count: number;
  hard_count: number;
  total_seconds: number;
  used_by: QuestionnaireJobRef[];
}

/** One set as the builder loads it: the row plus `used_by`, the jobs whose
 * quiz points at it. While any job is listed the API refuses DELETE with 409
 * (`detail.code === "questionnaire_in_use"`, `detail.jobs` the same list). */
export interface QuestionnaireDetailOut extends QuestionnaireOut {
  used_by: QuestionnaireJobRef[];
}

export interface QuestionnaireInput {
  name: string;
  description?: string;
  shuffle?: boolean;
  question_refs?: string[];
}

export const questionnaires = {
  list: () => request<QuestionnaireListOut[]>("/api/v1/questionnaires"),
  get: (id: string) =>
    request<QuestionnaireDetailOut>(`/api/v1/questionnaires/${id}`),
  create: (payload: QuestionnaireInput) =>
    request<QuestionnaireOut>("/api/v1/questionnaires", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  /** `keepalive` lets a save sent while the page unloads still reach the
   * server (the builder flushes pending edits on leave). */
  update: (
    id: string,
    patch: Partial<QuestionnaireInput>,
    init?: Pick<RequestInit, "keepalive">,
  ) =>
    request<QuestionnaireOut>(`/api/v1/questionnaires/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
      ...init,
    }),
  delete: (id: string) =>
    request<void>(`/api/v1/questionnaires/${id}`, { method: "DELETE" }),
};

export interface PreviewLink {
  url: string;
  expires_at: string;
}

export interface CandidateImportRow {
  name: string;
  email: string;
  source?: string | null;
}

export interface CandidateImportIn {
  rows: CandidateImportRow[];
  /** where the data came from - named in the first email (GDPR art. 14) */
  origin: string;
  dry_run?: boolean;
}

export interface CandidateImportOut {
  imported: number;
  duplicates: number;
  invalid: number;
  /** 1-based data row numbers (header excluded) */
  duplicate_rows: number[];
  invalid_rows: number[];
  dry_run: boolean;
}

/** One job's overview numbers (GET /jobs/{id}/stats). Counts only. */
export interface JobStats {
  applications: { total: number; new: number; last_7_days: number };
  last_30_days: number;
  /** newest application at any age; null when there is none (absent on an
   * API older than the field) */
  last_application_at?: string | null;
  /** stage value -> count; stages with no applications are absent */
  by_stage: Partial<Record<ApplicationStage, number>>;
  /** source label -> count ("direct" for applications without one) */
  by_source: Record<string, number>;
  quiz: StatsOverview["quiz"];
  weekly: { week_start: string; count: number }[];
  /** null for drafts and for jobs closed before closed_at existed */
  days_open: number | null;
  /** counted job page loads (spec 5.5): bots, prefetches, previews and
   * signed-in recruiters excluded; never unique visitors */
  views: { total: number; last_30_days: number };
  /** source label -> views, all time; same labels as by_source plus "other" */
  views_by_source: Record<string, number>;
  /** last 30 UTC days, oldest first, gaps filled */
  daily: { day: string; views: number; applications: number }[];
}

export interface StatsOverview {
  jobs: { draft: number; published: number; closed: number };
  applications: { total: number; new: number; last_7_days: number };
  quiz: {
    attempts_total: number;
    attempts_started: number;
    attempts_completed: number;
    completion_rate: number | null;
    avg_score: number | null;
    median_score: number | null;
    avg_duration_seconds: number | null;
    /** ten 10%-wide buckets over 0-1 scores; index 9 includes 1.0 */
    score_distribution: number[];
  };
  per_job: {
    job_id: string;
    title: string;
    status: JobStatus;
    applications: number;
    new: number;
    /** counted job page loads, today and the 29 days before */
    views_30d: number;
  }[];
  weekly: { week_start: string; count: number }[];
  recent: {
    id: string;
    candidate_name: string;
    job_id: string;
    job_title: string;
    stage: ApplicationStage;
    quiz_score: number | null;
    created_at: string;
  }[];
}

export interface ActivityItem {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  actor_email: string | null;
  /** Display name of the actor; what the feed shows instead of the email. */
  actor_name?: string | null;
  application_id: string | null;
  /** The candidate the event is about, when it is tied to one application. */
  candidate_name?: string | null;
  created_at: string;
}

export interface TaskItem {
  id: string;
  title: string;
  note: string;
  due_date: string | null;
  done_at: string | null;
  assignee_user_id: string | null;
  created_by: string | null;
  created_at: string;
}

export interface TodayPanelData {
  events: { start: string | null; summary: string; location: string }[];
}

export type QueueItemKind =
  | "job-quiz"
  | "integrity"
  | "extra-time"
  | "unbooked"
  | "scorecard"
  | "scorecard-waiting"
  | "role-stalled";

/** A derived "Your queue" entry computed live by the backend (card D13). */
export interface QueueItem {
  key: string;
  kind: QueueItemKind;
  title: string;
  hint: string;
  href: string;
  since: string | null;
}

export const dashboard = {
  activity: (limit = 15) =>
    request<ActivityItem[]>(`/api/v1/activity?limit=${limit}`),
  today: (tz: string) =>
    request<TodayPanelData>(`/api/v1/stats/today?tz=${encodeURIComponent(tz)}`),
  queue: {
    list: () => request<{ items: QueueItem[] }>("/api/v1/stats/queue"),
    dismiss: (key: string) =>
      request<void>("/api/v1/stats/queue/dismiss", {
        method: "POST",
        body: JSON.stringify({ key }),
      }),
    /** Undo a dismissal: the item shows in this user's queue again. */
    restore: (key: string) =>
      request<void>("/api/v1/stats/queue/restore", {
        method: "POST",
        body: JSON.stringify({ key }),
      }),
  },
  tasks: {
    list: () => request<TaskItem[]>("/api/v1/tasks"),
    create: (title: string, note = "") =>
      request<TaskItem>("/api/v1/tasks", {
        method: "POST",
        body: JSON.stringify({ title, note }),
      }),
    toggle: (id: string, done: boolean) =>
      request<TaskItem>(`/api/v1/tasks/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ done }),
      }),
    remove: (id: string) =>
      request<void>(`/api/v1/tasks/${id}`, { method: "DELETE" }),
  },
};

export type BoardStatus = "empty" | "stalled" | "attention" | "on_track";

export interface StageCounts {
  new: number;
  screening: number;
  interview: number;
  offer: number;
}

export interface BoardJob {
  job_id: string;
  title: string;
  job_status: JobStatus;
  status: BoardStatus;
  live_by_stage: StageCounts;
  waiting_on_team: number;
  longest_wait_days: number | null;
  overdue: number;
  new_7d: number;
  moved_7d: number;
  days_open: number | null;
  last_movement_at: string | null;
  reason: string;
}

export interface BoardTotals {
  active_jobs: number;
  live: number;
  waiting_on_team: number;
  overdue: number;
  new_7d: number;
}

export interface BoardOut {
  stage_limit_days: number;
  totals: BoardTotals;
  jobs: BoardJob[];
}

export type ReportsPeriod = "30d" | "90d" | "12m" | "all";

export interface CohortKpis {
  applications: number;
  reached_interview: number;
  hires: number;
  /** null below n = 3 */
  median_time_to_hire_days: number | null;
  hires_n: number;
  /** days from application to hire, one per counted hire, ascending */
  hire_days: number[];
}

export interface FunnelStep {
  stage: ApplicationStage;
  reached: number;
  /** percent 0-100, one decimal; null when undefined */
  pass_through: number | null;
  rejected_from: number;
  withdrawn_from: number;
  still_here: number;
}

export interface QuizLine {
  invited: number;
  completed: number;
  expired: number;
}

export interface StageTime {
  stage: ApplicationStage;
  /** null below n = 3 */
  median_days: number | null;
  n: number;
  oldest_live_days: number | null;
}

export interface SourceRow {
  /** "direct" when the application has no recorded source */
  source: string;
  applications: number;
  reached_interview: number;
  hires: number;
}

export interface ReportsOut {
  period: ReportsPeriod;
  job_id: string | null;
  cohort: CohortKpis;
  /** null for period "all" */
  previous: CohortKpis | null;
  funnel: FunnelStep[];
  quiz: QuizLine;
  time_in_stage: StageTime[];
  sources: SourceRow[];
  diagnosis: string[];
  quiz_scores: StatsOverview["quiz"];
  weekly: StatsOverview["weekly"];
}

export const stats = {
  overview: () => sharedGet<StatsOverview>("/api/v1/stats/overview"),
  board: () => request<BoardOut>("/api/v1/stats/board"),
  reports: (params: { period?: ReportsPeriod; job_id?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.period) qs.set("period", params.period);
    if (params.job_id) qs.set("job_id", params.job_id);
    const query = qs.toString();
    return request<ReportsOut>(
      `/api/v1/stats/reports${query ? `?${query}` : ""}`,
    );
  },
};

export type UserRole = "admin" | "member" | "reviewer";

export interface TeamUser {
  id: string;
  email: string;
  display_name?: string | null;
  display_label?: string;
  role: UserRole;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
  /** holds a seat in another company too: removed per company, not deactivated */
  in_other_companies?: boolean;
}

export interface CompanyAdmin {
  slug: string;
  name: string;
  description: string;
  mode: "single" | "multi";
  /** Verified custom careers domain (multi mode, plan includes it), else null. */
  careers_domain?: string | null;
  smtp_configured: boolean;
  /** GANEK_CLAMAV_HOST is set: new CV uploads are virus scanned. */
  cv_scanning_configured?: boolean;
  logo_url: string | null;
  website: string | null;
  socials: Record<string, unknown>;
  theme: { primary_color?: string; radius?: "sharp" | "default" | "round" };
  settings: {
    /** Multi-mode signup marker, cleared by the inbox click (M5.7 H4). */
    pending_verification?: boolean;
    quiz_expired_reissue?: "manual" | "auto";
    legal_name?: string;
    privacy_contact_email?: string;
    retention_months?: number;
    privacy_policy_url?: string;
    /** Days in a stage before a live application counts as overdue. */
    stage_limit_days?: number;
    /** Days after applying the status page promises a decision (default 14). */
    decision_window_days?: number;
  };
  screening_questions: ScreeningQuestion[];
  scorecard_template?: ScorecardCriterion[];
}

/** Omit = untouched, null = reset to default (mirrors BrandingUpdate). */
export interface CompanySettingsUpdate {
  quiz_expired_reissue?: "manual" | "auto" | null;
  legal_name?: string | null;
  privacy_contact_email?: string | null;
  retention_months?: number | null;
  privacy_policy_url?: string | null;
  stage_limit_days?: number | null;
  decision_window_days?: number | null;
  /** Replaces the company default set; omit to leave it untouched. */
  screening_questions?: ScreeningQuestion[] | null;
  /** Replaces the company default scorecard; omit to leave it untouched. */
  scorecard_template?: ScorecardCriterion[] | null;
}

export interface BrandingUpdate {
  /** Omit = untouched, null = reset to default. */
  primary_color?: string | null;
  radius?: "sharp" | "default" | "round" | null;
}

/** GET /company/usage: abuse-guard counters. A limit of 0 means off;
 * `warnings` lists counters at 80% or more, ready for the admin banner. */
export interface UsageOut {
  emails_today: number;
  emails_per_day_limit: number;
  applications_this_hour: number;
  applications_per_hour_limit: number;
  active_jobs: number;
  active_jobs_limit: number;
  warnings: string[];
}

/** GET /company/plan (card B1b): the plan, its live job limit (null =
 * unlimited) and how many jobs are live. `over_limit` = more are live than
 * the plan allows after a downgrade; nothing was closed, publishing and
 * reopening wait until the company is under the limit. */
export interface PlanOut {
  plan: "free" | "starter" | "team" | "self_hosted";
  billing_enabled: boolean;
  limits: { max_live_jobs: number | null };
  live_jobs: number;
  over_limit: boolean;
  upgrade_url: string | null;
  /** Card B1d: the running 14-day Team trial's end (ISO); `limits` already
   * count it. Null or absent = no trial running. */
  trial_ends_at?: string | null;
}

/** GET /billing (card B1c, hosted with Stripe only): the Stripe-synced
 * subscription status and whether the customer portal can open. B1d adds
 * the running trial's end and whether the admin may still start one (Free,
 * never trialed: once per company). */
export interface BillingOut {
  plan: PlanOut["plan"];
  status: string | null;
  current_period_end: string | null;
  can_manage: boolean;
  trial_ends_at: string | null;
  can_start_trial: boolean;
}

export type BillingInterval = "month" | "year";

/** Per-company API keys (card D4 part A): the secret exists only in the
 * create response; the list carries the prefix. */
export type ApiKeyScope = "read" | "write";

export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  scope: ApiKeyScope;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface ApiKeyCreated extends ApiKey {
  secret: string;
}

/** Workspace email templates (card "Candidate emails", PR 3): one list call
 * gives every kind with its label, placeholders, the Ganek default's text
 * and the workspace's own templates. Writes are admin-only. */
export interface EmailTemplate {
  id: string;
  kind: TemplateKind;
  name: string;
  subject: string;
  body: string;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface EmailKindInfo {
  kind: TemplateKind;
  label: string;
  placeholders: string[];
  builtin: { subject: string; body: string };
  templates: EmailTemplate[];
}

export interface EmailTemplateInput {
  name: string;
  subject: string;
  body: string;
}

export const emailTemplates = {
  list: () =>
    request<{ kinds: EmailKindInfo[] }>("/api/v1/company/email-templates"),
  create: (payload: EmailTemplateInput & { kind: TemplateKind }) =>
    request<EmailTemplate>("/api/v1/company/email-templates", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  update: (id: string, payload: Partial<EmailTemplateInput>) =>
    request<EmailTemplate>(`/api/v1/company/email-templates/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  remove: (id: string) =>
    request<void>(`/api/v1/company/email-templates/${id}`, {
      method: "DELETE",
    }),
  setDefault: (id: string) =>
    request<EmailTemplate>(`/api/v1/company/email-templates/${id}/default`, {
      method: "POST",
    }),
  /** Back to the Ganek default for a kind: no custom template keeps the flag. */
  setBuiltinDefault: (kind: TemplateKind) =>
    request<void>("/api/v1/company/email-templates/builtin/default", {
      method: "POST",
      body: JSON.stringify({ kind }),
    }),
  /** The editor's live preview: unsaved text rendered for a sample candidate. */
  preview: (payload: { kind: TemplateKind; subject: string; body: string }) =>
    request<EmailTemplatePreview>("/api/v1/company/email-templates/preview", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};

export const apiKeys = {
  list: () => request<ApiKey[]>("/api/v1/api-keys"),
  create: (payload: { name: string; scope: ApiKeyScope }) =>
    request<ApiKeyCreated>("/api/v1/api-keys", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  revoke: (id: string) =>
    request<void>(`/api/v1/api-keys/${id}`, { method: "DELETE" }),
  /** A successor key (secret shown once); the old key's `revoked_at` moves
   * 24 hours ahead and it keeps working until then. */
  rotate: (id: string) =>
    request<ApiKeyCreated>(`/api/v1/api-keys/${id}/rotate`, { method: "POST" }),
};

/** Outbound webhooks (card D4 part B): endpoints with their last delivery;
 * the signing secret exists only in the create response. */
export type WebhookEvent =
  "application.created" | "stage.changed" | "quiz.completed";
export type DeliveryStatus = "queued" | "delivered" | "failed";

export interface WebhookDelivery {
  id: string;
  event: string;
  status: DeliveryStatus;
  attempts: number;
  last_error: string | null;
  response_status: number | null;
  created_at: string;
  delivered_at: string | null;
}

export interface WebhookEndpoint {
  id: string;
  name: string;
  url: string;
  events: string[];
  is_active: boolean;
  created_at: string;
  last_delivery: WebhookDelivery | null;
}

export interface WebhookEndpointCreated extends WebhookEndpoint {
  secret: string;
}

export const webhooks = {
  list: () => request<WebhookEndpoint[]>("/api/v1/webhooks"),
  create: (payload: { name: string; url: string; events: WebhookEvent[] }) =>
    request<WebhookEndpointCreated>("/api/v1/webhooks", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  update: (
    id: string,
    payload: { name: string; url: string; events: WebhookEvent[] },
  ) =>
    request<WebhookEndpoint>(`/api/v1/webhooks/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  /** A new signing secret, shown once; it signs every attempt from now on. */
  rotateSecret: (id: string) =>
    request<WebhookEndpointCreated>(`/api/v1/webhooks/${id}/rotate-secret`, {
      method: "POST",
    }),
  remove: (id: string) =>
    request<void>(`/api/v1/webhooks/${id}`, { method: "DELETE" }),
  test: (id: string) =>
    request<WebhookDelivery>(`/api/v1/webhooks/${id}/test`, { method: "POST" }),
  /** The last 20 deliveries of one endpoint, newest first. */
  deliveries: (id: string) =>
    request<WebhookDelivery[]>(`/api/v1/webhooks/${id}/deliveries`),
  /** Queue one past delivery again as a new delivery with the same data
   * (rate-limited per admin; 429 when over). */
  redeliver: (id: string, deliveryId: string) =>
    request<WebhookDelivery>(
      `/api/v1/webhooks/${id}/deliveries/${deliveryId}/redeliver`,
      {
        method: "POST",
      },
    ),
};

/** Slug, name and instance mode for any role (GET /company/summary): what
 * the job overview needs to build public job URLs and share links. The
 * admin-only branding/settings view is `companyApi.get`. */
export interface CompanySummary {
  slug: string;
  name: string;
  /** The company logo, for the admin shell's workspace chip. */
  logo_url?: string | null;
  mode: "single" | "multi";
  /** Verified custom careers domain (multi mode, plan includes it), else null. */
  careers_domain?: string | null;
  /** The default screening questions new jobs start with (every role reads it). */
  screening_questions: ScreeningQuestion[];
  /** The default scorecard criteria new jobs start with. */
  scorecard_template?: ScorecardCriterion[];
  /** Days after applying the status page promises a decision. */
  decision_window_days?: number;
}

/** The public careers endpoints the SSR pages render from, reachable from
 * the admin too: the Google Jobs card builds the markup the public page
 * emits from these same payloads. Public jobs only: a draft or closed job
 * answers 404. */
export const publicPages = {
  company: (mode: "single" | "multi", slug: string) =>
    request<PublicCompanyPage>(
      mode === "multi"
        ? `/api/v1/public/companies/${slug}`
        : "/api/v1/public/company",
    ).then((page) => page.company),
  job: (mode: "single" | "multi", slug: string, jobSlug: string) =>
    request<PublicJobDetail>(
      mode === "multi"
        ? `/api/v1/public/companies/${slug}/jobs/${jobSlug}`
        : `/api/v1/public/company/jobs/${jobSlug}`,
    ),
};

/** GET /company/domain (custom domains, slice 2). `available` = the plan
 * allows a custom domain. While `status` is pending, the admin publishes
 * the TXT record `txt_name` = `txt_value`; only a verified domain routes. */
export interface CustomDomainOut {
  available: boolean;
  upgrade_url: string | null;
  domain: string | null;
  status: "none" | "pending" | "verified";
  txt_name: string | null;
  txt_value: string | null;
  verified_at: string | null;
}

export const companyApi = {
  get: () => sharedGet<CompanyAdmin>("/api/v1/company"),
  summary: () => sharedGet<CompanySummary>("/api/v1/company/summary"),
  usage: () => sharedGet<UsageOut>("/api/v1/company/usage"),
  plan: () => sharedGet<PlanOut>("/api/v1/company/plan"),
  updateBranding: (patch: BrandingUpdate) =>
    request<CompanyAdmin>("/api/v1/company/branding", {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  updateSettings: (patch: CompanySettingsUpdate) =>
    request<CompanyAdmin>("/api/v1/company/settings", {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  uploadLogo: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<CompanyAdmin>("/api/v1/company/logo", {
      method: "POST",
      body: form,
    });
  },
  removeLogo: () =>
    request<CompanyAdmin>("/api/v1/company/logo", { method: "DELETE" }),
  /** Sends a real email to the calling admin, surfacing transport errors. */
  testEmail: () =>
    request<{ sent: boolean }>("/api/v1/company/test-email", {
      method: "POST",
    }),
  domain: () => request<CustomDomainOut>("/api/v1/company/domain"),
  /** 402 plan_feature when the plan has no custom domains, 422 on a bad name. */
  setDomain: (domain: string) =>
    request<CustomDomainOut>("/api/v1/company/domain", {
      method: "PUT",
      body: JSON.stringify({ domain }),
    }),
  /** 409 with an actionable message while the TXT record is not visible yet. */
  verifyDomain: () =>
    request<CustomDomainOut>("/api/v1/company/domain/verify", {
      method: "POST",
    }),
  removeDomain: () =>
    request<CustomDomainOut>("/api/v1/company/domain", { method: "DELETE" }),
};

/** Hosted billing (card B1c). The routes exist only when the instance has
 * Stripe configured, which `PlanOut.billing_enabled` reports. Checkout and
 * the portal answer a Stripe URL to send the browser to. */
export const billingApi = {
  get: () => request<BillingOut>("/api/v1/billing"),
  checkout: (plan: "starter" | "team", interval: BillingInterval) =>
    request<{ url: string }>("/api/v1/billing/checkout", {
      method: "POST",
      body: JSON.stringify({ plan, interval }),
    }),
  portal: () =>
    request<{ url: string }>("/api/v1/billing/portal", { method: "POST" }),
  /** Card B1d: start the 14-day Team trial, no card. 409 when already used. */
  startTrial: () =>
    request<BillingOut>("/api/v1/billing/trial", { method: "POST" }),
};

/** /api/health/deep: per-dependency status plus the arq worker's heartbeat
 * and last nightly purge (board card A2). Admin-only via the session cookie;
 * the request helper throws on 503, so callers treat a failure as "unknown". */
export interface DeepHealth {
  status: "ok" | "unhealthy";
  failing: string[];
  checks: Record<string, { ok: boolean; latency_ms: number; error?: string }>;
  smtp_configured: boolean;
  worker: { seen_at: string | null; last_purge_at: string | null };
  checked_at: string;
}

export const healthApi = {
  deep: () => request<DeepHealth>("/api/health/deep"),
};

export interface TeamInvite {
  id: string;
  email: string;
  role: UserRole;
  created_at: string;
  expires_at: string;
}

export const team = {
  list: () => request<TeamUser[]>("/api/v1/users"),
  create: (email: string, password: string, role: UserRole) =>
    request<TeamUser>("/api/v1/users", {
      method: "POST",
      body: JSON.stringify({ email, password, role }),
    }),
  update: (id: string, patch: { role?: UserRole; is_active?: boolean }) =>
    request<TeamUser>(`/api/v1/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  /** GDPR removal: tombstone in place (their interviews FK-block a hard delete). */
  anonymize: (id: string) =>
    request<void>(`/api/v1/users/${id}/anonymize`, { method: "POST" }),
  /** Takes away the seat in this company only; the account and other companies stay. */
  removeFromCompany: (id: string) =>
    request<void>(`/api/v1/users/${id}/membership`, { method: "DELETE" }),
  listInvites: () => request<TeamInvite[]>("/api/v1/users/invites"),
  invite: (email: string, role: UserRole) =>
    request<TeamInvite>("/api/v1/users/invites", {
      method: "POST",
      body: JSON.stringify({ email, role }),
    }),
  resendInvite: (id: string) =>
    request<TeamInvite>(`/api/v1/users/invites/${id}/resend`, {
      method: "POST",
    }),
  revokeInvite: (id: string) =>
    request<void>(`/api/v1/users/invites/${id}`, { method: "DELETE" }),
};

export interface PublicInvite {
  email: string;
  company_name: string;
  role: UserRole;
  /** The email already has an account (in another company): sign in and join. */
  existing_account?: boolean;
  /** That account already holds a seat in the inviting company: no Join. */
  already_member?: boolean;
  /** "Name (email)" or the email of the admin who sent it; null for old
   * invites or a deleted inviter. */
  inviter_label?: string | null;
  /** The invite's deadline (ISO); resend pushes it forward. */
  expires_at?: string | null;
}

/** Invite accept page (magic link from the team-invite email). */
export const publicInvites = {
  get: (token: string) =>
    request<PublicInvite>(`/api/v1/public/invites/${token}`),
  accept: (token: string, password: string) =>
    request<UserOut>(`/api/v1/public/invites/${token}/accept`, {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  /** Signed-in invitee with an existing account joins the inviting company. */
  join: (token: string) =>
    request<UserOut>("/api/v1/auth/join-invite", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
};
