"use client";

import { useEffect, useRef, useState } from "react";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { companyApi } from "@/lib/api";
import { useLocale } from "@/lib/i18n/locale";
import type { MessageKey } from "@/lib/i18n/messages";

/** Settings section tabs from handoff screen 10. Team is not one of them: it
 *  has its own sidebar item and its page carries no tabs, so it lives in one
 *  place only. */
const TABS: { href: string; label: MessageKey }[] = [
  { href: "/admin/branding", label: "settings.branding" },
  { href: "/admin/hiring", label: "settings.hiring" },
  { href: "/admin/privacy", label: "settings.privacy" },
  { href: "/admin/emails", label: "settings.emails" },
  { href: "/admin/account", label: "settings.account" },
  { href: "/admin/developers", label: "settings.developers" },
];

/** Only a hosted instance with Stripe configured has a billing page. */
const BILLING_TAB: { href: string; label: MessageKey } = {
  href: "/admin/billing",
  label: "settings.billing",
};

/** Every route that shows these tabs. The sidebar's Settings item is active on
 *  all of them, so the two lists cannot drift apart. */
export const SETTINGS_ROUTES: readonly string[] = [...TABS, BILLING_TAB].map((tab) => tab.href);

/** Room the active tab keeps from the strip's edges, so it never sits
 *  under an edge fade. */
const EDGE_PX = 24;

export function SettingsTabs() {
  const pathname = usePathname();
  const { locale, t } = useLocale();
  const [billing, setBilling] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState({ start: false, end: false });

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => companyApi.plan())
      .then((plan) => {
        if (!cancelled) setBilling(plan.billing_enabled);
      })
      .catch(() => {
        // no plan answer: the tab stays hidden, the other tabs still work
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Only the plan decides: landing on /admin/billing of a self-hosted
  // instance never adds the tab (that page sends the visitor to Branding).
  const tabs = billing ? [...TABS, BILLING_TAB] : TABS;

  // On a phone the strip is wider than the page. It scrolls on its own
  // instead of widening the page, and a fade on either edge says there is
  // more to that side; when every tab fits there is no fade.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      const next = { start: el.scrollLeft > 1, end: max - el.scrollLeft > 1 };
      setFade((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      observer?.disconnect();
    };
  }, [tabs.length]);

  // The active tab is in view on every tab, also when a phone lands on
  // Developers or Billing. Only the strip scrolls, never the page.
  useEffect(() => {
    const el = scroller.current;
    const active = el?.querySelector<HTMLElement>('a[aria-current="page"]');
    if (!el || !active) return;
    const left = active.offsetLeft - EDGE_PX;
    const right = active.offsetLeft + active.offsetWidth + EDGE_PX - el.clientWidth;
    if (left < el.scrollLeft) el.scrollLeft = Math.max(0, left);
    else if (right > el.scrollLeft) el.scrollLeft = right;
  }, [pathname, tabs.length]);

  const fadeCls = "pointer-events-none absolute inset-y-0 w-8 from-background to-transparent";
  return (
    <nav lang={locale} aria-label={t("settings.label")} className="relative">
      <div
        ref={scroller}
        className="relative flex gap-1 overflow-x-auto whitespace-nowrap shadow-[inset_0_-1px_0_0_var(--color-divider)] [scrollbar-width:none] scroll-px-6 [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((tab) => {
          const active = pathname === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={`inline-flex h-9 shrink-0 items-center border-b-2 px-3 text-[13.5px] font-medium ${
                active
                  ? "border-accent text-foreground"
                  : "border-transparent text-g500 hover:text-g700"
              }`}
            >
              {t(tab.label)}
            </Link>
          );
        })}
      </div>
      {fade.start ? (
        <div aria-hidden data-testid="tabs-fade-start" className={`${fadeCls} left-0 bg-gradient-to-r`} />
      ) : null}
      {fade.end ? (
        <div aria-hidden data-testid="tabs-fade-end" className={`${fadeCls} right-0 bg-gradient-to-l`} />
      ) : null}
    </nav>
  );
}
