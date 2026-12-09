"use client";

import { useEffect } from "react";

/** Hold `document.title` at `title` while the caller is mounted; null holds
 * nothing. Next writes the root layout's static title ("Ganek") again after
 * each client navigation, so a client page that names its tab has to keep
 * the title, not set it once (same pattern as the admin shell). The previous
 * title comes back on unmount. */
export function useHeldTitle(title: string | null): void {
  useEffect(() => {
    if (!title) return;
    const previous = document.title;
    const hold = () => {
      if (document.title !== title) document.title = title;
    };
    hold();
    const observer = new MutationObserver(hold);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      document.title = previous;
    };
  }, [title]);
}
