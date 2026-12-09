"use client";

import { type ElementType, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";

import { ArrowLeft, ArrowRight } from "lucide-react";

import { companyApi, type ResolvedQuestion } from "@/lib/api";
import { brandStyle } from "@/lib/brand";
import { inlineMd } from "@/lib/inline-md";

const navBtnCls =
  "inline-flex h-10 items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold disabled:opacity-40 lg:h-8";

/** The questionnaire as a candidate meets it, one question at a time, in the
 * company's brand (theme colour and corner radius from the branding page).
 * Only the questions the quiz will serve are passed in. Built like the job
 * page's QuizPreviewPanel (the candidate quiz's markdown renderer) but with
 * the candidate's view: no answer is marked and there is no score, because
 * the resolve shape this reads never carries the answer key. Options are
 * shown, not clickable: nothing here is an attempt. */
export function QuestionnaireCandidatePreview({
  questions,
  shuffle,
  titleAs: Title = "h2",
}: {
  questions: ResolvedQuestion[];
  shuffle: boolean;
  titleAs?: ElementType;
}) {
  const [index, setIndex] = useState(0);
  // null until the company loads; the default brand applies meanwhile and
  // if it cannot load (the preview still works, just unbranded)
  const [theme, setTheme] = useState<{ primary?: string; radius?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    companyApi
      .get()
      .then((company) => {
        if (cancelled) return;
        setTheme({ primary: company.theme?.primary_color, radius: company.theme?.radius });
      })
      .catch(() => {
        if (!cancelled) setTheme({});
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const count = questions.length;
  const current = questions[Math.min(index, count - 1)];
  const options = Object.entries(current?.options ?? {});

  return (
    <section className="space-y-3 pr-8">
      <div>
        <Title className="font-heading text-[15px] font-semibold">Preview as candidate</Title>
        <p className="mt-1 text-[12.5px] leading-[18px] text-g500">
          What candidates see, in your brand: no answer is marked and there is no score.
          {shuffle ? " The order is shuffled for each candidate." : ""} Questions that are
          skipped at quiz time are left out.
        </p>
      </div>
      {current === undefined ? (
        <p className="text-sm text-g500">No question will be served yet.</p>
      ) : (
        <div
          style={brandStyle(theme?.primary, theme?.radius)}
          className="rounded-xl border border-edge bg-surface p-4 sm:p-6"
        >
          <p className="font-mono text-[11px] text-g500">
            Question {Math.min(index, count - 1) + 1} of {count} · {current.time_limit_seconds}s
            at the default limit
          </p>
          <div className="mt-3 text-[16px] leading-6 font-semibold [overflow-wrap:anywhere]">
            <ReactMarkdown components={inlineMd}>{current.prompt_md}</ReactMarkdown>
          </div>
          <ol aria-label="Options" className="mt-4 flex flex-col gap-2">
            {options.map(([key, text], optionIndex) => (
              <li
                key={key}
                className="flex min-h-11 items-center gap-3 rounded-lg border-[1.5px] border-edge px-3.5 py-3"
              >
                <span
                  aria-hidden
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border border-edge font-mono text-xs font-semibold text-g500"
                >
                  {String.fromCharCode(65 + optionIndex)}
                </span>
                <span className="min-w-0 text-[14.5px] leading-[21px] [overflow-wrap:anywhere]">
                  <ReactMarkdown components={inlineMd}>{text}</ReactMarkdown>
                </span>
              </li>
            ))}
          </ol>
          <div className="mt-5 flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={index <= 0}
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
              className={`${navBtnCls} border border-edge text-g700 hover:bg-muted-fill`}
            >
              <ArrowLeft aria-hidden className="h-3.5 w-3.5" />
              Previous
            </button>
            <button
              type="button"
              disabled={index >= count - 1}
              onClick={() => setIndex((i) => Math.min(count - 1, i + 1))}
              className={`${navBtnCls} bg-brand text-brand-foreground hover:brightness-[0.94]`}
            >
              Next
              <ArrowRight aria-hidden className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
