import { useRef, type RefObject } from "react";

/** Keyboard focus goes back to whatever opened a dialog or an inline confirm
 * once it closes. Radix only does that for its own <Trigger>; the applicant
 * panel opens its dialogs from plain buttons and from menu items, so focus
 * used to land on <body> and the next Tab started from the top of the page.
 *
 * `remember(opener)` when opening, `restore()` when closed. An opener that
 * is gone or disabled by then (the Reject button after a rejection) hands
 * focus to `fallback`, so it never drops to <body>. */
export function useFocusReturn(fallback?: RefObject<HTMLElement | null>) {
  const opener = useRef<HTMLElement | null>(null);
  function remember(element: HTMLElement | null) {
    opener.current = element;
  }
  function restore() {
    const element = opener.current;
    opener.current = null;
    if (element && element.isConnected && !element.matches(":disabled")) {
      element.focus();
      return;
    }
    fallback?.current?.focus();
  }
  return { remember, restore };
}
