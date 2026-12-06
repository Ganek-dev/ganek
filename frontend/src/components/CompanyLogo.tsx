"use client";

import { useState } from "react";

/** Widest a hero logo gets. A wordmark keeps its own proportions up to here. */
export const LOGO_MAX_WIDTH_PX = 160;

/** Up to this width / height ratio a logo counts as a square mark. */
export const SQUARE_MAX_RATIO = 1.25;

export type LogoShape = "square" | "wide";

/** A square mark gets the white tile, a wordmark stands on the brand color
 * on its own. Unknown sizes (an image that did not load, an SVG without
 * intrinsic dimensions) return null and get no tile. */
export function logoShape(width: number, height: number): LogoShape | null {
  if (!(width > 0) || !(height > 0)) return null;
  return width / height <= SQUARE_MAX_RATIO ? "square" : "wide";
}

/** The company logo on the brand band: a fixed height, its own width up to
 * 160px, so a wordmark is not squeezed into a square. The white tile is
 * added only once the image turned out to be a square mark. Decorative: the
 * company name is always printed next to it. */
export function CompanyLogo({ src }: { src: string }) {
  // keyed by src, so a replaced logo is measured again
  const [measured, setMeasured] = useState<{ src: string; shape: LogoShape | null } | null>(null);
  const shape = measured?.src === src ? measured.shape : null;
  const measure = (img: HTMLImageElement | null) => {
    if (!img || !img.complete) return;
    const next = logoShape(img.naturalWidth, img.naturalHeight);
    setMeasured((prev) => (prev?.src === src && prev.shape === next ? prev : { src, shape: next }));
  };
  return (
    // eslint-disable-next-line @next/next/no-img-element -- remote host unknown at build time
    <img
      // a cached logo is complete before hydration and never fires onLoad
      ref={measure}
      src={src}
      alt=""
      onLoad={(event) => measure(event.currentTarget)}
      data-shape={shape ?? undefined}
      className={`h-7 w-auto max-w-[160px] shrink-0 object-contain object-left sm:h-8${
        shape === "square" ? " rounded-sm bg-white" : ""
      }`}
    />
  );
}
