"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ApiError, emailTemplates, type EmailTemplatePreview, type TemplateKind } from "@/lib/api";
import { placeholderHelp, placeholderIssue, type PlaceholderIssue } from "@/lib/email-placeholders";
import { useLocale } from "@/lib/i18n/locale";
import type { MessageKey } from "@/lib/i18n/messages";

/** The template editor (card "Candidate emails", PR 3): name, subject, a
 * plain-paragraph body, placeholder chips that insert at the cursor, and a
 * live sample preview rendered by the server (debounced), so the text the
 * admin reads is what the renderer produces. Save stays disabled while the
 * server reports an unknown placeholder or a field is blank. A broken
 * placeholder (unclosed `{{`, stray `}}`, unknown name) is flagged under its
 * own field with `aria-invalid`, an unknown name offers the nearest valid one
 * as a one-click replace, and the last good preview stays, dimmed. The parent
 * re-keys the editor per opening so it mounts with `initial`. The preview
 * shows the branded HTML candidates receive in a sandboxed srcdoc frame (no
 * scripts, opaque origin), with the plain-text part one toggle away.
 * Closing with unsaved changes (Escape, overlay, Close, Cancel) asks
 * "Discard changes?" first, and focus goes back to the button that opened
 * the editor (`returnFocusTo`), since the dialog has no Radix trigger.
 * Its copy follows the admin language; the template text and the preview
 * stay as written (candidate emails are not translated here). */

const DEBOUNCE_MS = 400;

/** The fixed parts the renderer wraps around the template, per kind
 * (backend email_render._action_block + email_frame.card_html). */
export const ADDED_BY_GANEK: Record<TemplateKind, MessageKey> = {
  application_received: "emails.addedApplicationReceived",
  quiz_invite: "emails.addedQuizInvite",
  quiz_reminder: "emails.addedQuizReminder",
  stage_advance: "emails.addedStageAdvance",
  rejection: "emails.addedRejection",
};

type PreviewFormat = "html" | "text";

type PreviewResult =
  | { kind: "ready"; preview: EmailTemplatePreview }
  | { kind: "invalid"; message: string }
  | { kind: "error" };

type PreviewState = PreviewResult | { kind: "idle" } | { kind: "loading" };

/** The server's answer for one exact subject + body; anything else on
 * screen is stale and renders as loading while the debounce runs. */
type Fetched = { subject: string; body: string; result: PreviewResult };

type Field = "subject" | "body";

const inputCls =
  "mt-1 block h-9 w-full rounded-md border border-edge bg-transparent px-3 text-[13.5px] outline-none focus:border-g400";

export function EmailTemplateEditor({
  open,
  kind,
  label,
  placeholders,
  initial,
  onSaved,
  onCancel,
  returnFocusTo,
}: {
  open: boolean;
  kind: TemplateKind;
  label: string;
  placeholders: string[];
  initial: { id?: string; name: string; subject: string; body: string };
  onSaved: () => void;
  onCancel: () => void;
  /** the button that opened the editor; focus returns there on close */
  returnFocusTo?: HTMLElement | null;
}) {
  const { t } = useLocale();
  const [name, setName] = useState(initial.name);
  const [subject, setSubject] = useState(initial.subject);
  const [body, setBody] = useState(initial.body);
  const [fetched, setFetched] = useState<Fetched | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [format, setFormat] = useState<PreviewFormat>("html");
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  // the last preview the server rendered, kept (dimmed) while the text is broken
  const [lastGood, setLastGood] = useState<EmailTemplatePreview | null>(null);
  const ids = useId();
  const keepEditingRef = useRef<HTMLButtonElement>(null);
  // where focus was when the discard confirm opened; Keep editing returns it
  const beforeConfirm = useRef<HTMLElement | null>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const lastFocused = useRef<Field>("body");
  // where the caret goes after a chip insert, applied once the value rendered
  const pendingCaret = useRef<{ field: Field; at: number } | null>(null);

  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    if (caret === null) return;
    pendingCaret.current = null;
    const element = caret.field === "subject" ? subjectRef.current : bodyRef.current;
    element?.focus();
    element?.setSelectionRange(caret.at, caret.at);
  }, [subject, body]);

  const textBlank = !subject.trim() || !body.trim();
  const issues: Record<Field, PlaceholderIssue | null> = {
    subject: placeholderIssue("subject", subject, placeholders, t),
    body: placeholderIssue("body", body, placeholders, t),
  };
  const hasIssue = issues.subject !== null || issues.body !== null;

  useEffect(() => {
    // a placeholder already flagged in the browser: no request, the last
    // good preview stays (dimmed) until the text is fixed
    if (!open || textBlank || hasIssue) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      emailTemplates
        .preview({ kind, subject, body })
        .then((rendered) => {
          if (cancelled) return;
          setFetched({ subject, body, result: { kind: "ready", preview: rendered } });
          setLastGood(rendered);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          const result: PreviewResult =
            err instanceof ApiError && err.status === 422
              ? { kind: "invalid", message: err.detail }
              : { kind: "error" };
          setFetched({ subject, body, result });
        });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, kind, subject, body, textBlank, hasIssue]);

  const preview: PreviewState = textBlank
    ? { kind: "idle" }
    : hasIssue
      ? { kind: "invalid", message: (issues.subject ?? issues.body)?.message ?? "" }
      : fetched !== null && fetched.subject === subject && fetched.body === body
      ? fetched.result
      : { kind: "loading" };

  // the chip examples: the server's sample values once a preview arrived
  const sample = (preview.kind === "ready" ? preview.preview : lastGood)?.sample;

  const dirty = name !== initial.name || subject !== initial.subject || body !== initial.body;

  /** Escape, overlay, Close and Cancel all land here: unsaved edits ask first. */
  function requestClose() {
    if (saving) return;
    if (dirty) {
      beforeConfirm.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setConfirmingDiscard(true);
    }
    else onCancel();
  }

  function returnFocus(event: Event) {
    if (returnFocusTo?.isConnected) {
      event.preventDefault();
      returnFocusTo.focus();
    }
  }

  const blank = !name.trim() || textBlank;
  const canSave =
    !blank && !hasIssue && preview.kind !== "invalid" && preview.kind !== "loading" && !saving;
  // a broken template keeps showing the last good preview, dimmed
  const shown =
    preview.kind === "ready"
      ? preview.preview
      : (hasIssue || preview.kind === "invalid") && lastGood !== null
        ? lastGood
        : null;
  const stale = shown !== null && preview.kind !== "ready";

  /** Swap every copy of the unknown token in `field` for the suggestion. */
  function applySuggestion(field: Field, token: string, suggestion: string) {
    const replacement = `{{${suggestion}}}`;
    if (field === "subject") setSubject(subject.split(token).join(replacement));
    else setBody(body.split(token).join(replacement));
    (field === "subject" ? subjectRef : bodyRef).current?.focus();
  }

  function fieldError(field: Field) {
    const issue = issues[field];
    if (issue === null) return null;
    return (
      <div id={`${ids}-${field}-error`} className="mt-1 text-[12.5px] font-normal">
        <p role="alert" className="text-red-600 dark:text-red-400">
          {issue.message}
        </p>
        {issue.kind === "unknown" && issue.suggestion !== null ? (
          <button
            type="button"
            onClick={() => applySuggestion(field, issue.token, issue.suggestion as string)}
            className="mt-0.5 font-medium text-g700 underline underline-offset-2 hover:text-foreground"
          >
            {t("emails.didYouMean", { token: `{{${issue.suggestion}}}` })}
          </button>
        ) : null}
      </div>
    );
  }

  function insert(placeholder: string) {
    const token = `{{${placeholder}}}`;
    const field = lastFocused.current;
    const element = field === "subject" ? subjectRef.current : bodyRef.current;
    const value = field === "subject" ? subject : body;
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    const next = value.slice(0, start) + token + value.slice(end);
    const caret = start + token.length;
    if (field === "subject") setSubject(next);
    else setBody(next);
    // keep the caret after the token so a second chip lands next to it
    pendingCaret.current = { field, at: caret };
  }

  async function save() {
    setSaving(true);
    setSaveError(null);
    const payload = { name: name.trim(), subject: subject.trim(), body: body.trim() };
    try {
      if (initial.id) await emailTemplates.update(initial.id, payload);
      else await emailTemplates.create({ kind, ...payload });
      onSaved();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : t("emails.saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
    >
      <DialogContent className="max-w-2xl" onCloseAutoFocus={returnFocus}>
        <DialogTitle>
          {initial.id
            ? t("emails.editTitle", { name: initial.name })
            : t("emails.newTitle", { label })}
        </DialogTitle>
        <DialogDescription>{t("emails.explainer")}</DialogDescription>
        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <label className="block text-[13px] font-medium text-g700">
              {t("emails.name")}
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                className={inputCls}
              />
            </label>
            <label className="block text-[13px] font-medium text-g700">
              {t("emails.subject")}
              <input
                ref={subjectRef}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                onFocus={() => {
                  lastFocused.current = "subject";
                }}
                maxLength={200}
                aria-invalid={issues.subject !== null || undefined}
                aria-describedby={issues.subject !== null ? `${ids}-subject-error` : undefined}
                className={inputCls}
              />
            </label>
            {fieldError("subject")}
            <label className="block text-[13px] font-medium text-g700">
              {t("emails.body")}
              <textarea
                ref={bodyRef}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                onFocus={() => {
                  lastFocused.current = "body";
                }}
                rows={8}
                aria-invalid={issues.body !== null || undefined}
                aria-describedby={issues.body !== null ? `${ids}-body-error` : undefined}
                className="mt-1 block w-full rounded-md border border-edge bg-transparent px-3 py-2 font-mono text-[12.5px] leading-[18px] outline-none focus:border-g400"
              />
            </label>
            {fieldError("body")}
            <div className="flex flex-wrap gap-1.5" aria-label={t("emails.placeholders")}>
              {placeholders.map((placeholder) => {
                const help = placeholderHelp(placeholder, t);
                const example = sample?.[placeholder] || help.example;
                return (
                  <button
                    key={placeholder}
                    type="button"
                    title={example ? `${help.label}: ${example}` : help.label}
                    aria-describedby={`${ids}-ph-${placeholder}`}
                    onClick={() => insert(placeholder)}
                    className="inline-flex h-6 items-center rounded-sm border border-edge bg-muted-fill px-1.5 font-mono text-[11px] text-g700 hover:border-g400"
                  >
                    {`{{${placeholder}}}`}
                  </button>
                );
              })}
            </div>
            <details className="text-[12px] text-g600">
              <summary className="cursor-pointer font-medium text-g700">
                {t("emails.placeholdersMeaning")}
              </summary>
              <dl className="mt-1.5 space-y-1">
                {placeholders.map((placeholder) => {
                  const help = placeholderHelp(placeholder, t);
                  const example = sample?.[placeholder] || help.example;
                  return (
                    <div key={placeholder} id={`${ids}-ph-${placeholder}`}>
                      <dt className="inline font-mono text-[11px] text-g700">{`{{${placeholder}}}`}</dt>{" "}
                      <dd className="inline">
                        {help.label}
                        {example ? t("emails.forExample", { example }) : ""}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </details>
            <p className="text-[11.5px] text-g500">
              {t("emails.paragraphs")}
            </p>
          </div>
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-medium text-g700">{t("emails.preview")}</p>
              <div
                role="group"
                aria-label={t("emails.previewFormat")}
                className="inline-flex rounded-md border border-edge p-0.5"
              >
                {(
                  [
                    ["html", t("emails.formatEmail")],
                    ["text", t("emails.formatText")],
                  ] as const
                ).map(([value, text]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={format === value}
                    onClick={() => setFormat(value)}
                    className={`inline-flex h-6 items-center rounded-sm px-2 text-[12px] font-medium ${
                      format === value ? "bg-muted-fill text-foreground" : "text-g600 hover:text-foreground"
                    }`}
                  >
                    {text}
                  </button>
                ))}
              </div>
            </div>
            {preview.kind === "invalid" && !hasIssue ? (
              <p role="alert" className="mt-1 text-[12.5px] text-red-600 dark:text-red-400">
                {preview.message}
              </p>
            ) : null}
            {preview.kind === "error" ? (
              <p className="mt-1 text-[12.5px] text-g600">{t("emails.previewUnavailable")}</p>
            ) : null}
            {preview.kind === "loading" && !stale ? (
              <div aria-busy="true" aria-label={t("emails.previewLoading")} className="mt-1 space-y-2">
                <div className="h-5 w-48 animate-pulse rounded-sm bg-muted-fill" />
                <div className="h-72 animate-pulse rounded-md bg-muted-fill" />
              </div>
            ) : null}
            {shown !== null ? (
              <div
                data-testid="template-preview"
                data-stale={stale || undefined}
                className={stale ? "opacity-50" : undefined}
              >
                <p className="mt-1 text-[13px] text-g600">
                  {t("emails.previewSubject")}{" "}
                  <span className="font-medium text-foreground">{shown.subject}</span>
                </p>
                {format === "html" ? (
                  // empty sandbox: no scripts, no forms, no top navigation,
                  // an opaque origin; srcdoc inherits the page CSP
                  <iframe
                    title={t("emails.previewFrame")}
                    sandbox=""
                    srcDoc={shown.html}
                    className="mt-2 block h-72 w-full rounded-md border border-edge bg-white"
                  />
                ) : (
                  <pre
                    data-testid="template-preview-text"
                    className="mt-2 h-72 overflow-auto rounded-md border border-edge bg-muted-fill p-3 font-mono text-[12px] leading-[18px] whitespace-pre-wrap text-g700"
                  >
                    {shown.text}
                  </pre>
                )}
              </div>
            ) : null}
            {preview.kind === "idle" ? (
              <p className="mt-1 text-[12.5px] text-g500">
                {t("emails.previewIdle")}
              </p>
            ) : null}
            <p className="mt-2 text-[11.5px] leading-[16px] text-g500">
              {t("emails.addedBy", { parts: t(ADDED_BY_GANEK[kind]) })}
            </p>
          </div>
        </div>
        {saveError ? (
          <p role="alert" className="mt-3 text-[12.5px] text-red-600 dark:text-red-400">
            {saveError}
          </p>
        ) : null}
        <div className="sticky -bottom-5 -mx-5 -mb-5 mt-4 flex justify-end gap-2 border-t border-edge bg-surface px-5 py-3">
          <button
            type="button"
            onClick={requestClose}
            className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={!canSave}
            aria-busy={saving || undefined}
            className="inline-flex h-8 items-center rounded-md bg-accent px-3.5 text-[13px] font-semibold text-white hover:brightness-[0.94] disabled:opacity-50"
          >
            {saving ? t("emails.saving") : t("emails.save")}
          </button>
        </div>
      </DialogContent>
      <Dialog
        open={confirmingDiscard}
        onOpenChange={(next) => {
          if (!next) setConfirmingDiscard(false);
        }}
      >
        <DialogContent
          role="alertdialog"
          showClose={false}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            keepEditingRef.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            const back = beforeConfirm.current;
            if (back?.isConnected) {
              event.preventDefault();
              back.focus();
            }
          }}
        >
          <DialogTitle>{t("emails.discardTitle")}</DialogTitle>
          <DialogDescription>{t("emails.discardBody")}</DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <button
              ref={keepEditingRef}
              type="button"
              onClick={() => setConfirmingDiscard(false)}
              className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
            >
              {t("unsaved.stay")}
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmingDiscard(false);
                onCancel();
              }}
              className="inline-flex h-8 items-center rounded-md bg-red-600 px-3.5 text-[13px] font-semibold text-white hover:brightness-[0.94]"
            >
              {t("emails.discard")}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
