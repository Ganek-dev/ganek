import { useCallback, useEffect, useState } from "react";

/** How long a dashboard read waits before it gives up and offers a retry
 * instead of a skeleton that never resolves. */
export const LOAD_TIMEOUT_MS = 10_000;

export type LoadState<T> =
  | { status: "loading" }
  | { status: "ready"; data: T }
  | { status: "error" };

export interface Load<T> {
  state: LoadState<T>;
  /** Back to the skeleton, then fetch again (the Try again button). */
  retry: () => void;
  /** Fetch again and keep what is on screen until the answer lands. */
  reload: () => void;
  /** Optimistic edit of loaded data; a no-op while loading or failed. */
  update: (change: (data: T) => T) => void;
}

/** One read with the loading / ready / error state machine the dashboard
 * panels share. A failure or a timeout is an error state, never an empty
 * result: "nothing here" and "could not ask" must not look the same.
 * `fetcher` must be stable (module level or memoized). */
export function useLoad<T>(fetcher: () => Promise<T>): Load<T> {
  const [state, setState] = useState<LoadState<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      setState({ status: "error" });
    }, LOAD_TIMEOUT_MS);
    fetcher()
      .then((data) => {
        if (settled) return;
        settled = true;
        setState({ status: "ready", data });
      })
      .catch(() => {
        if (settled) return;
        settled = true;
        setState({ status: "error" });
      })
      .finally(() => clearTimeout(timer));
    return () => {
      settled = true;
      clearTimeout(timer);
    };
  }, [fetcher, attempt]);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const update = useCallback((change: (data: T) => T) => {
    setState((current) =>
      current.status === "ready" ? { status: "ready", data: change(current.data) } : current,
    );
  }, []);

  return { state, retry, reload, update };
}
