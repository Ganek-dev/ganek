"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { ClipboardList, Plus, Shuffle } from "lucide-react";

import { questionnaires, type QuestionnaireListOut } from "@/lib/api";
import { relativeTime } from "@/lib/time";
import { useMediaQuery } from "@/lib/use-media-query";

/** Questionnaire index - the D4 companion to the question library. Rows link
 * into the builder (screen 16). Row-level actions are intentionally minimal
 * here; edit lives in the builder itself. Below `sm` the table becomes
 * stacked cards, since a 481px table clipped the trailing columns on phones.
 *
 * Each row says what the set serves today, not what it stores: the server
 * counts refs that resolve to an active, unblocked question (the quiz
 * engine's filter), so a set whose refs went stale shows "10 of 11 active"
 * and a set with nothing to serve is flagged instead of looking usable. */

const NARROW_QUERY = "(max-width: 639.98px)";

/** "~4 min" for a total; under a minute, the seconds. */
function totalTimeLabel(seconds: number): string {
  if (seconds <= 0) return "";
  if (seconds < 60) return `${seconds}s`;
  return `~${Math.max(1, Math.round(seconds / 60))} min`;
}

/** Compact difficulty split, same tones as the builder's mix bar. Decorative:
 * the counts are spelled out in the accessible label. */
function MixBar({ item }: { item: QuestionnaireListOut }) {
  const total = item.active_count;
  if (total === 0) return null;
  const label = `${item.easy_count} easy, ${item.medium_count} medium, ${item.hard_count} hard`;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="flex h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-muted-fill"
    >
      <span
        className="block bg-emerald-200 dark:bg-emerald-900"
        style={{ width: `${(item.easy_count / total) * 100}%` }}
      />
      <span
        className="block bg-amber-200 dark:bg-amber-900"
        style={{ width: `${(item.medium_count / total) * 100}%` }}
      />
      <span
        className="block bg-red-200 dark:bg-red-900"
        style={{ width: `${(item.hard_count / total) * 100}%` }}
      />
    </span>
  );
}

/** "11 questions · ~4 min", "10 of 11 active · ~3 min", or the warn label for
 * a set that would serve nothing. */
function ContentsLine({ item }: { item: QuestionnaireListOut }) {
  const stored = item.question_refs.length;
  const active = item.active_count;
  if (active === 0) {
    return (
      <span className="font-mono text-[11.5px] text-amber-700 dark:text-amber-400">
        Empty - add questions
      </span>
    );
  }
  const count =
    active === stored
      ? `${active} ${active === 1 ? "question" : "questions"}`
      : `${active} of ${stored} active`;
  const time = totalTimeLabel(item.total_seconds);
  return (
    <span className="font-mono text-[11.5px] text-g600">
      {count}
      {time ? ` · ${time}` : ""}
    </span>
  );
}

function ShuffleChip() {
  return (
    <span className="inline-flex items-center gap-1 rounded-sm border border-edge px-1.5 py-px text-[11px] text-g600">
      <Shuffle aria-hidden className="h-3 w-3" />
      Random order
    </span>
  );
}

/** "Used by 2 jobs" with one link per job, or "Not attached". */
function UsedBy({ item }: { item: QuestionnaireListOut }) {
  const jobs = item.used_by;
  if (jobs.length === 0) {
    return <span className="text-[12.5px] text-g500">Not attached</span>;
  }
  return (
    <span className="text-[12.5px] text-g600">
      Used by {jobs.length} {jobs.length === 1 ? "job" : "jobs"}:{" "}
      {jobs.map((job, index) => (
        <span key={job.id}>
          {index > 0 ? ", " : ""}
          <Link href={`/admin/jobs/${job.id}`} className="text-accent-text hover:underline">
            {job.title}
          </Link>
        </span>
      ))}
    </span>
  );
}

export default function QuestionnairesIndexPage() {
  const router = useRouter();
  const [items, setItems] = useState<QuestionnaireListOut[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const narrow = useMediaQuery(NARROW_QUERY);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  const reload = useCallback(() => {
    questionnaires
      .list()
      .then(setItems)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to load questionnaires"),
      );
  }, []);
  useEffect(reload, [reload]);

  async function createEmpty() {
    setError(null);
    setBusy(true);
    try {
      const created = await questionnaires.create({
        name: `Untitled ${new Date().toISOString().slice(0, 10)}`,
      });
      router.push(`/admin/questionnaires/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create questionnaire");
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-[22px] font-semibold tracking-[-0.01em]">
            Questionnaires
          </h1>
          <p className="mt-1 text-[13px] text-g500">
            Curated ordered sets. Attach one to a job&apos;s assessment card to serve
            these questions instead of picking them by tags.
          </p>
        </div>
        <button
          type="button"
          onClick={createEmpty}
          disabled={busy}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-inverse pr-3 pl-2 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
        >
          <Plus aria-hidden className="h-[15px] w-[15px]" />
          {busy ? "…" : "New questionnaire"}
        </button>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}

      {items === null ? (
        <div aria-busy="true" className="space-y-2">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="h-14 animate-pulse rounded-lg bg-muted-fill" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 p-10 text-center">
          <ClipboardList aria-hidden className="h-6 w-6 text-g500" />
          <p className="text-sm text-g500">
            No questionnaires yet.{" "}
            <br />
            Create one to curate a fixed set of questions for a role.
          </p>
          <button
            type="button"
            onClick={createEmpty}
            disabled={busy}
            className="inline-flex h-8 items-center rounded-md bg-inverse px-3 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
          >
            {busy ? "…" : "Create the first"}
          </button>
        </div>
      ) : narrow ? (
        <ul aria-label="Questionnaires" className="space-y-2">
          {items.map((item) => (
            <li key={item.id} className="card px-4 py-2">
              <Link
                href={`/admin/questionnaires/${item.id}`}
                className="inline-flex min-h-10 items-center text-sm font-semibold [overflow-wrap:anywhere] hover:text-accent-text"
              >
                {item.name}
              </Link>
              {item.description ? (
                <p className="line-clamp-2 text-xs text-g500">{item.description}</p>
              ) : null}
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                <MixBar item={item} />
                <ContentsLine item={item} />
                {item.shuffle ? <ShuffleChip /> : null}
              </div>
              <p className="mt-1 flex flex-wrap gap-x-2 pb-1 text-[12.5px]">
                <UsedBy item={item} />
                <span aria-hidden className="text-g500">
                  ·
                </span>
                <span className="font-mono text-[11.5px] text-g500">
                  updated {relativeTime(item.updated_at, now)}
                </span>
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full text-[13.5px]">
            <thead>
              <tr className="border-b border-divider text-left text-[12.5px] font-medium text-g500">
                <th className="h-10 px-4 font-medium">Name</th>
                <th className="h-10 px-3 font-medium">Contents</th>
                <th className="h-10 px-3 font-medium">Used by</th>
                <th className="h-10 px-3 font-medium">Updated</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr
                  key={item.id}
                  className="border-b border-divider last:border-b-0 hover:bg-hover-fill"
                >
                  <td className="px-4 py-3 align-middle">
                    <Link
                      href={`/admin/questionnaires/${item.id}`}
                      className="font-semibold hover:text-accent-text"
                    >
                      {item.name}
                    </Link>
                    {item.description ? (
                      <p className="mt-0.5 truncate text-xs text-g500">{item.description}</p>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 align-middle">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <MixBar item={item} />
                      <ContentsLine item={item} />
                      {item.shuffle ? <ShuffleChip /> : null}
                    </div>
                  </td>
                  <td className="px-3 py-3 align-middle">
                    <UsedBy item={item} />
                  </td>
                  <td className="px-3 py-3 align-middle font-mono text-xs text-g500">
                    {relativeTime(item.updated_at, now)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
