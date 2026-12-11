import * as React from "react";

/** The one text input. Two sizes (owner decision 2026-12-10):
`lg` (1.5px border, h-11) for candidate and sign-in pages, `sm` (1px border,
h-9) for the admin. `aria-invalid` turns the border to the danger token.
The label stays outside, so callers keep their own label markup. */

const SIZES = {
  lg: "h-11 border-[1.5px] px-3.5 text-sm",
  sm: "h-9 border px-3 text-[13px]",
} as const;

export type InputSize = keyof typeof SIZES;

export function inputClass(size: InputSize = "lg", className = ""): string {
  return [
    "w-full rounded-md border-edge bg-surface outline-none placeholder:text-(--placeholder) focus:border-accent aria-invalid:border-danger",
    SIZES[size],
    className,
  ]
    .filter(Boolean)
    .join(" ");
}

type InputProps = Omit<React.ComponentPropsWithoutRef<"input">, "size"> & {
  size?: InputSize;
};

const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { size = "lg", className = "", ...props },
  ref,
) {
  return <input ref={ref} data-size={size} className={inputClass(size, className)} {...props} />;
});

export { Input };
