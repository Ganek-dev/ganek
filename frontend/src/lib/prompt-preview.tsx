import type { ReactNode } from "react";

/** A question prompt is markdown; a list row has one line for it. These
 * helpers turn the prompt into a plain preview without stray backticks:
 * inline code keeps its text as `<code>`, a fenced block collapses to a
 * small "code" chip, the rest is text with its emphasis markers dropped.
 * The same preview feeds the row's accessible names ("Select: <prompt>"),
 * so a screen reader can tell 25 Block buttons apart. Shared by the
 * question library and the questionnaire builder; the read panel still
 * renders the full prompt. */

export type PreviewSegment =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  /** a fenced block, shown as a chip; `lang` is the fence's info string */
  | { kind: "block"; lang: string | null };

/** Rows keep the stem to this many characters (the old builder stem did). */
export const PREVIEW_MAX_CHARS = 140;

const ELLIPSIS = "…";

/** Fence open: three or more backticks (or tildes) at a line start with an
 * optional info string; the block runs to a matching close or to the end. */
const FENCE_RE = /(^|\n)[ \t]*(`{3,}|~{3,})[^\n`]*(?:\n|$)/;

function splitFences(md: string): Array<{ kind: "md"; text: string } | { kind: "block"; lang: string | null }> {
  const out: Array<{ kind: "md"; text: string } | { kind: "block"; lang: string | null }> = [];
  let rest = md;
  for (;;) {
    const open = FENCE_RE.exec(rest);
    if (!open) {
      if (rest) out.push({ kind: "md", text: rest });
      return out;
    }
    const before = rest.slice(0, open.index);
    if (before) out.push({ kind: "md", text: before });
    const fence = open[2];
    const infoLine = open[0].slice(open[1].length).trim().slice(fence.length).trim();
    const lang = infoLine ? infoLine.split(/\s+/)[0] : null;
    const bodyStart = open.index + open[0].length;
    const close = new RegExp(`(^|\\n)[ \\t]*${fence[0]}{${fence.length},}[ \\t]*(?:\\n|$)`).exec(
      rest.slice(bodyStart),
    );
    out.push({ kind: "block", lang });
    if (!close) return out; // unclosed fence: the rest of the prompt is code
    rest = rest.slice(bodyStart + close.index + close[0].length);
  }
}

/** Drop the markdown markers that would read as noise in one line. Links
 * keep their text, images their alt text, emphasis and headings their words. */
function plainText(md: string): string {
  return md
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(^|\n)[ \t]*#{1,6}[ \t]+/g, "$1")
    .replace(/(^|\n)[ \t]*>[ \t]?/g, "$1")
    .replace(/(^|\n)[ \t]*(?:[-*+]|\d+[.)])[ \t]+/g, "$1")
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
    .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, "$1$2")
    .replace(/(^|[^\w_])_(?=\S)([^_\n]*?\S)_(?![\w_])/g, "$1$2")
    .replace(/~~(?=\S)([^~\n]*?\S)~~/g, "$1")
    .replace(/\\([\\`*_{}[\]()#+\-.!~>])/g, "$1");
}

/** Inline code: a run of backticks, the content, the same run again. */
const INLINE_CODE_RE = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/;

function splitInlineCode(md: string): PreviewSegment[] {
  const out: PreviewSegment[] = [];
  let rest = md;
  for (;;) {
    const m = INLINE_CODE_RE.exec(rest);
    if (!m) {
      if (rest) out.push({ kind: "text", text: plainText(rest) });
      return out;
    }
    const before = rest.slice(0, m.index);
    if (before) out.push({ kind: "text", text: plainText(before) });
    out.push({ kind: "code", text: m[2].replace(/\s+/g, " ").trim() });
    rest = rest.slice(m.index + m[0].length);
  }
}

/** One line: whitespace collapsed, a space on each side of a chip, no space
 * at either end, and a cut at `maxChars` (code and chips count as their
 * text) that ends in an ellipsis. */
function oneLine(segments: PreviewSegment[], maxChars: number): PreviewSegment[] {
  const flat: PreviewSegment[] = [];
  const pushText = (text: string) => {
    const last = flat[flat.length - 1];
    if (last?.kind === "text") last.text += text;
    else flat.push({ kind: "text", text });
  };
  for (const seg of segments) {
    if (seg.kind === "block") {
      pushText(" ");
      flat.push(seg);
      pushText(" ");
    } else if (seg.kind === "code") {
      if (seg.text) flat.push(seg);
    } else {
      pushText(seg.text);
    }
  }
  for (const seg of flat) if (seg.kind === "text") seg.text = seg.text.replace(/\s+/g, " ");
  const first = flat[0];
  if (first?.kind === "text") first.text = first.text.replace(/^ /, "");
  const last = flat[flat.length - 1];
  if (last?.kind === "text") last.text = last.text.replace(/ $/, "");

  const out: PreviewSegment[] = [];
  let budget = maxChars;
  for (const seg of flat) {
    const text = seg.kind === "block" ? "code" : seg.text;
    if (!text) continue;
    if (text.length > budget) {
      const kept = seg.kind === "text" ? text.slice(0, Math.max(0, budget - 1)).replace(/ $/, "") : "";
      const prev = out[out.length - 1];
      if (!kept && prev?.kind === "text") prev.text = `${prev.text.replace(/ $/, "")}${ELLIPSIS}`;
      else out.push({ kind: "text", text: `${kept}${ELLIPSIS}` });
      return out;
    }
    budget -= text.length;
    out.push(seg);
  }
  return out;
}

/** The prompt as preview segments, one line, at most `maxChars` long
 * (Infinity for the whole prompt). */
export function previewSegments(prompt: string, maxChars: number = PREVIEW_MAX_CHARS): PreviewSegment[] {
  const segments: PreviewSegment[] = [];
  for (const part of splitFences(prompt)) {
    if (part.kind === "block") segments.push(part);
    else segments.push(...splitInlineCode(part.text));
  }
  return oneLine(segments, maxChars);
}

/** The preview as plain text, for accessible names and `title`: inline code
 * keeps its text, a fenced block reads as "code". Never contains backticks. */
export function promptPreviewText(prompt: string, maxChars: number = PREVIEW_MAX_CHARS): string {
  return previewSegments(prompt, maxChars)
    .map((seg) => (seg.kind === "block" ? "code" : seg.text))
    .join("");
}

/** The preview as inline nodes: text, `<code>` for inline code, a chip for a
 * fenced block. Renders inside the row's own stem element (a `<p>` or the
 * disclosure button), which carries the styling and any `title`. */
export function PromptPreview({
  prompt,
  maxChars = PREVIEW_MAX_CHARS,
}: {
  prompt: string;
  maxChars?: number;
}): ReactNode {
  return previewSegments(prompt, maxChars).map((seg, i) => {
    if (seg.kind === "text") return seg.text;
    if (seg.kind === "code") {
      return (
        <code key={i} className="rounded-sm bg-muted-fill px-1 font-mono text-[0.92em] font-normal">
          {seg.text}
        </code>
      );
    }
    return (
      <span
        key={i}
        title={seg.lang ? `${seg.lang} code block` : "code block"}
        className="inline-flex h-4 items-center rounded-sm border border-edge px-1 align-[1px] font-mono text-[11px] font-medium text-g500"
      >
        code
      </span>
    );
  });
}
