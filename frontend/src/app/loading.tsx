/** Route-transition skeleton (M5.7 H4): a quiet centered pulse instead of
 * a blank white flash. Segment-level loading states stay where they are -
 * this only covers routes without their own. It sits on bg-surface, the card
 * tone themed pages open on, and announces itself as a status. */
export default function Loading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface">
      <div role="status" aria-live="polite">
        <div aria-hidden="true" className="h-6 w-32 animate-pulse rounded-md bg-muted-fill" />
        <span className="sr-only">Loading</span>
      </div>
    </main>
  );
}
