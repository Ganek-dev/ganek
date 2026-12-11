/** Server-side fetchers for the public careers API. Server components only. */

import "server-only";

import { headers as requestHeaders } from "next/headers";
import { unstable_rethrow } from "next/navigation";

import type {
  EmploymentType,
  RemotePolicy,
  SalaryPeriod,
  Seniority,
} from "@/lib/api";
import { forwardedClientHeaders } from "@/lib/client-address";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";

export interface PublicJobSummary {
  slug: string;
  title: string;
  location: string;
  remote_policy: RemotePolicy;
  employment_type: EmploymentType;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  salary_period: SalaryPeriod;
  tags: string[];
  published_at: string | null;
  /** "" when unset. */
  department?: string;
  seniority?: Seniority | null;
  /** ISO 639-1 code of the posting ("en", "pl"). */
  language?: string | null;
  /** Applying to this job leads to a skills assessment. Absent on older
   * backends, which reads as no assessment. */
  has_assessment?: boolean;
}

/** A screening question as the apply form renders it: never the recruiter's
 * preferred answer. */
export interface PublicScreeningQuestion {
  id: string;
  type: "yes_no" | "single_choice" | "short_text" | "acknowledgment";
  prompt: string;
  options: string[] | null;
  required: boolean;
}

export interface PublicJobDetail extends PublicJobSummary {
  description_md: string;
  /** Advisory deadline -> JSON-LD validThrough; the posting stays applyable. */
  closes_at: string | null;
  screening_questions: PublicScreeningQuestion[];
  /** How many questions the assessment (has_assessment) has right now. */
  assessment_question_count?: number | null;
  /** Seconds per question; null = each question has its own limit. */
  assessment_seconds_per_question?: number | null;
}

export interface PublicCompany {
  slug: string;
  name: string;
  description: string;
  logo_url: string | null;
  website: string | null;
  socials: Record<string, unknown>;
  theme: Record<string, unknown>;
  /** BM10 attribution from the plan policy: badge on hosted Free, plain
   * credit on self-host, none on paid plans. Absent = credit. */
  powered_by?: PoweredByMode;
  /** absolute canonical careers URL: the verified custom domain when the
   * company has one, else the slug URL (multi) or the root (single).
   * Absent on older backends: no canonical is emitted then. */
  careers_url?: string | null;
}

export type PoweredByMode = "badge" | "credit" | "none";

export interface PublicCompanyPage {
  company: PublicCompany;
  jobs: PublicJobSummary[];
}

/** Per-company variables for the privacy notice page (M5.6 G1).
 * Fallbacks (legal name, retention default) are applied server-side. */
export interface PublicPrivacyNotice {
  /** a self-hosted proof-of-work check runs before public forms submit */
  captcha_enabled?: boolean;
  company_name: string;
  legal_name: string;
  privacy_contact_email: string | null;
  retention_months: number;
  privacy_policy_url: string | null;
  brand_primary: string | null;
  /** the branding page's corner radius; absent on older backends */
  brand_radius?: "sharp" | "default" | "round" | null;
  logo_url: string | null;
}

/** The backend answered 429 or 5xx: the page renders its calm "busy" state
 * (components/BusyScreen) instead of the generic error frame. */
export class BackendBusyError extends Error {
  constructor(
    readonly status: number,
    path: string,
  ) {
    super(`Backend responded ${status} for ${path}`);
    this.name = "BackendBusyError";
  }
}

export function isBackendBusy(error: unknown): error is BackendBusyError {
  return error instanceof BackendBusyError;
}

/** The visitor's address for the backend's per-client rate limit. Without
 * it every server-side call is keyed on the frontend container, so all
 * candidate traffic (every tenant's, on the hosted edition) shares one
 * bucket. Outside a request (build, tests) there is nothing to forward. */
async function visitorHeaders(): Promise<Record<string, string>> {
  try {
    return forwardedClientHeaders(await requestHeaders());
  } catch (error) {
    // Next's own control-flow errors (dynamic rendering bail-out) must pass
    unstable_rethrow(error);
    return {};
  }
}

async function get<T>(
  path: string,
  headers?: Record<string, string>,
): Promise<T | null> {
  const merged = { ...(await visitorHeaders()), ...headers };
  const resp = await fetch(`${BACKEND_URL}${path}`, {
    cache: "no-store",
    ...(Object.keys(merged).length > 0 ? { headers: merged } : {}),
  });
  if (resp.status === 404) return null;
  if (resp.status === 429 || resp.status >= 500)
    throw new BackendBusyError(resp.status, path);
  if (!resp.ok) throw new Error(`Backend responded ${resp.status} for ${path}`);
  const body = (await resp.json()) as T;
  rememberCompany(body);
  return body;
}

const KNOWN_COMPANY_TTL_MS = 10 * 60_000;
const KNOWN_COMPANY_MAX = 500;
const knownCompanies = new Map<
  string,
  { company: PublicCompany; expires: number }
>();

/** Keep the last company a careers page fetch returned, so a busy backend
 * can still show the company's header instead of a blank frame. */
function rememberCompany(body: unknown): void {
  const company = (body as { company?: PublicCompany } | null)?.company;
  if (!company || typeof company.slug !== "string") return;
  if (knownCompanies.size >= KNOWN_COMPANY_MAX) knownCompanies.clear();
  knownCompanies.set(company.slug, {
    company,
    expires: Date.now() + KNOWN_COMPANY_TTL_MS,
  });
}

/** The company `slug` last rendered as (ten minutes), or null. With no
 * slug (single-company instance) the one remembered company, if any. */
export function knownCompany(slug?: string): PublicCompany | null {
  const now = Date.now();
  if (slug === undefined) {
    if (knownCompanies.size !== 1) return null;
    const [only] = knownCompanies.values();
    return only.expires > now ? only.company : null;
  }
  const hit = knownCompanies.get(slug);
  return hit && hit.expires > now ? hit.company : null;
}

/** Run a page render (or its metadata); a busy backend yields `fallback`
 * instead. Every other error, notFound() included, propagates. */
export async function orBusy<T>(
  work: () => Promise<T>,
  fallback: () => T,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isBackendBusy(error)) return fallback();
    throw error;
  }
}

/** Test hook: forget remembered companies. */
export function clearKnownCompanies(): void {
  knownCompanies.clear();
}

export interface InstanceInfo {
  mode: "single" | "multi";
  /** public demo instance: banner, no CV field, no indexing (GANEK_DEMO_MODE) */
  demo: boolean;
  /** largest CV the instance accepts, in MB; null when the backend did not
   * say (older backend, hiccup) - the apply form then prints no number */
  cvMaxSizeMb: number | null;
}

/** /auth/providers from the server side; a backend hiccup never takes a
 * public page down, it just renders as a normal instance. */
export async function fetchInstanceInfo(): Promise<InstanceInfo> {
  try {
    const info = await get<{
      mode?: "single" | "multi";
      demo?: boolean;
      cv_max_size_mb?: number;
    }>("/api/v1/auth/providers");
    const limit = info?.cv_max_size_mb;
    return {
      mode: info?.mode ?? "single",
      demo: info?.demo === true,
      cvMaxSizeMb: typeof limit === "number" && limit > 0 ? limit : null,
    };
  } catch {
    return { mode: "single", demo: false, cvMaxSizeMb: null };
  }
}

/** Metadata fragment for a demo instance: fake vacancies must never be indexed. */
export function demoRobots(demo: boolean): {
  robots?: { index: false; follow: false };
} {
  return demo ? { robots: { index: false, follow: false } } : {};
}

export async function fetchInstanceMode(): Promise<"single" | "multi"> {
  const health = await get<{ mode: "single" | "multi" }>("/api/health");
  return health?.mode ?? "single";
}

/** `?preview=<token>` lets a recruiter's signed link render an unpublished
 * job (spec job posts v2 5.3). Absent or empty: the normal published lookup. */
function previewQuery(preview?: string): string {
  return preview ? `?preview=${encodeURIComponent(preview)}` : "";
}

export interface JobView {
  job: PublicJobDetail | null;
  /** true only when the job rendered BECAUSE of the token: a published job
   * opened with a token is the live page, token ignored */
  previewing: boolean;
}

/** Resolve a job page's data. With a token the backend may answer for an
 * unpublished job; a second plain lookup tells whether the token mattered,
 * so a live job never shows the preview bar (previews are rare, two
 * requests are fine). */
export async function resolveJobView(
  fetchJob: (preview?: string) => Promise<PublicJobDetail | null>,
  preview?: string,
): Promise<JobView> {
  const job = await fetchJob(preview);
  if (job === null || !preview) return { job, previewing: false };
  const live = await fetchJob();
  return { job, previewing: live === null };
}

/** `headers` carries the view headers (`lib/views.ts`) on the one page-render
 * fetch that counts; metadata and preview lookups never pass them. */
export const publicApi = {
  companyPage: (slug: string) =>
    get<PublicCompanyPage>(`/api/v1/public/companies/${slug}`),
  companyJob: (
    slug: string,
    jobSlug: string,
    preview?: string,
    headers?: Record<string, string>,
  ) =>
    get<PublicJobDetail>(
      `/api/v1/public/companies/${slug}/jobs/${jobSlug}${previewQuery(preview)}`,
      headers,
    ),
  singleCompanyPage: () => get<PublicCompanyPage>("/api/v1/public/company"),
  singleCompanyJob: (
    jobSlug: string,
    preview?: string,
    headers?: Record<string, string>,
  ) =>
    get<PublicJobDetail>(
      `/api/v1/public/company/jobs/${jobSlug}${previewQuery(preview)}`,
      headers,
    ),
  companyPrivacy: (slug: string) =>
    get<PublicPrivacyNotice>(`/api/v1/public/companies/${slug}/privacy`),
  singlePrivacy: () =>
    get<PublicPrivacyNotice>("/api/v1/public/company/privacy"),
};
