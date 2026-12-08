"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type MouseEvent, useCallback, useEffect, useState } from "react";

import { ClipboardList, Loader2, Plus, Shuffle } from "lucide-react";

import {
  QuestionnaireDeleteDialog,
  type QuestionnaireDeleteRequest,
  jobsFromRefusal,
} from "@/components/QuestionnaireDeleteDialog";
import { Menu, MenuContent, MenuDotsTrigger, MenuItem } from "@/components/ui/menu";
import { questionnaires, type QuestionnaireListOut } from "@/lib/api";
import { relativeTime } from "@/lib/time";
import { useMediaQuery } from "@/lib/use-media-query";

/** Questionnaire index - the D4 companion to the question library. The whole
 * row opens the builder (screen 16); its name link is the one tab stop, and
 * the row draws an inset ring while that link has keyboard focus. The row
 * menu adds Duplicate and Delete; Delete follows the in-use rule of the
 * builder (refused while any job uses the set, and the dialog names them).
 * Below `sm` the table becomes stacked cards, since a 481px table clipped the
 * trailing columns on phones.
 *
 * Each row says what the set serves today, not what it stores: the server
 * counts refs that resolve to an active, unblocked question (the quiz
 * engine's filter), so a set whose refs went stale shows "10 of 11 active"
 * and a set with nothing to serve is flagged instead of looking usable. */

const NARROW_QUERY = "(max-width: 639.98px)";

/** The builder opens a just-made set with its name focused and selected. */
function builderHref(id: string, fresh = false): string {
  return `/admin/questionnaires/${id}${fresh ? "?new=1" : ""}`;
}

/** A click on a row opens it, unless it landed on something that acts on its
 * own (a job link, the menu, a menu item portalled out of the row). */
function isOwnTarget(event: MouseEvent<HTMLElement>): boolean {
  const target = event.target as Element | null;
  const control = target?.closest("a, button, [role='menuitem'], [role='menu']");
  return Boolean(control) || !event.currentTarget.contains(target);
}

const ROW_RING =
  "has-[a[data-row]:focus-visible]:outline-2 has-[a[data-row]:focus-visible]:-outline-offset-2 has-[a[data-row]:focus-visible]:outline-(--focus-ring)";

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

function RowMenu({
  item,
  onDuplicate,
  onDelete,
}: {
  item: QuestionnaireListOut;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  return (
    <Menu>
      <MenuDotsTrigger label={`Actions for ${item.name}`} />
      <MenuContent>
        <MenuItem asChild>
          <Link href={builderHref(item.id)}>Open</Link>
        </MenuItem>
        <MenuItem onSelect={onDuplicate}>Duplicate</MenuItem>
        <MenuItem onSelect={onDelete} className="text-danger">
          Delete
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

/** The primary button's busy state keeps its words and adds a spinner. */
function BusyIcon({ busy }: { busy: boolean }) {
  return busy ? (
    <Loader2 aria-hidden className="h-[15px] w-[15px] animate-spin" />
  ) : (
    <Plus aria-hidden className="h-[15px] w-[15px]" />
  );
}

export default function QuestionnairesIndexPage() {
  const router = useRouter();
  const [items, setItems] = useState<QuestionnaireListOut[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    request: QuestionnaireDeleteRequest;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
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
      .catch(() => setLoadFailed(true));
  }, []);
  useEffect(reload, [reload]);

  function retry() {
    setLoadFailed(false);
    reload();
  }

  async function createEmpty() {
    setError(null);
    setBusy(true);
    try {
      const created = await questionnaires.create({
        name: `Untitled ${new Date().toISOString().slice(0, 10)}`,
      });
      router.push(builderHref(created.id, true));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create questionnaire");
      setBusy(false);
    }
  }

  /** A copy with the same refs, description and order; it opens in the
   * builder with its name selected, ready to rename. */
  async function duplicate(item: QuestionnaireListOut) {
    setError(null);
    setBusy(true);
    try {
      const created = await questionnaires.create({
        name: `${item.name} (copy)`,
        description: item.description,
        shuffle: item.shuffle,
        question_refs: [...item.question_refs],
      });
      router.push(builderHref(created.id, true));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to duplicate questionnaire");
      setBusy(false);
    }
  }

  function askDelete(item: QuestionnaireListOut) {
    setError(null);
    setDeleteTarget({ id: item.id, request: { name: item.name, jobs: item.used_by } });
  }

  async function handleDelete() {
    if (!deleteTarget || deleting) return;
    const { id } = deleteTarget;
    setDeleting(true);
    try {
      await questionnaires.delete(id);
      setItems((current) => current?.filter((row) => row.id !== id) ?? current);
      setDeleteTarget(null);
    } catch (err) {
      const jobs = jobsFromRefusal(err);
      if (jobs) {
        // a job was attached since the list loaded: the dialog names it
        setItems(
          (current) =>
            current?.map((row) => (row.id === id ? { ...row, used_by: jobs } : row)) ?? current,
        );
        setDeleteTarget((current) =>
          current ? { ...current, request: { ...current.request, jobs } } : current,
        );
      } else {
        setDeleteTarget(null);
        setError(err instanceof Error ? err.message : "Delete failed");
      }
    } finally {
      setDeleting(false);
    }
  }

  function openRow(event: MouseEvent<HTMLElement>, id: string) {
    if (isOwnTarget(event)) return;
    router.push(builderHref(id));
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
          aria-busy={busy || undefined}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-inverse pr-3 pl-2 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
        >
          <BusyIcon busy={busy} />
          New questionnaire
        </button>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}

      {items === null && loadFailed ? (
        <div role="alert" className="card flex flex-col items-start gap-2 px-5 py-4 text-sm">
          <p className="text-danger">Couldn&apos;t load questionnaires.</p>
          <button
            type="button"
            onClick={retry}
            className="rounded-md border border-edge px-2.5 py-1 text-[12px] text-g700 hover:bg-muted-fill/50"
          >
            Try again
          </button>
        </div>
      ) : items === null ? (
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
            aria-busy={busy || undefined}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-inverse px-3 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
          >
            {busy ? <Loader2 aria-hidden className="h-[15px] w-[15px] animate-spin" /> : null}
            Create the first
          </button>
        </div>
      ) : narrow ? (
        <ul aria-label="Questionnaires" className="space-y-2">
          {items.map((item) => (
            <li
              key={item.id}
              onClick={(event) => openRow(event, item.id)}
              className={`card cursor-pointer py-2 pr-2 pl-4 hover:bg-hover-fill ${ROW_RING}`}
            >
              <div className="flex items-start gap-2">
                <Link
                  href={builderHref(item.id)}
                  data-row
                  className="inline-flex min-h-10 min-w-0 flex-1 items-center text-sm font-semibold [overflow-wrap:anywhere] outline-none hover:text-accent-text"
                >
                  {item.name}
                </Link>
                <div className="pt-1.5">
                  <RowMenu
                    item={item}
                    onDuplicate={() => duplicate(item)}
                    onDelete={() => askDelete(item)}
                  />
                </div>
              </div>
              {item.description ? (
                <p title={item.description} className="line-clamp-2 pr-2 text-xs text-g500">
                  {item.description}
                </p>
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
                <th className="h-10 w-12 px-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr
                  key={item.id}
                  onClick={(event) => openRow(event, item.id)}
                  className={`cursor-pointer border-b border-divider last:border-b-0 hover:bg-hover-fill ${ROW_RING}`}
                >
                  <td className="px-4 py-3 align-middle">
                    <Link
                      href={builderHref(item.id)}
                      data-row
                      className="font-semibold outline-none hover:text-accent-text"
                    >
                      {item.name}
                    </Link>
                    {item.description ? (
                      <p title={item.description} className="mt-0.5 truncate text-xs text-g500">
                        {item.description}
                      </p>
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
                  <td className="px-2 py-3 text-right align-middle">
                    <RowMenu
                      item={item}
                      onDuplicate={() => duplicate(item)}
                      onDelete={() => askDelete(item)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <QuestionnaireDeleteDialog
        request={deleteTarget?.request ?? null}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </section>
  );
}
