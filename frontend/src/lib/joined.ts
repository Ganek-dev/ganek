"use client";

import { useEffect, useState } from "react";

/** The query flag accept and join add to the landing page: `?joined=1`. */
const JOINED_PARAM = "joined";

/** The landing path after an invite was accepted or joined. */
export function joinedHome(path: string): string {
  return `${path}?${JOINED_PARAM}=1`;
}

function hasJoinedFlag(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get(JOINED_PARAM) === "1";
}

/** Drop the flag from the address bar, so a reload or a shared link does not
 * welcome anyone again. Next's own history state is kept. */
function stripJoinedFlag(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(JOINED_PARAM)) return;
  url.searchParams.delete(JOINED_PARAM);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

/** One-time welcome after joining a company (card "After joining: a welcome
 * that names the company and the role"). Shown on the page the user landed
 * on until they dismiss it or move to another page; the flag leaves the URL
 * as soon as it was read. */
export function useJoinedWelcome(pathname: string): { show: boolean; dismiss: () => void } {
  const [landedOn, setLandedOn] = useState<string | null>(() =>
    hasJoinedFlag() ? pathname : null,
  );
  // following a link ends the welcome (state adjusted during render)
  if (landedOn !== null && landedOn !== pathname) setLandedOn(null);
  useEffect(() => {
    if (landedOn !== null) stripJoinedFlag();
  }, [landedOn]);
  return { show: landedOn !== null && landedOn === pathname, dismiss: () => setLandedOn(null) };
}
