"use client";

import { useCallback, useEffect, useState } from "react";

import { ChevronDown, Loader2, Mail } from "lucide-react";

import { api, team, type TeamInvite, type TeamUser, type UserRole } from "@/lib/api";
import { Menu, MenuContent, MenuDotsTrigger, MenuItem } from "@/components/ui/menu";

/** Team page, handoff screen 12: invite bar (email + role + Send invite),
 * member rows (avatar with initials, role select chip, active-X-ago, ⋯
 * menu), pending-invite rows with Resend/Revoke, role legend footer.
 * Your own row is marked "You" and cannot change its own role or remove
 * itself; destructive actions confirm inline, role changes offer Undo,
 * and a row's error renders in that row.
 * Below `sm` every row is two lines: identity first, then role, activity
 * and menu (or Resend and Revoke) indented under the avatar, so long
 * emails truncate instead of running under the controls.
 * Password-based member creation was replaced by email invites (D6);
 * an Owner role is still future work. */

const inputCls =
  "h-9 w-full rounded-md border border-edge bg-transparent px-3 text-sm outline-none focus:border-g400";

const AVATAR_PALETTE = [
  { bg: "bg-emerald-100 dark:bg-emerald-950", text: "text-emerald-700 dark:text-emerald-300" },
  { bg: "bg-sky-100 dark:bg-sky-950", text: "text-sky-700 dark:text-sky-300" },
  { bg: "bg-amber-100 dark:bg-amber-950", text: "text-amber-700 dark:text-amber-300" },
  { bg: "bg-rose-100 dark:bg-rose-950", text: "text-rose-700 dark:text-rose-300" },
  { bg: "bg-violet-100 dark:bg-violet-950", text: "text-violet-700 dark:text-violet-300" },
];

const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Admin",
  member: "Member",
  reviewer: "Reviewer",
};

function displayName(user: { email: string; display_name?: string | null; display_label?: string }): string {
  if (user.display_name) return user.display_name;
  if (user.display_label) return user.display_label;
  const local = user.email.split("@")[0];
  return (
    local
      .split(/[._-]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ") || user.email
  );
}

function initials(user: { email: string; display_name?: string | null; display_label?: string }): string {
  const name = displayName(user);
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function avatarTone(email: string): (typeof AVATAR_PALETTE)[number] {
  let hash = 0;
  for (const ch of email) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

function relativeActivity(iso: string | null, now: Date = new Date()): string {
  if (iso === null) return "never logged in";
  const diff = now.getTime() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60_000);
  if (minutes < 2) return "active now";
  if (minutes < 60) return `active ${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `active ${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `active ${days}d ago`;
  const months = Math.round(days / 30);
  return `active ${months}mo ago`;
}

function inviteMeta(invite: TeamInvite, now: Date): string {
  const invitedDays = Math.max(
    0,
    Math.floor((now.getTime() - new Date(invite.created_at).getTime()) / 86_400_000),
  );
  const invited = invitedDays === 0 ? "invited today" : `invited ${invitedDays}d ago`;
  const expiresDays = Math.ceil(
    (new Date(invite.expires_at).getTime() - now.getTime()) / 86_400_000,
  );
  const expires = expiresDays <= 0 ? "expired" : `expires in ${expiresDays}d`;
  return `${invited} · ${ROLE_LABELS[invite.role]} · ${expires}`;
}

/** One line under the invite role select, phrased against Member. */
const ROLE_HINTS: Record<UserRole, string> = {
  member: "Member - runs day-to-day recruiting and reviews applicants",
  admin: "Admin - everything a Member does, plus jobs, questions, team and branding",
  reviewer: "Reviewer - sees only the applicants you hand them",
};

const SELF_REASON =
  "This is you. Ask another admin to change your role, deactivate or remove you.";

type Confirm =
  | { kind: "deactivate" | "anonymize" | "seat"; id: string }
  | { kind: "revoke"; id: string };

type Notice = { text: string; undo?: () => void };

const confirmBox =
  "flex w-full flex-wrap items-center gap-3 rounded-md border border-edge bg-muted-fill p-2.5";
const confirmYes =
  "inline-flex h-7 items-center rounded-sm bg-red-600 px-2.5 text-[12.5px] font-medium text-white hover:brightness-[0.94]";
const confirmKeep =
  "inline-flex h-7 items-center rounded-sm border border-edge bg-surface px-2.5 text-[12.5px] font-medium text-g700 hover:bg-muted-fill";

function ConfirmRow({
  text,
  yes,
  onYes,
  onKeep,
}: {
  text: string;
  yes: string;
  onYes: () => void;
  onKeep: () => void;
}) {
  return (
    <div className={confirmBox}>
      <span className="text-[12.5px] text-g700">{text}</span>
      <button type="button" onClick={onYes} className={confirmYes}>
        {yes}
      </button>
      <button type="button" onClick={onKeep} className={confirmKeep}>
        Keep
      </button>
    </div>
  );
}

function RowError({ message }: { message: string }) {
  return (
    <p role="alert" className="w-full text-[12.5px] text-red-600 dark:text-red-400">
      {message}
    </p>
  );
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export default function TeamPage() {
  const [users, setUsers] = useState<TeamUser[] | null>(null);
  const [invites, setInvites] = useState<TeamInvite[] | null>(null);
  const [meId, setMeId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [inviteRole, setInviteRole] = useState<UserRole>("member");
  const [now, setNow] = useState(() => new Date());
  const [demo, setDemo] = useState(false);

  useEffect(() => {
    api
      .providers()
      .then((p) => setDemo(p.demo === true))
      .catch(() => setDemo(false)); // advisory only
    api
      .me()
      .then((me) => setMeId(me.id))
      .catch(() => setMeId(null)); // without it no row is marked as yours
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  const reload = useCallback(() => {
    team
      .list()
      .then(setUsers)
      .catch((err: unknown) => setError(errorText(err, "Failed to load team")));
    team
      .listInvites()
      .then(setInvites)
      .catch((err: unknown) => setError(errorText(err, "Failed to load invites")));
  }, []);
  useEffect(reload, [reload]);

  /** Every action starts from a clean slate: no old notice, no old error. */
  function startAction() {
    setError(null);
    setNotice(null);
    setRowError(null);
  }

  /** Runs one row action; a failure renders inside that row. */
  async function rowAction(
    rowId: string,
    run: () => Promise<unknown>,
    done: Notice | string,
    fallback: string,
  ): Promise<boolean> {
    startAction();
    try {
      await run();
      setNotice(typeof done === "string" ? { text: done } : done);
      reload();
      return true;
    } catch (err) {
      setRowError({ id: rowId, message: errorText(err, fallback) });
      return false;
    } finally {
      setConfirm(null);
    }
  }

  async function sendInvite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startAction();
    setBusy(true);
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = String(data.get("email") ?? "").trim();
    try {
      await team.invite(email, inviteRole);
      form.reset();
      setInviteRole("member");
      setNotice({ text: `Invite sent to ${email}` });
      reload();
    } catch (err) {
      setError(errorText(err, "Failed to send invite"));
    } finally {
      setBusy(false);
    }
  }

  function changeRole(user: TeamUser, role: UserRole) {
    const previous = user.role;
    void rowAction(
      user.id,
      () => team.update(user.id, { role }),
      {
        text: `Role changed to ${ROLE_LABELS[role]} for ${user.email}`,
        undo: () =>
          void rowAction(
            user.id,
            () => team.update(user.id, { role: previous }),
            `Role changed back to ${ROLE_LABELS[previous]} for ${user.email}`,
            "Undo failed",
          ),
      },
      "Role change failed",
    );
  }

  const memberCount = users?.length ?? 0;
  const pendingCount = invites?.length ?? 0;
  const subtitle =
    users === null
      ? null
      : `${memberCount} member${memberCount === 1 ? "" : "s"}` +
        (pendingCount > 0
          ? ` · ${pendingCount} pending invite${pendingCount === 1 ? "" : "s"}`
          : "");

  return (
    <section className="space-y-4">
      <div>
        <h1 className="font-heading text-[22px] font-semibold tracking-[-0.01em]">Team</h1>
        {subtitle === null ? (
          <p className="mt-1 h-[19.5px]">
            <span
              aria-hidden
              className="inline-block h-3 w-40 animate-pulse rounded-sm bg-muted-fill align-middle"
            />
            <span className="sr-only">Loading team</span>
          </p>
        ) : (
          <p className="mt-1 text-[13px] text-g500">{subtitle}</p>
        )}
      </div>

      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      <div role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
        {notice ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            {notice.text}
            {notice.undo ? (
              <button
                type="button"
                onClick={notice.undo}
                className="font-medium underline underline-offset-2 hover:no-underline"
              >
                Undo
              </button>
            ) : null}
          </span>
        ) : null}
      </div>

      {demo ? (
        <p role="note" className="card px-3.5 py-3 text-[13px] text-g600">
          Inviting teammates is off on the demo workspace: an invite would email a real
          person and hand them the shared login.
        </p>
      ) : (
        <form onSubmit={sendInvite} className="card space-y-2 p-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              name="email"
              type="email"
              required
              aria-label="Invite email"
              placeholder="colleague@company.com"
              className={`${inputCls} min-w-[220px] flex-1`}
            />
            <div className="relative">
              <select
                name="role"
                value={inviteRole}
                onChange={(event) => setInviteRole(event.target.value as UserRole)}
                aria-label="Invite role"
                aria-describedby="invite-role-hint"
                className="inline-flex h-9 appearance-none items-center rounded-md border border-edge bg-surface pr-8 pl-3 text-[13px] font-medium text-g700 outline-none focus:border-g400"
              >
                <option value="member">Member</option>
                <option value="admin">Admin</option>
                <option value="reviewer">Reviewer</option>
              </select>
              <ChevronDown
                aria-hidden
                className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-g500"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-9 items-center rounded-md bg-accent px-3.5 text-[13.5px] font-semibold text-white hover:brightness-[0.94] disabled:opacity-50"
            >
              {busy ? (
                <>
                  <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
                  <span className="sr-only">Sending invite</span>
                </>
              ) : (
                "Send invite"
              )}
            </button>
          </div>
          <p id="invite-role-hint" className="text-[12.5px] text-g500">
            {ROLE_HINTS[inviteRole]}
          </p>
        </form>
      )}

      {users === null ? (
        <div aria-busy="true" className="space-y-2">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="h-16 animate-pulse rounded-lg bg-muted-fill" />
          ))}
        </div>
      ) : (
        <div className="card overflow-visible">
          <ul>
            {users.map((user) => {
              const tone = avatarTone(user.email);
              const isSelf = meId !== null && user.id === meId;
              const reasonId = `self-reason-${user.id}`;
              return (
                <li
                  key={user.id}
                  className="flex flex-wrap items-center gap-x-3.5 gap-y-2 border-t border-divider px-[18px] py-[14px] first:border-t-0"
                >
                  <div className="flex w-full min-w-0 items-center gap-3.5 sm:w-auto sm:flex-1">
                    <div
                      aria-hidden
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${tone.bg} ${tone.text}`}
                    >
                      {initials(user)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="min-w-0 truncate text-sm font-semibold">
                          {displayName(user)}
                        </span>
                        {isSelf ? (
                          <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full border border-edge bg-muted-fill px-2 text-[11px] font-medium text-g700">
                            You
                          </span>
                        ) : null}
                        {!user.is_active ? (
                          <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full border border-edge bg-muted-fill px-2 text-[11px] font-medium text-g500">
                            deactivated
                          </span>
                        ) : null}
                      </div>
                      <p
                        title={user.email}
                        className="mt-0.5 truncate font-mono text-[11.5px] text-g500"
                      >
                        {user.email}
                      </p>
                      {isSelf ? (
                        <p id={reasonId} className="mt-0.5 text-[12px] text-g500">
                          {SELF_REASON}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex w-full items-center gap-3 pl-[46px] sm:w-auto sm:gap-3.5 sm:pl-0">
                    <div className="relative shrink-0">
                      <select
                        aria-label={`Role for ${user.email}`}
                        aria-describedby={isSelf ? reasonId : undefined}
                        value={user.role}
                        disabled={isSelf}
                        onChange={(event) => changeRole(user, event.target.value as UserRole)}
                        className="inline-flex h-[30px] appearance-none items-center rounded-sm border border-edge bg-surface pr-7 pl-3 text-[12.5px] font-medium text-g700 outline-none focus:border-g400 disabled:opacity-60"
                      >
                        <option value="member">Member</option>
                        <option value="admin">Admin</option>
                        <option value="reviewer">Reviewer</option>
                      </select>
                      <ChevronDown
                        aria-hidden
                        className="pointer-events-none absolute top-1/2 right-2 h-3 w-3 -translate-y-1/2 text-g500"
                      />
                    </div>
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-g500 sm:w-[110px] sm:flex-none sm:text-right">
                      {relativeActivity(user.last_login_at, now)}
                    </span>
                    <Menu>
                      <MenuDotsTrigger label={`Actions for ${user.email}`} />
                      <MenuContent>
                        {user.in_other_companies ? (
                          // the account is shared with another company: only
                          // this company's seat can be taken away from here
                          <MenuItem
                            disabled={isSelf}
                            onSelect={() => setConfirm({ kind: "seat", id: user.id })}
                            className="text-danger data-[disabled]:opacity-50"
                          >
                            Remove from company…
                          </MenuItem>
                        ) : (
                          <>
                            <MenuItem
                              disabled={isSelf}
                              onSelect={() =>
                                user.is_active
                                  ? setConfirm({ kind: "deactivate", id: user.id })
                                  : void rowAction(
                                      user.id,
                                      () => team.update(user.id, { is_active: true }),
                                      `${user.email} reactivated`,
                                      "Reactivate failed",
                                    )
                              }
                              className="data-[disabled]:opacity-50"
                            >
                              {user.is_active ? "Deactivate…" : "Reactivate"}
                            </MenuItem>
                            <MenuItem
                              disabled={isSelf}
                              onSelect={() => setConfirm({ kind: "anonymize", id: user.id })}
                              className="text-danger data-[disabled]:opacity-50"
                            >
                              Remove &amp; anonymize…
                            </MenuItem>
                          </>
                        )}
                      </MenuContent>
                    </Menu>
                  </div>
                  {confirm?.id === user.id && confirm.kind === "deactivate" ? (
                    <ConfirmRow
                      text={`Deactivate ${user.email}? They can no longer sign in until you reactivate them.`}
                      yes="Yes, deactivate"
                      onYes={() =>
                        void rowAction(
                          user.id,
                          () => team.update(user.id, { is_active: false }),
                          `${user.email} deactivated`,
                          "Deactivate failed",
                        )
                      }
                      onKeep={() => setConfirm(null)}
                    />
                  ) : null}
                  {confirm?.id === user.id && confirm.kind === "anonymize" ? (
                    <ConfirmRow
                      text={`Remove ${user.email}? Their account is wiped and deactivated - this cannot be undone.`}
                      yes="Yes, remove"
                      onYes={() =>
                        void rowAction(
                          user.id,
                          () => team.anonymize(user.id),
                          "Removed",
                          "Remove failed",
                        )
                      }
                      onKeep={() => setConfirm(null)}
                    />
                  ) : null}
                  {confirm?.id === user.id && confirm.kind === "seat" ? (
                    <ConfirmRow
                      text={`Remove ${user.email} from this company? They keep their account and their other companies.`}
                      yes="Yes, remove"
                      onYes={() =>
                        void rowAction(
                          user.id,
                          () => team.removeFromCompany(user.id),
                          "Removed from the company",
                          "Remove failed",
                        )
                      }
                      onKeep={() => setConfirm(null)}
                    />
                  ) : null}
                  {rowError?.id === user.id ? <RowError message={rowError.message} /> : null}
                </li>
              );
            })}
            {(invites ?? []).map((invite) => (
              <li
                key={invite.id}
                className="flex flex-wrap items-center gap-x-3.5 gap-y-2 border-t border-divider bg-muted-fill/40 px-[18px] py-[14px]"
              >
                <div className="flex w-full min-w-0 items-center gap-3.5 sm:w-auto sm:flex-1">
                  <div
                    aria-hidden
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-[1.5px] border-dashed border-edge text-g500"
                  >
                    <Mail aria-hidden className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <span title={invite.email} className="min-w-0 truncate font-mono text-[13px]">
                        {invite.email}
                      </span>
                      <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2 text-[11px] font-medium text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
                        invite pending
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-g500">
                      {inviteMeta(invite, now)}
                    </p>
                  </div>
                </div>
                <div className="flex w-full items-center gap-2 pl-[46px] sm:w-auto sm:pl-0">
                  <button
                    type="button"
                    onClick={() =>
                      void rowAction(
                        invite.id,
                        () => team.resendInvite(invite.id),
                        `Invite re-sent to ${invite.email}`,
                        "Failed to resend invite",
                      )
                    }
                    className="inline-flex h-[30px] items-center rounded-sm border border-edge bg-surface px-2.5 text-[12.5px] font-medium text-g700 hover:bg-muted-fill"
                  >
                    Resend
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirm({ kind: "revoke", id: invite.id })}
                    className="inline-flex h-[30px] items-center rounded-sm px-2.5 text-[12.5px] font-medium text-red-600 hover:bg-muted-fill dark:text-red-400"
                  >
                    Revoke
                  </button>
                </div>
                {confirm?.id === invite.id && confirm.kind === "revoke" ? (
                  <ConfirmRow
                    text={`Revoke the invite to ${invite.email}? Their invite link stops working.`}
                    yes="Yes, revoke"
                    onYes={() =>
                      void rowAction(
                        invite.id,
                        () => team.revokeInvite(invite.id),
                        `Invite to ${invite.email} revoked`,
                        "Failed to revoke invite",
                      )
                    }
                    onKeep={() => setConfirm(null)}
                  />
                ) : null}
                {rowError?.id === invite.id ? <RowError message={rowError.message} /> : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap gap-5 text-[12.5px] leading-[19px] text-g500">
        <span>
          <b className="font-semibold text-g700">Admin</b> - jobs, questions, team, branding
        </span>
        <span>
          <b className="font-semibold text-g700">Member</b> - day-to-day recruiting, applicant
          review
        </span>
        <span>
          <b className="font-semibold text-g700">Reviewer</b> - sees only candidates handed to
          them for an interview or a scorecard
        </span>
      </div>
    </section>
  );
}
