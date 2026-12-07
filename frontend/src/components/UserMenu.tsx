"use client";

import * as MenuPrimitive from "@radix-ui/react-dropdown-menu";
import { BookOpen, Check, ChevronsUpDown, LogOut, UserRound } from "lucide-react";
import Link from "next/link";

import type { UserOut } from "@/lib/api";
import { useLocale } from "@/lib/i18n/locale";
import { isLocale, LOCALE_NAMES, LOCALES } from "@/lib/i18n/messages";
import { initials } from "@/lib/initials";
import { APP_VERSION, DOCS_URL } from "@/lib/version";

const AVATAR_STYLE = { background: "color-mix(in oklab, var(--accent) 55%, var(--sidebar))" };

const itemCls =
  "flex w-full cursor-default items-center gap-2 px-3 py-1.5 text-left text-[13px] outline-none data-[highlighted]:bg-muted-fill";

/** The signed-in person in the admin shell, and the one menu every role
 * gets: Account (a member has no Settings item to reach it through), the
 * admin language, the docs with the running version, Sign out.
 * `sidebar` is the footer row (avatar + name), `avatar` the round button in
 * the mobile top bar. */
export function UserMenu({
  user,
  variant,
  onSignOut,
}: {
  user: UserOut;
  variant: "sidebar" | "avatar";
  onSignOut: () => void;
}) {
  const { locale, setLocale, t } = useLocale();
  const name = user.display_name?.trim() || user.email;
  const mark = initials(user.email, user.display_name);
  const sidebar = variant === "sidebar";

  return (
    <MenuPrimitive.Root>
      <MenuPrimitive.Trigger
        aria-label={t("shell.accountMenu", { name })}
        className={
          sidebar
            ? "flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-white/5 data-[state=open]:bg-white/10"
            : "ml-auto -mr-2 inline-flex h-11 w-11 items-center justify-center rounded-md hover:bg-white/10 data-[state=open]:bg-white/10"
        }
      >
        <span
          aria-hidden
          className={`flex shrink-0 items-center justify-center rounded-full font-mono text-[11px] text-white ${
            sidebar ? "h-8 w-8" : "h-7 w-7"
          }`}
          style={AVATAR_STYLE}
        >
          {mark}
        </span>
        {sidebar ? (
          <>
            <span className="min-w-0 flex-1 truncate text-xs text-zinc-300">{name}</span>
            <ChevronsUpDown size={14} aria-hidden className="shrink-0 text-zinc-400" />
          </>
        ) : null}
      </MenuPrimitive.Trigger>
      <MenuPrimitive.Portal>
        <MenuPrimitive.Content
          lang={locale}
          align={sidebar ? "start" : "end"}
          side={sidebar ? "top" : "bottom"}
          sideOffset={6}
          className="z-50 w-56 rounded-md border border-edge bg-surface py-1 text-left text-foreground shadow-lg"
        >
          <div className="border-b border-divider px-3 pb-2 pt-1.5">
            {user.display_name?.trim() ? (
              <p className="truncate text-[13px] font-medium">{user.display_name.trim()}</p>
            ) : null}
            <p className="truncate text-[12px] text-g600">{user.email}</p>
          </div>
          <MenuPrimitive.Item asChild className={itemCls}>
            <Link href="/admin/account">
              <UserRound size={14} aria-hidden />
              {t("settings.account")}
            </Link>
          </MenuPrimitive.Item>
          <MenuPrimitive.Separator className="my-1 h-px bg-divider" />
          <MenuPrimitive.Label className="px-3 pb-0.5 pt-1 text-[11.5px] font-medium text-g600">
            {t("language.title")}
          </MenuPrimitive.Label>
          <MenuPrimitive.RadioGroup
            value={locale}
            onValueChange={(next) => {
              if (isLocale(next)) setLocale(next);
            }}
          >
            {LOCALES.map((code) => (
              <MenuPrimitive.RadioItem key={code} value={code} lang={code} className={itemCls}>
                <span className="flex-1">{LOCALE_NAMES[code]}</span>
                <MenuPrimitive.ItemIndicator>
                  <Check size={14} aria-hidden />
                </MenuPrimitive.ItemIndicator>
              </MenuPrimitive.RadioItem>
            ))}
          </MenuPrimitive.RadioGroup>
          <MenuPrimitive.Separator className="my-1 h-px bg-divider" />
          <MenuPrimitive.Item asChild className={itemCls}>
            <a href={DOCS_URL} target="_blank" rel="noreferrer">
              <BookOpen size={14} aria-hidden />
              <span className="flex-1">{t("shell.docs")}</span>
              <span className="font-mono text-[11px] text-g600">
                {t("shell.version", { version: APP_VERSION })}
              </span>
            </a>
          </MenuPrimitive.Item>
          <MenuPrimitive.Item className={itemCls} onSelect={onSignOut}>
            <LogOut size={14} aria-hidden />
            {t("shell.signOut")}
          </MenuPrimitive.Item>
        </MenuPrimitive.Content>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  );
}
