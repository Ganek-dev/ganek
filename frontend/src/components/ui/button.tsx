import * as React from "react";

import { BusyLabel } from "@/components/BusyLabel";

/** The one button (owner decision 2026-12-10). Four variants: `primary`
(the inverse fill), `secondary` (bordered surface), `brand` (the company
colour, candidate pages only) and `danger` (bordered, danger text). Three
sizes: `sm` h-8 for dialog footers and toolbars, `md` h-9, `lg` h-11 to
match the large Input on candidate and sign-in pages; bordered variants take
the 1.5px border at `lg`, like the Input. `busy` keeps the label (so the
accessible name holds), puts a spinner in front of it, sets aria-busy and
disables the button. Links styled as buttons use `buttonClass`. */

const VARIANTS = {
  primary: "bg-inverse font-semibold text-inverse-foreground hover:brightness-[0.94]",
  secondary: "border-edge bg-surface font-medium text-g700 hover:bg-muted-fill",
  brand: "bg-brand font-semibold text-brand-foreground hover:brightness-[0.94]",
  danger: "border-danger font-semibold text-danger hover:bg-danger-soft",
} as const;

const SIZES = {
  sm: "h-8 px-3 text-13",
  md: "h-9 px-4 text-13.5",
  lg: "h-11 px-5 text-15",
} as const;

const BORDERED: ReadonlySet<ButtonVariant> = new Set(["secondary", "danger"]);

export type ButtonVariant = keyof typeof VARIANTS;
export type ButtonSize = keyof typeof SIZES;

export function buttonClass({
  variant = "primary",
  size = "md",
  className = "",
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}): string {
  return [
    "inline-flex items-center justify-center rounded-md disabled:opacity-50",
    VARIANTS[variant],
    BORDERED.has(variant) ? (size === "lg" ? "border-[1.5px]" : "border") : "",
    SIZES[size],
    className,
  ]
    .filter(Boolean)
    .join(" ");
}

type ButtonProps = React.ComponentPropsWithoutRef<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** the action is running: spinner, aria-busy, disabled, label kept */
  busy?: boolean;
};

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "primary",
    size = "md",
    busy = false,
    type = "button",
    disabled,
    className = "",
    children,
    ...props
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      data-variant={variant}
      data-size={size}
      aria-busy={busy || undefined}
      disabled={busy || disabled}
      className={buttonClass({ variant, size, className })}
      {...props}
    >
      <BusyLabel busy={busy}>{children}</BusyLabel>
    </button>
  );
});

export { Button };
