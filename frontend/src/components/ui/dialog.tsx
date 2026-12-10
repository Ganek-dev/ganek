"use client";

import * as React from "react";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

/** Thin shadcn-style wrapper over Radix Dialog, styled with house tokens.
Dark-mode safe (tokens handle it). The content is portaled out of the page,
so it carries the admin focus ring scope (.admin-focus) itself, and sits on
the overlay layer (z-50, see the z-scale note in globals.css). It never
grows past the viewport (1rem margin each side) and scrolls inside, so a tall
dialog keeps its title, Close and actions reachable on a phone. */

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

function DialogContent({
  className = "",
  children,
  showClose = true,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  /** false drops the corner X: a confirm dialog already has Cancel and Escape */
  showClose?: boolean;
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40" />
      <DialogPrimitive.Content
        className={`fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] ${className.includes("max-w-") ? "" : "max-w-md"} -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border border-edge bg-surface p-5 shadow-lg admin-focus ${className}`}
        {...props}
      >
        {children}
        {showClose ? (
          <DialogPrimitive.Close
            aria-label="Close"
            className="absolute right-2.5 top-2.5 inline-flex h-8 w-8 items-center justify-center rounded-sm text-g500 hover:bg-muted-fill hover:text-foreground"
          >
            <X aria-hidden className="h-4 w-4" />
          </DialogPrimitive.Close>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

function DialogTitle({
  className = "",
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={`font-heading text-[15px] font-semibold ${className}`}
      {...props}
    />
  );
}

function DialogDescription({
  className = "",
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={`mt-1 text-[12.5px] leading-[18px] text-g500 ${className}`}
      {...props}
    />
  );
}

export { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription, DialogClose };
