"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ApiError, emailTemplates, type EmailTemplatePreview, type TemplateKind } from "@/lib/api";
import { placeholderHelp } from "@/lib/email-placeholders";

/** The template editor (card "Candidate emails", PR 3): name, subject, a
 * plain-paragraph body, placeholder chips that insert at the cursor, and a
 * live sample preview rendered by the server (debounced), so the text the
 * admin reads is what the renderer produces. Save stays disabled while the
 * server reports an unknown placeholder or a field is blank. The parent
 * re-keys the editor per opening so it mounts with `initial`. The preview
 * shows the branded HTML candidates receive in a sandboxed srcdoc frame (no
 * scripts, opaque origin), with the plain-text part one toggle away.
 * Closing with unsaved changes (Escape, overlay, Close, Cancel) asks
 * "Discard changes?" first, and focus goes back to the button that opened
 * the editor (`returnFocusTo`), since the dialog has no Radix trigger. */

export const EXPLAINER = "The link and the privacy footer are always added by Ganek.";
const DEBOUNCE_MS = 400;

/** The fixed parts the renderer wraps around the template, per kind
 * (backend email_render._action_block + email_frame.card_html). */
export const ADDED_BY_GANEK: Record<TemplateKind, string> = {
  application_received: "the header, the sign-off and the privacy footer",
  quiz_invite:
    "the brand bar, the quiz details, the Start the assessment button with the link validity and the privacy footer",
  quiz_reminder:
    "the brand bar, the link expiry notice, the Take it now button and the privacy footer",
  stage_advance:
    "the brand bar, the sign-off, the application status link and the privacy footer",
  rejection: "the header, the See open positions button, the sign-off and the privacy footer",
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
  const [name, setName] = useState(initial.name);
  const [subject, setSubject] = useState(initial.subject);
  const [body, setBody] = useState(initial.body);
  const [fetched, setFetched] = useState<Fetched | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [format, setFormat] = useState<PreviewFormat>("html");
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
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

  useEffect(() => {
    if (!open || textBlank) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      emailTemplates
        .preview({ kind, subject, body })
        .then((rendered) => {
          if (!cancelled) setFetched({ subject, body, result: { kind: "ready", preview: rendered } });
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
  }, [open, kind, subject, body, textBlank]);

  const preview: PreviewState = textBlank
    ? { kind: "idle" }
    : fetched !== null && fetched.subject === subject && fetched.body === body
      ? fetched.result
      : { kind: "loading" };

  // the chip examples: the server's sample values once a preview arrived
  const sample = preview.kind === "ready" ? preview.preview.sample : undefined;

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
  const canSave = !blank && preview.kind !== "invalid" && preview.kind !== "loading" && !saving;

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
      setSaveError(err instanceof Error ? err.message : "Save failed");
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
        <DialogTitle>{initial.id ? `Edit ${initial.name}` : `New ${label} template`}</DialogTitle>
        <DialogDescription>{EXPLAINER}</DialogDescription>
        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <label className="block text-[13px] font-medium text-g700">
              Name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                className={inputCls}
              />
            </label>
            <label className="block text-[13px] font-medium text-g700">
              Subject
              <input
                ref={subjectRef}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                onFocus={() => {
                  lastFocused.current = "subject";
                }}
                maxLength={200}
                className={inputCls}
              />
            </label>
            <label className="block text-[13px] font-medium text-g700">
              Body
              <textarea
                ref={bodyRef}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                onFocus={() => {
                  lastFocused.current = "body";
                }}
                rows={8}
                className="mt-1 block w-full rounded-md border border-edge bg-transparent px-3 py-2 font-mono text-[12.5px] leading-[18px] outline-none focus:border-g400"
              />
            </label>
            <div className="flex flex-wrap gap-1.5" aria-label="Placeholders">
              {placeholders.map((placeholder) => {
                const help = placeholderHelp(placeholder);
                const example = sample?.[placeholder] || help.example;
                return (
                  <button
                    key={placeholder}
                    type="button"
                    title={example ? `${help.label}: ${example}` : help.label}
                    onClick={() => insert(placeholder)}
                    className="inline-flex h-6 items-center rounded-sm border border-edge bg-muted-fill px-1.5 font-mono text-[11px] text-g700 hover:border-g400"
                  >
                    {`{{${placeholder}}}`}
                  </button>
                );
              })}
            </div>
            <p className="text-[11.5px] text-g500">
              The first paragraph is the heading of the email. Paragraphs are separated by a blank line.
            </p>
          </div>
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-medium text-g700">Preview</p>
              <div
                role="group"
                aria-label="Preview format"
                className="inline-flex rounded-md border border-edge p-0.5"
              >
                {(
                  [
                    ["html", "Email"],
                    ["text", "Plain text"],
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
            {preview.kind === "invalid" ? (
              <p role="alert" className="mt-1 text-[12.5px] text-red-600 dark:text-red-400">
                {preview.message}
              </p>
            ) : null}
            {preview.kind === "error" ? (
              <p className="mt-1 text-[12.5px] text-g600">Preview unavailable.</p>
            ) : null}
            {preview.kind === "loading" ? (
              <div aria-busy="true" aria-label="Loading preview" className="mt-1 space-y-2">
                <div className="h-5 w-48 animate-pulse rounded-sm bg-muted-fill" />
                <div className="h-72 animate-pulse rounded-md bg-muted-fill" />
              </div>
            ) : null}
            {preview.kind === "ready" ? (
              <>
                <p className="mt-1 text-[13px] text-g600">
                  Subject:{" "}
                  <span className="font-medium text-foreground">{preview.preview.subject}</span>
                </p>
                {format === "html" ? (
                  // empty sandbox: no scripts, no forms, no top navigation,
                  // an opaque origin; srcdoc inherits the page CSP
                  <iframe
                    title="Email preview"
                    sandbox=""
                    srcDoc={preview.preview.html}
                    className="mt-2 block h-72 w-full rounded-md border border-edge bg-white"
                  />
                ) : (
                  <pre
                    data-testid="template-preview-text"
                    className="mt-2 h-72 overflow-auto rounded-md border border-edge bg-muted-fill p-3 font-mono text-[12px] leading-[18px] whitespace-pre-wrap text-g700"
                  >
                    {preview.preview.text}
                  </pre>
                )}
              </>
            ) : null}
            {preview.kind === "idle" ? (
              <p className="mt-1 text-[12.5px] text-g500">
                Type a subject and a body to see the sample email.
              </p>
            ) : null}
            <p className="mt-2 text-[11.5px] leading-[16px] text-g500">
              Added by Ganek: {ADDED_BY_GANEK[kind]}.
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
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={!canSave}
            aria-busy={saving || undefined}
            className="inline-flex h-8 items-center rounded-md bg-accent px-3.5 text-[13px] font-semibold text-white hover:brightness-[0.94] disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save"}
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
          <DialogTitle>Discard changes?</DialogTitle>
          <DialogDescription>Your edits to this template are not saved.</DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <button
              ref={keepEditingRef}
              type="button"
              onClick={() => setConfirmingDiscard(false)}
              className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
            >
              Keep editing
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmingDiscard(false);
                onCancel();
              }}
              className="inline-flex h-8 items-center rounded-md bg-red-600 px-3.5 text-[13px] font-semibold text-white hover:brightness-[0.94]"
            >
              Discard
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
