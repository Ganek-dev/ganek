import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { dashboard, type TaskItem } from "@/lib/api";
import { shortTime } from "@/lib/time";

import { TOAST_MS } from "./Toast";

import {
  ACTIVITY_PREVIEW,
  ACTIVITY_TIMEOUT_MS,
  ActivityPanel,
  QUEUE_PREVIEW,
  QueuePanel,
  TodayPanel,
} from "./DashboardPanels";

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    dashboard: {
      activity: vi.fn(),
      today: vi.fn(),
      tasks: { list: vi.fn(), create: vi.fn(), toggle: vi.fn(), remove: vi.fn() },
      queue: { list: vi.fn(), dismiss: vi.fn(), restore: vi.fn() },
    },
  };
});

const mocked = vi.mocked(dashboard, true);

function task(id: string, title: string, created_at: string): TaskItem {
  return {
    id,
    title,
    note: "",
    due_date: null,
    done_at: null,
    assignee_user_id: null,
    created_by: "u1",
    created_at,
  };
}

describe("TodayPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders booked interviews with their location", async () => {
    mocked.today.mockResolvedValue({
      events: [
        {
          start: "2026-08-08T11:00:00+02:00",
          summary: "Intro call - Marta Vidal",
          location: "https://teams.example/room-2",
        },
        { start: "2026-08-08T14:00:00+02:00", summary: "Panel - Jonas Weber", location: "Room 2" },
      ],
    });
    render(<TodayPanel />);
    expect(await screen.findByText("Intro call - Marta Vidal")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /teams\.example/ })).toHaveAttribute(
      "href",
      "https://teams.example/room-2",
    );
    // a 24px tall target, not the 17px of its text line
    expect(screen.getByRole("link", { name: /teams\.example/ }).className).toContain("min-h-6");
    expect(screen.getByText("Room 2")).toBeInTheDocument();
    expect(screen.queryByText(/Google/)).not.toBeInTheDocument();
  });

  it("reports how many interviews today holds, and nothing while it does not know", async () => {
    mocked.today.mockRejectedValueOnce(new Error("offline"));
    mocked.today.mockResolvedValue({
      events: [
        { start: "2026-08-08T11:00:00+02:00", summary: "Intro call - Marta Vidal", location: "" },
        { start: "2026-08-08T14:00:00+02:00", summary: "Panel - Jonas Weber", location: "" },
      ],
    });
    const onCount = vi.fn();
    render(<TodayPanel onCount={onCount} />);
    // a failed read is unknown, never zero
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByText("Panel - Jonas Weber");
    expect(onCount).toHaveBeenLastCalledWith(2);
    expect(onCount.mock.calls.map(([count]) => count)).not.toContain(0);
  });

  it("says so when nothing is scheduled, without any connect prompt", async () => {
    mocked.today.mockResolvedValue({ events: [] });
    render(<TodayPanel />);
    expect(await screen.findByText("Nothing scheduled today.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Connect/ })).not.toBeInTheDocument();
  });

  it("says it could not load instead of claiming an empty day, and retries", async () => {
    mocked.today.mockRejectedValueOnce(new Error("Internal Server Error"));
    mocked.today.mockResolvedValue({
      events: [{ start: "2026-08-08T14:00:00+02:00", summary: "Panel - Jonas Weber", location: "Room 2" }],
    });
    render(<TodayPanel />);
    expect(await screen.findByText("Couldn't load today's interviews.")).toBeInTheDocument();
    expect(screen.queryByText("Nothing scheduled today.")).not.toBeInTheDocument();
    expect(screen.queryByText(/Internal Server Error/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Panel - Jonas Weber")).toBeInTheDocument();
    expect(mocked.today).toHaveBeenCalledTimes(2);
  });

  it("gives up on a request that never answers", async () => {
    vi.useFakeTimers();
    try {
      mocked.today.mockReturnValue(new Promise(() => {}));
      render(<TodayPanel />);
      expect(screen.getByRole("status", { name: "Loading today" })).toBeInTheDocument();
      await act(async () => {
        vi.advanceTimersByTime(ACTIVITY_TIMEOUT_MS);
      });
      expect(screen.getByText("Couldn't load today's interviews.")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

const QUEUE_ITEMS = [
  {
    key: "job-quiz:j2",
    kind: "job-quiz" as const,
    title: "Add a quiz to SRE",
    hint: "Published without screening",
    href: "/admin/jobs/j2",
    since: null,
  },
  {
    key: "integrity:a1",
    kind: "integrity" as const,
    title: "Review quiz flags: Marta Vidal",
    hint: "SRE · left the tab 3x (~40s)",
    href: "/admin/applicants?selected=app1",
    since: "2026-10-21T08:00:00Z",
  },
  {
    key: "unbooked:i1",
    kind: "unbooked" as const,
    title: "Awaiting booking: Tomas Hruby",
    hint: "SRE · Hiring manager interview",
    href: "/admin/applicants?selected=app2",
    since: "2026-10-20T08:00:00Z",
  },
];

describe("QueuePanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.tasks.list.mockResolvedValue([]);
    mocked.queue.list.mockResolvedValue({ items: [] });
  });

  it("lists the backend's derived items with links into the admin screens", async () => {
    mocked.queue.list.mockResolvedValue({ items: QUEUE_ITEMS });
    render(<QueuePanel />);
    expect(await screen.findByText("Add a quiz to SRE")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Add a quiz to SRE/ })).toHaveAttribute(
      "href",
      "/admin/jobs/j2",
    );
    expect(screen.getByRole("link", { name: /Review quiz flags: Marta Vidal/ })).toHaveAttribute(
      "href",
      "/admin/applicants?selected=app1",
    );
    expect(screen.getByRole("link", { name: /Awaiting booking: Tomas Hruby/ })).toHaveAttribute(
      "href",
      "/admin/applicants?selected=app2",
    );
    expect(screen.getByText("3 open")).toBeInTheDocument();
  });

  it("dismisses a derived item optimistically and tells the backend", async () => {
    mocked.queue.list.mockResolvedValue({ items: QUEUE_ITEMS });
    mocked.queue.dismiss.mockResolvedValue(undefined);
    render(<QueuePanel />);
    await screen.findByText("Add a quiz to SRE");
    await userEvent.click(screen.getByRole("button", { name: "Dismiss: Add a quiz to SRE" }));
    expect(screen.queryByText("Add a quiz to SRE")).not.toBeInTheDocument();
    expect(mocked.queue.dismiss).toHaveBeenCalledWith("job-quiz:j2");
    expect(screen.getByText("2 open")).toBeInTheDocument();
  });

  it("reloads the queue when a dismissal fails", async () => {
    mocked.queue.list.mockResolvedValue({ items: [QUEUE_ITEMS[0]] });
    mocked.queue.dismiss.mockRejectedValue(new Error("boom"));
    render(<QueuePanel />);
    await screen.findByText("Add a quiz to SRE");
    await userEvent.click(screen.getByRole("button", { name: "Dismiss: Add a quiz to SRE" }));
    await waitFor(() => expect(mocked.queue.list).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Add a quiz to SRE")).toBeInTheDocument();
    // said in words next to the list, and nothing left to undo
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn't dismiss that item. It is back in your queue.",
    );
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  it("offers Undo after a dismissal and restores the item", async () => {
    mocked.queue.list.mockResolvedValue({ items: QUEUE_ITEMS });
    mocked.queue.dismiss.mockResolvedValue(undefined);
    mocked.queue.restore.mockResolvedValue(undefined);
    render(<QueuePanel />);
    await screen.findByText("Add a quiz to SRE");
    await userEvent.click(screen.getByRole("button", { name: "Dismiss: Add a quiz to SRE" }));
    expect(screen.queryByText("Add a quiz to SRE")).not.toBeInTheDocument();
    expect(screen.getByText("Item dismissed")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(mocked.queue.restore).toHaveBeenCalledWith("job-quiz:j2");
    expect(await screen.findByText("Add a quiz to SRE")).toBeInTheDocument();
    expect(screen.getByText("3 open")).toBeInTheDocument();
    expect(screen.queryByText("Item dismissed")).not.toBeInTheDocument();
    // the undo is said, not silent
    expect(screen.getByRole("status")).toHaveTextContent("Restored");
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    // one read: the item came back from what the page already had
    expect(mocked.queue.list).toHaveBeenCalledTimes(1);
  });

  it("says so when Undo does not go through", async () => {
    mocked.queue.list.mockResolvedValue({ items: [QUEUE_ITEMS[0]] });
    mocked.queue.dismiss.mockResolvedValue(undefined);
    mocked.queue.restore.mockRejectedValue(new Error("offline"));
    render(<QueuePanel />);
    await screen.findByText("Add a quiz to SRE");
    await userEvent.click(screen.getByRole("button", { name: "Dismiss: Add a quiz to SRE" }));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't bring that item back. It stays dismissed.",
    );
    expect(screen.queryByText("Add a quiz to SRE")).not.toBeInTheDocument();
  });

  it("takes the Undo offer away after the shared undo window", async () => {
    expect(TOAST_MS).toBe(8000);
    mocked.queue.list.mockResolvedValue({ items: [QUEUE_ITEMS[0]] });
    mocked.queue.dismiss.mockResolvedValue(undefined);
    render(<QueuePanel />);
    await screen.findByText("Add a quiz to SRE");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await user.click(screen.getByRole("button", { name: "Dismiss: Add a quiz to SRE" }));
      expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(TOAST_MS + 50);
      });
      expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives dismiss and the task checkbox a 32px target and every row an icon column", async () => {
    mocked.queue.list.mockResolvedValue({ items: QUEUE_ITEMS });
    mocked.tasks.list.mockResolvedValue([task("t1", "Call Marta", "2026-08-08T10:00:00Z")]);
    render(<QueuePanel />);
    await screen.findByText("Add a quiz to SRE");
    const dismiss = screen.getByRole("button", { name: "Dismiss: Add a quiz to SRE" });
    expect(dismiss.className).toContain("h-8 w-8");
    // the whole task row is the checkbox's label
    const box = screen.getByLabelText("Done: Call Marta");
    const row = box.closest("label");
    expect(row).not.toBeNull();
    expect(row!.className).toContain("min-h-8");
    expect(row).toHaveTextContent("Call Marta");
    // one reserved icon slot per derived row, each with an icon
    const slots = screen.getAllByTestId("queue-icon-slot");
    expect(slots).toHaveLength(QUEUE_ITEMS.length);
    for (const slot of slots) expect(slot.querySelector("svg")).not.toBeNull();
    // the placeholder is body-grey, not the 50% default
    expect(screen.getByLabelText("Add a task").className).toContain("placeholder:text-g500");
    expect(screen.getByLabelText("Add a task").className).not.toContain("outline-none");
  });

  it("ticks the task when its title is clicked, and Undo reopens it", async () => {
    const call = task("t1", "Call Marta", "2026-08-08T10:00:00Z");
    mocked.tasks.list.mockResolvedValue([call]);
    mocked.tasks.toggle.mockResolvedValue(call);
    render(<QueuePanel />);
    await userEvent.click(await screen.findByText("Call Marta"));
    expect(mocked.tasks.toggle).toHaveBeenCalledWith("t1", true);
    expect(screen.queryByText("Call Marta")).not.toBeInTheDocument();
    expect(screen.getByText("Task done")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(mocked.tasks.toggle).toHaveBeenLastCalledWith("t1", false);
    expect(await screen.findByText("Call Marta")).toBeInTheDocument();
    expect(screen.getByText("Restored")).toBeInTheDocument();
  });

  it("keeps the typed words and says so when a task cannot be added", async () => {
    mocked.tasks.create.mockRejectedValue(new Error("offline"));
    render(<QueuePanel />);
    const input = await screen.findByLabelText("Add a task");
    await userEvent.type(input, "Call Marta");
    await userEvent.click(screen.getByRole("button", { name: "Add task" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't add that task. Try again.");
    expect(input).toHaveValue("Call Marta");
  });

  it("keeps what loaded and names what is missing when the queue request fails", async () => {
    mocked.queue.list.mockRejectedValueOnce(new Error("offline"));
    mocked.queue.list.mockResolvedValue({ items: [QUEUE_ITEMS[0]] });
    mocked.tasks.list.mockResolvedValue([task("t1", "Call Marta", "2026-10-22T08:00:00Z")]);
    render(<QueuePanel />);
    expect(await screen.findByText("Call Marta")).toBeInTheDocument();
    expect(screen.getByText(/Couldn't load part of your queue\./)).toBeInTheDocument();
    // a partial count would read as the whole queue
    expect(screen.queryByText(/ open$/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Add a quiz to SRE")).toBeInTheDocument();
    expect(screen.getByText("2 open")).toBeInTheDocument();
    expect(screen.queryByText(/Couldn't load/)).not.toBeInTheDocument();
  });

  it("never says all clear when a source failed", async () => {
    mocked.tasks.list.mockRejectedValue(new Error("offline"));
    mocked.queue.list.mockRejectedValue(new Error("offline"));
    render(<QueuePanel />);
    expect(await screen.findByText("Couldn't load your queue.")).toBeInTheDocument();
    expect(screen.queryByText(/All clear/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ open$/)).not.toBeInTheDocument();
    // the add-a-task form stays usable
    expect(screen.getByLabelText("Add a task")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(mocked.tasks.list).toHaveBeenCalledTimes(2);
    expect(mocked.queue.list).toHaveBeenCalledTimes(2);
  });

  it("holds the count and all clear until every source has answered", async () => {
    let answerTasks: (tasks: TaskItem[]) => void = () => {};
    mocked.tasks.list.mockReturnValue(new Promise((resolve) => (answerTasks = resolve)));
    render(<QueuePanel />);
    await waitFor(() => expect(mocked.queue.list).toHaveBeenCalled());
    expect(screen.getByRole("status", { name: "Loading your queue" })).toBeInTheDocument();
    expect(screen.queryByText(/All clear/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ open$/)).not.toBeInTheDocument();
    await act(async () => answerTasks([]));
    expect(await screen.findByText("All clear - nothing waiting on you.")).toBeInTheDocument();
    expect(screen.getByText("0 open")).toBeInTheDocument();
  });

  it("orders the queue by wait, longest first, tasks and derived items together", async () => {
    mocked.queue.list.mockResolvedValue({ items: QUEUE_ITEMS });
    mocked.tasks.list.mockResolvedValue([
      task("t1", "Call Marta about the offer", "2026-10-20T20:00:00Z"),
      task("t0", "Renew the job board contract", "2026-10-01T09:00:00Z"),
    ]);
    render(<QueuePanel />);
    await screen.findByText("Add a quiz to SRE");
    const rows = screen.getAllByRole("listitem").map((row) => row.textContent ?? "");
    expect(rows.map((text) => text.replace(/SRE ·.*|Published.*/, ""))).toEqual([
      "Renew the job board contract", // 1 Oct
      "Awaiting booking: Tomas Hruby", // 20 Oct, morning
      "Call Marta about the offer", // 20 Oct, evening
      "Review quiz flags: Marta Vidal", // 21 Oct
      "Add a quiz to SRE", // no known start: last
    ]);
    expect(screen.getByText("5 open")).toBeInTheDocument();
    // per-job "Review N new applicants" rows are the board's job now
    expect(screen.queryByText(/Review \d+ new applicant/)).not.toBeInTheDocument();
    // five fit: nothing to expand
    expect(screen.queryByRole("button", { name: /Show all/ })).not.toBeInTheDocument();
  });

  it("shows the five longest waits and the rest behind Show all N", async () => {
    mocked.tasks.list.mockResolvedValue(
      Array.from({ length: 8 }, (_, i) => task(`t${i}`, `Task ${i}`, `2026-10-1${i}T08:00:00Z`)),
    );
    render(<QueuePanel />);
    await screen.findByText("Task 0");
    expect(QUEUE_PREVIEW).toBe(5);
    expect(screen.getAllByRole("checkbox")).toHaveLength(5);
    expect(screen.getByText("Task 4")).toBeInTheDocument();
    expect(screen.queryByText("Task 5")).not.toBeInTheDocument();
    // the count is the whole queue, not what fits
    expect(screen.getByText("8 open")).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "Show all 8" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(screen.getAllByRole("checkbox")).toHaveLength(8);
    expect(screen.getByRole("button", { name: "Show first 5" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("adds and completes manual tasks", async () => {
    mocked.tasks.create.mockResolvedValue({
      id: "t1",
      title: "Call Marta about the offer",
      note: "",
      due_date: null,
      done_at: null,
      assignee_user_id: null,
      created_by: "u1",
      created_at: "2026-08-08T10:00:00Z",
    });
    mocked.tasks.toggle.mockResolvedValue({} as never);
    render(<QueuePanel />);
    await userEvent.type(
      await screen.findByLabelText("Add a task"),
      "Call Marta about the offer",
    );
    await userEvent.click(screen.getByRole("button", { name: "Add task" }));
    await waitFor(() =>
      expect(mocked.tasks.create).toHaveBeenCalledWith("Call Marta about the offer"),
    );
    expect(await screen.findByText("Call Marta about the offer")).toBeInTheDocument();

    await userEvent.click(screen.getByLabelText("Done: Call Marta about the offer"));
    await waitFor(() => expect(mocked.tasks.toggle).toHaveBeenCalledWith("t1", true));
    expect(screen.queryByText("Call Marta about the offer")).not.toBeInTheDocument();
  });
});

describe("ActivityPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("maps event types to readable copy", async () => {
    mocked.activity.mockResolvedValue([
      {
        id: "a1",
        type: "application.received",
        payload: { candidate: "Marta Vidal", job: "Backend Engineer" },
        actor_email: null,
        application_id: "app1",
        created_at: new Date(Date.now() - 60_000).toISOString(),
      },
      {
        id: "a2",
        type: "stage.changed",
        payload: { from: "new", to: "screening" },
        actor_email: "grumpy@acme.dev",
        actor_name: "Grumpy Miner",
        candidate_name: "Marta Vidal",
        application_id: "app1",
        created_at: new Date(Date.now() - 7_200_000).toISOString(),
      },
      {
        id: "a3",
        type: "applications.bulk_moved",
        payload: { count: 20, to: "interview" },
        actor_email: "grumpy@acme.dev",
        actor_name: "Grumpy Miner",
        application_id: null,
        created_at: new Date(Date.now() - 10_800_000).toISOString(),
      },
      {
        id: "a4",
        type: "applications.bulk_rejected",
        payload: { count: 1 },
        actor_email: "grumpy@acme.dev",
        actor_name: "Grumpy Miner",
        application_id: null,
        created_at: new Date(Date.now() - 14_400_000).toISOString(),
      },
         {
        id: "a5",
        type: "applications.imported",
        payload: { count: 12, duplicates: 2, invalid: 1, job: "Backend Engineer" },
        actor_email: "grumpy@acme.dev",
        actor_name: "Grumpy Miner",
        application_id: null,
        created_at: new Date(Date.now() - 18_000_000).toISOString(),
      },
      {
        id: "a6",
        type: "job.auto_closed",
        payload: { job: "Platform Engineer", job_id: "j1" },
        actor_email: null,
        application_id: null,
        created_at: new Date(Date.now() - 21_600_000).toISOString(),
      },
      {
        id: "a7",
        type: "tenant.suspended",
        payload: { reason: "Unpaid invoice" },
        actor_email: null,
        application_id: null,
        created_at: new Date(Date.now() - 25_200_000).toISOString(),
      },
      {
        id: "a8",
        type: "tenant.unsuspended",
        payload: {},
        actor_email: null,
        application_id: null,
        created_at: new Date(Date.now() - 28_800_000).toISOString(),
      },
      {
        id: "a9",
        type: "tenant.exported",
        payload: {},
        actor_email: null,
        application_id: null,
        created_at: new Date(Date.now() - 32_400_000).toISOString(),
      },
      {
        id: "a10",
        type: "tenant.plan_overridden",
        payload: { plan: "team", previous: null, trial_ended: true },
        actor_email: null,
        application_id: null,
        created_at: new Date(Date.now() - 36_000_000).toISOString(),
      },
      {
        id: "a11",
        type: "tenant.plan_overridden",
        payload: { plan: null, previous: "team", trial_ended: false },
        actor_email: null,
        application_id: null,
        created_at: new Date(Date.now() - 39_600_000).toISOString(),
      },
      {
        id: "a12",
        type: "tenant.impersonation_started",
        payload: { user: "grumpy@acme.dev", expires_at: "2026-11-08T17:13:00Z" },
        actor_email: null,
        application_id: null,
        created_at: new Date(Date.now() - 43_200_000).toISOString(),
      },
      {
        id: "a13",
        type: "tenant.impersonation_ended",
        payload: { user: "grumpy@acme.dev" },
        actor_email: null,
        application_id: null,
        created_at: new Date(Date.now() - 46_800_000).toISOString(),
      },
    ]);
    render(<ActivityPanel />);
    expect(
      await screen.findByText("Marta Vidal applied - Backend Engineer"),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "View all" }));
    expect(
      screen.getByText("Grumpy Miner moved Marta Vidal from New to Screening"),
    ).toBeInTheDocument();
    expect(screen.getByText("Grumpy Miner moved 20 candidates to Interview")).toBeInTheDocument();
    expect(screen.getByText("Grumpy Miner rejected 1 candidate")).toBeInTheDocument();
    expect(
      screen.getByText("Grumpy Miner imported 12 candidates into Backend Engineer (3 skipped)"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/@acme\.dev moved|@acme\.dev rejected/)).not.toBeInTheDocument();
    expect(
      screen.getByText("Platform Engineer closed automatically after its closes-on day"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Workspace suspended by the instance operator: Unpaid invoice"),
    ).toBeInTheDocument();
    expect(screen.getByText("Workspace restored by the instance operator")).toBeInTheDocument();
    expect(
      screen.getByText("Workspace data exported by the instance operator"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Plan set to team, trial ended by the instance operator"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Plan override removed by the instance operator"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        `The instance operator viewed the workspace as grumpy@acme.dev (read-only, until ${shortTime("2026-11-08T17:13:00Z")})`,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("The instance operator stopped viewing the workspace as grumpy@acme.dev"),
    ).toBeInTheDocument();
    expect(screen.getByText("just now")).toBeInTheDocument();
    expect(screen.getByText("2h ago")).toBeInTheDocument();
  });

  it("starts collapsed behind a toggle below lg and opens on demand", async () => {
    mocked.activity.mockResolvedValue([]);
    render(<ActivityPanel />);
    const toggle = screen.getByRole("button", { name: "Show activity" });
    // the toggle only exists below lg; from lg up the feed is always open
    expect(toggle.className).toContain("lg:hidden");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    const body = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(body?.className).toBe("max-lg:hidden");
    await userEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Hide activity" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(body?.className).toBe("");
    expect(await screen.findByText(/No activity yet/)).toBeInTheDocument();
  });

  it("shows an explicit empty state when the feed is empty", async () => {
    mocked.activity.mockResolvedValue([]);
    render(<ActivityPanel />);
    expect(await screen.findByText(/No activity yet/)).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Loading activity" })).not.toBeInTheDocument();
  });

  it("replaces the skeleton with a retry when the feed fails", async () => {
    mocked.activity.mockRejectedValueOnce(new Error("boom"));
    render(<ActivityPanel />);
    expect(await screen.findByText("Couldn't load recent activity.")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Loading activity" })).not.toBeInTheDocument();

    mocked.activity.mockResolvedValueOnce([]);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No activity yet/)).toBeInTheDocument();
    expect(mocked.activity).toHaveBeenCalledTimes(2);
  });

  it("never leaves a bare skeleton when the request hangs", async () => {
    vi.useFakeTimers();
    try {
      mocked.activity.mockReturnValue(new Promise(() => {}));
      render(<ActivityPanel />);
      expect(screen.getByRole("status", { name: "Loading activity" })).toBeInTheDocument();
      await act(async () => {
        vi.advanceTimersByTime(ACTIVITY_TIMEOUT_MS + 1);
      });
      expect(screen.getByText("Couldn't load recent activity.")).toBeInTheDocument();
      expect(screen.queryByRole("status", { name: "Loading activity" })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("maps privacy event types (G2/G3) to readable copy", async () => {
    const base = {
      actor_email: "grumpy@acme.dev",
      actor_name: "Grumpy Miner",
      application_id: null,
      created_at: new Date(Date.now() - 60_000).toISOString(),
    };
    mocked.activity.mockResolvedValue([
      { id: "p1", type: "candidate.erased", payload: { applications: 2 }, ...base },
      { id: "p2", type: "candidate.email_updated", payload: {}, ...base },
      { id: "p3", type: "candidate.data_requested", payload: {}, ...base, actor_email: null },
      { id: "p4", type: "candidate.deletion_requested", payload: {}, ...base, actor_email: null },
      { id: "p4b", type: "cv.replaced", payload: {}, ...base, actor_email: null },
      { id: "p5", type: "user.anonymized", payload: {}, ...base },
      { id: "p5b", type: "user.removed", payload: {}, ...base },
      { id: "p5c", type: "user.left", payload: {}, ...base },
      {
        id: "p6",
        type: "retention.purged",
        payload: { applications: 3, candidates: 2 },
        ...base,
        actor_email: null,
      },
    ]);
    render(<ActivityPanel />);
    expect(
      await screen.findByText("Candidate data erased (2 applications)"),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "View all" }));
    expect(
      screen.getByText("Grumpy Miner corrected the email for a candidate"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("A candidate asked for a copy of their data"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("A candidate asked for their data to be deleted"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("A candidate replaced a CV the virus scanner flagged"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Grumpy Miner removed a teammate's account"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Grumpy Miner removed a teammate from the company"),
    ).toBeInTheDocument();
    expect(screen.getByText("Grumpy Miner left the company")).toBeInTheDocument();
    expect(
      screen.getByText("Retention purge removed 3 applications"),
    ).toBeInTheDocument();
  });
});

describe("ActivityPanel rows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function rows(n: number) {
    return Array.from({ length: n }, (_, index) => ({
      id: `r${index}`,
      type: "note.added",
      payload: {},
      actor_email: "grumpy@acme.dev",
      actor_name: "Grumpy Miner",
      candidate_name: `Candidate ${index + 1}`,
      application_id: `app${index}`,
      created_at: new Date(Date.now() - (index + 1) * 3_600_000).toISOString(),
    }));
  }

  it("shows the latest 8 and opens the rest behind View all", async () => {
    mocked.activity.mockResolvedValue(rows(15));
    render(<ActivityPanel />);
    expect(await screen.findByText("Grumpy Miner added a note on Candidate 1")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(ACTIVITY_PREVIEW);
    expect(screen.queryByText("Grumpy Miner added a note on Candidate 9")).not.toBeInTheDocument();

    const viewAll = screen.getByRole("button", { name: "View all" });
    expect(viewAll).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById(viewAll.getAttribute("aria-controls") ?? "")?.tagName).toBe("UL");
    await userEvent.click(viewAll);
    expect(screen.getAllByRole("listitem")).toHaveLength(15);
    expect(screen.getByText("Grumpy Miner added a note on Candidate 15")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Show latest 8" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(ACTIVITY_PREVIEW);
  });

  it("has no View all when everything fits", async () => {
    mocked.activity.mockResolvedValue(rows(ACTIVITY_PREVIEW));
    render(<ActivityPanel />);
    await screen.findByText("Grumpy Miner added a note on Candidate 1");
    expect(screen.queryByRole("button", { name: "View all" })).not.toBeInTheDocument();
  });

  it("wraps a long row to two lines instead of cutting it on one", async () => {
    mocked.activity.mockResolvedValue(rows(1));
    render(<ActivityPanel />);
    const row = await screen.findByText("Grumpy Miner added a note on Candidate 1");
    expect(row.className).toContain("line-clamp-2");
    expect(row.className).not.toContain("truncate");
  });

  it("never prints a raw event key", async () => {
    mocked.activity.mockResolvedValue([{ ...rows(1)[0], type: "scorecard.dismissed" }, { ...rows(2)[1], type: "brand.new_thing" }]);
    render(<ActivityPanel />);
    expect(await screen.findByText("Scorecard request on Candidate 1 withdrawn")).toBeInTheDocument();
    expect(screen.getByText("Workspace update")).toBeInTheDocument();
    expect(screen.queryByText(/scorecard\.dismissed|brand\.new_thing/)).not.toBeInTheDocument();
  });
});

describe("QueuePanel scorecard items", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.tasks.list.mockResolvedValue([]);
  });

  it("shows a clipboard icon for a scorecard and an hourglass for a waiting one", async () => {
    mocked.queue.list.mockResolvedValue({
      items: [
        {
          key: "scorecard:s1",
          kind: "scorecard" as const,
          title: "Score Marta Vidal",
          hint: "SRE",
          href: "/review/app1",
          since: null,
        },
        {
          key: "scorecard-waiting:s2",
          kind: "scorecard-waiting" as const,
          title: "Waiting on Jonas Weber",
          hint: "SRE",
          href: "/admin/applicants?selected=app2",
          since: null,
        },
        {
          key: "job-quiz:j2",
          kind: "job-quiz" as const,
          title: "Add a quiz to SRE",
          hint: "Published without screening",
          href: "/admin/jobs/j2",
          since: null,
        },
      ],
    });
    render(<QueuePanel />);
    await screen.findByText("Score Marta Vidal");
    expect(screen.getByTestId("queue-icon-scorecard")).toBeInTheDocument();
    expect(screen.getByTestId("queue-icon-scorecard-waiting")).toBeInTheDocument();
    // every kind has its own icon, so all rows start on the same line
    expect(screen.getByTestId("queue-icon-job-quiz")).toBeInTheDocument();
  });
});

describe("QueuePanel stalled role item", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.tasks.list.mockResolvedValue([]);
  });

  it("renders a stalled role item with its icon and link", async () => {
    mocked.queue.list.mockResolvedValue({
      items: [
        {
          key: "role-stalled:j9",
          kind: "role-stalled" as const,
          title: "Backend Engineer: no movement for 9 days",
          hint: "3 waiting on you",
          href: "/admin/applicants?job=j9",
          since: null,
        },
      ],
    });
    render(<QueuePanel />);
    await screen.findByText("Backend Engineer: no movement for 9 days");
    expect(screen.getByText("3 waiting on you")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Backend Engineer: no movement for 9 days/ }),
    ).toHaveAttribute("href", "/admin/applicants?job=j9");
    expect(screen.getByTestId("queue-icon-role-stalled")).toBeInTheDocument();
  });
});

describe("panels hold their last height while loading", () => {
  const pending = () => new Promise<never>(() => {});

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  it("the queue keeps the height of its last visit until its rows arrive", () => {
    window.localStorage.setItem("ganek.reserve.dashboard-queue.l", "320");
    mocked.tasks.list.mockReturnValue(pending());
    mocked.queue.list.mockReturnValue(pending());
    render(<QueuePanel />);
    const panel = screen.getByRole("status", { name: "Loading your queue" }).closest("section");
    expect(panel).toHaveStyle({ minHeight: "320px" });
  });

  it("the queue records its height once loaded and lets go of the reservation", async () => {
    window.localStorage.setItem("ganek.reserve.dashboard-queue.l", "320");
    mocked.tasks.list.mockResolvedValue([]);
    mocked.queue.list.mockResolvedValue({ items: [] });
    render(<QueuePanel />);
    await waitFor(() =>
      expect(screen.queryByRole("status", { name: "Loading your queue" })).not.toBeInTheDocument(),
    );
    const panel = screen.getByRole("heading", { name: /Your queue/ }).closest("section");
    expect(panel?.style.minHeight).toBe("");
    // jsdom lays nothing out, so the measured height is 0
    expect(window.localStorage.getItem("ganek.reserve.dashboard-queue.l")).toBe("0");
  });

  it("a first visit reserves nothing beyond the panel's own minimum", () => {
    mocked.tasks.list.mockReturnValue(pending());
    mocked.queue.list.mockReturnValue(pending());
    render(<QueuePanel />);
    const panel = screen.getByRole("status", { name: "Loading your queue" }).closest("section");
    expect(panel?.style.minHeight).toBe("");
  });

  it("Today keeps the height of its last visit until the interviews arrive", () => {
    window.localStorage.setItem("ganek.reserve.dashboard-today.l", "212");
    mocked.today.mockReturnValue(pending());
    render(<TodayPanel />);
    const panel = screen.getByRole("status", { name: "Loading today" }).closest("section");
    expect(panel).toHaveStyle({ minHeight: "212px" });
  });

  it("Activity keeps the height of its last visit until the feed arrives", () => {
    window.localStorage.setItem("ganek.reserve.dashboard-activity.l", "240");
    mocked.activity.mockReturnValue(pending());
    render(<ActivityPanel />);
    const body = screen.getByRole("status", { name: "Loading activity" }).parentElement;
    expect(body).toHaveStyle({ minHeight: "240px" });
  });
});
