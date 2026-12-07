"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";

import {
  Activity,
  CalendarDays,
  ChevronDown,
  CirclePause,
  ClipboardList,
  Hourglass,
  Link2,
  ListTodo,
  MapPin,
  Plus,
  X,
} from "lucide-react";

import {
  dashboard,
  type ActivityItem,
  type QueueItem,
  type QueueItemKind,
  type TaskItem,
  type TodayPanelData,
} from "@/lib/api";
import { relativeTime, shortTime } from "@/lib/time";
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

  return (
    <section className={panelCls}>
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
                      className="inline-flex items-center gap-1 text-[11.5px] text-accent-text hover:underline"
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

/** Scorecard and role-stalled entries carry an icon; the other derived kinds render without one. */
function queueIcon(kind: QueueItemKind) {
  switch (kind) {
    case "scorecard":
      return (
        <ClipboardList
          aria-hidden
          data-testid="queue-icon-scorecard"
          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-g500"
        />
      );
    case "scorecard-waiting":
      return (
        <Hourglass
          aria-hidden
          data-testid="queue-icon-scorecard-waiting"
          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-g500"
        />
      );
    case "role-stalled":
      return (
        <CirclePause
          aria-hidden
          data-testid="queue-icon-role-stalled"
          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-g500"
        />
      );
    default:
      return null;
  }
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

  async function dismiss(item: QueueItem) {
    queueLoad.update((current) => current.filter((q) => q.key !== item.key));
    try {
      await dashboard.queue.dismiss(item.key);
    } catch {
      queueLoad.reload();
    }
  }

  async function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    setTitle("");
    try {
      const created = await dashboard.tasks.create(trimmed);
      if (tasksLoad.state.status === "ready") tasksLoad.update((current) => [...current, created]);
      else tasksLoad.reload();
    } catch {
      tasksLoad.reload();
    }
  }

  async function complete(task: TaskItem) {
    tasksLoad.update((current) => current.filter((t) => t.id !== task.id));
    try {
      await dashboard.tasks.toggle(task.id, true);
    } catch {
      tasksLoad.reload();
    }
  }

  const entries = sortByWait<QueueEntry>([
    ...queue.map((item) => ({ key: `q-${item.key}`, waitingSince: item.since, item })),
    ...tasks.map((task) => ({ key: `t-${task.id}`, waitingSince: task.created_at, task })),
  ]);
  const openCount = entries.length;
  const hiddenCount = Math.max(0, openCount - QUEUE_PREVIEW);
  const shown = showAll ? entries : entries.slice(0, QUEUE_PREVIEW);

  return (
    <section className={panelCls}>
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
                {queueIcon(entry.item.kind)}
                <Link href={entry.item.href} className="group min-w-0 flex-1">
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
                  className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-g500 hover:bg-muted-fill/50 hover:text-strong"
                >
                  <X aria-hidden className="h-3.5 w-3.5" />
                </button>
              </li>
            ) : (
              <li key={entry.key} className="flex items-start gap-2">
                <input
                  type="checkbox"
                  aria-label={`Done: ${entry.task.title}`}
                  checked={false}
                  onChange={() => complete(entry.task)}
                  className="mt-0.5"
                />
                <div className="min-w-0">
                  <p className="text-[13px] font-medium">{entry.task.title}</p>
                  {entry.task.note ? (
                    <p className="text-[11.5px] text-g500">{entry.task.note}</p>
                  ) : null}
                </div>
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
      <form onSubmit={add} className="mt-auto flex items-center gap-1.5 pt-3">
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Add a task…"
          aria-label="Add a task"
          maxLength={200}
          className="h-8 w-full rounded-md border border-edge bg-surface px-2.5 text-[12.5px] outline-none focus:border-accent"
        />
        <button
          type="submit"
          aria-label="Add task"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-edge hover:bg-muted-fill/50"
        >
          <Plus aria-hidden className="h-4 w-4" />
        </button>
      </form>
    </section>
  );
}

function candidates(count: unknown): string {
  const n = Number(count) || 0;
  return `${n} candidate${n === 1 ? "" : "s"}`;
}

function activityCopy(item: ActivityItem): string {
  const p = item.payload;
  switch (item.type) {
    case "application.received":
      return `${String(p.candidate ?? "Someone")} applied - ${String(p.job ?? "a job")}`;
    case "stage.changed":
      return `${item.actor_email ?? "Someone"} moved a candidate from ${String(p.from)} to ${String(p.to)}`;
    case "applications.bulk_moved":
      return `${item.actor_email ?? "Someone"} moved ${candidates(p.count)} to ${String(p.to)}`;
    case "applications.imported": {
      const skipped = (Number(p.duplicates) || 0) + (Number(p.invalid) || 0);
      const into = String(p.job ?? "a job");
      return (
        `${item.actor_email ?? "Someone"} imported ${candidates(p.count)} into ${into}` +
        (skipped > 0 ? ` (${skipped} skipped)` : "")
      );
    }
    case "job.auto_closed":
      return `${String(p.job ?? "A job")} closed automatically after its closes-on day`;
    case "tenant.suspended":
      return `Workspace suspended by the instance operator: ${String(p.reason ?? "")}`.replace(
        /: $/,
        "",
      );
    case "tenant.unsuspended":
      return "Workspace restored by the instance operator";
    case "tenant.exported":
      return "Workspace data exported by the instance operator";
    case "tenant.plan_overridden": {
      const parts: string[] = [];
      if (p.plan !== p.previous) {
        parts.push(p.plan ? `Plan set to ${String(p.plan)}` : "Plan override removed");
      }
      if (p.trial_ended) parts.push(parts.length ? "trial ended" : "Trial ended");
      return `${parts.join(", ") || "Plan updated"} by the instance operator`;
    }
    case "tenant.impersonation_started": {
      const until = shortTime(p.expires_at);
      return (
        `The instance operator viewed the workspace as ${String(p.user ?? "a user")}` +
        ` (read-only${until ? `, until ${until}` : ""})`
      );
    }
    case "tenant.impersonation_ended":
      return `The instance operator stopped viewing the workspace as ${String(p.user ?? "a user")}`;
    case "applications.bulk_rejected":
      return `${item.actor_email ?? "Someone"} rejected ${candidates(p.count)}`;
    case "quiz.finished": {
      const score = typeof p.score === "number" ? ` - ${Math.round(p.score * 100)}%` : "";
      return `Assessment completed${score}`;
    }
    case "quiz.reissued":
      return `${item.actor_email ?? "Someone"} re-issued an assessment`;
    case "quiz.extra_time":
      return Number(p.time_multiplier) > 1
        ? `${item.actor_email ?? "Someone"} granted ${String(p.time_multiplier)}x quiz time`
        : `${item.actor_email ?? "Someone"} removed a quiz extra-time grant`;
    case "interview.requested":
      return `Interview invite sent (${String(p.interviewer ?? "")})`.replace(" ()", "");
    case "interview.booked":
      return "Interview booked by the candidate";
    case "interview.cancelled":
      return "Interview cancelled";
    case "quota.exceeded":
      return `Usage limit reached: ${String(p.scope ?? "")} (limit ${String(p.limit ?? "")})`;
    case "candidate.erased":
      return `Candidate data erased (${Number(p.applications) || 0} application(s))`;
    case "candidate.email_updated":
      return `${item.actor_email ?? "Someone"} corrected a candidate's email`;
    case "candidate.data_requested":
      return "A candidate asked for a copy of their data";
    case "cv.replaced":
      return "A candidate replaced a CV the virus scanner flagged";
    case "candidate.deletion_requested":
      return "A candidate asked for their data to be deleted";
    case "user.anonymized":
      return `${item.actor_email ?? "Someone"} removed a teammate's account`;
    case "user.removed":
      return `${item.actor_email ?? "Someone"} removed a teammate from the company`;
    case "user.left":
      return `${item.actor_email ?? "Someone"} left the company`;
    case "api_key.created":
      return `${item.actor_email ?? "Someone"} created API key ${String(p.name ?? "")} (${String(p.scope ?? "")})`;
    case "api_key.revoked":
      return `${item.actor_email ?? "Someone"} revoked API key ${String(p.name ?? "")}`;
    case "webhook.created":
      return `${item.actor_email ?? "Someone"} added webhook ${String(p.name ?? "")}`;
    case "webhook.deleted":
      return `${item.actor_email ?? "Someone"} removed webhook ${String(p.name ?? "")}`;
    case "applications.exported":
      return `${item.actor_email ?? "Someone"} exported ${Number(p.rows) || 0} applicant(s) as ${String(p.format ?? "").toUpperCase()}`;
    case "access_log.exported":
      return `${item.actor_email ?? "Someone"} exported the access log (${Number(p.rows) || 0} row(s))`;
    case "retention.purged":
      return `Retention purge removed ${Number(p.applications) || 0} application(s)`;
    default:
      return item.type;
  }
}

/** How long the Activity card waits before it gives up on the feed and offers
 * a retry instead of a skeleton that never resolves. */
export const ACTIVITY_TIMEOUT_MS = 10_000;

type ActivityState =
  | { status: "loading" }
  | { status: "ready"; items: ActivityItem[] }
  | { status: "error" };

/** Below `lg` the feed starts collapsed behind its heading (the queue and the
 * open roles come first on a phone); from `lg` up it is always open and the
 * toggle is not rendered. */
export function ActivityPanel() {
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
      <div id={bodyId} className={open ? undefined : "max-lg:hidden"}>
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
          <ul className="mt-3 space-y-2">
            {state.items.map((item) => (
              <li key={item.id} className="flex items-baseline justify-between gap-2">
                <p className="min-w-0 truncate text-[12.5px]">{activityCopy(item)}</p>
                <span className="shrink-0 font-mono text-[11px] text-g500">
                  {relativeTime(item.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
