"use client";

import { useEffect, useState } from "react";

import { SettingsTabs } from "@/components/SettingsTabs";
import { api, type UserOut } from "@/lib/api";
import { useLocale } from "@/lib/i18n/locale";

/** One frame for every settings page (Branding, Hiring, Privacy, Emails,
 *  Account, Developers, Billing): the same translated h1 and the tab strip,
 *  rendered before the page below has loaded and kept when its fetch fails,
 *  so the tabs never pop in late or vanish with an error. Team stays in the
 *  sidebar. The tabs lead to admin-only pages: a member only gets here for
 *  Account, from the user menu, and sees no tabs. */
export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const { t } = useLocale();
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
      {children}
    </div>
  );
}
