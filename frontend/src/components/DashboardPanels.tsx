"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import {
  Activity,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  CirclePause,
  ClipboardList,
  Hourglass,
  Link2,
  ListChecks,
  ListTodo,
  MapPin,
  Plus,
  ShieldAlert,
  Timer,
  X,
  type LucideIcon,
} from "lucide-react";

import { Toast, type ToastMessage } from "@/components/Toast";

import {
  dashboard,
  type ActivityItem,
  type QueueItem,
  type QueueItemKind,
  type TaskItem,
  type TodayPanelData,
} from "@/lib/api";
import { activityCopy } from "@/lib/activity-copy";
import { formatAge, useLocale } from "@/lib/i18n/locale";
import { useReservedHeight } from "@/lib/reservedHeight";
import { relativeTime } from "@/lib/time";
import { useLoad } from "@/lib/useLoad";

/** Dashboard panels: Your queue (derived + manual tasks, the main column),
 * Today (this user's booked interviews) and the Activity feed. Each panel fetches
 * its own data and says so when it could not: a failed read is an error with
 * Try again, never the empty state. */

function timeOf(iso: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-"; // all-day events come as bare dates
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
}


const panelCls = "card flex min-h-[180px] flex-col p-4";
const headCls =
  "flex items-center gap-1.5 font-mono text-[11px] tracking-[0.08em] text-g500 uppercase";

function PanelSkeleton({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="mt-3 h-20 animate-pulse rounded-md bg-muted-fill"
    />
  );
}

function PanelError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="mt-3 text-[12.5px] text-g500">
      <p>{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-2 rounded-md border border-edge px-2.5 py-1 text-[12px] hover:bg-muted-fill/50"
      >
        Try again
      </button>
    </div>
  );
}

function loadToday(): Promise<TodayPanelData> {
  return dashboard.today(Intl.DateTimeFormat().resolvedOptions().timeZone);
}

/** `onCount` tells the page how many interviews today holds (null while the
 * read is loading or failed), for the summary line under the greeting. */
export function TodayPanel({ onCount }: { onCount?: (count: number | null) => void } = {}) {
  const { state, retry } = useLoad(loadToday);
  const count = state.status === "ready" ? state.data.events.length : null;
  useEffect(() => {
    onCount?.(count);
  }, [onCount, count]);
  // while the read is in flight the panel holds the height it had last time,
  // so the panels around it do not move when the list arrives
  const { ref, reserved } = useReservedHeight<HTMLElement>(
    "dashboard-today",
    state.status !== "loading",
    count,
  );

  return (
    <section
      ref={ref}
      className={panelCls}
      style={state.status === "loading" && reserved > 0 ? { minHeight: reserved } : undefined}
    >
      <h2 className={headCls}>
        <CalendarDays aria-hidden className="h-3.5 w-3.5" />
        Today
      </h2>
      {state.status === "loading" ? (
        <PanelSkeleton label="Loading today" />
      ) : state.status === "error" ? (
        <PanelError message="Couldn't load today's interviews." onRetry={retry} />
      ) : state.data.events.length === 0 ? (
        <p className="mt-3 text-[12.5px] text-g500">Nothing scheduled today.</p>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {state.data.events.map((event, index) => (
            <li key={index} className="flex items-start gap-2.5">
              <span className="mt-0.5 w-11 shrink-0 font-mono text-[11.5px] text-g500">
                {timeOf(event.start)}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium">{event.summary}</p>
                {event.location ? (
                  /^https?:\/\//i.test(event.location) ? (
                    <a
                      href={event.location}
                      className="inline-flex min-h-6 max-w-full items-center gap-1 text-[11.5px] text-accent-text hover:underline"
                    >
                      <Link2 aria-hidden className="h-3 w-3" />
                      {event.location.replace(/^https?:\/\//i, "")}
                    </a>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11.5px] text-g500">
                      <MapPin aria-hidden className="h-3 w-3" />
                      {event.location}
                    </span>
                  )
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** One icon per kind, so every row starts its text on the same line. */
const QUEUE_ICONS: Record<QueueItemKind, LucideIcon> = {
  "job-quiz": ListChecks,
  integrity: ShieldAlert,
  "extra-time": Timer,
  unbooked: CalendarClock,
  scorecard: ClipboardList,
  "scorecard-waiting": Hourglass,
  "role-stalled": CirclePause,
};

/** The icon column is reserved on every row: a kind this build does not
 * know yet keeps the column and shows no icon. */
function QueueIcon({ kind }: { kind: QueueItemKind }) {
  const Icon: LucideIcon | undefined = QUEUE_ICONS[kind];
  return (
    <span data-testid="queue-icon-slot" className="mt-0.5 flex h-3.5 w-3.5 shrink-0">
      {Icon ? (
        <Icon aria-hidden data-testid={`queue-icon-${kind}`} className="h-3.5 w-3.5 text-g500" />
      ) : null}
    </span>
  );
}

function loadTasks(): Promise<TaskItem[]> {
  return dashboard.tasks.list();
}

function loadQueue(): Promise<QueueItem[]> {
  return dashboard.queue.list().then((data) => data.items);
}

/** How many queue rows show before "Show all N". */
export const QUEUE_PREVIEW = 5;

type QueueEntry =
  | { key: string; waitingSince: string | null; item: QueueItem }
  | { key: string; waitingSince: string | null; task: TaskItem };

function waitStart(entry: QueueEntry): number {
  const time = entry.waitingSince ? new Date(entry.waitingSince).getTime() : Number.NaN;
  // no known start: after everything that has one
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

/** Longest wait first. The order is wait and nothing else: never a score,
 * never the kind of item. Entries that tie keep the order they came in. */
export function sortByWait<T extends QueueEntry>(entries: T[]): T[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => waitStart(a.entry) - waitStart(b.entry) || a.index - b.index)
    .map(({ entry }) => entry);
}

/** The queue has two sources: the backend's derived items and this user's
 * manual tasks, in one list ordered by how long each has waited. New
 * applicants per job are not rows here: the open roles board counts them.
 * The count and "All clear" wait for both; a failed source is named as
 * missing. The first few rows show; the rest sit behind "Show all N". */
export function QueuePanel() {
  const tasksLoad = useLoad(loadTasks);
  const queueLoad = useLoad(loadQueue);
  const [title, setTitle] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastSeq = useRef(0);
  // a dismiss, complete or undo that did not go through, said next to the list
  const [actionError, setActionError] = useState<string | null>(null);
  const listId = useId();

  const statuses = [queueLoad.state.status, tasksLoad.state.status];
  const loading = statuses.includes("loading");
  const failed = statuses.filter((status) => status === "error").length;
  const tasks = tasksLoad.state.status === "ready" ? tasksLoad.state.data : [];
  const queue = queueLoad.state.status === "ready" ? queueLoad.state.data : [];

  function retryFailed() {
    if (tasksLoad.state.status === "error") tasksLoad.retry();
    if (queueLoad.state.status === "error") queueLoad.retry();
  }

  /** The toast for a change that already left the list. `saved` is the
   * write behind it: Undo waits for it, so the two never race. */
  function offerUndo(
    text: string,
    saved: Promise<unknown>,
    undo: () => Promise<void>,
    failed: string,
  ) {
    toastSeq.current += 1;
    const id = toastSeq.current;
    setToast({
      id,
      text,
      action: {
        label: "Undo",
        run: async () => {
          try {
            await saved;
          } catch {
            return; // the write itself failed and said so: nothing to undo
          }
          try {
            await undo();
          } catch {
            setActionError(failed);
            setToast((current) => (current?.id === id ? null : current));
            return;
          }
          // said, not silent: the toast turns into a short confirmation
          toastSeq.current += 1;
          // even when a newer toast took its place: Undo was still on screen
          setToast({ id: toastSeq.current, text: "Restored" });
        },
      },
    });
    // the write failed: the row comes back, so there is nothing to undo
    saved.catch(() => setToast((current) => (current?.id === id ? null : current)));
  }

  function dismiss(item: QueueItem) {
    setActionError(null);
    queueLoad.update((current) => current.filter((q) => q.key !== item.key));
    const saved = dashboard.queue.dismiss(item.key);
    saved.catch(() => {
      setActionError("Couldn't dismiss that item. It is back in your queue.");
      queueLoad.reload();
    });
    offerUndo(
      "Item dismissed",
      saved,
      async () => {
        await dashboard.queue.restore(item.key);
        queueLoad.update((current) =>
          current.some((q) => q.key === item.key) ? current : [...current, item],
        );
      },
      "Couldn't bring that item back. It stays dismissed.",
    );
  }

  async function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    setTitle("");
    setActionError(null);
    try {
      const created = await dashboard.tasks.create(trimmed);
      if (tasksLoad.state.status === "ready") tasksLoad.update((current) => [...current, created]);
      else tasksLoad.reload();
    } catch {
      // the words go back into the box, so nothing typed is lost
      setTitle((current) => current || trimmed);
      setActionError("Couldn't add that task. Try again.");
      tasksLoad.reload();
    }
  }

  function complete(task: TaskItem) {
    setActionError(null);
    tasksLoad.update((current) => current.filter((t) => t.id !== task.id));
    const saved = dashboard.tasks.toggle(task.id, true);
    saved.catch(() => {
      setActionError("Couldn't mark that task done. It is back in your queue.");
      tasksLoad.reload();
    });
    offerUndo(
      "Task done",
      saved,
      async () => {
        await dashboard.tasks.toggle(task.id, false);
        tasksLoad.update((current) =>
          current.some((t) => t.id === task.id) ? current : [...current, task],
        );
      },
      "Couldn't reopen that task. It stays done.",
    );
  }

  const entries = sortByWait<QueueEntry>([
    ...queue.map((item) => ({ key: `q-${item.key}`, waitingSince: item.since, item })),
    ...tasks.map((task) => ({ key: `t-${task.id}`, waitingSince: task.created_at, task })),
  ]);
  const openCount = entries.length;
  const hiddenCount = Math.max(0, openCount - QUEUE_PREVIEW);
  const shown = showAll ? entries : entries.slice(0, QUEUE_PREVIEW);
  // the queue is as tall as its rows: while they load it holds the height it
  // had last time, so Today and the signals below do not move when they arrive
  const { ref, reserved } = useReservedHeight<HTMLElement>(
    "dashboard-queue",
    !loading,
    openCount,
  );

  return (
    <section
      ref={ref}
      className={panelCls}
      style={loading && reserved > 0 ? { minHeight: reserved } : undefined}
    >
      <h2 className={headCls}>
        <ListTodo aria-hidden className="h-3.5 w-3.5" />
        Your queue
        {!loading && failed === 0 ? (
          <span className="ml-auto normal-case tracking-normal text-g500">{openCount} open</span>
        ) : null}
      </h2>
      {loading ? (
        <PanelSkeleton label="Loading your queue" />
      ) : (
        <ul id={listId} className="mt-3 space-y-2">
          {shown.map((entry) =>
            "item" in entry ? (
              <li key={entry.key} className="flex items-start gap-2">
                <QueueIcon kind={entry.item.kind} />
                <Link href={entry.item.href} className="group min-w-0 flex-1 rounded-sm">
                  <p className="truncate text-[13px] font-medium group-hover:underline">
                    {entry.item.title}
                  </p>
                  <p className="truncate text-[11.5px] text-g500">
                    {entry.item.hint}
                    {entry.item.since ? (
                      <span className="font-mono text-[11px] text-g500">
                        {" · "}
                        {relativeTime(entry.item.since)}
                      </span>
                    ) : null}
                  </p>
                </Link>
                <button
                  type="button"
                  aria-label={`Dismiss: ${entry.item.title}`}
                  onClick={() => dismiss(entry.item)}
                  className="-mr-1.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-g500 hover:bg-muted-fill/50 hover:text-strong"
                >
                  <X aria-hidden className="h-3.5 w-3.5" />
                </button>
              </li>
            ) : (
              <li key={entry.key}>
                {/* the whole row ticks the box: a 32px tall target, not a 13px one */}
                <label className="-mx-1.5 flex min-h-8 cursor-pointer items-start gap-2 rounded-md px-1.5 py-1 hover:bg-muted-fill/50">
                  <input
                    type="checkbox"
                    aria-label={`Done: ${entry.task.title}`}
                    checked={false}
                    onChange={() => complete(entry.task)}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer"
                  />
                  <span className="block min-w-0">
                    <span className="block text-[13px] font-medium">{entry.task.title}</span>
                    {entry.task.note ? (
                      <span className="block text-[11.5px] text-g500">{entry.task.note}</span>
                    ) : null}
                  </span>
                </label>
              </li>
            ),
          )}
          {failed === 0 && openCount === 0 ? (
            <li className="text-[12.5px] text-g500">All clear - nothing waiting on you.</li>
          ) : null}
        </ul>
      )}
      {!loading && hiddenCount > 0 ? (
        <button
          type="button"
          aria-expanded={showAll}
          aria-controls={listId}
          onClick={() => setShowAll((current) => !current)}
          className="mt-2 inline-flex h-8 items-center self-start rounded-md border border-edge px-2.5 text-[12px] hover:bg-muted-fill/50"
        >
          {showAll ? `Show first ${QUEUE_PREVIEW}` : `Show all ${openCount}`}
        </button>
      ) : null}
      {!loading && failed > 0 ? (
        <PanelError
          message={
            failed === statuses.length
              ? "Couldn't load your queue."
              : "Couldn't load part of your queue. There may be more waiting on you."
          }
          onRetry={retryFailed}
        />
      ) : null}
      {actionError ? (
        <p role="alert" className="mt-2 text-[12.5px] text-g600">
          {actionError}
        </p>
      ) : null}
      <form onSubmit={add} className="mt-auto flex items-center gap-1.5 pt-3">
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Add a task…"
          aria-label="Add a task"
          maxLength={200}
          className="h-8 w-full rounded-md border border-edge bg-surface px-2.5 text-[12.5px] placeholder:text-g500"
        />
        <button
          type="submit"
          aria-label="Add task"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-edge hover:bg-muted-fill/50"
        >
          <Plus aria-hidden className="h-4 w-4" />
        </button>
      </form>
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </section>
  );
}

/** How long the Activity card waits before it gives up on the feed and offers
 * a retry instead of a skeleton that never resolves. */
export const ACTIVITY_TIMEOUT_MS = 10_000;

/** How many feed rows show before "View all". */
export const ACTIVITY_PREVIEW = 8;

type ActivityState =
  | { status: "loading" }
  | { status: "ready"; items: ActivityItem[] }
  | { status: "error" };

/** Below `lg` the feed starts collapsed behind its heading (the queue and the
 * open roles come first on a phone); from `lg` up it is always open and the
 * toggle is not rendered. The newest few rows show; "View all" opens the rest
 * of what was fetched in place. A long row wraps to two lines, it is never
 * cut mid-word on one. */
export function ActivityPanel() {
  const { t } = useLocale();
  const [showAll, setShowAll] = useState(false);
  const listId = useId();
  const [state, setState] = useState<ActivityState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  const bodyId = useId();

  useEffect(() => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      setState({ status: "error" });
    }, ACTIVITY_TIMEOUT_MS);
    dashboard
      .activity()
      .then((items) => {
        if (settled) return;
        settled = true;
        setState({ status: "ready", items: Array.isArray(items) ? items : [] });
      })
      .catch(() => {
        if (settled) return;
        settled = true;
        setState({ status: "error" });
      })
      .finally(() => clearTimeout(timer));
    return () => {
      settled = true;
      clearTimeout(timer);
    };
  }, [attempt]);
  // the body holds its last height while the feed loads; on a phone it is
  // hidden until opened and measures 0, so nothing is reserved there
  const { ref: bodyRef, reserved } = useReservedHeight<HTMLDivElement>(
    "dashboard-activity",
    state.status !== "loading",
    state.status === "ready" ? state.items.length : state.status,
  );

  return (
    <section className={`${panelCls} ${open ? "" : "max-lg:min-h-0"}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className={headCls}>
          <Activity aria-hidden className="h-3.5 w-3.5" />
          Activity
        </h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((current) => !current)}
          className="-my-1.5 inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12px] text-g600 hover:bg-muted-fill/50 lg:hidden"
        >
          {open ? "Hide activity" : "Show activity"}
          <ChevronDown
            aria-hidden
            className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>
      </div>
      <div
        ref={bodyRef}
        id={bodyId}
        className={open ? undefined : "max-lg:hidden"}
        style={state.status === "loading" && reserved > 0 ? { minHeight: reserved } : undefined}
      >
        {state.status === "loading" ? (
          <div
            role="status"
            aria-busy="true"
            aria-label="Loading activity"
            className="mt-3 h-20 animate-pulse rounded-md bg-muted-fill"
          />
        ) : state.status === "error" ? (
          <div className="mt-3 text-[12.5px] text-g500">
            <p>Couldn&apos;t load recent activity.</p>
            <button
              type="button"
              onClick={() => {
                setState({ status: "loading" });
                setAttempt((n) => n + 1);
              }}
              className="mt-2 rounded-md border border-edge px-2.5 py-1 text-[12px] hover:bg-muted-fill/50"
            >
              Try again
            </button>
          </div>
        ) : state.items.length === 0 ? (
          <p className="mt-3 text-[12.5px] text-g500">
            No activity yet. New applications, assessments and stage changes show up here.
          </p>
        ) : (
          <>
            <ul id={listId} className="mt-3 space-y-2">
              {(showAll ? state.items : state.items.slice(0, ACTIVITY_PREVIEW)).map((item) => (
                <li key={item.id} className="flex items-baseline justify-between gap-2">
                  <p className="line-clamp-2 min-w-0 text-[12.5px] leading-[1.35] break-words">
                    {activityCopy(item)}
                  </p>
                  <span className="shrink-0 font-mono text-[11px] text-g500">
                    {formatAge(t, item.created_at)}
                  </span>
                </li>
              ))}
            </ul>
            {state.items.length > ACTIVITY_PREVIEW ? (
              <button
                type="button"
                aria-expanded={showAll}
                aria-controls={listId}
                onClick={() => setShowAll((current) => !current)}
                className="mt-2 inline-flex h-8 items-center rounded-md border border-edge px-2.5 text-[12px] hover:bg-muted-fill/50"
              >
                {showAll ? `Show latest ${ACTIVITY_PREVIEW}` : "View all"}
              </button>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
