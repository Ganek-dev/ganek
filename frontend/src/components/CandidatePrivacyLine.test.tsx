import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CandidatePrivacyLine } from "./CandidatePrivacyLine";

describe("CandidatePrivacyLine", () => {
  it("names the company and links the notice it is given", () => {
    render(<CandidatePrivacyLine companyName="Acme" href="https://acme.example/privacy" />);
    expect(screen.getByRole("link", { name: "How Acme handles your data" })).toHaveAttribute(
      "href",
      "https://acme.example/privacy",
    );
  });
});
