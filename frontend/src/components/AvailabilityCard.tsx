"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { Clock } from "lucide-react";

import { UnsavedChangesGuard } from "@/components/UnsavedChangesGuard";
import { api, type Availability, type DayKey, type DayWindow } from "@/lib/api";
import { useLocale } from "@/lib/i18n/locale";
import { BusyLabel } from "@/components/BusyLabel";

/** Account settings card: the recruiter's weekly interview-availability
 * window, used by the slot engine to offer times to candidates, plus the
 * default meeting location copied onto each interview request. Loads the
 * saved (or default Mon-Fri 9-17) schedule, edits happen client-side, Save
 * PUTs the whole week + the location + the zone the hours are in. That zone
 * is the saved one: a recruiter who opens this page while travelling keeps
 * their home hours unless they press "Use <browser zone>". Only a schedule
 * that never had a zone takes the browser's. */

const DAYS: DayKey[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

const DEFAULT_WINDOW: DayWindow = { start: "09:00", end: "17:00" };

function buildTimeOptions(): string[] {
  const times: string[] = [];
  for (let hour = 0; hour < 24; hour++) {
    for (const minute of [0, 30]) {
      times.push(`${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`);
    }
  }
  return times;
}

const TIME_OPTIONS = buildTimeOptions();

type Snapshot = { days: Partial<Record<DayKey, DayWindow>>; location: string; zone: string };

function sameSnapshot(a: Snapshot, b: Snapshot): boolean {
  if (a.location !== b.location || a.zone !== b.zone) return false;
  return DAYS.every((d) => {
    const x = a.days[d];
    const y = b.days[d];
    if (!x || !y) return !x && !y;
    return x.start === y.start && x.end === y.end;
  });
}

const selectCls =
  "h-8 rounded-md border border-edge bg-transparent px-2 text-[13px] outline-none focus:border-g400 disabled:opacity-40";

export function AvailabilityCard({ headingLevel = 2 }: { headingLevel?: 2 | 3 } = {}) {
  const { t } = useLocale();
  const Title = headingLevel === 3 ? "h3" : "h2";
  const [loaded, setLoaded] = useState(false);
  const [days, setDays] = useState<Partial<Record<DayKey, DayWindow>>>({});
  const [location, setLocation] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const browserZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  // the zone stored with the schedule ("" = never set) and the zone Save sends
  const [savedZone, setSavedZone] = useState("");
  const [zone, setZone] = useState(browserZone);
  const baseline = useRef<Snapshot | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .availability.get()
      .then((res: Availability) => {
        if (cancelled) return;
        const stored = res.timezone ?? "";
        setDays(res.days);
        setLocation(res.location ?? "");
        setIsDefault(res.is_default);
        setSavedZone(stored);
        setZone(stored || browserZone);
        baseline.current = { days: res.days, location: res.location ?? "", zone: stored || browserZone };
        setLoaded(true);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : t("availability.loadFailed"));
        setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
    // load once; a language switch must not refetch and drop unsaved edits
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const invalidDay = DAYS.find((d) => {
    const window = days[d];
    return window ? window.start >= window.end : false;
  });

  const checkedDays = DAYS.filter((d) => Boolean(days[d]));
  const firstChecked = checkedDays[0];

  function isDirty(): boolean {
    if (!baseline.current) return false;
    return !sameSnapshot(baseline.current, { days, location: location.trim(), zone });
  }

  function applyToChecked() {
    if (!firstChecked) return;
    const source = days[firstChecked];
    if (!source) return;
    setSaved(false);
    setDays((prev) => {
      const next = { ...prev };
      for (const d of DAYS) if (next[d]) next[d] = { ...source };
      return next;
    });
  }

  function chooseZone(next: string) {
    setSaved(false);
    setZone(next);
  }

  function toggleDay(key: DayKey) {
    setSaved(false);
    setDays((prev) => {
      if (prev[key]) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: { ...DEFAULT_WINDOW } };
    });
  }

  function setTime(key: DayKey, field: "start" | "end", value: string) {
    setSaved(false);
    setDays((prev) => {
      const current = prev[key];
      if (!current) return prev;
      return { ...prev, [key]: { ...current, [field]: value } };
    });
  }

  async function handleSave() {
    setError(null);
    setSaved(false);
    setSaving(true);
    try {
      const result = await api.availability.set({
        timezone: zone,
        days,
        location: location.trim(),
      });
      const stored = result.timezone || zone;
      setDays(result.days);
      setLocation(result.location ?? "");
      setIsDefault(result.is_default);
      setSavedZone(stored);
      setZone(stored);
      baseline.current = { days: result.days, location: result.location ?? "", zone: stored };
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("availability.saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  const invalidId = "availability-invalid";

  if (!loaded) {
    return (
      // mirrors the loaded card (header, seven day rows, location, save) so
      // the swap does not move anything below it
      <div className="card p-5" aria-busy="true">
        <div className="h-5 w-48 animate-pulse rounded bg-muted-fill" />
        <div className="mt-1.5 h-4 w-72 max-w-full animate-pulse rounded bg-muted-fill" />
        <div className="mt-4 flex flex-col">
          {DAYS.map((key) => (
            <div key={key} className="flex h-12 items-center border-b border-edge last:border-b-0">
              <div className="h-4 w-full animate-pulse rounded bg-muted-fill" />
            </div>
          ))}
        </div>
        <div className="mt-4 h-[62px] animate-pulse rounded-md bg-muted-fill" />
        <div className="mt-1.5 h-[18px] w-64 max-w-full animate-pulse rounded bg-muted-fill" />
        <div className="mt-4 h-8 w-32 animate-pulse rounded-md bg-muted-fill" />
      </div>
    );
  }

  return (
    <div className="card p-5">
      <UnsavedChangesGuard
        isDirty={isDirty}
        labels={{
          title: t("unsaved.title"),
          body: t("unsaved.body"),
          stay: t("unsaved.stay"),
          leave: t("unsaved.leave"),
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <Title className="card-title flex items-center gap-1.5">
            <Clock aria-hidden className="h-4 w-4 text-g500" />
            {t("availability.title")}
          </Title>
          <p className="mt-0.5 text-[12.5px] text-g500">{t("availability.description")}</p>
        </div>
        <span className="inline-flex h-6 shrink-0 items-center rounded-full border border-edge px-2.5 text-[11px] font-medium text-g500">
          <span className="font-mono text-g600">{zone}</span>
          &nbsp;{t("availability.yourZone")}
        </span>
      </div>

      {savedZone && savedZone !== browserZone ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-edge bg-muted-fill/40 px-3 py-2 text-[12.5px] text-g500">
          <p>
            {zone === savedZone
              ? t("availability.zoneMismatch", { saved: savedZone, browser: browserZone })
              : t("availability.zoneSwitched", { zone })}
          </p>
          <button
            type="button"
            onClick={() => chooseZone(zone === savedZone ? browserZone : savedZone)}
            className="inline-flex h-7 shrink-0 items-center rounded-md border border-edge px-2.5 text-[12.5px] font-medium text-foreground hover:bg-muted-fill"
          >
            {zone === savedZone
              ? t("availability.useZone", { zone: browserZone })
              : t("availability.keepZone", { zone: savedZone })}
          </button>
        </div>
      ) : null}

      {isDefault ? (
        <p className="mt-3 rounded-md border border-edge bg-muted-fill/40 px-3 py-2 text-[12.5px] text-g500">
          {t("availability.defaultHours")}
        </p>
      ) : null}

      <div className="mt-4 flex flex-col">
        {DAYS.map((key) => {
          const window = days[key];
          const enabled = Boolean(window);
          const label = t(`day.${key}`);
          return (
            <div
              key={key}
              className="flex items-center gap-3 border-b border-edge py-2 last:border-b-0"
            >
              <label className="flex w-20 shrink-0 items-center gap-2">
                <input
                  type="checkbox"
                  aria-label={label}
                  checked={enabled}
                  onChange={() => toggleDay(key)}
                  className="h-4 w-4 rounded border-edge accent-[var(--accent)]"
                />
                <span className="text-[13px] font-medium">{t(`dayShort.${key}`)}</span>
              </label>
              <select
                aria-label={t("availability.startTime", { day: label })}
                value={window?.start ?? DEFAULT_WINDOW.start}
                disabled={!enabled}
                onChange={(event) => setTime(key, "start", event.target.value)}
                className={selectCls}
              >
                {TIME_OPTIONS.map((time) => (
                  <option key={time} value={time}>
                    {time}
                  </option>
                ))}
              </select>
              <span aria-hidden className="text-g500">
                -
              </span>
              <select
                aria-label={t("availability.endTime", { day: label })}
                value={window?.end ?? DEFAULT_WINDOW.end}
                disabled={!enabled}
                onChange={(event) => setTime(key, "end", event.target.value)}
                className={selectCls}
              >
                {TIME_OPTIONS.map((time) => (
                  <option key={time} value={time}>
                    {time}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </div>

      {firstChecked && checkedDays.length > 1 ? (
        <button
          type="button"
          onClick={applyToChecked}
          className="mt-2 self-start text-[12.5px] font-medium text-g600 underline-offset-2 hover:underline"
        >
          {t("availability.applyToChecked", { day: t(`day.${firstChecked}`) })}
        </button>
      ) : null}

      <label className="mt-4 flex flex-col gap-1.5">
        <span className="text-[13px] font-medium">{t("availability.location")}</span>
        <input
          type="text"
          value={location}
          maxLength={500}
          onChange={(event) => {
            setSaved(false);
            setLocation(event.target.value);
          }}
          placeholder={t("availability.locationPlaceholder")}
          className="h-9 rounded-md border border-edge bg-transparent px-2.5 text-[13px] outline-none focus:border-g400"
        />
      </label>
      <p className="mt-1.5 text-[12px] text-g500">
        {t("availability.locationHint")}
      </p>

      <div className="mt-4">
        {invalidDay ? (
          <p id={invalidId} role="alert" className="mb-2 text-sm text-danger">
            {t("availability.invalid", { day: t(`day.${invalidDay}`) })}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mb-2 text-sm text-danger">
            {error}
          </p>
        ) : null}
        {saved ? (
          <p className="mb-2 text-sm text-emerald-700 dark:text-emerald-400">{t("availability.saved")}</p>
        ) : null}
        <button
          aria-busy={saving || undefined}
          type="button"
          onClick={handleSave}
          disabled={saving || Boolean(invalidDay)}
          aria-describedby={invalidDay ? invalidId : undefined}
          className="inline-flex h-8 items-center rounded-md bg-inverse px-3.5 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
        >
          <BusyLabel busy={saving}>{t("availability.save")}</BusyLabel>
        </button>
      </div>
    </div>
  );
}
