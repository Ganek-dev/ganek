"use client";

import { useEffect, useState } from "react";

import { accessLogApi, team, type AccessLogFilters, type AccessLogRow, type TeamUser } from "@/lib/api";
import { dateLocale, formatAge, useLocale } from "@/lib/i18n/locale";
import type { MessageKey } from "@/lib/i18n/messages";

/** Company-wide read-access log (Settings > Privacy), admins only: who
 * opened which candidate, filtered by teammate, action, candidate (name or
 * email) and a from / to day range, newest first,
 * with the same filter as a CSV file. The endpoint answers 403 for
 * members and the section then stays hidden. */

const PAGE = 50;
/** Typing in the candidate search waits this long before it queries. */
const SEARCH_DELAY_MS = 300;

const ACTION_LABELS: Record<string, MessageKey> = {
  view: "accessLog.actionView",
  cv_download: "accessLog.actionCv",
  quiz_answers: "accessLog.actionQuiz",
  dsar_export: "accessLog.actionDsar",
};

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

function actorName(row: AccessLogRow, t: T): string {
  if (row.api_key_name) return t("accessLog.apiKey", { name: row.api_key_name });
  return row.actor_label || row.actor_email || t("accessLog.removedTeammate");
}

const selectCls =
  "h-8 rounded-md border border-edge bg-surface px-2 text-[13px] text-g700 disabled:opacity-50";
const dateCls =
  "h-8 rounded-md border border-edge bg-surface px-2 font-mono text-[12.5px] text-g700 disabled:opacity-50";

/** Exact date and time ("8 Dec 2026, 14:05"), so repeated opens of one
 * candidate stay distinguishable as evidence. */
function exactTime(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function AccessLogSection({ now }: { now: Date }) {
  const { t, locale } = useLocale();
  const intlLocale = dateLocale(locale);
  const [teammates, setTeammates] = useState<TeamUser[]>([]);
  const [actor, setActor] = useState("");
  const [action, setAction] = useState("");
  const [candidateDraft, setCandidateDraft] = useState("");
  const [candidate, setCandidate] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [rows, setRows] = useState<AccessLogRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    team
      .list()
      .then(setTeammates)
      .catch(() => setTeammates([]));
  }, []);

  const filters: AccessLogFilters = {
    ...(actor ? { actor_user_id: actor } : {}),
    ...(action ? { action } : {}),
    ...(candidate ? { candidate } : {}),
    ...(dateFrom ? { date_from: dateFrom } : {}),
    ...(dateTo ? { date_to: dateTo } : {}),
  };
  const filterKey = `${actor}|${action}|${candidate}|${dateFrom}|${dateTo}`;

  // The search box stays editable while a page loads; only the settled
  // text becomes a filter, and only when it differs from the current one.
  useEffect(() => {
    const next = candidateDraft.trim();
    if (next === candidate) return;
    const timer = setTimeout(() => {
      setBusy(true);
      setCandidate(next);
      setOffset(0);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [candidateDraft, candidate]);

  useEffect(() => {
    let cancelled = false;
    accessLogApi
      .list({ ...filters, limit: PAGE, offset })
      .then((page) => {
        if (cancelled) return;
        setTotal(page.total);
        setRows((prev) => (offset === 0 || prev === null ? page.items : [...prev, ...page.items]));
      })
      .catch(() => {
        if (!cancelled) setHidden(true); // members: 403
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, offset]);

  if (hidden) return null;

  // An unchanged value fires no fetch, so it must not set busy either:
  // the selects would stay disabled for good.
  function changeFilter(setter: (value: string) => void, current: string, value: string) {
    if (value === current) return;
    setBusy(true);
    setter(value);
    setOffset(0);
  }

  function clearFilters() {
    setBusy(true);
    setActor("");
    setAction("");
    setCandidateDraft("");
    setCandidate("");
    setDateFrom("");
    setDateTo("");
    setOffset(0);
  }

  const filtered =
    actor !== "" || action !== "" || candidate !== "" || dateFrom !== "" || dateTo !== "";

  return (
    <div className="card space-y-3 p-4">
      <div>
        <h2 className="card-title">{t("accessLog.title")}</h2>
        <p className="mt-0.5 text-[12.5px] leading-[18px] text-g500">{t("accessLog.description")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label={t("accessLog.teammate")}
          value={actor}
          disabled={busy}
          onChange={(event) => changeFilter(setActor, actor, event.target.value)}
          className={selectCls}
        >
          <option value="">{t("accessLog.everyone")}</option>
          {teammates.map((user) => (
            <option key={user.id} value={user.id}>
              {user.display_label || user.email}
            </option>
          ))}
        </select>
        <select
          aria-label={t("accessLog.action")}
          value={action}
          disabled={busy}
          onChange={(event) => changeFilter(setAction, action, event.target.value)}
          className={selectCls}
        >
          <option value="">{t("accessLog.anyAction")}</option>
          <option value="view">{t("accessLog.filterView")}</option>
          <option value="cv_download">{t("accessLog.filterCv")}</option>
          <option value="quiz_answers">{t("accessLog.filterQuiz")}</option>
          <option value="dsar_export">{t("accessLog.filterDsar")}</option>
        </select>
        <input
          type="search"
          aria-label={t("accessLog.candidateSearch")}
          placeholder={t("accessLog.candidatePlaceholder")}
          value={candidateDraft}
          maxLength={200}
          onChange={(event) => setCandidateDraft(event.target.value)}
          className="h-8 w-44 rounded-md border border-edge bg-surface px-2 text-[13px] text-g700 placeholder:text-g500"
        />
        <label className="flex items-center gap-1.5 text-[12.5px] text-g500">
          {t("accessLog.from")}
          <input
            type="date"
            value={dateFrom}
            max={dateTo || undefined}
            disabled={busy}
            onChange={(event) => changeFilter(setDateFrom, dateFrom, event.target.value)}
            className={dateCls}
          />
        </label>
        <label className="flex items-center gap-1.5 text-[12.5px] text-g500">
          {t("accessLog.to")}
          <input
            type="date"
            value={dateTo}
            min={dateFrom || undefined}
            disabled={busy}
            onChange={(event) => changeFilter(setDateTo, dateTo, event.target.value)}
            className={dateCls}
          />
        </label>
        <a
          href={accessLogApi.exportUrl(filters)}
          download
          className="ml-auto inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
        >
          {t("accessLog.downloadCsv")}
        </a>
      </div>
      {rows === null ? (
        <div aria-busy="true" className="space-y-2">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="h-6 animate-pulse rounded-sm bg-muted-fill" />
          ))}
        </div>
      ) : rows.length === 0 && filtered ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-[13px] text-g500">{t("accessLog.noMatch")}</p>
          <button
            type="button"
            disabled={busy}
            onClick={clearFilters}
            className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50"
          >
            {t("accessLog.clearFilters")}
          </button>
        </div>
      ) : rows.length === 0 ? (
        <p className="text-[13px] text-g500">{t("accessLog.empty")}</p>
      ) : (
        // Below md each row stacks into three lines: who and what, candidate
        // and job, then when; from md up it is a five-column table.
        <table className="block w-full text-[13px] md:table">
          <thead className="hidden md:table-header-group">
            <tr className="text-left font-mono text-[11px] tracking-[0.08em] text-g500 uppercase">
              <th className="py-1 pr-3 font-medium">{t("accessLog.who")}</th>
              <th className="py-1 pr-3 font-medium">{t("accessLog.what")}</th>
              <th className="py-1 pr-3 font-medium">{t("accessLog.candidate")}</th>
              <th className="py-1 pr-3 font-medium">{t("accessLog.job")}</th>
              <th className="py-1 text-right font-medium">{t("accessLog.when")}</th>
            </tr>
          </thead>
          <tbody className="block md:table-row-group">
            {rows.map((row) => (
              <tr
                key={row.id}
                className="grid grid-cols-[auto_1fr] gap-x-1.5 border-t border-divider py-1.5 md:table-row md:py-0"
              >
                <td className="text-g700 md:table-cell md:py-1.5 md:pr-3">{actorName(row, t)}</td>
                <td className="text-g600 md:table-cell md:py-1.5 md:pr-3">
                  {ACTION_LABELS[row.action] ? t(ACTION_LABELS[row.action]) : row.action}
                </td>
                <td className="text-g700 md:table-cell md:py-1.5 md:pr-3">{row.candidate_name}</td>
                <td className="text-g600 md:table-cell md:py-1.5 md:pr-3">{row.job_title}</td>
                <td className="col-span-2 whitespace-nowrap md:table-cell md:py-1.5 md:text-right">
                  <time dateTime={row.created_at} className="font-mono text-[11px] text-g600">
                    {exactTime(row.created_at, intlLocale)}
                  </time>
                  <span className="ml-2 text-[11px] text-g500 md:ml-0 md:block">
                    {formatAge(t, row.created_at, now)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows !== null && rows.length < total ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setOffset(rows.length);
          }}
          className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50"
        >
          {t("accessLog.showMore")}
        </button>
      ) : null}
    </div>
  );
}
