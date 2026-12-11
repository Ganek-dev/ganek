import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, publicApply } from "@/lib/api";

import { APPLIED_EVENT } from "./ApplyCta";
import { ApplyForm, formatFileSize } from "./ApplyForm";

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    publicApply: {
      uploadTicket: vi.fn(),
      uploadCv: vi.fn(),
      submit: vi.fn(),
    },
  };
});

const mocked = vi.mocked(publicApply);

async function fillAndUpload(file?: File) {
  await userEvent.type(screen.getByLabelText("Name"), "Jane Doe");
  await userEvent.type(screen.getByLabelText("Email"), "jane@example.com");
  if (file) {
    await userEvent.upload(screen.getByLabelText("CV (PDF)"), file, {
      applyAccept: false,
    });
  }
}

describe("ApplyForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.uploadTicket.mockResolvedValue({
      upload_url: "http://minio.test/ganek-cvs",
      upload_fields: { key: "cvs/co/abc.pdf", policy: "p", "Content-Type": "application/pdf" },
      object_key: "cvs/co/abc.pdf",
      content_type: "application/pdf",
      max_size_mb: 10,
    });
    mocked.uploadCv.mockResolvedValue(undefined);
    mocked.submit.mockResolvedValue({ status: "received", quiz_token: null, status_token: "st-tok" });
  });

  it("states the field count and time from the form config", () => {
    const { unmount } = render(<ApplyForm apiBasePath="/x" jobTitle="Developer" />);
    expect(screen.getByText("Three fields, about two minutes.")).toBeInTheDocument();
    unmount();
    render(
      <ApplyForm
        apiBasePath="/x"
        jobTitle="Developer"
        demo
        screeningQuestions={[
          { id: "q1", type: "acknowledgment", prompt: "I agree", options: null, required: true },
        ]}
      />,
    );
    expect(screen.getByText("Three fields, about two minutes.")).toBeInTheDocument();
  });

  it("uploads the CV on selection, then submits with the ticket key", async () => {
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" jobTitle="Developer" />);
    const file = new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" });
    await fillAndUpload(file);

    // upload happens on selection, before any submit
    expect(mocked.uploadTicket).toHaveBeenCalledWith("/api/v1/public/company/jobs/dev");
    expect(mocked.uploadCv).toHaveBeenCalledOnce();
    expect(await screen.findByText(/uploaded · /)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));
    expect(await screen.findByText(/Application received, Jane/)).toBeInTheDocument();
    // status magic link offered on the confirmation
    const statusLink = screen.getByRole("link", { name: /track your application/i });
    expect(statusLink).toHaveAttribute("href", "/application/st-tok");
    expect(mocked.submit).toHaveBeenCalledWith(
      "/api/v1/public/company/jobs/dev",
      expect.objectContaining({
        name: "Jane Doe",
        email: "jane@example.com",
        cv_object_key: "cvs/co/abc.pdf",
        cv_filename: "cv.pdf",
      }),
    );
  });

  it("takes the hidden file input out of the tab order once a CV is picked", async () => {
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" jobTitle="Developer" />);
    const input = screen.getByLabelText("CV (PDF)");
    // empty: the input (hidden behind the styled "Choose PDF" label) is a normal tab stop
    expect(input).not.toHaveAttribute("tabindex");

    await fillAndUpload(new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }));
    expect(await screen.findByText(/uploaded · /)).toBeInTheDocument();
    // now sr-only: no invisible focus stop, Replace is the way back in
    expect(input).toHaveClass("sr-only");
    expect(input).toHaveAttribute("tabindex", "-1");
    const replace = screen.getByRole("button", { name: "Replace" });
    replace.focus();
    await userEvent.tab({ shift: true });
    expect(input).not.toHaveFocus();
  });

  it("sends the resolved source with the application, null when none was given", async () => {
    const file = new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" });
    const { unmount } = render(
      <ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" source="linkedin" />,
    );
    await fillAndUpload(file);
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));
    expect(await screen.findByText(/Application received/)).toBeInTheDocument();
    expect(mocked.submit).toHaveBeenLastCalledWith(
      "/api/v1/public/company/jobs/dev",
      expect.objectContaining({ source: "linkedin" }),
    );
    // the value is static markup, never typed by the candidate
    expect(screen.queryByRole("textbox", { name: /source/i })).not.toBeInTheDocument();
    unmount();

    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    await fillAndUpload(file);
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));
    expect(await screen.findByText(/Application received/)).toBeInTheDocument();
    expect(mocked.submit).toHaveBeenLastCalledWith(
      "/api/v1/public/company/jobs/dev",
      expect.objectContaining({ source: null }),
    );
  });

  it("formats a CV size in KB under 1 MB and in MB from there", () => {
    expect(formatFileSize(8)).toBe("1 KB");
    expect(formatFileSize(40 * 1024)).toBe("40 KB");
    expect(formatFileSize(1024 * 1024 - 1)).toBe("1023 KB");
    expect(formatFileSize(1024 * 1024)).toBe("1.0 MB");
    expect(formatFileSize(2.5 * 1024 * 1024)).toBe("2.5 MB");
  });

  it("offers a styled Choose PDF control that states the format and size limit", () => {
    const { unmount } = render(<ApplyForm apiBasePath="/x" cvMaxSizeMb={10} />);
    const input = screen.getByLabelText("CV (PDF)");
    // the visible control is a label of the same input, so a click opens the picker
    expect(screen.getByLabelText("Choose PDF")).toBe(input);
    expect(input).toHaveClass("sr-only");
    expect(input).toHaveAccessibleDescription("PDF, up to 10 MB");
    unmount();

    // no limit known (older backend): the hint names the format, never a guessed number
    render(<ApplyForm apiBasePath="/x" />);
    expect(screen.getByLabelText("CV (PDF)")).toHaveAccessibleDescription("PDF only");
  });

  it("shows a small CV in KB with a success check", async () => {
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    await fillAndUpload(new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }));
    expect(await screen.findByText("uploaded · 1 KB")).toBeInTheDocument();
    expect(screen.getByTestId("cv-uploaded-check")).toHaveClass("text-ok");
    // the picker is gone while a file is attached
    expect(screen.queryByText("Choose PDF")).not.toBeInTheDocument();
  });

  it("Remove clears the CV and lets the candidate pick again", async () => {
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" cvMaxSizeMb={10} />);
    await fillAndUpload(new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }));
    await screen.findByText(/uploaded · /);

    await userEvent.click(screen.getByRole("button", { name: "Remove cv.pdf" }));
    const input = screen.getByLabelText<HTMLInputElement>("CV (PDF)");
    expect(screen.queryByText(/uploaded · /)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Replace" })).not.toBeInTheDocument();
    expect(input.files).toHaveLength(0);
    // the picker is back, focused and in the tab order
    expect(screen.getByText("Choose PDF")).toBeInTheDocument();
    expect(input).not.toHaveAttribute("tabindex");
    expect(input).toHaveFocus();

    // submitting now asks for a CV again instead of sending the removed one
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));
    expect(input).toHaveAccessibleDescription("Please attach your CV as a PDF.");
    expect(mocked.submit).not.toHaveBeenCalled();

    // and a new file uploads as usual
    await userEvent.upload(input, new File(["%PDF-1.4 again"], "cv-v2.pdf", { type: "application/pdf" }));
    expect(await screen.findByText("cv-v2.pdf")).toBeInTheDocument();
    expect(mocked.uploadTicket).toHaveBeenCalledTimes(2);
  });

  it("rejects non-PDF files client-side without requesting a ticket", async () => {
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    const file = new File(["plain"], "cv.docx", { type: "text/plain" });
    await fillAndUpload(file);

    expect(await screen.findByRole("alert")).toHaveTextContent("must be a PDF");
    expect(mocked.uploadTicket).not.toHaveBeenCalled();
  });

  it("blocks submit until a CV is attached", async () => {
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    await fillAndUpload();
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));

    const cvInput = screen.getByLabelText("CV (PDF)");
    expect(cvInput).toHaveAccessibleDescription("Please attach your CV as a PDF.");
    expect(cvInput).toBeInvalid();
    expect(cvInput).toHaveFocus();
    expect(mocked.submit).not.toHaveBeenCalled();
  });

  it("puts a CV problem under the CV control and announces it", async () => {
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    await userEvent.upload(
      screen.getByLabelText("CV (PDF)"),
      new File(["plain"], "cv.docx", { type: "text/plain" }),
      { applyAccept: false },
    );
    const alert = await screen.findByRole("alert");
    const cvInput = screen.getByLabelText("CV (PDF)");
    expect(cvInput).toHaveAccessibleDescription("Your CV must be a PDF file.");
    // right after the control, long before the submit button
    // the input sits in the picker row; the message is in the same field group
    expect(cvInput.parentElement?.parentElement).toContainElement(alert);
    const submit = screen.getByRole("button", { name: "Submit application" });
    expect(alert.compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("turns the browser's own validation off: one system for every field", () => {
    render(<ApplyForm apiBasePath="/x" />);
    const form = screen.getByRole("button", { name: "Submit application" }).closest("form")!;
    expect(form.noValidate).toBe(true);
  });

  it("ties each error to its field and focuses the first invalid one", async () => {
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    await userEvent.type(screen.getByLabelText("Email"), "jane@");
    await userEvent.type(screen.getByLabelText("GitHub"), "not a link");
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));

    const name = screen.getByLabelText("Name");
    expect(name).toBeInvalid();
    expect(name).toHaveAccessibleDescription("Enter your name.");
    expect(name).toHaveFocus();
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription(
      "Enter an email address like name@example.com.",
    );
    expect(screen.getByLabelText("CV (PDF)")).toHaveAccessibleDescription(
      "Please attach your CV as a PDF.",
    );
    expect(screen.getByLabelText("GitHub")).toHaveAccessibleDescription(
      "Enter a link like example.com/you.",
    );
    // fields with nothing wrong stay unmarked
    expect(screen.getByLabelText("LinkedIn")).not.toBeInvalid();
    expect(screen.getByLabelText("LinkedIn")).not.toHaveAccessibleDescription();
    // focus carries the message: no pile of live regions on submit
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocked.submit).not.toHaveBeenCalled();
  });

  it("skips valid fields when focusing: the first invalid one may be further down", async () => {
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    await fillAndUpload(new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }));
    await screen.findByText(/uploaded · /);
    await userEvent.type(screen.getByLabelText("Portfolio"), "nope");
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));

    expect(screen.getByLabelText("Portfolio")).toHaveFocus();
    expect(screen.getByLabelText("Name")).not.toBeInvalid();
    expect(mocked.submit).not.toHaveBeenCalled();
  });

  it("clears a field's error as soon as the candidate edits it", async () => {
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));
    expect(screen.getByLabelText("Name")).toBeInvalid();
    expect(screen.getByLabelText("Email")).toBeInvalid();

    await userEvent.type(screen.getByLabelText("Name"), "J");
    expect(screen.getByLabelText("Name")).not.toBeInvalid();
    expect(screen.getByLabelText("Name")).not.toHaveAccessibleDescription();
    // the others keep theirs
    expect(screen.getByLabelText("Email")).toBeInvalid();
  });

  it("accepts links typed without a scheme and submits them as https://", async () => {
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    await fillAndUpload(new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }));
    await screen.findByText(/uploaded · /);
    const github = screen.getByLabelText("GitHub");
    expect(github).toHaveAttribute("type", "text");
    expect(github).toHaveAttribute("inputmode", "url");
    await userEvent.type(github, "github.com/me");
    await userEvent.type(screen.getByLabelText("LinkedIn"), "https://www.linkedin.com/in/jane");
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));

    expect(await screen.findByText(/Application received/)).toBeInTheDocument();
    expect(mocked.submit).toHaveBeenLastCalledWith(
      "/api/v1/public/company/jobs/dev",
      expect.objectContaining({
        github: "https://github.com/me",
        linkedin: "https://www.linkedin.com/in/jane",
        portfolio: null,
      }),
    );
  });

  it("puts a server-side field rejection on that field", async () => {
    mocked.submit.mockRejectedValue(
      new ApiError(422, "value is not a valid email address", [
        { loc: ["body", "email"], msg: "value is not a valid email address", type: "value_error" },
      ]),
    );
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    await fillAndUpload(new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }));
    await screen.findByText(/uploaded · /);
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));

    const email = screen.getByLabelText("Email");
    await vi.waitFor(() => expect(email).toHaveFocus());
    expect(email).toHaveAccessibleDescription("Enter an email address like name@example.com.");
    expect(screen.getByRole("button", { name: "Submit application" })).toBeEnabled();
  });

  it("keeps an error it cannot place as one message by the submit button", async () => {
    mocked.submit.mockRejectedValue(new ApiError(503, "The service is busy - try again."));
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    await fillAndUpload(new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }));
    await screen.findByText(/uploaded · /);
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The service is busy");
  });

  it("tells a duplicate applicant their private links were sent again, as a notice", async () => {
    const detail = "You already applied with this email. We've sent your private links again.";
    mocked.submit.mockRejectedValue(new ApiError(409, detail));
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    await fillAndUpload(new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }));
    await screen.findByText(/uploaded · /);
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));

    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent(detail);
    expect(notice).toHaveTextContent("Check the inbox of the address you applied with");
    // a recovery, not a failure: no danger colour, and no link or detail of
    // the existing application on the page
    expect(notice).not.toHaveStyle({ color: "var(--danger)" });
    expect(notice.querySelector("a")).toBeNull();
    expect(screen.queryByText("Application received")).not.toBeInTheDocument();
    // the form stays usable (another email address is a legitimate retry)
    expect(screen.getByRole("button", { name: "Submit application" })).toBeEnabled();
  });

  it("shows the assessment invite with quiz link and 24h copy", async () => {
    mocked.submit.mockResolvedValue({
      status: "received",
      quiz_token: "tok123",
      status_token: "st-tok",
      question_count: 8,
      seconds_per_question: 20,
    });
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    const file = new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" });
    await fillAndUpload(file);
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));

    const start = await screen.findByRole("link", { name: "Start assessment now" });
    expect(start).toHaveAttribute("href", "/quiz/tok123");
    expect(screen.getByText(/next 24 hours/)).toBeInTheDocument();
    const linkBox = screen.getByLabelText("Assessment link") as HTMLInputElement;
    expect(linkBox.value).toContain("/quiz/tok123");
    // what the quiz records is one of the facts in the card, not fine print under it
    const card = screen.getByText("Skills assessment").parentElement as HTMLElement;
    expect(
      within(card).getByText("tab switches, pastes & resizes are recorded"),
    ).toBeInTheDocument();
    expect(within(card).getByText("8")).toBeInTheDocument();
    expect(within(card).getByText("questions - set aside about 3 minutes")).toBeInTheDocument();
    expect(screen.getByText(/We've emailed this link to you too/)).toBeInTheDocument();
    // the real duration, 8 x 20s, never a fixed figure or a static 0:00
    expect(screen.getByText("20s")).toBeInTheDocument();
    expect(screen.getByText(/per question - each locks itself/)).toBeInTheDocument();
    expect(screen.queryByText("0:00")).not.toBeInTheDocument();
    expect(screen.queryByText(/10 minutes/)).not.toBeInTheDocument();
  });

  it("moves focus to the heading once the application is in", async () => {
    mocked.submit.mockResolvedValue({ status: "received", quiz_token: null, status_token: null });
    const applied = vi.fn();
    document.addEventListener(APPLIED_EVENT, applied);
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    await fillAndUpload(new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }));
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));

    const heading = await screen.findByRole("heading", { name: "Application received, Jane" });
    await vi.waitFor(() => expect(heading).toHaveFocus());
    // the job page hides its apply button on this
    expect(applied).toHaveBeenCalledTimes(1);
    document.removeEventListener(APPLIED_EVENT, applied);
  });

  it("copies the assessment link from a labelled button", async () => {
    mocked.submit.mockResolvedValue({
      status: "received",
      quiz_token: "tok123",
      status_token: "st-tok",
      question_count: 1,
      seconds_per_question: 30,
    });
    const user = userEvent.setup({ applyAccept: false });
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    await user.type(screen.getByLabelText("Name"), "Jane Doe");
    await user.type(screen.getByLabelText("Email"), "jane@example.com");
    await user.upload(
      screen.getByLabelText("CV (PDF)"),
      new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }),
    );
    await user.click(screen.getByRole("button", { name: "Submit application" }));

    const copy = await screen.findByRole("button", { name: "Copy assessment link" });
    await user.click(copy);
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("/quiz/tok123"));
    expect(await within(copy).findByText("Copied")).toBeInTheDocument();
    expect(screen.getByText("question - set aside about 1 minute")).toBeInTheDocument();
  });

  it("says when the candidate will hear back when there is no assessment", async () => {
    mocked.submit.mockResolvedValue({
      status: "received",
      quiz_token: null,
      status_token: "st-tok",
      decision_expected_by: "2026-12-20",
    });
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" companyName="Acme Labs" />);
    await fillAndUpload(new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }));
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));

    expect(
      await screen.findByText("Thanks for applying. You'll hear from Acme Labs by December 20."),
    ).toBeInTheDocument();
  });

  it("promises no date it was not given", async () => {
    mocked.submit.mockResolvedValue({ status: "received", quiz_token: null, status_token: null });
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" companyName="Acme Labs" />);
    await fillAndUpload(new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }));
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));

    expect(
      await screen.findByText("Thanks for applying - the team will be in touch."),
    ).toBeInTheDocument();
  });

  it("promises no number when questions keep their own limits", async () => {
    mocked.submit.mockResolvedValue({
      status: "received",
      quiz_token: "tok123",
      status_token: "st-tok",
      question_count: 8,
      seconds_per_question: null,
    });
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    const file = new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" });
    await fillAndUpload(file);
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));

    expect(await screen.findByText("questions - set aside a few minutes")).toBeInTheDocument();
    expect(screen.getByText("each question locks itself when its time is up")).toBeInTheDocument();
    expect(screen.queryByText("0:00")).not.toBeInTheDocument();
  });

  it("surfaces upload errors and lets the candidate retry", async () => {
    mocked.uploadCv.mockRejectedValueOnce(new Error("CV upload failed - please try again"));
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    const file = new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" });
    await fillAndUpload(file);

    expect(await screen.findByRole("alert")).toHaveTextContent("upload failed");
    // retry succeeds
    await userEvent.upload(screen.getByLabelText("CV (PDF)"), file, { applyAccept: false });
    expect(await screen.findByText(/uploaded · /)).toBeInTheDocument();
  });

  it("shows the privacy notice line above submit - a link, never a checkbox", () => {
    render(
      <ApplyForm
        apiBasePath="/api/v1/public/company/jobs/dev"
        companyName="Acme Labs"
        privacyHref="/privacy"
      />,
    );
    expect(screen.getByText(/By applying, Acme Labs processes your details/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "privacy notice" })).toHaveAttribute(
      "href",
      "/privacy",
    );
    // the basis is art. 6(1)(b) - there must be no consent checkbox
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("renders no legal block when no privacyHref is wired", () => {
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    expect(screen.queryByText(/privacy notice/)).toBeNull();
  });

  it("nudges candidates to leave sensitive details out of the message", () => {
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" />);
    expect(
      screen.getByText(/leave out sensitive personal details/i),
    ).toBeInTheDocument();
  });

  describe("demo instance", () => {
    it("has no CV field and says nothing typed is kept", () => {
      render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/x" demo />);
      expect(screen.queryByLabelText("CV (PDF)")).toBeNull();
      expect(screen.getByText("CV upload is off on the demo")).toBeInTheDocument();
      expect(screen.getByRole("note")).toHaveTextContent("Nothing you type is kept");
      expect(mocked.uploadTicket).not.toHaveBeenCalled();
    });

    it("submits without a CV and shows the assessment link on screen", async () => {
      mocked.submit.mockResolvedValue({
        status: "received",
        quiz_token: "qt-demo",
        status_token: "st-demo",
      });
      render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/x" demo />);
      await fillAndUpload();
      await userEvent.click(screen.getByRole("button", { name: "Submit application" }));

      expect(mocked.submit).toHaveBeenCalledTimes(1);
      const payload = mocked.submit.mock.calls[0]![1];
      expect(payload).not.toHaveProperty("cv_object_key");
      expect(payload).not.toHaveProperty("cv_filename");
      expect(payload.name).toBe("Jane Doe");
      expect(await screen.findByRole("link", { name: "Start assessment now" })).toHaveAttribute(
        "href",
        "/quiz/qt-demo",
      );
      expect(
        screen.getByText("On the demo your link appears here instead of in an inbox:"),
      ).toBeInTheDocument();
    });

    it("still requires a CV outside demo mode", async () => {
      render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/x" />);
      await fillAndUpload();
      await userEvent.click(screen.getByRole("button", { name: "Submit application" }));
      expect(screen.getByLabelText("CV (PDF)")).toHaveAccessibleDescription(
        "Please attach your CV as a PDF.",
      );
      expect(mocked.submit).not.toHaveBeenCalled();
    });
  });
});

describe("ApplyForm screening questions", () => {
  const QUESTIONS = [
    {
      id: "sq_0000aa01",
      type: "yes_no" as const,
      prompt: "Can you work in Germany?",
      options: null,
      required: true,
    },
    {
      id: "sq_0000aa02",
      type: "single_choice" as const,
      prompt: "Days on site?",
      options: ["0", "1-2", "3+"],
      required: false,
    },
    { id: "sq_0000aa03", type: "short_text" as const, prompt: "Notice period?", options: null, required: false },
    {
      id: "sq_0000aa04",
      type: "acknowledgment" as const,
      prompt: "I confirm the information is accurate",
      options: null,
      required: true,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mocked.uploadTicket.mockResolvedValue({
      upload_url: "http://minio.test/ganek-cvs",
      upload_fields: { key: "cvs/co/abc.pdf", policy: "p", "Content-Type": "application/pdf" },
      object_key: "cvs/co/abc.pdf",
      content_type: "application/pdf",
      max_size_mb: 10,
    });
    mocked.uploadCv.mockResolvedValue(undefined);
    mocked.submit.mockResolvedValue({ status: "received", quiz_token: null, status_token: "st-tok" });
  });

  it("renders nothing extra when the job asks no questions", () => {
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" companyName="ACME" />);
    expect(screen.queryByText(/A few questions from/)).not.toBeInTheDocument();
  });

  it("renders every question type with the company's name and required markers", () => {
    render(
      <ApplyForm
        apiBasePath="/api/v1/public/company/jobs/dev"
        companyName="ACME"
        screeningQuestions={QUESTIONS}
      />,
    );
    expect(screen.getByText("A few questions from ACME")).toBeInTheDocument();
    const permit = screen.getByRole("group", { name: /Can you work in Germany\?/ });
    expect(within(permit).getByRole("radio", { name: "Yes" })).toBeRequired();
    expect(within(permit).getByRole("radio", { name: "No" })).toBeRequired();
    const days = screen.getByRole("group", { name: /Days on site\?/ });
    expect(within(days).getByRole("radio", { name: "1-2" })).not.toBeRequired();
    expect(screen.getByLabelText("Notice period? (optional)")).toHaveAttribute("maxlength", "500");
    expect(screen.getByRole("checkbox", { name: "I confirm the information is accurate" })).toBeRequired();
  });

  it("puts the company's questions before the Optional group", () => {
    render(
      <ApplyForm
        apiBasePath="/api/v1/public/company/jobs/dev"
        companyName="ACME"
        screeningQuestions={QUESTIONS}
      />,
    );
    const optional = screen.getByRole("group", { name: "Optional" });
    const follows = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    // required block -> company questions -> optional block
    expect(follows(screen.getByLabelText("CV (PDF)"), screen.getByText("A few questions from ACME"))).toBe(true);
    for (const question of [
      screen.getByRole("group", { name: /Can you work in Germany\?/ }),
      screen.getByRole("group", { name: /Days on site\?/ }),
      screen.getByLabelText(/Notice period\?/),
      screen.getByRole("checkbox", { name: "I confirm the information is accurate" }),
    ]) {
      expect(follows(question, optional)).toBe(true);
      expect(optional).not.toContainElement(question);
    }
  });

  it("uses one convention: required unless the label says optional", () => {
    render(
      <ApplyForm
        apiBasePath="/api/v1/public/company/jobs/dev"
        companyName="ACME"
        screeningQuestions={QUESTIONS}
      />,
    );
    expect(screen.getByText("Every field is required unless it is marked optional.")).toBeInTheDocument();
    // required fields carry no marker and are required by role
    expect(screen.getByRole("textbox", { name: "Name" })).toBeRequired();
    expect(screen.getByRole("textbox", { name: "Email" })).toBeRequired();
    expect(screen.getByRole("group", { name: "Can you work in Germany?" })).toBeInTheDocument();
    // optional questions say so in their accessible name
    expect(screen.getByRole("group", { name: "Days on site? (optional)" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Notice period? (optional)" })).not.toBeRequired();
    // no asterisks anywhere on the form
    expect(screen.queryByText("*")).not.toBeInTheDocument();
  });

  it("keeps only optional fields under the Optional heading", () => {
    render(<ApplyForm apiBasePath="/api/v1/public/company/jobs/dev" companyName="ACME" />);
    const optional = within(screen.getByRole("group", { name: "Optional" }));
    const fields = optional.getAllByRole("textbox");
    expect(fields.map((field) => field.getAttribute("name"))).toEqual([
      "github",
      "linkedin",
      "portfolio",
      "message",
    ]);
    for (const field of fields) expect(field).not.toBeRequired();
    expect(optional.getByRole("textbox", { name: /^Message/ })).toHaveAttribute("maxlength", "5000");
  });

  it("submits the answers, null for a skipped optional question", async () => {
    render(
      <ApplyForm
        apiBasePath="/api/v1/public/company/jobs/dev"
        companyName="ACME"
        screeningQuestions={QUESTIONS}
      />,
    );
    const file = new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" });
    await fillAndUpload(file);
    await userEvent.click(screen.getByRole("radio", { name: "No" }));
    await userEvent.click(screen.getByRole("radio", { name: "1-2" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "I confirm the information is accurate" }));
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));
    expect(await screen.findByText(/Application received/)).toBeInTheDocument();
    expect(mocked.submit).toHaveBeenCalledWith(
      "/api/v1/public/company/jobs/dev",
      expect.objectContaining({
        screening_answers: [
          { question_id: "sq_0000aa01", answer: "no" },
          { question_id: "sq_0000aa02", answer: "1-2" },
          { question_id: "sq_0000aa03", answer: null },
          { question_id: "sq_0000aa04", answer: true },
        ],
      }),
    );
  });

  it("a required acknowledgment left unticked keeps the form invalid", async () => {
    render(
      <ApplyForm
        apiBasePath="/api/v1/public/company/jobs/dev"
        companyName="ACME"
        screeningQuestions={QUESTIONS}
      />,
    );
    const file = new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" });
    await fillAndUpload(file);
    await userEvent.click(screen.getByRole("radio", { name: "Yes" }));
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));
    const box = screen.getByRole("checkbox", { name: "I confirm the information is accurate" });
    expect(box).toBeInvalid();
    expect(box).toHaveAccessibleDescription("Tick this box to continue.");
    expect(box).toHaveFocus();
    expect(mocked.submit).not.toHaveBeenCalled();
  });

  it("a required choice left open is named on its group and takes focus", async () => {
    render(
      <ApplyForm
        apiBasePath="/api/v1/public/company/jobs/dev"
        companyName="ACME"
        screeningQuestions={QUESTIONS}
      />,
    );
    const file = new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" });
    await fillAndUpload(file);
    await screen.findByText(/uploaded · /);
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));
    const group = screen.getByRole("group", { name: "Can you work in Germany?" });
    expect(group).toHaveAccessibleDescription("Choose an option.");
    expect(screen.getByRole("radio", { name: "Yes" })).toHaveFocus();
    expect(screen.getByRole("radio", { name: "Yes" })).toHaveAccessibleDescription(
      "Choose an option.",
    );
    // the optional questions stay quiet
    expect(screen.getByLabelText(/Notice period\?/)).not.toBeInvalid();

    await userEvent.click(screen.getByRole("radio", { name: "No" }));
    expect(group).not.toHaveAccessibleDescription();
  });
});

describe("ApplyForm screening answer errors from the server", () => {
  const QUESTIONS = [
    {
      id: "sq_0000aa01",
      type: "yes_no" as const,
      prompt: "Can you work in Germany?",
      options: null,
      required: true,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mocked.uploadTicket.mockResolvedValue({
      upload_url: "http://minio.test/ganek-cvs",
      upload_fields: { key: "cvs/co/abc.pdf", policy: "p", "Content-Type": "application/pdf" },
      object_key: "cvs/co/abc.pdf",
      content_type: "application/pdf",
      max_size_mb: 10,
    });
    mocked.uploadCv.mockResolvedValue(undefined);
  });

  async function submitWith(detail: unknown) {
    mocked.submit.mockRejectedValue(new ApiError(422, "Unprocessable Content", detail));
    render(
      <ApplyForm
        apiBasePath="/api/v1/public/company/jobs/dev"
        companyName="ACME"
        screeningQuestions={QUESTIONS}
      />,
    );
    const file = new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" });
    await fillAndUpload(file);
    await userEvent.click(screen.getByRole("radio", { name: "Yes" }));
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));
  }

  it("marks the question the server rejected and moves focus to it", async () => {
    await submitWith([{ question_id: "sq_0000aa01", reason: "required" }]);
    const group = screen.getByRole("group", { name: "Can you work in Germany?" });
    await vi.waitFor(() =>
      expect(group).toHaveAccessibleDescription("Please check this answer and submit again."),
    );
    expect(screen.getByRole("radio", { name: "Yes" })).toHaveFocus();
    expect(screen.queryByText("Unprocessable Content")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Submit application" })).toBeEnabled();
  });

  it("asks for a reload when the server names a question this page does not know", async () => {
    await submitWith([{ question_id: "sq_0000ffff", reason: "required" }]);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/questions on this form changed/i);
    expect(alert).toHaveTextContent(/reload/i);
  });
});

describe("ApplyForm phone ergonomics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.uploadTicket.mockResolvedValue({
      upload_url: "http://minio.test/ganek-cvs",
      upload_fields: { key: "cvs/co/abc.pdf", policy: "p", "Content-Type": "application/pdf" },
      object_key: "cvs/co/abc.pdf",
      content_type: "application/pdf",
      max_size_mb: 10,
    });
    mocked.uploadCv.mockResolvedValue(undefined);
  });

  const questions = [
    { id: "permit", type: "yes_no" as const, prompt: "Work permit?", options: null, required: true },
    {
      id: "days",
      type: "single_choice" as const,
      prompt: "Days on site?",
      options: ["1-2", "3-4"],
      required: false,
    },
    { id: "rota", type: "acknowledgment" as const, prompt: "I agree", options: null, required: true },
    { id: "notice", type: "short_text" as const, prompt: "Notice period", options: null, required: false },
  ];

  it("tells phone autofill what each field is", () => {
    render(<ApplyForm apiBasePath="/x" />);
    expect(screen.getByLabelText("Name")).toHaveAttribute("autocomplete", "name");
    expect(screen.getByLabelText("Email")).toHaveAttribute("autocomplete", "email");
    for (const label of ["GitHub", "LinkedIn", "Portfolio"]) {
      expect(screen.getByLabelText(label)).toHaveAttribute("autocomplete", "url");
    }
  });

  it("labels the keyboard Enter key 'next' on the single-line fields", () => {
    render(<ApplyForm apiBasePath="/x" screeningQuestions={questions} />);
    for (const label of ["Name", "Email", "GitHub", "LinkedIn", "Portfolio", /Notice period/]) {
      expect(screen.getByLabelText(label)).toHaveAttribute("enterkeyhint", "next");
    }
    expect(screen.getByRole("textbox", { name: /^Message/ })).not.toHaveAttribute("enterkeyhint");
  });

  it("Enter on a 'next' field moves on instead of submitting a half-filled form", async () => {
    render(<ApplyForm apiBasePath="/x" />);
    await userEvent.type(screen.getByLabelText("Name"), "Jane Doe{Enter}");
    expect(screen.getByLabelText("Email")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByLabelText("CV (PDF)")).toHaveFocus();
    // the last single-line field hands over to the message box
    screen.getByLabelText("Portfolio").focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("textbox", { name: /^Message/ })).toHaveFocus();
    expect(mocked.submit).not.toHaveBeenCalled();
    expect(screen.queryByText("Enter your email address.")).toBeNull();
  });

  it("text inputs, selects and the CV picker are 44px tall", () => {
    render(<ApplyForm apiBasePath="/x" screeningQuestions={questions} />);
    for (const label of ["Name", "Email", "GitHub", /Notice period/]) {
      expect(screen.getByLabelText(label)).toHaveClass("h-11");
    }
    // the CV input is visually hidden; its styled label is the hit area
    expect(screen.getByText("Choose PDF")).toHaveClass("h-11");
  });

  it("every radio and checkbox option is a 44px row; yes/no is two segments", () => {
    render(<ApplyForm apiBasePath="/x" screeningQuestions={questions} />);
    for (const name of ["Yes", "No", "1-2", "3-4"]) {
      expect(screen.getByRole("radio", { name }).closest("label")).toHaveClass("min-h-11");
    }
    expect(screen.getByRole("checkbox", { name: "I agree" }).closest("label")).toHaveClass(
      "min-h-11",
    );
    const yesNo = screen.getByRole("radio", { name: "Yes" }).closest("label")!.parentElement!;
    expect(yesNo).toHaveClass("grid", "grid-cols-2");
    const stacked = screen.getByRole("radio", { name: "1-2" }).closest("label")!.parentElement!;
    expect(stacked).toHaveClass("flex-col");
  });

  it("Replace and the privacy link get a 44px hit area", async () => {
    render(<ApplyForm apiBasePath="/x" privacyHref="/c/acme/privacy" />);
    await fillAndUpload(new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }));
    expect(await screen.findByRole("button", { name: "Replace" })).toHaveClass("min-h-11");
    // inline link: vertical padding grows the target without moving the lines
    expect(screen.getByRole("link", { name: "privacy notice" })).toHaveClass("py-[15px]");
  });

  it("the success panel keeps the copy row and the status link thumb-sized", async () => {
    mocked.submit.mockResolvedValue({
      status: "received",
      quiz_token: "quiz-tok",
      status_token: "st-tok",
    });
    render(<ApplyForm apiBasePath="/x" />);
    await fillAndUpload(new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }));
    await screen.findByText(/uploaded · /);
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));
    expect(await screen.findByLabelText("Assessment link")).toHaveClass("h-11");
    expect(screen.getByRole("button", { name: "Copy assessment link" })).toHaveClass("h-11");
    expect(screen.getByRole("link", { name: "Track your application" })).toHaveClass("py-[15px]");
  });
});
