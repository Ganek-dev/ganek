"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Check, UserPlus } from "lucide-react";

import {
  api,
  RECOMMENDATION_LABELS,
  scorecards,
  team,
  waitingCopy,
  type Scorecard,
  type TeamUser,
  type UserOut,
} from "@/lib/api";
import { LocaleProvider } from "@/lib/i18n/locale";
import { relativeTime } from "@/lib/time";

import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";

import { ScorecardForm } from "./ScorecardForm";
import { Avatar, Chip, SubmittedBody } from "./ScorecardParts";

/** Scorecards on an applicant (candidate panel, between the interview and the
 * quiz block). Self-contained: fetches its own rows, the current user and
 * (on demand) the team. Dismissed rows are history and are not listed; the
 * recommendation chip is deliberately neutral (no red/green scoring).
 * The applicant page is not translated yet, so the shared scorecard form
 * and parts are pinned to English here (honest mix, 2026-12-06). */

export function ScorecardsCard(props: { applicationId: string; autoOpen?: boolean }) {
  return (
    <LocaleProvider fixed="en">
      <ScorecardsPanel {...props} />
    </LocaleProvider>
  );
}

function ScorecardsPanel({
  applicationId,
  autoOpen = false,
}: {
  applicationId: string;
  autoOpen?: boolean;
}) {
  const [rows, setRows] = useState<Scorecard[]>([]);
  const [me, setMe] = useState<UserOut | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [members, setMembers] = useState<TeamUser[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const formRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const hasForm = loaded && rows.some((r) => r.state === "open" && r.reviewer_user_id === me?.id);

  // ?scorecard=1 (the queue link): bring the inline form into view once.
  // With nothing waiting the link still lands on Scorecards, which says so.
  useEffect(() => {
    if (!autoOpen || !loaded) return;
    if (hasForm) formRef.current?.scrollIntoView?.({ block: "nearest" });
    else sectionRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [autoOpen, hasForm, loaded]);

  // The team list backs both the picker and the "Request again" guard (an
  // anonymised teammate keeps their id but is inactive, and would 404).
  useEffect(() => {
    let cancelled = false;
    team
      .list()
      .then((list) => {
        if (!cancelled) setMembers(list);
      })
      .catch(() => {
        // stays null: the picker retries on open, "Request again" stays hidden
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const reload = useCallback(async () => {
    setRows(await scorecards.list(applicationId));
  }, [applicationId]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([scorecards.list(applicationId), api.me()])
      .then(([list, user]) => {
        if (cancelled) return;
        setRows(list);
        setMe(user);
        setLoaded(true);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load scorecards");
        setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [applicationId]);

  async function act(action: () => Promise<unknown>, fallback: string) {
    setError(null);
    try {
      await action();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
    }
  }

  async function openPicker() {
    setPicking(true);
    if (members !== null) return;
    try {
      setMembers(await team.list());
    } catch (err) {
      setPicking(false);
      setError(err instanceof Error ? err.message : "Failed to load team");
    }
  }

  if (!loaded) {
    return (
      <div className="mt-5 scroll-mt-4 border-t border-divider pt-5">
        <div aria-busy="true" className="h-16 animate-pulse rounded-md bg-muted-fill" />
      </div>
    );
  }

  const visible = rows.filter((row) => row.state !== "dismissed");
  const mine = me ? visible.find((r) => r.state === "open" && r.reviewer_user_id === me.id) : null;
  // Submitted rows would 409 on a new request; open rows are already waiting.
  const taken = new Set(
    visible
      .filter((r) => r.state === "open" || r.state === "submitted")
      .map((r) => r.reviewer_user_id),
  );
  const activeIds = new Set((members ?? []).filter((m) => m.is_active).map((m) => m.id));
  const candidates = (members ?? []).filter(
    (member) => member.is_active && member.id !== me?.id && !taken.has(member.id),
  );
  const showForm = mine ?? null;
  // the team is known and everyone active is already asked (or it is just you)
  const noneLeft = members !== null && candidates.length === 0;

  return (
    <section
      ref={sectionRef}
      aria-label="Scorecards"
      className="mt-5 scroll-mt-4 border-t border-divider pt-5"
    >
      <div className="flex items-center gap-2">
        <h3 className="text-[13px] font-semibold">Scorecards</h3>
        <span className="inline-flex h-5 items-center rounded-full border border-edge bg-muted-fill px-2 font-mono text-[11px] font-medium text-g600">
          {visible.length}
        </span>
        {noneLeft ? (
          <span id={`scorecard-none-${applicationId}`} className="ml-auto text-[11.5px] text-g500">
            No one left to ask
          </span>
        ) : null}
        {/* a menu: picking a teammate is the one deliberate act that emails
            them, and Cancel (or Escape) backs out without asking anyone */}
        <Menu
          open={picking}
          onOpenChange={(open) => {
            if (open) void openPicker();
            else setPicking(false);
          }}
        >
          <MenuTrigger
            disabled={noneLeft}
            aria-describedby={noneLeft ? `scorecard-none-${applicationId}` : undefined}
            className={`${noneLeft ? "" : "ml-auto "}inline-flex h-7 items-center gap-1 rounded-md border border-edge bg-surface px-2 text-[12px] font-medium hover:bg-muted-fill disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-surface data-[state=open]:bg-muted-fill`}
          >
            <UserPlus aria-hidden className="h-3.5 w-3.5" />
            Request
          </MenuTrigger>
          <MenuContent className="w-56">
            {members === null ? (
              <MenuItem disabled className="text-g500">
                Loading team
              </MenuItem>
            ) : (
              candidates.map((member) => (
                <MenuItem
                  key={member.id}
                  onSelect={() =>
                    void act(
                      () => scorecards.requestFrom(applicationId, member.id),
                      "Failed to request",
                    )
                  }
                >
                  {member.display_label ?? member.display_name ?? member.email}
                </MenuItem>
              ))
            )}
            <MenuItem className="border-t border-edge text-g600">Cancel</MenuItem>
          </MenuContent>
        </Menu>
      </div>

      {autoOpen && !showForm && me !== null ? (
        <p role="status" className="mt-2 text-[12.5px] text-g600">
          No scorecard is waiting for you on this application. It may already be submitted,
          declined or dismissed.
        </p>
      ) : null}

      {showForm ? (
        <div ref={formRef} className="mt-3 rounded-md border border-edge p-3">
          <p className="mb-3 text-[13px] font-medium">Your scorecard</p>
          <ScorecardForm
            criteria={showForm.criteria}
            submitLabel="Submit scorecard"
            onSubmit={async (body) => {
              await scorecards.submit(applicationId, body);
              await reload();
            }}
            onDecline={async () => {
              await scorecards.decline(applicationId);
              await reload();
            }}
          />
        </div>
      ) : null}

      {visible.filter((r) => r !== showForm).length > 0 ? (
        <ul className="mt-3 space-y-2">
          {visible
            .filter((r) => r !== showForm)
            .map((row) => (
              <li key={row.id} className="rounded-md border border-edge px-3 py-2">
                {editingId === row.id && row.state === "submitted" ? (
                  <ScorecardForm
                    criteria={row.criteria}
                    initial={row}
                    submitLabel="Save changes"
                    busyLabel="Saving"
                    onSubmit={async (body) => {
                      await scorecards.submit(applicationId, body);
                      setEditingId(null);
                      await reload();
                    }}
                  />
                ) : (
                  <>
                    <div className="flex items-center gap-2">
                      <Avatar label={row.reviewer_label} />
                      <span className="text-[13px] font-medium">{row.reviewer_label}</span>
                      {row.state === "submitted" && row.recommendation ? (
                        <Chip>{RECOMMENDATION_LABELS[row.recommendation]}</Chip>
                      ) : null}
                      {row.state === "open" ? <Chip>Waiting</Chip> : null}
                      {row.state === "declined" ? <Chip>Declined</Chip> : null}
                      {row.state === "submitted" ? (
                        <span className="ml-auto flex items-center gap-2 text-[11.5px] text-g500">
                          <Check aria-hidden className="h-3 w-3" />
                          {row.submitted_at ? relativeTime(row.submitted_at) : null}
                          {row.edited ? " · edited" : null}
                          {row.can_edit ? (
                            <button
                              type="button"
                              onClick={() => setEditingId(row.id)}
                              className="font-medium text-foreground hover:underline"
                            >
                              Edit
                            </button>
                          ) : null}
                        </span>
                      ) : null}
                    </div>
                    {row.state === "open" ? (
                      <p className="mt-1 flex items-center justify-between gap-3 text-[12.5px] text-g600">
                        {waitingCopy(row.reviewer_label, row.waiting_days, row.due_from)}
                        <button
                          type="button"
                          onClick={() =>
                            void act(() => scorecards.dismiss(row.id), "Failed to dismiss")
                          }
                          className="text-g500 hover:underline"
                        >
                          Dismiss
                        </button>
                      </p>
                    ) : null}
                    {row.state === "declined" ? (
                      <p className="mt-1 flex items-center justify-between gap-3 text-[12.5px] text-g600">
                        Declined by {row.reviewer_label}
                        {activeIds.has(row.reviewer_user_id ?? "") && row.reviewer_user_id !== me?.id ? (
                          <button
                            type="button"
                            onClick={() =>
                              void act(
                                () => scorecards.requestFrom(applicationId, row.reviewer_user_id!),
                                "Failed to request",
                              )
                            }
                            className="text-g500 hover:underline"
                          >
                            Request again
                          </button>
                        ) : null}
                      </p>
                    ) : null}
                    {row.state === "submitted" ? <SubmittedBody row={row} /> : null}
                  </>
                )}
              </li>
            ))}
        </ul>
      ) : null}

      {error ? (
        <p role="alert" className="mt-2 text-[12.5px] text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
    </section>
  );
}
