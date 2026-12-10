"use client";

import {
  BarChart3,
  Briefcase,
  ClipboardList,
  ExternalLink,
  Eye,
  Inbox,
  LayoutGrid,
  ListChecks,
  Menu,
  Settings,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { CompanyChip, CompanySwitcher } from "@/components/CompanySwitcher";
import { DemoBanner } from "@/components/DemoBanner";
import { SETTINGS_ROUTES } from "@/components/SettingsTabs";
import { ImpersonationBanner } from "@/components/ImpersonationBanner";
import { JoinedWelcome } from "@/components/JoinedWelcome";
import { NoticeSlot, type ShellNotice } from "@/components/NoticeSlot";
import { UserMenu } from "@/components/UserMenu";
import { careersUrl } from "@/lib/careers";
import { reviewerHome } from "@/lib/home";
import { useJoinedWelcome } from "@/lib/joined";
import { isTranslatedAdminPage, LocaleProvider, richText, useLocale } from "@/lib/i18n/locale";
import { DEFAULT_LOCALE, INTL_LOCALES, type MessageKey } from "@/lib/i18n/messages";
import { trialDaysLeft } from "@/lib/trial";
import { Wordmark } from "@/components/Wordmark";
import {
  api,
  ApiError,
  companyApi,
  stats,
  type CompanySummary,
  type PlanOut,
  type StatsOverview,
  type UserOut,
} from "@/lib/api";

const NAV: readonly {
  href: string;
  label: MessageKey;
  icon: typeof LayoutGrid;
  exact?: boolean;
  /** Routes the item covers when they do not share its href as a prefix. */
  match?: readonly string[];
  adminOnly?: boolean;
}[] = [
  { href: "/admin", label: "nav.dashboard", icon: LayoutGrid, exact: true },
  { href: "/admin/jobs", label: "nav.jobs", icon: Briefcase },
  { href: "/admin/applicants", label: "nav.applicants", icon: Inbox },
  { href: "/admin/reports", label: "nav.reports", icon: BarChart3 },
  { href: "/admin/questions", label: "nav.questions", icon: ListChecks },
  { href: "/admin/questionnaires", label: "nav.questionnaires", icon: ClipboardList },
  { href: "/admin/team", label: "nav.team", icon: Users, adminOnly: true },
  {
    href: "/admin/branding",
    label: "nav.settings",
    icon: Settings,
    match: SETTINGS_ROUTES,
    adminOnly: true,
  },
];

/** True on the route itself and on anything nested under it, never on a
 *  sibling that only shares the first letters. */
function isUnder(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function isActive(pathname: string, item: (typeof NAV)[number]): boolean {
  return item.exact
    ? pathname === item.href
    : (item.match ?? [item.href]).some((route) => isUnder(pathname, route));
}

/** What Tab can land on inside the open drawer. */
const DRAWER_FOCUSABLE =
  'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The drawer only exists below md; past it the same element is the sidebar. */
const DESKTOP_QUERY = "(min-width: 768px)";

function counterFor(label: MessageKey, overview: StatsOverview | null): number | null {
  if (!overview) return null;
  // live roles only: the jobs page opens on the Open filter
  if (label === "nav.jobs") return overview.jobs.published || null;
  if (label === "nav.applicants") return overview.applications.new || null;
  return null;
}

/** Dark 224px sidebar shell from the design handoff (screen 06). Constant-dark
 *  in both color modes; active item = accent tint over the sidebar color.
 *  Below md the sidebar becomes a drawer opened from a 52px top bar in the
 *  sidebar colour (design round 3, screens R3 03 and R3 09). The shell copy
 *  follows the admin language picked on the Account page. Pages are English
 *  until translated, so `<html lang>` stays "en" and every translated part
 *  of the shell carries `lang={locale}`; the page area carries it only on a
 *  translated page, and an untranslated one gets a single quiet line saying
 *  so (owner decision 2026-12-06, honest mix).
 *  Keyboard and screen reader contract: a skip link is the first stop, the
 *  page area is the one `<main>`, a route change moves focus to the page
 *  heading and names the tab "<Section> - <Company>", and the open drawer is
 *  a modal dialog (everything else inert, Tab wraps inside it). The page
 *  area carries the `.admin-focus` scope, so every admin page gets the one
 *  2px focus ring and the readable placeholder without opting in.
 *  Under the wordmark the shell names the workspace (logo chip + company
 *  name): a switcher menu at two or more seats, else a link to the careers
 *  page. The user block is one menu for every role (Account, language, docs,
 *  sign out); below md the top-bar avatar opens the same menu. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <LocaleProvider>
      <AdminShell>{children}</AdminShell>
    </LocaleProvider>
  );
}

function AdminShell({ children }: { children: React.ReactNode }) {
  const { locale, t } = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<UserOut | null>(null);
  const [overview, setOverview] = useState<StatsOverview | null>(null);
  const [smtpMissing, setSmtpMissing] = useState(false);
  const [usageWarnings, setUsageWarnings] = useState<string[]>([]);
  const [overPlan, setOverPlan] = useState<PlanOut | null>(null);
  const [trialPlan, setTrialPlan] = useState<PlanOut | null>(null);
  const [selfHosted, setSelfHosted] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [demo, setDemo] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [navPath, setNavPath] = useState(pathname);
  const [company, setCompany] = useState<CompanySummary | null>(null);
  const companyName = company?.name ?? null;
  // two or more seats: the phone top bar names the active company
  const [multiSeat, setMultiSeat] = useState(false);
  const joined = useJoinedWelcome(pathname);
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLElement>(null);
  const main = useRef<HTMLElement>(null);
  const focusedPath = useRef(pathname);
  const role = user?.role;

  // following a nav link closes the drawer (state adjusted during render, not in an effect)
  if (navPath !== pathname) {
    setNavPath(pathname);
    setNavOpen(false);
  }

  useEffect(() => {
    if (loadFailed) return; // retry re-arms by flipping this back
    api
      .me()
      .then(setUser)
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setLoadFailed(true); // backend down/unreachable: say so, don't skeleton forever
      });
  }, [router, loadFailed]);
  useEffect(() => {
    // a reviewer is 403 on everything under /admin: send them to their shell
    if (user?.role === "reviewer") router.replace(reviewerHome(window.location.search));
  }, [user, router]);
  useEffect(() => {
    if (user?.role !== "admin") return;
    companyApi
      .get()
      .then((company) => setSmtpMissing(!company.smtp_configured))
      .catch(() => setSmtpMissing(false)); // the banner is advisory; never block the shell
    companyApi
      .usage()
      .then((usage) => setUsageWarnings(usage.warnings))
      .catch(() => setUsageWarnings([])); // soft banner only
    companyApi
      .plan()
      .then((plan) => {
        setOverPlan(plan.over_limit ? plan : null);
        setTrialPlan(plan.trial_ends_at ? plan : null);
        setSelfHosted(plan.plan === "self_hosted");
      })
      .catch(() => {
        setOverPlan(null); // soft banners only
        setTrialPlan(null);
        setSelfHosted(false); // unknown: keep the operator's env vars out of sight
      });
  }, [user]);
  useEffect(() => {
    if (!role || role === "reviewer") return;
    api
      .providers()
      .then((p) => setDemo(p.demo === true))
      .catch(() => setDemo(false)); // the strip is advisory; never block the shell
  }, [role]);
  useEffect(() => {
    if (!user || user.role === "reviewer") return;
    stats
      .overview()
      .then(setOverview)
      .catch(() => setOverview(null)); // counters are decoration; never block the shell
  }, [pathname, user]);
  useEffect(() => {
    if (!role || role === "reviewer") return;
    companyApi
      .summary()
      .then(setCompany)
      .catch(() => setCompany(null)); // names the workspace and the tab; never block the shell
  }, [role]);
  const impersonating = Boolean(user?.impersonation_expires_at);
  useEffect(() => {
    if (!role || role === "reviewer" || impersonating) return;
    api
      .companies()
      .then((seats) => setMultiSeat(seats.length >= 2))
      .catch(() => setMultiSeat(false)); // the top bar keeps the wordmark
  }, [role, impersonating]);
  useEffect(() => {
    if (!navOpen) return;
    // move focus into the drawer (where you are, else Close), keep Tab inside
    // it, close on Escape, keep the page behind it still
    const panel = drawer.current;
    (
      panel?.querySelector<HTMLElement>('a[aria-current="page"]') ?? closeButton.current
    )?.focus();
    const onKey = (event: KeyboardEvent) => {
      // an open menu inside the drawer (company, account) owns its own keys:
      // its Escape closes the menu, not the drawer under it
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        setNavOpen(false);
        menuButton.current?.focus();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const stops = Array.from(panel.querySelectorAll<HTMLElement>(DRAWER_FOCUSABLE));
      if (stops.length === 0) return;
      const first = stops[0];
      const last = stops[stops.length - 1];
      const current = document.activeElement;
      if (!panel.contains(current)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && current === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // widening past the breakpoint turns the drawer back into the sidebar:
    // close it, or the page would stay inert next to a plain sidebar
    const desktop = typeof window.matchMedia === "function" ? window.matchMedia(DESKTOP_QUERY) : null;
    const onDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setNavOpen(false);
    };
    desktop?.addEventListener("change", onDesktop);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      desktop?.removeEventListener("change", onDesktop);
    };
  }, [navOpen]);

  // Account has no sidebar item of its own for a member (Settings is admin-only)
  const section =
    NAV.find((item) => (!item.adminOnly || role === "admin") && isActive(pathname, item))?.label ??
    (isUnder(pathname, "/admin/account") ? ("settings.account" as const) : null);
  const sectionName = section ? t(section) : null;
  const shellReady = Boolean(user) && role !== "reviewer" && !loadFailed;

  useEffect(() => {
    if (!shellReady) return;
    // every admin tab was titled "Ganek": name the section and the company.
    // Next writes the root layout's static title again after each navigation,
    // so the title is held, not set once.
    const previous = document.title;
    const title = [sectionName, companyName ?? "Ganek"].filter(Boolean).join(" - ");
    const hold = () => {
      if (document.title !== title) document.title = title;
    };
    hold();
    const observer = new MutationObserver(hold);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      document.title = previous;
    };
  }, [shellReady, sectionName, companyName]);
  useEffect(() => {
    if (!shellReady || focusedPath.current === pathname) return;
    // after a client navigation focus was left on BODY or on the sidebar link:
    // put it on the new page's heading (or the page area while it still loads)
    focusedPath.current = pathname;
    // a page that already took focus for itself (an autofocused field) keeps it
    if (main.current?.contains(document.activeElement) && document.activeElement !== main.current) return;
    const heading = main.current?.querySelector<HTMLElement>("h1");
    if (heading && !heading.hasAttribute("tabindex")) heading.tabIndex = -1;
    (heading ?? main.current)?.focus({ preventScroll: true });
  }, [shellReady, pathname]);

  if (loadFailed) {
    return (
      <main lang={locale} className="flex min-h-screen items-center justify-center bg-background px-6">
        <div className="max-w-[380px] text-center">
          <h1 className="font-heading text-[20px] font-semibold">{t("shell.backendDownTitle")}</h1>
          <p className="mt-2 text-[14px] leading-[21px] text-g600">{t("shell.backendDownBody")}</p>
          <button
            type="button"
            onClick={() => setLoadFailed(false)}
            className="mt-5 inline-flex h-9 items-center rounded-md border-[1.5px] border-edge px-4 text-[13.5px] font-semibold hover:border-accent hover:text-accent-text"
          >
            {t("shell.retry")}
          </button>
        </div>
      </main>
    );
  }
  if (!user) {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <div className="h-6 w-32 animate-pulse rounded-md bg-muted-fill" />
      </main>
    );
  }

  if (user.role === "reviewer") return null; // redirecting; render no staff chrome

  const signOut = () => {
    void api.logout().then(() => router.replace("/login"));
  };
  const visibleNav = NAV.filter((n) => !n.adminOnly || user.role === "admin");

  const pageTranslated = isTranslatedAdminPage(pathname);
  // A settings page says "not translated" below its tab strip (settings
  // layout), so the h1 and the tabs sit at the same height on every tab.
  const onSettings = SETTINGS_ROUTES.includes(pathname.replace(/\/+$/, ""));
  const trialDays = trialPlan?.trial_ends_at ? trialDaysLeft(trialPlan.trial_ends_at) : 0;

  // One slot, highest priority first: who is looking, then what reaches
  // candidates, then the plan, then the rest. Tenant admins read what happens
  // and who can fix it; env var names stay behind "For the operator" and only
  // on a self-hosted instance, where the reader may well be that operator.
  const operatorDetail = (body: React.ReactNode) =>
    selfHosted ? (
      <details className="mt-1">
        <summary className="cursor-pointer font-medium underline-offset-2 hover:underline">
          {t("shell.forOperator")}
        </summary>
        <p className="mt-1">{body}</p>
      </details>
    ) : null;
  const notices: ShellNotice[] = [];
  if (user.impersonation_expires_at) {
    notices.push({
      id: "impersonation",
      tone: "own",
      body: <ImpersonationBanner email={user.email} expiresAt={user.impersonation_expires_at} />,
    });
  }
  if (smtpMissing && !demo) {
    notices.push({
      id: "smtp",
      tone: "strong",
      testId: "notice-smtp",
      body: (
        <>
          <b className="font-semibold">{t("shell.smtpMissingLead")}</b> {t("shell.smtpMissing")}
          {operatorDetail(
            richText(t("shell.smtpOperator"), {
              vars: <code className="font-mono">GANEK_SMTP_*</code>,
              link: (
                <Link href="/admin/privacy" className="font-medium underline">
                  {t("shell.smtpMissingLink")}
                </Link>
              ),
            }),
          )}
        </>
      ),
    });
  }
  if (overPlan && overPlan.limits.max_live_jobs !== null) {
    notices.push({
      id: "over-plan",
      tone: "quiet",
      dismissible: true,
      testId: "plan-over-limit",
      body: (
        <>
          {t("shell.overLimit", { live: overPlan.live_jobs, max: overPlan.limits.max_live_jobs })}
          {overPlan.upgrade_url ? (
            <>
              {" "}
              <a href={overPlan.upgrade_url} className="font-medium underline">
                {t("shell.upgradePlan")}
              </a>
            </>
          ) : null}
        </>
      ),
    });
  }
  if (usageWarnings.length > 0) {
    notices.push({
      id: "usage",
      tone: "quiet",
      dismissible: true,
      testId: "notice-usage",
      body: (
        <>
          {t("shell.usageWarning", { warnings: usageWarnings.join(", ") })}
          {operatorDetail(
            richText(t("shell.usageOperator"), {
              vars: <code className="font-mono">GANEK_QUOTA_*</code>,
            }),
          )}
        </>
      ),
    });
  }
  if (trialPlan?.trial_ends_at && trialDays > 0) {
    notices.push({
      id: "trial",
      tone: "quiet",
      dismissible: true,
      testId: "plan-trial",
      body: (
        <>
          {t("shell.trial", {
            left: t(trialDays === 1 ? "shell.trialDayLeft" : "shell.trialDaysLeft", {
              days: trialDays,
            }),
            date: new Date(trialPlan.trial_ends_at).toLocaleDateString(INTL_LOCALES[locale]),
          })}
          {role === "admin" && trialPlan.billing_enabled ? (
            <>
              {" "}
              <Link href="/admin/billing" className="font-medium underline">
                {t("shell.choosePlan")}
              </Link>
            </>
          ) : null}
        </>
      ),
    });
  }
  if (demo) notices.push({ id: "demo", tone: "own", body: <DemoBanner /> });

  return (
    <div className="min-h-screen bg-background md:flex">
      <a
        href="#content"
        lang={locale}
        inert={navOpen}
        onClick={(event) => {
          event.preventDefault();
          main.current?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:inline-flex focus:h-9 focus:items-center focus:rounded-md focus:border focus:border-edge focus:bg-surface focus:px-3 focus:text-[13px] focus:font-medium focus:text-g700"
      >
        {t("shell.skipToContent")}
      </a>
      <header
        lang={locale}
        inert={navOpen}
        className="sticky top-0 z-20 flex h-[52px] items-center gap-3 bg-sidebar px-4 text-sidebar-foreground md:hidden"
      >
        <button
          ref={menuButton}
          type="button"
          aria-label={t("nav.open")}
          aria-expanded={navOpen}
          aria-controls="admin-nav"
          onClick={() => setNavOpen(true)}
          className="-ml-3 inline-flex h-11 w-11 items-center justify-center rounded-md hover:bg-white/10"
        >
          <Menu size={20} aria-hidden />
        </button>
        {multiSeat && company ? (
          <span
            data-testid="top-bar-company"
            className="min-w-0 shrink text-[13.5px] font-semibold text-zinc-100"
          >
            <CompanyChip name={company.name} logoUrl={company.logo_url} />
          </span>
        ) : (
          <Wordmark className="text-[18px]" accentClassName="text-accent-soft" />
        )}
        {sectionName ? (
          <span
            data-testid="top-bar-section"
            className="min-w-0 truncate border-l border-white/15 pl-3 text-[13.5px] font-medium text-zinc-200"
          >
            {sectionName}
          </span>
        ) : null}
        {user.impersonation_expires_at ? (
          <span
            role="img"
            aria-label={t("shell.operatorView")}
            title={t("shell.operatorView")}
            data-testid="top-bar-impersonation"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/10 text-accent-soft"
          >
            <Eye size={15} aria-hidden />
          </span>
        ) : null}
        <UserMenu user={user} variant="avatar" onSignOut={signOut} />
      </header>
      {navOpen ? (
        <div
          aria-hidden
          data-testid="nav-backdrop"
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
          onClick={() => setNavOpen(false)}
        />
      ) : null}
      <aside
        id="admin-nav"
        ref={drawer}
        lang={locale}
        role={navOpen ? "dialog" : undefined}
        aria-modal={navOpen ? true : undefined}
        aria-label={t("nav.label")}
        className={`fixed inset-y-0 left-0 z-40 flex w-56 flex-col bg-sidebar text-sidebar-foreground transition-transform md:z-auto md:translate-x-0 ${
          navOpen ? "translate-x-0" : "-translate-x-full max-md:invisible"
        }`}
      >
        <div className="flex items-center justify-between px-5 py-5">
          <Wordmark className="text-xl" accentClassName="text-accent-soft" />
          <button
            ref={closeButton}
            type="button"
            aria-label={t("nav.close")}
            onClick={() => {
              setNavOpen(false);
              menuButton.current?.focus();
            }}
            className="-mr-2 inline-flex h-11 w-11 items-center justify-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-zinc-200 md:hidden"
          >
            <X size={18} aria-hidden />
          </button>
        </div>
        <CompanySwitcher
          tone="dark"
          impersonating={Boolean(user.impersonation_expires_at)}
          logoUrl={company?.logo_url}
          fallback={
            company ? (
              <div data-testid="shell-company" className="px-5 pb-4">
                <div className="text-[13px] font-medium text-zinc-200">
                  <CompanyChip name={company.name} logoUrl={company.logo_url} />
                </div>
                <a
                  href={careersUrl(company.mode, company.slug, company.careers_domain)}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1.5 inline-flex items-center gap-1 text-[12px] text-zinc-400 underline-offset-2 hover:text-zinc-200 hover:underline"
                >
                  {t("switcher.careers")}
                  <ExternalLink size={11} aria-hidden />
                </a>
              </div>
            ) : null
          }
        />
        {user.impersonation_expires_at ? (
          <p
            data-testid="sidebar-impersonation"
            className="mx-3 mb-3 flex items-center gap-2 rounded-md bg-white/10 px-2.5 py-1.5 text-[12px] font-medium text-accent-soft"
          >
            <Eye size={14} aria-hidden className="shrink-0" />
            {t("shell.operatorView")}
          </p>
        ) : null}
        <nav className="flex-1 space-y-0.5 px-3">
          {visibleNav.map((item) => {
            const { href, label, icon: Icon } = item;
            const active = isActive(pathname, item);
            const isApplicants = label === "nav.applicants";
            const counter = counterFor(label, overview);
            return (
              <Link
                key={href}
                href={href}
                onClick={() => setNavOpen(false)}
                aria-current={active ? "page" : undefined}
                aria-label={
                  isApplicants && counter !== null
                    ? t("nav.applicantsAria", { count: counter })
                    : undefined
                }
                className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm ${
                  active
                    ? "font-medium text-accent-soft"
                    : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
                }`}
                style={
                  active
                    ? { background: "color-mix(in oklab, var(--accent) 32%, var(--sidebar))" }
                    : undefined
                }
              >
                <Icon size={16} strokeWidth={1.75} aria-hidden />
                <span className="flex-1">{t(label)}</span>
                {counter !== null ? (
                  <span
                    title={isApplicants ? t("nav.applicantsNewTitle", { count: counter }) : undefined}
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] ${
                      active ? "bg-white/15 text-white" : "bg-white/10 text-zinc-300"
                    }`}
                  >
                    {isApplicants ? t("nav.applicantsNew", { count: counter }) : counter}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-white/10 px-2 py-2">
          <UserMenu user={user} variant="sidebar" onSignOut={signOut} />
        </div>
      </aside>
      <main
        id="content"
        ref={main}
        tabIndex={-1}
        inert={navOpen}
        lang={pageTranslated ? locale : undefined}
        className="admin-focus min-w-0 flex-1 p-4 outline-none md:ml-56 md:p-7"
      >
        <div lang={locale} data-testid="shell-notices">
          {joined.show ? (
            <JoinedWelcome role={user.role} company={companyName} onDismiss={joined.dismiss} />
          ) : null}
          <NoticeSlot notices={notices} />
          {locale !== DEFAULT_LOCALE && !pageTranslated && !onSettings ? (
            <p data-testid="not-translated" className="mb-4 text-[12.5px] leading-[18px] text-g500">
              {t("shell.notTranslated")}
            </p>
          ) : null}
        </div>
        {children}
      </main>
    </div>
  );
}
