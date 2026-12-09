"use client";

import { useCallback, useEffect, useState } from "react";

import { EmailDeliveryCard } from "@/components/EmailDeliveryCard";
import { EmailTemplateEditor } from "@/components/EmailTemplateEditor";
import { EmailTemplatePreviewDialog } from "@/components/EmailTemplatePreviewDialog";
import {
  emailTemplates,
  type EmailKindInfo,
  type EmailTemplate,
  type TemplateKind,
} from "@/lib/api";
import { useLocale } from "@/lib/i18n/locale";
import type { MessageKey } from "@/lib/i18n/messages";

/** Emails settings (card "Candidate emails", PR 3): the workspace's own
 * templates per candidate mail kind (the application confirmation and the
 * stage mails). "Ganek default" is the built-in text and stays available;
 * a custom template can be the kind's default and the Ganek default can
 * take it back. The editor opens from New template,
 * Duplicate and Edit. Admin-only like Privacy. The page copy and the
 * kind names follow the admin language; template names and text stay as
 * written. Email delivery status and the test send sit on top (moved
 * from Privacy, decision 2026-12-08). Each kind says when it goes out,
 * each row shows its subject, and Preview opens the rendered email
 * read-only (impeccable critique 2026-12-08, D4 F6 F27 F28); the "added by
 * Ganek" explainer lives in the editor only. */

/** Each kind's name in the admin language; an unknown kind keeps the
 * server's label. */
const KIND_LABELS: Record<TemplateKind, MessageKey> = {
  application_received: "emails.kindApplicationReceived",
  quiz_invite: "emails.kindQuizInvite",
  quiz_reminder: "emails.kindQuizReminder",
  stage_advance: "emails.kindStageAdvance",
  rejection: "emails.kindRejection",
};

/** When each kind goes out, from where the backend queues it (public apply,
 * the stage change, reject, the expiry nudge and the manual sends). */
const SENT_WHEN: Record<TemplateKind, MessageKey> = {
  application_received: "emails.sentApplicationReceived",
  quiz_invite: "emails.sentQuizInvite",
  quiz_reminder: "emails.sentQuizReminder",
  stage_advance: "emails.sentStageAdvance",
  rejection: "emails.sentRejection",
};

type PreviewTarget = { kind: TemplateKind; name: string; subject: string; body: string };

export type EditorTarget =
  | { kind: EmailKindInfo; template: EmailTemplate | null; duplicateOf: EmailTemplate | null }
  | null;

const btn =
  "inline-flex h-7 items-center rounded-sm border border-edge bg-surface px-2.5 text-[12.5px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50";

export default function EmailsSettingsPage() {
  const { t } = useLocale();
  const kindLabel = (kind: EmailKindInfo) =>
    kind.kind in KIND_LABELS ? t(KIND_LABELS[kind.kind]) : kind.label;
  const [kinds, setKinds] = useState<EmailKindInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  // the editor opens from New template, Duplicate and Edit; re-keyed per
  // opening so it mounts with the prefilled text
  const [editing, setEditing] = useState<EditorTarget>(null);
  const [editorKey, setEditorKey] = useState(0);
  // the button that opened the editor gets focus back when it closes
  const [editorTrigger, setEditorTrigger] = useState<HTMLElement | null>(null);
  // the read-only preview; it never opens the editor or creates a template
  const [previewing, setPreviewing] = useState<PreviewTarget | null>(null);
  const [previewTrigger, setPreviewTrigger] = useState<HTMLElement | null>(null);
  const sentWhen = (kind: TemplateKind) =>
    kind in SENT_WHEN ? t(SENT_WHEN[kind]) : "";

  function previewButton(target: PreviewTarget) {
    return (
      <button
        type="button"
        aria-label={t("emails.previewOf", { name: target.name })}
        onClick={(event) => {
          setPreviewTrigger(event.currentTarget);
          setPreviewing(target);
        }}
        className={btn}
      >
        {t("emails.preview")}
      </button>
    );
  }

  function openEditor(target: EditorTarget, trigger: HTMLElement) {
    setEditorTrigger(trigger);
    setEditorKey((key) => key + 1);
    setEditing(target);
  }

  const load = useCallback(() => {
    return emailTemplates
      .list()
      .then((data) => setKinds(data.kinds))
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : t("emails.loadFailed")),
      );
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
      setFlash(done);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("emails.changeFailed"));
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  }

  return (
    <section className="max-w-[880px] space-y-4">
      <EmailDeliveryCard />
      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      {flash ? (
        <p role="status" className="text-[12.5px] text-emerald-700 dark:text-emerald-400">
          {flash}
        </p>
      ) : null}
      {kinds === null ? (
        !error ? (
          <div aria-busy="true" aria-label={t("emails.loading")} className="space-y-2">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="h-24 animate-pulse rounded-lg bg-muted-fill" />
            ))}
          </div>
        ) : null
      ) : (
        kinds.map((kind) => {
          const hasCustomDefault = kind.templates.some((template) => template.is_default);
          const headingId = `emails-${kind.kind}`;
          return (
            <section key={kind.kind} aria-labelledby={headingId} className="card p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 id={headingId} className="card-title">
                    {kindLabel(kind)}
                  </h2>
                  <p data-testid="sent-when" className="mt-0.5 text-[12.5px] leading-[18px] text-g500">
                    {sentWhen(kind.kind)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={(event) => openEditor({ kind, template: null, duplicateOf: null }, event.currentTarget)}
                  className={btn}
                >
                  {t("emails.newTemplate")}
                </button>
              </div>
              <ul className="mt-2 divide-y divide-divider">
                <li className="flex flex-wrap items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span data-testid="template-name" className="text-[13px] font-medium">
                        {t("emails.ganekDefault")}
                      </span>
                      {!hasCustomDefault ? <DefaultBadge /> : null}
                    </div>
                    <TemplateSubject subject={kind.builtin.subject} />
                  </div>
                  <span className="ml-auto flex gap-1.5">
                    {previewButton({
                      kind: kind.kind,
                      name: t("emails.ganekDefault"),
                      subject: kind.builtin.subject,
                      body: kind.builtin.body,
                    })}
                    {hasCustomDefault ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            () => emailTemplates.setBuiltinDefault(kind.kind),
                            t("emails.defaultUpdated"),
                          )
                        }
                        className={btn}
                      >
                        {t("emails.setDefault")}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(event) =>
                        openEditor(
                          {
                          kind,
                          template: null,
                          duplicateOf: {
                            id: "builtin",
                            kind: kind.kind,
                            name: t("emails.ganekDefault"),
                            subject: kind.builtin.subject,
                            body: kind.builtin.body,
                            is_default: !hasCustomDefault,
                            created_at: "",
                            updated_at: "",
                          },
                          },
                          event.currentTarget,
                        )
                      }
                      className={btn}
                    >
                      {t("emails.duplicate")}
                    </button>
                  </span>
                </li>
                {kind.templates.map((template) => (
                  <li key={template.id} className="flex flex-wrap items-center gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span data-testid="template-name" className="text-[13px] font-medium">
                          {template.name}
                        </span>
                        {template.is_default ? <DefaultBadge /> : null}
                      </div>
                      <TemplateSubject subject={template.subject} />
                    </div>
                    <span className="ml-auto flex flex-wrap gap-1.5">
                      {confirming === template.id ? (
                        <>
                          <span className="self-center text-[12.5px] text-g600">
                            {t("emails.confirmDelete", { name: template.name })}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void run(() => emailTemplates.remove(template.id), t("emails.deleted"))
                            }
                            className="inline-flex h-7 items-center rounded-sm bg-red-600 px-2.5 text-[12.5px] font-medium text-white hover:brightness-[0.94] disabled:opacity-50"
                          >
                            {t("emails.yesDelete")}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirming(null)}
                            className={btn}
                          >
                            {t("emails.keep")}
                          </button>
                        </>
                      ) : (
                        <>
                          {previewButton({
                            kind: kind.kind,
                            name: template.name,
                            subject: template.subject,
                            body: template.body,
                          })}
                          {!template.is_default ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void run(
                                  () => emailTemplates.setDefault(template.id),
                                  t("emails.defaultUpdated"),
                                )
                              }
                              className={btn}
                            >
                              {t("emails.setDefault")}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={(event) =>
                              openEditor({ kind, template: null, duplicateOf: template }, event.currentTarget)
                            }
                            className={btn}
                          >
                            {t("emails.duplicate")}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={(event) =>
                              openEditor({ kind, template, duplicateOf: null }, event.currentTarget)
                            }
                            className={btn}
                          >
                            {t("emails.edit")}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirming(template.id)}
                            className={btn}
                          >
                            {t("emails.delete")}
                          </button>
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
      {previewing ? (
        <EmailTemplatePreviewDialog
          kind={previewing.kind}
          name={previewing.name}
          subject={previewing.subject}
          body={previewing.body}
          sentWhen={sentWhen(previewing.kind)}
          onClose={() => setPreviewing(null)}
          returnFocusTo={previewTrigger}
        />
      ) : null}
      {editing ? (
        <EmailTemplateEditor
          key={editorKey}
          open
          kind={editing.kind.kind}
          label={kindLabel(editing.kind)}
          placeholders={editing.kind.placeholders}
          initial={
            editing.template
              ? {
                  id: editing.template.id,
                  name: editing.template.name,
                  subject: editing.template.subject,
                  body: editing.template.body,
                }
              : editing.duplicateOf
                ? {
                    name: t("emails.copyName", { name: editing.duplicateOf.name }),
                    subject: editing.duplicateOf.subject,
                    body: editing.duplicateOf.body,
                  }
                : { name: "", subject: "", body: "" }
          }
          onSaved={() => {
            setEditing(null);
            void load().then(() => setFlash(t("emails.saved")));
          }}
          onCancel={() => setEditing(null)}
          returnFocusTo={editorTrigger}
        />
      ) : null}
    </section>
  );
}

/** The subject as written, placeholders included; long ones truncate. */
function TemplateSubject({ subject }: { subject: string }) {
  const { t } = useLocale();
  return (
    <p data-testid="template-subject" className="mt-0.5 truncate text-[12.5px] text-g600">
      <span className="sr-only">{t("emails.subject")}: </span>
      {subject}
    </p>
  );
}

function DefaultBadge() {
  const { t } = useLocale();
  return (
    <span className="inline-flex h-5 items-center rounded-sm bg-muted-fill px-1.5 text-[11px] font-medium text-g600">
      {t("emails.defaultBadge")}
    </span>
  );
}
