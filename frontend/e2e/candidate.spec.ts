import path from "node:path";

import { expect, test } from "@playwright/test";

import {
  COMPANY_NAME,
  QUIZ_JOB_SLUG,
  QUIZ_JOB_TITLE,
  QUIZ_QUESTION_COUNT,
  SCREENING_PROMPT,
} from "./stack";

/** Golden path 1 - the candidate: careers page → job detail → apply with a
 * CV → assessment invite → rules gate → answer every question → finished
 * screen → status page. Runs first (alphabetical, workers=1); the recruiter
 * spec reviews the applicant this test creates. */

const CANDIDATE_NAME = "Goldie Path";
// unique per run/retry so a CI retry re-applies instead of hitting the 409 dup guard
const candidateEmail = `e2e-candidate-${Date.now()}@e2e.ganek.dev`;

test("candidate applies, takes the quiz, and lands on the status page", async ({ page }) => {
  // Candidate pages are tracker-free by rule: every request this journey
  // makes must go to the app itself or to the presigned CV upload host.
  const allowedHosts = new Set(
    [
      process.env.E2E_BASE_URL ?? "http://localhost:3000",
      process.env.GANEK_S3_PUBLIC_ENDPOINT_URL ?? "http://localhost:9000",
    ].map((url) => new URL(url).host),
  );
  const foreignRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && !allowedHosts.has(url.host)) {
      foreignRequests.push(request.url());
    }
  });

  await test.step("careers page lists the job (SSR, single mode)", async () => {
    // a tracked link: the careers page must carry the source to the job link
    await page.goto("/?src=e2e-link");
    await expect(page.getByText(COMPANY_NAME).first()).toBeVisible();
    await page.getByRole("link", { name: new RegExp(QUIZ_JOB_TITLE) }).first().click();
    await expect(page).toHaveURL(new RegExp(`/jobs/${QUIZ_JOB_SLUG}\\?src=link%3Ae2e-link`));
    await expect(page.getByRole("heading", { name: QUIZ_JOB_TITLE }).first()).toBeVisible();
  });

  await test.step("apply with a CV upload", async () => {
    await expect(
      page.getByText(/processes your details to consider/),
      "the Art. 13 notice line must sit on the form",
    ).toBeVisible();
    await page.getByLabel("Name").fill(CANDIDATE_NAME);
    await page.getByLabel("Email").fill(candidateEmail);
    // the job's screening question sits below the links; required, so the
    // form will not submit without it
    await expect(page.getByText(SCREENING_PROMPT)).toBeVisible();
    await page.getByRole("radio", { name: "Yes" }).check();
    await page
      .getByLabel("CV (PDF)")
      .setInputFiles(path.join(__dirname, "fixtures", "cv.pdf"));
    await expect(page.getByText(/uploaded · /)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Submit application" }).click();
  });

  await test.step("confirmation offers the assessment", async () => {
    await expect(page.getByText(/Application received, Goldie/)).toBeVisible();
    await page.getByRole("link", { name: "Start assessment now" }).click();
  });

  await test.step("rules gate discloses monitoring and the skip option", async () => {
    await expect(page.getByText(/Ready when you are, Goldie/)).toBeVisible();
    await expect(
      page.getByText(/tab switches \(and how long\), pastes, and window resizes/),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Skip the assessment" })).toBeVisible();
    // Start pressed before the acknowledgment says why and starts nothing
    await page.getByRole("button", { name: "Start the real assessment" }).click();
    await expect(page.getByText(/above to start/)).toBeVisible();
    await page.getByRole("checkbox", { name: /integrity monitoring/ }).check();
    await page.getByRole("button", { name: "Start the real assessment" }).click();
  });

  await test.step("answer every question", async () => {
    for (let i = 1; i <= QUIZ_QUESTION_COUNT; i++) {
      // scoped to the header: the screen-reader live region repeats the text
      await expect(
        page.locator("header").getByText(`Question ${i}`, { exact: false }),
      ).toBeVisible();
      // the four option cards are the only aria-pressed buttons on screen
      await page.locator("button[aria-pressed]").first().click();
      await page
        .getByRole("button", { name: /Lock answer/ })
        .filter({ visible: true })
        .click();
    }
    await expect(page.getByText(/That's it - submitted/)).toBeVisible();
  });

  await test.step("status page shows the timeline and the data block", async () => {
    await page.getByRole("link", { name: /track your application/i }).click();
    await expect(page.getByText("Assessment completed")).toBeVisible();
    await expect(page.getByText("Under review")).toBeVisible();
    await expect(page.getByText("Your data", { exact: true })).toBeVisible();
  });

  await test.step("no third-party requests on candidate pages", async () => {
    expect(foreignRequests, "candidate pages must not talk to third parties").toEqual([]);
  });
});

test("privacy notice keeps body lines near 75 characters on a wide screen", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const widest = await page.evaluate(() => {
    let max = 0;
    for (const el of document.querySelectorAll<HTMLElement>("main li, main p")) {
      if (el.closest("nav")) continue;
      const probe = document.createElement("span");
      probe.textContent = "0";
      probe.style.position = "absolute";
      el.appendChild(probe);
      const ch = probe.getBoundingClientRect().width;
      probe.remove();
      max = Math.max(max, el.getBoundingClientRect().width / ch);
    }
    return max;
  });
  expect(widest, "widest body line in ch").toBeLessThanOrEqual(75);
});

test("dead links answer a real 404 and the tab names the company", async ({ page }) => {
  const info = await page.request.get("/api/v1/public/company");
  expect(info.ok()).toBe(true);
  const { company } = (await info.json()) as { company: { slug: string } };

  // an unknown company was a soft 404 (200) before
  const missing = await page.goto("/c/e2e-no-such-company");
  expect(missing?.status()).toBe(404);
  await expect(page).toHaveTitle("Careers page not found");

  // a closed or mistyped job: 404, and the tab names the company, not the platform
  const gone = await page.goto(`/c/${company.slug}/jobs/e2e-no-such-job`);
  expect(gone?.status()).toBe(404);
  await expect(page).toHaveTitle(`Role no longer open - ${COMPANY_NAME}`);
  await expect(page.getByText(/no longer open, or the link is mistyped/)).toBeVisible();
});
