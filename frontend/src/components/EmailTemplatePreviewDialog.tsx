"use client";

import { useEffect, useState } from "react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { emailTemplates, type EmailTemplatePreview, type TemplateKind } from "@/lib/api";
import { useLocale } from "@/lib/i18n/locale";

/** Read-only look at one template as candidates receive it (impeccable
 * critique 2026-12-08, D4 F6): the server renders the sample email from the
 * saved subject and body, nothing is created or changed. The branded HTML
 * sits in an empty-sandbox srcdoc frame like the editor's preview, with the
 * plain-text part one toggle away. */

type State =
  | { kind: "loading" }
  | { kind: "ready"; preview: EmailTemplatePreview }
  | { kind: "error" };

export function EmailTemplatePreviewDialog({
  kind,
  name,
  subject,
  body,
  sentWhen,
  onClose,
  returnFocusTo,
}: {
  kind: TemplateKind;
  name: string;
  subject: string;
  body: string;
  /** the one line on when this email goes out */
  sentWhen: string;
  onClose: () => void;
  returnFocusTo?: HTMLElement | null;
}) {
  const { t } = useLocale();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [format, setFormat] = useState<"html" | "text">("html");

  useEffect(() => {
    let cancelled = false;
    emailTemplates
      .preview({ kind, subject, body })
      .then((preview) => {
        if (!cancelled) setState({ kind: "ready", preview });
      })
      .catch(() => {
        if (!cancelled) setState({ kind: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [kind, subject, body]);

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        className="max-w-2xl"
        onCloseAutoFocus={(event) => {
          if (returnFocusTo?.isConnected) {
            event.preventDefault();
            returnFocusTo.focus();
          }
        }}
      >
        <DialogTitle>{t("emails.previewTitle", { name })}</DialogTitle>
        <DialogDescription>{sentWhen}</DialogDescription>
        <div className="mt-3 flex items-center justify-between gap-2">
          <p className="min-w-0 text-[13px] text-g600">
            {t("emails.previewSubject")}{" "}
            <span className="font-medium text-foreground">
              {state.kind === "ready" ? state.preview.subject : subject}
            </span>
          </p>
          <div
            role="group"
            aria-label={t("emails.previewFormat")}
            className="inline-flex shrink-0 rounded-md border border-edge p-0.5"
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
        {state.kind === "loading" ? (
          <div
            aria-busy="true"
            aria-label={t("emails.previewLoading")}
            className="mt-2 h-96 animate-pulse rounded-md bg-muted-fill"
          />
        ) : state.kind === "error" ? (
          <p className="mt-2 text-[12.5px] text-g600">{t("emails.previewUnavailable")}</p>
        ) : format === "html" ? (
          // empty sandbox: no scripts, no forms, no top navigation, an opaque origin
          <iframe
            title={t("emails.previewFrame")}
            sandbox=""
            srcDoc={state.preview.html}
            className="mt-2 block h-96 w-full rounded-md border border-edge bg-white"
          />
        ) : (
          <pre
            data-testid="template-preview-text"
            className="mt-2 h-96 overflow-auto rounded-md border border-edge bg-muted-fill p-3 font-mono text-[12px] leading-[18px] whitespace-pre-wrap text-g700"
          >
            {state.preview.text}
          </pre>
        )}
      </DialogContent>
    </Dialog>
  );
}
