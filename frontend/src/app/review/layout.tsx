"use client";

import * as MenuPrimitive from "@radix-ui/react-dropdown-menu";
import { ChevronDown, LogOut, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { CompanySwitcher } from "@/components/CompanySwitcher";
import { JoinedWelcome } from "@/components/JoinedWelcome";
import { Wordmark } from "@/components/Wordmark";
import { api, ApiError, companyApi, type UserOut } from "@/lib/api";
import { safeNext } from "@/lib/home";
import { useJoinedWelcome } from "@/lib/joined";
import { LocaleProvider, useLocale } from "@/lib/i18n/locale";
import type { MessageKey } from "@/lib/i18n/messages";
import { useHeldTitle } from "@/lib/use-held-title";

/** Tab titles for the shell's own routes. A candidate's scorecard names its
 * tab itself ("<candidate> - Scorecard - Ganek"), it knows the name. */
function reviewTitle(
  pathname: string | null,
  t: (key: MessageKey) => string,
): string | null {
  if (pathname === "/review") return `${t("review.yourCandidates")} - Ganek`;
  if (pathname === "/review/account") return `${t("account.title")} - Ganek`;
  return null;
}

const MENU_ITEM =
  "flex w-full cursor-default items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] outline-none data-[highlighted]:bg-muted-fill focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus-ring)] max-sm:min-h-11";

/** The header frame, shared by the loading state so nothing jumps when
 * /auth/me resolves. */
function HeaderFrame({ children }: { children: React.ReactNode }) {
  return (
    <header className="border-b border-divider bg-surface">
      <div className="mx-auto flex h-14 max-w-[960px] items-center gap-3 px-4 sm:gap-4 sm:px-5">
        {children}
      </div>
    </header>
  );
}

/** Reduced shell for reviewers (scorecards spec 5.2): company name, the
 * "Your candidates" title and an account menu. A staff surface, so no
 * per-company brand vars. A reviewer session is 403 on every staff route,
 * so this shell calls only /auth/me and /company/summary - no stats, no
 * providers, none of the admin layout's banners.
 * The whole portal (queue, Account, scorecard page) is translated, so it
 * follows the language picked on its Account page and `<html lang>`
 * follows it too (the admin keeps "en" for its honest mix). */
export default function ReviewLayout({ children }: { children: React.ReactNode }) {
  return (
    <LocaleProvider>
      <ReviewShell>{children}</ReviewShell>
    </LocaleProvider>
  );
}

function ReviewShell({ children }: { children: React.ReactNode }) {
  const { locale, t } = useLocale();
  const router = useRouter();
  const [user, setUser] = useState<UserOut | null>(null);
  const [company, setCompany] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const pathname = usePathname();
  const joined = useJoinedWelcome(pathname ?? "/review");
  useHeldTitle(user ? reviewTitle(pathname, t) : null);

  useEffect(() => {
    document.documentElement.lang = locale;
    return () => {
      document.documentElement.lang = "en";
    };
  }, [locale]);

  useEffect(() => {
    if (loadFailed) return; // retry re-arms by flipping this back
    api
      .me()
      .then((me) => {
        if (me.role !== "reviewer") {
          router.replace("/admin");
          return;
        }
        setUser(me);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) {
          // keep the deep link: the request email opens one candidate
          const next = safeNext(window.location.pathname);
          router.replace(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
          return;
        }
        setLoadFailed(true);
      });
  }, [router, loadFailed]);
  useEffect(() => {
    if (!user) return;
    companyApi
      .summary()
      .then((summary) => setCompany(summary.name))
      .catch(() => setCompany(null)); // the name is decoration; never block the shell
  }, [user]);

  if (loadFailed) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-6">
        <div className="max-w-[380px] text-center">
          <h1 className="font-heading text-[20px] font-semibold">{t("review.backendTitle")}</h1>
          <p className="mt-2 text-[14px] leading-[21px] text-g600">{t("review.backendBody")}</p>
          <button
            type="button"
            onClick={() => setLoadFailed(false)}
            className="mt-5 inline-flex h-9 items-center rounded-md border-[1.5px] border-edge px-4 text-[13.5px] font-semibold hover:border-accent hover:text-accent-text"
          >
            {t("review.retry")}
          </button>
        </div>
      </main>
    );
  }
  if (!user) {
    return (
      <div aria-busy="true" className="min-h-screen bg-background">
        <HeaderFrame>
          <Wordmark className="text-lg" accentClassName="text-accent-text" />
          <span
            data-testid="review-header-skeleton"
            aria-hidden
            className="h-4 w-24 animate-pulse rounded bg-muted-fill"
          />
          <span aria-hidden className="ml-auto h-9 w-11 animate-pulse rounded-md bg-muted-fill sm:w-36" />
        </HeaderFrame>
        <main className="mx-auto max-w-[960px] px-4 py-7 sm:px-5">
          <div aria-hidden className="h-24 animate-pulse rounded-md bg-muted-fill" />
        </main>
      </div>
    );
  }

  const label = user.display_label || user.display_name || user.email;
  const onList = pathname === "/review";

  return (
    <div className="admin-focus min-h-screen bg-background">
      <HeaderFrame>
        {/* the Wordmark is the home link; a multi-seat switcher is a menu
            of its own, so it sits beside the link, never inside it */}
        <Link
          href="/review"
          aria-label={t("review.home")}
          className="inline-flex shrink-0 items-center rounded-md max-sm:min-h-11"
        >
          <Wordmark className="text-lg" accentClassName="text-accent-text" />
        </Link>
        <CompanySwitcher
          tone="light"
          impersonating={Boolean(user.impersonation_expires_at)}
          fallback={
            company ? (
              <span className="min-w-0 truncate text-[13.5px] font-medium text-g600">
                {company}
              </span>
            ) : (
              <span aria-hidden className="h-4 w-24 animate-pulse rounded bg-muted-fill" />
            )
          }
        />
        {/* below sm the Wordmark link does this job: the header keeps room
            for the company name */}
        <Link
          href="/review"
          aria-current={onList ? "page" : undefined}
          className={`ml-2 hidden shrink-0 rounded-sm text-[13.5px] font-semibold underline-offset-[6px] hover:text-accent-text sm:inline ${
            onList ? "text-accent-text underline decoration-2" : ""
          }`}
        >
          {t("review.yourCandidates")}
        </Link>
        <MenuPrimitive.Root>
          <MenuPrimitive.Trigger className="ml-auto inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-md border border-edge px-2.5 text-[13px] font-medium hover:bg-muted-fill/50 data-[state=open]:bg-muted-fill/50 sm:h-9 sm:px-3">
            <UserRound size={15} aria-hidden />
            {/* below sm the name stays in the accessible name only */}
            <span className="sr-only max-w-[160px] truncate sm:not-sr-only">{label}</span>
            <ChevronDown size={14} aria-hidden />
          </MenuPrimitive.Trigger>
          <MenuPrimitive.Portal>
            <MenuPrimitive.Content
              align="end"
              sideOffset={6}
              className="z-50 flex w-48 flex-col rounded-md border border-edge bg-surface p-1.5 text-left text-foreground shadow-lg"
            >
              <MenuPrimitive.Item asChild className={MENU_ITEM}>
                <Link href="/review/account">
                  <UserRound size={14} aria-hidden />
                  {t("account.title")}
                </Link>
              </MenuPrimitive.Item>
              <MenuPrimitive.Item
                className={MENU_ITEM}
                onSelect={() => {
                  void api.logout().then(() => router.replace("/login"));
                }}
              >
                <LogOut size={14} aria-hidden />
                {t("review.signOut")}
              </MenuPrimitive.Item>
            </MenuPrimitive.Content>
          </MenuPrimitive.Portal>
        </MenuPrimitive.Root>
      </HeaderFrame>
      <main className="mx-auto max-w-[960px] px-4 py-7 sm:px-5">
        {joined.show ? (
          <JoinedWelcome role={user.role} company={company} onDismiss={joined.dismiss} />
        ) : null}
        {children}
      </main>
    </div>
  );
}
