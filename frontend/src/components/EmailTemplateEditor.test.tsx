import { useState } from "react";

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, emailTemplates } from "@/lib/api";

import { EmailTemplateEditor } from "./EmailTemplateEditor";

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    emailTemplates: {
      ...original.emailTemplates,
      create: vi.fn(),
      update: vi.fn(),
      preview: vi.fn(),
    },
  };
});

const mocked = vi.mocked(emailTemplates);
const PLACEHOLDERS = ["candidate_name", "candidate_first_name", "job_title", "company_name"];

function renderEditor(initial = { name: "", subject: "", body: "" }, id?: string) {
  const onSaved = vi.fn();
  const onCancel = vi.fn();
  render(
    <EmailTemplateEditor
      open
      kind="rejection"
      label="Rejection"
      placeholders={PLACEHOLDERS}
      initial={{ id, ...initial }}
      onSaved={onSaved}
      onCancel={onCancel}
    />,
  );
  return { onSaved, onCancel };
}

describe("EmailTemplateEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.preview.mockImplementation(async ({ subject, body }) => ({
      kind: "rejection" as const,
      subject: subject.replace("{{candidate_first_name}}", "Alex"),
      text: body.replace("{{candidate_first_name}}", "Alex") + "\n\nSee open positions",
      body: body.replace("{{candidate_first_name}}", "Alex"),
      html: '<div style="background: #3d5afe"></div><h1>' + body + "</h1>",
      sample: {
        candidate_name: "Alex Example",
        candidate_first_name: "Alex",
        job_title: "Platform Engineer",
        company_name: "Mail Co",
      },
    }));
    mocked.create.mockResolvedValue({
      id: "t-new",
      kind: "rejection",
      name: "Warm no",
      subject: "s",
      body: "b",
      is_default: false,
      created_at: "",
      updated_at: "",
    });
    mocked.update.mockResolvedValue({
      id: "t-a",
      kind: "rejection",
      name: "A",
      subject: "s",
      body: "b",
      is_default: false,
      created_at: "",
      updated_at: "",
    });
  });

  it("previews the text as typed and saves a new template", async () => {
    const { onSaved } = renderEditor();
    expect(screen.getByRole("dialog", { name: "New Rejection template" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Name"), "Warm no");
    await userEvent.click(screen.getByLabelText("Subject"));
    await userEvent.paste("Hi {{candidate_first_name}}");
    await userEvent.type(screen.getByLabelText("Body"), "Thanks for applying.");
    await waitFor(() => expect(screen.getByText("Hi Alex")).toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "Plain text" }));
    expect(screen.getByTestId("template-preview-text")).toHaveTextContent("Thanks for applying.");
    expect(screen.getByText("The link and the privacy footer are always added by Ganek.")).toBeInTheDocument();
    const save = screen.getByRole("button", { name: "Save" });
    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.click(save);
    await waitFor(() =>
      expect(mocked.create).toHaveBeenCalledWith({
        kind: "rejection",
        name: "Warm no",
        subject: "Hi {{candidate_first_name}}",
        body: "Thanks for applying.",
      }),
    );
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("shows the branded HTML in a sandboxed frame and toggles to the plain text", async () => {
    renderEditor({ name: "A", subject: "Hi", body: "Thanks for applying." });
    const frame = await screen.findByTitle("Email preview");
    expect(frame.tagName).toBe("IFRAME");
    // an empty sandbox: no scripts, no same-origin access
    expect(frame).toHaveAttribute("sandbox", "");
    expect(frame.getAttribute("srcdoc")).toBe(
      '<div style="background: #3d5afe"></div><h1>Thanks for applying.</h1>',
    );
    expect(screen.queryByTestId("template-preview-text")).not.toBeInTheDocument();
    const email = screen.getByRole("button", { name: "Email" });
    const plain = screen.getByRole("button", { name: "Plain text" });
    expect(email).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(plain);
    expect(plain).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTitle("Email preview")).not.toBeInTheDocument();
    expect(screen.getByTestId("template-preview-text")).toHaveTextContent("See open positions");
    await userEvent.click(email);
    expect(screen.getByTitle("Email preview")).toBeInTheDocument();
  });

  it("lists what Ganek adds for the kind", () => {
    renderEditor();
    expect(
      screen.getByText(
        "Added by Ganek: the header, the See open positions button, the sign-off and the privacy footer.",
      ),
    ).toBeInTheDocument();
  });

  it("takes the chip examples from the server sample once the preview arrived", async () => {
    renderEditor({ name: "A", subject: "Hi", body: "Thanks" });
    const chip = screen.getByRole("button", { name: "{{job_title}}" });
    expect(chip).toHaveAttribute("title", "Job title: Backend Engineer");
    await screen.findByTitle("Email preview");
    expect(chip).toHaveAttribute("title", "Job title: Platform Engineer");
  });

  it("names the unknown placeholder and disables Save until it is fixed", async () => {
    renderEditor({ name: "A", subject: "s", body: "Pay {{salary}}" });
    expect(await screen.findByRole("alert")).toHaveTextContent("Unknown placeholder: salary");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.clear(screen.getByLabelText("Body"));
    await userEvent.type(screen.getByLabelText("Body"), "Pay well");
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeEnabled());
  });

  it("flags an unknown placeholder under its field and replaces it with the suggestion", async () => {
    renderEditor({ name: "A", subject: "s", body: "Hi {{first_name}}, thanks" });
    const body = screen.getByLabelText<HTMLTextAreaElement>("Body");
    expect(await screen.findByRole("alert")).toHaveTextContent("Unknown placeholder: first_name");
    expect(body).toHaveAttribute("aria-invalid", "true");
    expect(body).toHaveAccessibleDescription(/Unknown placeholder: first_name/);
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(mocked.preview).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: "Did you mean {{candidate_first_name}}?" }),
    );
    expect(body.value).toBe("Hi {{candidate_first_name}}, thanks");
    expect(body).not.toHaveAttribute("aria-invalid");
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeEnabled());
  });

  it("rejects an unclosed placeholder at the subject and keeps the last preview dimmed", async () => {
    renderEditor({ name: "A", subject: "About you", body: "Thanks" });
    await screen.findByTitle("Email preview");
    const subject = screen.getByLabelText("Subject");
    await userEvent.type(subject, " {{{{job_title");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Unclosed placeholder in the subject near {{job_title");
    expect(subject).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Body")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByTestId("template-preview")).toHaveAttribute("data-stale", "true");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("still shows a server-only 422 message in the preview column", async () => {
    mocked.preview.mockRejectedValueOnce(new ApiError(422, "Subject must be one line"));
    renderEditor({ name: "A", subject: "s", body: "b" });
    expect(await screen.findByRole("alert")).toHaveTextContent("Subject must be one line");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("explains every placeholder in a visible legend the chips point to", () => {
    renderEditor({ name: "A", subject: "s", body: "b" });
    expect(screen.getByText("What the placeholders mean")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "{{candidate_first_name}}" })).toHaveAccessibleDescription(
      /Candidate first name/,
    );
  });

  it("inserts a placeholder chip at the cursor of the focused field", async () => {
    renderEditor({ name: "A", subject: "s", body: "Hi  there" });
    const body = screen.getByLabelText<HTMLTextAreaElement>("Body");
    body.focus();
    body.setSelectionRange(3, 3);
    await userEvent.click(screen.getByRole("button", { name: "{{job_title}}" }));
    expect(body.value).toBe("Hi {{job_title}} there");
    expect(body.selectionStart).toBe("Hi {{job_title}}".length);
  });

  it("keeps Save disabled while a field is blank", async () => {
    renderEditor({ name: "", subject: "s", body: "b" });
    await waitFor(() => expect(mocked.preview).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("edits an existing template through update", async () => {
    const { onSaved } = renderEditor({ name: "A", subject: "s", body: "b" }, "t-a");
    expect(screen.getByRole("dialog", { name: "Edit A" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Name"), " plus");
    const save = screen.getByRole("button", { name: "Save" });
    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.click(save);
    await waitFor(() =>
      expect(mocked.update).toHaveBeenCalledWith("t-a", { name: "A plus", subject: "s", body: "b" }),
    );
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("opens wide enough for the two columns", () => {
    renderEditor({ name: "A", subject: "s", body: "b" });
    const dialog = screen.getByRole("dialog", { name: "New Rejection template" });
    expect(dialog).toHaveClass("max-w-2xl");
    expect(dialog).not.toHaveClass("max-w-md");
  });

  it("Cancel calls back without saving", async () => {
    const { onCancel } = renderEditor({ name: "A", subject: "s", body: "b" });
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(mocked.create).not.toHaveBeenCalled();
  });

  it("scrolls inside a phone-sized viewport instead of growing past it", () => {
    renderEditor({ name: "A", subject: "s", body: "b" });
    const dialog = screen.getByRole("dialog", { name: "New Rejection template" });
    expect(dialog).toHaveClass("max-h-[calc(100dvh-2rem)]", "overflow-y-auto");
  });

  it("Escape on a dirty editor asks before discarding", async () => {
    const { onCancel } = renderEditor({ name: "A", subject: "s", body: "b" });
    await userEvent.type(screen.getByLabelText("Subject"), "x");
    await userEvent.keyboard("{Escape}");
    const confirm = await screen.findByRole("alertdialog", { name: "Discard changes?" });
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Keep editing" })).toHaveFocus();

    await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(confirm).not.toBeInTheDocument());
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Subject")).toHaveValue("sx");
    await waitFor(() => expect(screen.getByLabelText("Subject")).toHaveFocus());
  });

  it("Cancel on a dirty editor discards only after the confirm", async () => {
    const { onCancel } = renderEditor({ name: "A", subject: "s", body: "b" });
    await userEvent.type(screen.getByLabelText("Name"), "!");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole("button", { name: "Discard" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("Escape on an untouched editor closes it at once", async () => {
    const { onCancel } = renderEditor({ name: "A", subject: "s", body: "b" });
    await userEvent.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("shows Saving... and aria-busy while the save is in flight", async () => {
    let resolve: () => void = () => {};
    mocked.update.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = () =>
            done({
              id: "t-a",
              kind: "rejection",
              name: "A",
              subject: "s",
              body: "b",
              is_default: false,
              created_at: "",
              updated_at: "",
            });
        }),
    );
    const { onSaved } = renderEditor({ name: "A", subject: "s", body: "b" }, "t-a");
    const save = screen.getByRole("button", { name: "Save" });
    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.click(save);
    expect(save).toHaveTextContent("Saving...");
    expect(save).toHaveAttribute("aria-busy", "true");
    resolve();
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(save).toHaveTextContent("Save");
    expect(save).not.toHaveAttribute("aria-busy");
  });

  it("returns focus to the button that opened it", async () => {
    function Harness() {
      const [trigger, setTrigger] = useState<HTMLElement | null>(null);
      return (
        <>
          <button type="button" onClick={(event) => setTrigger(event.currentTarget)}>
            Edit
          </button>
          {trigger ? (
            <EmailTemplateEditor
              open
              kind="rejection"
              label="Rejection"
              placeholders={PLACEHOLDERS}
              initial={{ id: "t-a", name: "A", subject: "s", body: "b" }}
              onSaved={() => setTrigger(null)}
              onCancel={() => setTrigger(null)}
              returnFocusTo={trigger}
            />
          ) : null}
        </>
      );
    }
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await screen.findByRole("dialog", { name: "Edit A" });
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit" })).toHaveFocus());
  });
});
