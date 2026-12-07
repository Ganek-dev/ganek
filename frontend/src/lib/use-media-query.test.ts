import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useMediaQuery } from "./use-media-query";

describe("useMediaQuery", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is false where matchMedia is missing", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(renderHook(() => useMediaQuery("(max-width: 767.98px)")).result.current).toBe(false);
  });

  it("follows the query as the viewport changes and stops listening on unmount", () => {
    let matches = true;
    let onChange: (() => void) | undefined;
    const removeEventListener = vi.fn();
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        get matches() {
          return matches;
        },
        addEventListener: (_: string, listener: () => void) => {
          onChange = listener;
        },
        removeEventListener,
      })),
    );
    const { result, unmount } = renderHook(() => useMediaQuery("(max-width: 767.98px)"));
    expect(result.current).toBe(true);
    expect(window.matchMedia).toHaveBeenCalledWith("(max-width: 767.98px)");

    matches = false;
    act(() => onChange?.());
    expect(result.current).toBe(false);

    unmount();
    expect(removeEventListener).toHaveBeenCalled();
  });
});
