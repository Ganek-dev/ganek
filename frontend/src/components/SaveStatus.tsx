/** The one save confirmation row for settings cards: a polite status that
 * stays mounted (so screen readers hear each change) and an alert for a
 * failed save. `saving` wins over `saved`; both are the text to show. */
export function SaveStatus({
  saving,
  saved,
  error,
}: {
  saving?: string | null;
  saved?: string | null;
  error?: string | null;
}) {
  return (
    <span data-testid="save-status" className="inline-flex flex-wrap items-center gap-3">
      <span role="status" className="text-[12.5px] text-emerald-700 dark:text-emerald-400">
        {saving || saved || ""}
      </span>
      {error ? (
        <span role="alert" className="text-[12.5px] text-danger">
          {error}
        </span>
      ) : null}
    </span>
  );
}
