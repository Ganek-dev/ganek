import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PromptPreview, previewSegments, promptPreviewText } from "./prompt-preview";

const FENCED = "Given this function:\n\n```python\ndef merge(a, b):\n    return {**a, **b}\n```\n\nWhat does `merge({}, {})` return?";

describe("previewSegments", () => {
  it("keeps a plain prompt as one text segment", () => {
    expect(previewSegments("What does the GIL prevent?")).toEqual([
      { kind: "text", text: "What does the GIL prevent?" },
    ]);
  });

  it("turns inline code into a code segment without backticks", () => {
    expect(previewSegments("Which of these captures `i` by value?")).toEqual([
      { kind: "text", text: "Which of these captures " },
      { kind: "code", text: "i" },
      { kind: "text", text: " by value?" },
    ]);
  });

  it("collapses a fenced block into a chip and drops every backtick", () => {
    const segments = previewSegments(FENCED);
    expect(segments).toEqual([
      { kind: "text", text: "Given this function: " },
      { kind: "block", lang: "python" },
      { kind: "text", text: " What does " },
      { kind: "code", text: "merge({}, {})" },
      { kind: "text", text: " return?" },
    ]);
    expect(JSON.stringify(segments)).not.toContain("`");
    expect(JSON.stringify(segments)).not.toContain("def merge");
  });

  it("treats an unclosed fence as code to the end, and a fence-only prompt as a chip", () => {
    expect(previewSegments("Fix this:\n```js\nlet x = 1")).toEqual([
      { kind: "text", text: "Fix this: " },
      { kind: "block", lang: "js" },
    ]);
    expect(previewSegments("```\nSELECT 1\n```")).toEqual([{ kind: "block", lang: null }]);
  });

  it("flattens headings, emphasis, links and line breaks into one line", () => {
    expect(promptPreviewText("## Deploys\n\nWhich **step** comes _first_ in [the runbook](https://x)?")).toBe(
      "Deploys Which step comes first in the runbook?",
    );
    expect(promptPreviewText("2 * 3 * 4 equals what?")).toBe("2 * 3 * 4 equals what?");
    expect(promptPreviewText("snake_case and `__init__` stay")).toBe("snake_case and __init__ stay");
  });

  it("cuts long prompts at the limit with an ellipsis", () => {
    const long = `${"word ".repeat(40)}end`;
    const text = promptPreviewText(long);
    expect(text.length).toBeLessThanOrEqual(140);
    expect(text.endsWith("…")).toBe(true);
    expect(promptPreviewText(long, Infinity)).toBe(long);
    // the cut never leaves half a code span behind
    expect(previewSegments("What does `assert` do here?", 12)).toEqual([
      { kind: "text", text: "What does…" },
    ]);
  });
});

describe("promptPreviewText", () => {
  it("reads a fenced block as the word code, so a label never says backticks", () => {
    expect(promptPreviewText(FENCED)).toBe("Given this function: code What does merge({}, {}) return?");
  });
});

describe("PromptPreview", () => {
  it("renders inline code as <code> and a fenced block as a chip", () => {
    render(
      <p data-testid="stem">
        <PromptPreview prompt={FENCED} />
      </p>,
    );
    const stem = screen.getByTestId("stem");
    expect(stem).toHaveTextContent("Given this function: code What does merge({}, {}) return?");
    expect(stem.textContent).not.toContain("`");
    expect(stem.querySelector("code")).toHaveTextContent("merge({}, {})");
    expect(screen.getByTitle("python code block")).toHaveTextContent("code");
  });
});
