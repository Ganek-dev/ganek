"use client";

import * as MenuPrimitive from "@radix-ui/react-dropdown-menu";
import { Check, ChevronsUpDown } from "lucide-react";
import { useEffect, useState } from "react";

import { api, ApiError, type CompanySeat } from "@/lib/api";
import { useLocale } from "@/lib/i18n/locale";
import type { MessageKey } from "@/lib/i18n/messages";

const ROLE_LABEL: Record<CompanySeat["role"], MessageKey> = {
  admin: "companies.roleAdmin",
  member: "companies.roleMember",
  reviewer: "companies.roleReviewer",
};

/** Where a seat's role lands after a switch: reviewers have their own shell. */
export function homeFor(role: CompanySeat["role"]): string {
  return role === "reviewer" ? "/review" : "/admin";
}

/** A refused switch in plain words: the backend's own sentence ("Account
 * suspended: unpaid", "Company not found") is never printed. */
export function switchErrorKey(err: unknown): MessageKey {
  if (err instanceof ApiError && err.status === 403) return "switcher.suspended";
  if (err instanceof ApiError && err.status === 404) return "switcher.noAccess";
  return "switcher.failed";
}

/** The workspace the shell is showing: logo (or the first letter on a tile)
 * and the company name. The logo is decorative, the name is always printed. */
export function CompanyChip({ name, logoUrl }: { name: string; logoUrl?: string | null }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote host unknown at build time
        <img
          src={logoUrl}
          alt=""
          className="h-5 w-5 shrink-0 rounded-[4px] bg-white object-contain"
        />
      ) : (
        <span
          aria-hidden
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] bg-white/15 font-mono text-[11px] font-medium uppercase"
        >
          {name.trim().slice(0, 1)}
        </span>
      )}
      <span className="min-w-0 truncate">{name}</span>
    </span>
  );
}

/** Company switcher (SSO + multi-company card, slice 3). Lists the seats from
 * GET /auth/companies and renders only when the user holds two or more;
 * a single-seat user sees `fallback` (the plain company name, or nothing).
 * It is a menu, not a native select: arrow keys only move through the list,
 * a switch happens on click or Enter. A switch is a full page load to the
 * new seat's home, so no screen keeps the previous company's data or
 * memoized reads on screen. Hidden while the operator impersonates (the
 * switch POST is read-only refused there). */
export function CompanySwitcher({
  tone = "dark",
  impersonating = false,
  fallback = null,
  logoUrl = null,
  navigate = (path: string) => window.location.assign(path),
}: {
  /** dark = the admin sidebar, light = the reviewer header */
  tone?: "dark" | "light";
  impersonating?: boolean;
  fallback?: React.ReactNode;
  /** the active company's logo, for the dark chip */
  logoUrl?: string | null;
  /** test seam; a real switch is a hard navigation */
  navigate?: (path: string) => void;
}) {
  const { locale, t } = useLocale();
  const [seats, setSeats] = useState<CompanySeat[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  useEffect(() => {
    if (impersonating) return;
    let live = true;
    api
      .companies()
      .then((list) => {
        if (live) setSeats(list);
      })
      .catch(() => {
        if (live) setSeats(null); // the switcher is optional; never block the shell
      });
    return () => {
      live = false;
    };
  }, [impersonating]);

  if (impersonating || !seats || seats.length < 2) return <>{fallback}</>;

  const active = seats.find((s) => s.active) ?? seats[0];

  async function switchTo(companyId: string) {
    const target = seats?.find((s) => s.company_id === companyId);
    if (!target || target.company_id === active.company_id) return;
    setBusy(true);
    setError(null);
    try {
      const user = await api.switchCompany(companyId);
      navigate(homeFor(user.role));
    } catch (err) {
      setBusy(false);
      setError(switchErrorKey(err));
    }
  }

  const dark = tone === "dark";
  return (
    <div lang={locale} className={dark ? "px-3 pb-3" : "min-w-0"}>
      <MenuPrimitive.Root>
        <MenuPrimitive.Trigger
          disabled={busy}
          aria-label={t("switcher.current", { name: active.name })}
          className={
            dark
              ? "flex h-9 w-full items-center justify-between gap-2 rounded-md border border-white/15 bg-white/5 px-2 text-left text-[13px] font-medium text-zinc-200 hover:border-white/30 disabled:opacity-60 data-[state=open]:border-white/30"
              : "flex h-9 max-w-[220px] items-center justify-between gap-2 rounded-md border border-edge bg-surface px-2 text-left text-[13.5px] font-medium text-g700 hover:border-accent disabled:opacity-60"
          }
        >
          {dark ? (
            <CompanyChip name={active.name} logoUrl={logoUrl} />
          ) : (
            <span className="min-w-0 truncate">{active.name}</span>
          )}
          <ChevronsUpDown size={14} aria-hidden className="shrink-0 opacity-70" />
        </MenuPrimitive.Trigger>
        <MenuPrimitive.Portal>
          <MenuPrimitive.Content
            lang={locale}
            align="start"
            sideOffset={4}
            className="z-50 min-w-[200px] max-w-[280px] rounded-md border border-edge bg-surface py-1 text-left text-foreground shadow-lg"
          >
            <MenuPrimitive.RadioGroup
              value={active.company_id}
              onValueChange={(companyId) => void switchTo(companyId)}
            >
              {seats.map((seat) => (
                <MenuPrimitive.RadioItem
                  key={seat.company_id}
                  value={seat.company_id}
                  className="flex cursor-default items-center gap-2 px-3 py-1.5 text-[13px] outline-none data-[highlighted]:bg-muted-fill"
                >
                  <span className="min-w-0 flex-1 truncate">
                    {seat.name} ({t(ROLE_LABEL[seat.role])})
                  </span>
                  <MenuPrimitive.ItemIndicator>
                    <Check size={14} aria-hidden />
                  </MenuPrimitive.ItemIndicator>
                </MenuPrimitive.RadioItem>
              ))}
            </MenuPrimitive.RadioGroup>
          </MenuPrimitive.Content>
        </MenuPrimitive.Portal>
      </MenuPrimitive.Root>
      {error ? (
        <p role="alert" className={`mt-1 text-[12px] ${dark ? "text-red-300" : "text-red-700"}`}>
          {t(error)}
        </p>
      ) : null}
    </div>
  );
}
