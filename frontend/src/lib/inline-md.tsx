import type { ReactNode } from "react";

/** react-markdown `components` that unwrap paragraphs, so a question stem or
 * an option stays inline (no layout jumps). Shared by the candidate quiz and
 * the recruiter's quiz preview: both must render a question the same way. */
export const inlineMd = {
  p: ({ children }: { children?: ReactNode }) => <>{children}</>,
};
