"use client";

import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";

import { relativeAge, type RelativeAge } from "@/lib/time";

import {
  DEFAULT_LOCALE,
  INTL_LOCALES,
  isLocale,
  translate,
  type Locale,
  type MessageKey,
} from "./messages";

/** Admin UI locale, kept per browser. Storage can be missing or throw
 * (private mode, blocked site data), so every access is guarded and the
 * app falls back to English. */
export const LOCALE_STORAGE_KEY = "ganek.admin.locale";

export function readStoredLocale(): Locale {
  try {
    const value = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(value) ? value : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

/** The browser's own language as a locale ("de-DE" gives "de"), or null
 * when it names none we have. */
export function browserLocale(): Locale | null {
  try {
    const tags = navigator.languages?.length ? navigator.languages : [navigator.language];
    for (const tag of tags) {
      const base = (tag ?? "").toLowerCase().split("-")[0];
      if (isLocale(base)) return base;
    }
  } catch {
    /* no navigator (server render): fall through */
  }
  return null;
}

/** For a page a visitor may open before ever picking a language (the
 * team invite): the stored choice when there is one, else the browser
 * language, else English. */
export function readPreferredLocale(): Locale {
  try {
    const value = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(value)) return value;
  } catch {
    /* storage blocked: the browser language still applies */
  }
  return browserLocale() ?? DEFAULT_LOCALE;
}

function storeLocale(locale: Locale) {
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    /* the choice still applies for this page view */
  }
}

/** Admin pages whose own copy goes through `t()`. Every other admin page
 * is still English, so `<html lang>` stays "en" (owner decision 2026-12-06,
 * honest mix): the provider never touches it, and each translated part
 * (sidebar, settings tabs, banners, the pages below) carries its own
 * `lang`, so a screen reader pronounces each part in its language. Add a
 * path here when its page is translated. */
export const TRANSLATED_ADMIN_PATHS: readonly string[] = [
  "/admin/account",
  "/admin/billing",
  "/admin/branding",
  "/admin/developers",
  "/admin/emails",
  "/admin/privacy",
  "/admin/team",
];

export function isTranslatedAdminPage(pathname: string): boolean {
  return TRANSLATED_ADMIN_PATHS.includes(pathname.replace(/\/+$/, ""));
}

type LocaleContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
};

// Outside a provider (candidate pages, isolated component tests) the UI is English.
const LocaleContext = createContext<LocaleContextValue>({
  locale: DEFAULT_LOCALE,
  setLocale: storeLocale,
  t: (key, vars) => translate(DEFAULT_LOCALE, key, vars),
});

/** `fixed` pins the locale for a subtree (a shared component on a page
 * that is not translated yet stays English); without it the stored
 * choice applies. `browserFallback` lets a visitor with no stored choice
 * get their browser language instead of English. */
export function LocaleProvider({
  children,
  fixed,
  browserFallback = false,
}: {
  children: React.ReactNode;
  fixed?: Locale;
  browserFallback?: boolean;
}) {
  const [stored, setLocaleState] = useState<Locale>(() => {
    if (typeof window === "undefined") return DEFAULT_LOCALE;
    return browserFallback ? readPreferredLocale() : readStoredLocale();
  });
  const locale = fixed ?? stored;

  const setLocale = useCallback((next: Locale) => {
    storeLocale(next);
    setLocaleState(next);
  }, []);

  const value = useMemo<LocaleContextValue>(
    () => ({ locale, setLocale, t: (key, vars) => translate(locale, key, vars) }),
    [locale, setLocale],
  );
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext);
}

/** The Intl locale for dates on admin pages: the admin language, with
 * English day-first ("6 Dec") like the rest of the admin's dates. */
export function dateLocale(locale: Locale): string {
  return locale === DEFAULT_LOCALE ? "en-GB" : INTL_LOCALES[locale];
}

const AGE_KEYS: Record<RelativeAge["unit"], MessageKey> = {
  now: "time.justNow",
  m: "time.minutesAgo",
  h: "time.hoursAgo",
  d: "time.daysAgo",
  w: "time.weeksAgo",
};

/** `relativeTime` in the admin language ("5m ago", "vor 5 Min."). */
export function formatAge(
  t: (key: MessageKey, vars?: Record<string, string | number>) => string,
  iso: string,
  now: Date = new Date(),
): string {
  const { unit, n } = relativeAge(iso, now);
  return t(AGE_KEYS[unit], { n });
}

/** "4 days ago" / "vor 4 Tagen": the age spelled out in the admin
 * language, for sentences ("Asked by Erika 4 days ago"). */
export function formatAgeWords(
  locale: Locale,
  t: (key: MessageKey, vars?: Record<string, string | number>) => string,
  iso: string,
  now: Date = new Date(),
): string {
  const { unit, n } = relativeAge(iso, now);
  if (unit === "now") return t("time.justNow");
  const intlUnit = ({ m: "minute", h: "hour", d: "day", w: "week" } as const)[unit];
  return new Intl.RelativeTimeFormat(INTL_LOCALES[locale], { numeric: "always" }).format(
    -n,
    intlUnit,
  );
}

/** Render a translated template whose `{name}` placeholders are React
 * nodes (a styled code word inside a sentence). Unknown placeholders stay
 * visible as text. */
export function richText(template: string, nodes: Record<string, React.ReactNode>): React.ReactNode[] {
  return template.split(/(\{\w+\})/).map((part, index) => {
    const match = /^\{(\w+)\}$/.exec(part);
    if (match && match[1] in nodes) return <Fragment key={index}>{nodes[match[1]]}</Fragment>;
    return part;
  });
}
