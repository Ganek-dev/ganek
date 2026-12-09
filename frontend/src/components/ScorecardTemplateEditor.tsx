"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import type { ScorecardCriterion } from "@/lib/api";

/** Editor for a scorecard template (spec 5.1), shared by the job editor and
 * the Hiring settings' company default. Controlled: every change goes up
 * through `onChange`. New rows carry `id: ""` (the server assigns one);
 * saved ids ride along untouched through edits and reorders, because a
 * submitted scorecard's snapshot is matched on them. Rows are laid out like
 * the screening question rows: a "Criterion N" header with the actions top
 * right, the fields full width below. */

export const MAX_CRITERIA = 20;
export const MAX_LABEL = 120;
export const MAX_HINT = 300;
export const LABEL_REQUIRED = "Label is required";
export const LABEL_TOO_LONG = "Labels can be up to 120 characters";
/** The label counter shows from this many characters on. */
export const LABEL_COUNTER_FROM = 100;

const inputCls =
  "h-9 w-full rounded-md border border-edge bg-transparent px-3 text-sm text-foreground focus:border-accent focus:outline-none";
/** 36px tap targets on phones, the compact 28px from `sm` up. */
const iconBtnCls =
  "inline-flex h-9 w-9 items-center justify-center rounded-md text-g500 hover:bg-hover-fill hover:text-foreground disabled:opacity-40 sm:h-7 sm:w-7";

/** The server rejects an empty label (422) and stores whitespace as given,
 * so hosts call this before saving and block rather than drop rows. */
export function hasBlankLabel(criteria: ScorecardCriterion[]): boolean {
  return criteria.some((c) => c.label.trim() === "");
}

type MoveAction = "move-up" | "move-down";

let rowKeySeq = 0;
/** A React key for one row, unique for the page's lifetime. */
function newRowKey(): string {
  rowKeySeq += 1;
  return `c${rowKeySeq}`;
}

export function ScorecardTemplateEditor({
  value,
  onChange,
  emptyHint,
  showBlank = false,
}: {
  value: ScorecardCriterion[];
  onChange: (next: ScorecardCriterion[]) => void;
  emptyHint: string;
  /** Mark rows with a blank label; hosts set it after a blocked save. */
  showBlank?: boolean;
}) {
  // index of the row whose last label edit was refused for length
  const [tooLong, setTooLong] = useState<number | null>(null);
  // React keys that follow each row through reorders: new rows have no id
  // yet, so the saved id cannot be the key.
  const [keys, setKeys] = useState<string[]>(() => value.map(() => newRowKey()));
  const listRef = useRef<HTMLDivElement>(null);
  // after a move, focus follows the moved row's button
  const focusAfterMove = useRef<{ key: string; action: MoveAction } | null>(null);

  // The host replaced the list (discard, reload): re-key to its length.
  let rowKeys = keys;
  if (keys.length !== value.length) {
    rowKeys = value.map((_, i) => keys[i] ?? newRowKey());
    setKeys(rowKeys);
  }

  useLayoutEffect(() => {
    const target = focusAfterMove.current;
    if (target === null) return;
    focusAfterMove.current = null;
    const row = Array.from(
      listRef.current?.querySelectorAll<HTMLFieldSetElement>("fieldset[data-row]") ?? [],
    ).find((el) => el.dataset.row === target.key);
    const other: MoveAction = target.action === "move-up" ? "move-down" : "move-up";
    [target.action, other]
      .map((action) => row?.querySelector<HTMLButtonElement>(`button[data-action="${action}"]`))
      .find((el) => el && !el.disabled)
      ?.focus();
  });

  function update(index: number, patch: Partial<ScorecardCriterion>) {
    onChange(value.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  }
  function move(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= value.length) return;
    const next = [...value];
    [next[index], next[target]] = [next[target]!, next[index]!];
    const nextKeys = [...rowKeys];
    [nextKeys[index], nextKeys[target]] = [nextKeys[target]!, nextKeys[index]!];
    focusAfterMove.current = { key: rowKeys[index]!, action: delta < 0 ? "move-up" : "move-down" };
    setKeys(nextKeys);
    setTooLong(null);
    onChange(next);
  }
  function remove(index: number) {
    setKeys(rowKeys.filter((_, i) => i !== index));
    setTooLong(null);
    onChange(value.filter((_, i) => i !== index));
  }
  function add() {
    setKeys([...rowKeys, newRowKey()]);
    onChange([...value, { id: "", label: "", hint: "" }]);
  }

  return (
    <div ref={listRef} className="flex flex-col gap-3">
      {value.length === 0 ? <p className="text-[12.5px] leading-[18px] text-g500">{emptyHint}</p> : null}
      {value.map((criterion, index) => {
        const n = index + 1;
        const blank = showBlank && criterion.label.trim() === "";
        const counterId = `${rowKeys[index]}-label-count`;
        const showCounter = criterion.label.length >= LABEL_COUNTER_FROM;
        return (
          <fieldset
            key={rowKeys[index]}
            data-row={rowKeys[index]}
            aria-label={`Criterion ${n}`}
            className="min-w-0 rounded-md border border-edge p-3.5"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <p aria-hidden className="text-xs font-semibold text-g600">
                Criterion {n}
              </p>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  data-action="move-up"
                  aria-label={`Move criterion ${n} up`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                  className={iconBtnCls}
                >
                  <ArrowUp aria-hidden className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  data-action="move-down"
                  aria-label={`Move criterion ${n} down`}
                  disabled={index === value.length - 1}
                  onClick={() => move(index, 1)}
                  className={iconBtnCls}
                >
                  <ArrowDown aria-hidden className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Remove criterion ${n}`}
                  onClick={() => remove(index)}
                  className={iconBtnCls}
                >
                  <Trash2 aria-hidden className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div className="space-y-3">
              <label className="block space-y-1.5">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-g600">Label</span>
                  {showCounter ? (
                    <span id={counterId} className="text-xs tabular-nums text-g500">
                      {criterion.label.length}/{MAX_LABEL}
                    </span>
                  ) : null}
                </span>
                <input
                  aria-label="Criterion label"
                  aria-invalid={tooLong === index || blank ? true : undefined}
                  aria-describedby={showCounter ? counterId : undefined}
                  value={criterion.label}
                  onChange={(event) => {
                    const next = event.currentTarget.value;
                    if (next.length > MAX_LABEL) {
                      setTooLong(index);
                      return;
                    }
                    setTooLong(null);
                    update(index, { label: next });
                  }}
                  className={inputCls}
                />
                {blank ? (
                  <span role="alert" className="block text-xs text-red-600 dark:text-red-400">
                    {LABEL_REQUIRED}
                  </span>
                ) : null}
                {tooLong === index ? (
                  <span role="alert" className="block text-xs text-red-600 dark:text-red-400">
                    {LABEL_TOO_LONG}
                  </span>
                ) : null}
              </label>
              <label className="block space-y-1.5">
                <span className="block text-xs font-medium text-g600">Hint (optional)</span>
                <input
                  aria-label="Criterion hint"
                  value={criterion.hint}
                  maxLength={MAX_HINT}
                  onChange={(event) => update(index, { hint: event.currentTarget.value })}
                  className={inputCls}
                />
              </label>
            </div>
          </fieldset>
        );
      })}
      <div>
        <button
          type="button"
          disabled={value.length >= MAX_CRITERIA}
          onClick={add}
          className="inline-flex h-8 items-center gap-1 rounded-md border border-edge px-2.5 text-[12.5px] font-medium text-g700 hover:bg-hover-fill disabled:opacity-40"
        >
          <Plus aria-hidden className="h-3.5 w-3.5" />
          Add criterion
        </button>
      </div>
    </div>
  );
}
