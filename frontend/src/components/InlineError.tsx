/** One inline error for a card or a section that failed to load: a plain
 * sentence and a Retry button beside it. The sentence is ours, never the raw
 * error from the API. */
export function InlineError({
  message,
  onRetry,
  className = "",
}: {
  message: string;
  onRetry: () => void;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-center gap-3 ${className}`}>
      <p role="alert" className="text-sm text-red-600 dark:text-red-400">
        {message}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex h-7 items-center rounded-md border border-edge bg-surface px-2.5 text-[12.5px] font-medium text-g700 hover:bg-muted-fill"
      >
        Retry
      </button>
    </div>
  );
}
