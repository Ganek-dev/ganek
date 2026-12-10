"use client";

import { CircleCheck, X } from "lucide-react";
import Link from "next/link";

import type { UserOut } from "@/lib/api";
import { richText, useLocale } from "@/lib/i18n/locale";
import type { MessageKey } from "@/lib/i18n/messages";

const ROLE_LABEL: Record<UserOut["role"], MessageKey> = {
  admin: "companies.roleAdmin",
  member: "companies.roleMember",
  reviewer: "companies.roleReviewer",
};

const linkCls = "font-medium underline underline-offset-2 hover:text-accent-text";

/** The one-time line after accepting or joining an invite: which company is
 * now active, as what, and one next step for that role. Admins get Team and
 * Branding, members get Jobs, reviewers learn that requests come by email. */
export function JoinedWelcome({
  role,
  company,
  onDismiss,
}: {
  role: UserOut["role"];
  /** null while the company summary is unknown */
  company: string | null;
  onDismiss: () => void;
}) {
  const { t } = useLocale();
  const roleLabel = t(ROLE_LABEL[role]);
  const next =
    role === "admin"
      ? richText(t("joined.nextAdmin"), {
          team: (
            <Link href="/admin/team" className={linkCls}>
              {t("nav.team")}
            </Link>
          ),
          branding: (
            <Link href="/admin/branding" className={linkCls}>
              {t("settings.branding")}
            </Link>
          ),
        })
      : role === "member"
        ? richText(t("joined.nextMember"), {
            jobs: (
              <Link href="/admin/jobs" className={linkCls}>
                {t("nav.jobs")}
              </Link>
            ),
          })
        : t("joined.nextReviewer");
  return (
    <div
      role="status"
      data-testid="joined-welcome"
      className="mb-5 flex items-start gap-2.5 rounded-md border border-edge bg-surface px-4 py-2.5 text-[13px] text-g700"
    >
      <CircleCheck aria-hidden className="mt-[2px] h-[15px] w-[15px] shrink-0 text-accent-text" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {company
            ? t("joined.title", { company, role: roleLabel })
            : t("joined.titleNoCompany", { role: roleLabel })}
        </p>
        <p className="mt-0.5">{next}</p>
      </div>
      <button
        type="button"
        aria-label={t("joined.dismiss")}
        onClick={onDismiss}
        className="-my-1 -mr-2 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-g500 hover:bg-muted-fill hover:text-g700"
      >
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}
