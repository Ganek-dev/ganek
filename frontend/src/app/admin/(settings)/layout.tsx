"use client";

import { useEffect, useState } from "react";

import { usePathname } from "next/navigation";

import { SettingsTabs } from "@/components/SettingsTabs";
import { api, type UserOut } from "@/lib/api";
import { isTranslatedAdminPage, useLocale } from "@/lib/i18n/locale";
import { DEFAULT_LOCALE } from "@/lib/i18n/messages";

/** One frame for every settings page (Branding, Hiring, Privacy, Emails,
 *  Account, Developers, Billing): the same translated h1 and the tab strip,
 *  rendered before the page below has loaded and kept when its fetch fails,
 *  so the tabs never pop in late or vanish with an error. Team stays in the
 *  sidebar. The tabs lead to admin-only pages: a member only gets here for
 *  Account, from the user menu, and sees no tabs. An untranslated page says
 *  so in one quiet line below the tabs, never above the h1, so switching
 *  tabs never moves the title or the strip. */
export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const { locale, t } = useLocale();
  const pathname = usePathname();
  const [user, setUser] = useState<UserOut | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => api.me())
      .then((me) => {
        if (!cancelled) setUser(me);
      })
      .catch(() => {
        // the admin layout handles the 401; until then the tabs stay
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const memberOnly = user !== null && user.role !== "admin";
  return (
    <div className="space-y-4">
      <h1 className="font-heading text-[22px] font-semibold tracking-[-0.01em]">
        {t("nav.settings")}
      </h1>
      {memberOnly ? null : <SettingsTabs />}
      {locale !== DEFAULT_LOCALE && !isTranslatedAdminPage(pathname) ? (
        <p
          lang={locale}
          data-testid="not-translated"
          className="text-[12.5px] leading-[18px] text-g500"
        >
          {t("shell.notTranslated")}
        </p>
      ) : null}
      {children}
    </div>
  );
}
