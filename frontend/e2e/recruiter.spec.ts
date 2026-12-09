import { expect, test } from "@playwright/test";

import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  DRAFT_JOB_TITLE,
  QUIZ_JOB_SLUG,
  QUIZ_JOB_TITLE,
  QUIZ_QUESTION_COUNT,
} from "./stack";

/** Golden path 2 - the recruiter: login UI → applicants review → open the
 * candidate that candidate.spec created earlier in this run → score +
 * answers + integrity visible → advance the stage → sign out. Runs after
 * candidate.spec (alphabetical, workers=1). */

const CANDIDATE_NAME = "Goldie Path";

test("recruiter logs in, reviews the applicant, and advances the stage", async ({
  page,
  context,
  browser,
}) => {
  await test.step("log in through the UI", async () => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(ADMIN_EMAIL);
    await page.getByLabel("Password").fill(ADMIN_PASSWORD);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/admin/);
  });

  await test.step("open the applicant from the review list", async () => {
    await page.goto("/admin/applicants");
    const row = page.getByText(CANDIDATE_NAME).first();
    await expect(
      row,
      "no applicant from candidate.spec - this spec must run after it against the same stack",
    ).toBeVisible();
    await row.click();
  });

  await test.step("panel shows the completed quiz and where the candidate came from", async () => {
    await expect(page.getByText(`Q${QUIZ_QUESTION_COUNT}`, { exact: false }).first()).toBeVisible();
    await expect(page.getByText("Integrity").first()).toBeVisible();
    await expect(page.getByText(/via link:e2e-link/)).toBeVisible();
  });

  await test.step("advance the stage", async () => {
    const stageMenu = page.getByRole("button", { name: /^Stage: / }).first();
    await expect(stageMenu).toContainText("Stage: New");
    await page.getByRole("button", { name: "Move to Screening", exact: true }).first().click();
    await expect(stageMenu).toContainText("Stage: Screening");
  });

  await test.step("job row opens the overview, Edit opens the form, save returns", async () => {
    await page.goto("/admin/jobs");
    await page.getByRole("link", { name: QUIZ_JOB_TITLE, exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/jobs\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name: QUIZ_JOB_TITLE })).toBeVisible();
    await expect(page.getByText("Pipeline")).toBeVisible();
    await expect(page.getByRole("link", { name: CANDIDATE_NAME })).toBeVisible();
    await page.getByRole("link", { name: "Edit" }).click();
    await expect(page).toHaveURL(/\/admin\/jobs\/[0-9a-f-]{36}\/edit$/);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(/\/admin\/jobs\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name: QUIZ_JOB_TITLE })).toBeVisible();
  });

  await test.step("the candidate's visit was counted, the recruiter's is not", async () => {
    const viewsValue = () =>
      page.locator("div.card", { hasText: "Views · 30d" }).first().locator("p").nth(1);
    const viewsNow = async () => Number((await viewsValue().textContent())!.replace(/,/g, ""));
    await expect(viewsValue()).toHaveText(/^[\d,]+$/);
    const before = await viewsNow();
    expect(before, "candidate.spec loaded the job page once as a person").toBeGreaterThanOrEqual(1);
    const sourceRow = page
      .locator("div.card", { hasText: "Sources" })
      .first()
      .getByRole("row", { name: /link:e2e-link/ });
    await expect(sourceRow).toBeVisible();
    const rowViews = Number((await sourceRow.getByRole("cell").nth(1).textContent())!.replace(/,/g, ""));
    expect(rowViews).toBeGreaterThanOrEqual(1);

    // the signed-in recruiter opens the live page on this domain: not a view
    const overviewUrl = page.url();
    await page.goto(`/jobs/${QUIZ_JOB_SLUG}`);
    await expect(page.getByRole("heading", { name: QUIZ_JOB_TITLE }).first()).toBeVisible();
    // the counter writes in a background task after the response: let a
    // wrongly counted view land before reading, then read until the tile
    // has loaded; a read taken straight after the visit would pass either way
    await page.waitForTimeout(1500);
    await page.goto(overviewUrl);
    await expect(viewsValue()).toHaveText(/^[\d,]+$/);
    await expect.poll(viewsNow, { timeout: 10_000 }).toBe(before);
  });

  await test.step("a tracked share link lands in the sources table under its name", async () => {
    const shareCard = page.locator("div.card", { hasText: "Share this job" }).first();
    const linkedinRow = shareCard.getByRole("listitem").filter({ hasText: "LinkedIn" });
    // the card writes the public URL once; a row shows only its ?src= part
    const base = (await shareCard.getByTestId("share-base-url").textContent())!.trim();
    const suffix = (await linkedinRow.locator("span").nth(1).textContent())!.trim();
    expect(suffix).toBe("?src=linkedin");
    const shown = `${base}${suffix}`;
    const sourcesRow = () =>
      page
        .locator("div.card", { hasText: "Sources" })
        .first()
        .getByRole("row", { name: /^LinkedIn\b/ });
    const linkedinViews = async () =>
      (await sourcesRow().count()) === 0
        ? 0
        : Number((await sourcesRow().getByRole("cell").nth(1).textContent())!.replace(/,/g, ""));
    await expect(page.locator("div.card", { hasText: "Sources" }).first().getByRole("table")).toBeVisible();
    const before = await linkedinViews();
    // a stranger opens it: fresh context, no recruiter cookie, same desktop UA
    const visitor = await browser.newContext();
    const visitorPage = await visitor.newPage();
    await visitorPage.goto(`${new URL(page.url()).protocol}//${shown}`);
    await expect(visitorPage.getByRole("heading", { name: QUIZ_JOB_TITLE }).first()).toBeVisible();
    await visitor.close();
    await page.reload();
    await expect(sourcesRow()).toBeVisible();
    await expect.poll(linkedinViews, { timeout: 10_000 }).toBe(before + 1);
  });

  await test.step("a draft previews as the candidate sees it, without applying", async () => {
    await page.goto("/admin/jobs?status=draft");
    await page.getByRole("link", { name: DRAFT_JOB_TITLE, exact: true }).click();
    await expect(page.getByRole("heading", { name: DRAFT_JOB_TITLE })).toBeVisible();
    await expect(page.getByRole("button", { name: "Copy preview link" })).toBeVisible();
    const [preview] = await Promise.all([
      context.waitForEvent("page"),
      page.getByRole("button", { name: "View as candidate", exact: true }).click(),
    ]);
    await expect(preview).toHaveURL(/\/jobs\/[a-z0-9-]+\?preview=/);
    await expect(preview.getByRole("status")).toContainText("Preview, not live.");
    await expect(preview.getByText("Applications open when the job is published.")).toBeVisible();
    await expect(preview.locator('script[type="application/ld+json"]')).toHaveCount(0);
    await expect(preview.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(preview.getByRole("button", { name: /Apply/ })).toHaveCount(0);
    await preview.close();
  });

  await test.step("job form and reports show the 2px focus ring and a readable placeholder", async () => {
    type Ring = { width: string; style: string; visible: boolean };
    const ring = () =>
      page.evaluate((): Ring => {
        const el = document.activeElement!;
        const cs = getComputedStyle(el);
        return { width: cs.outlineWidth, style: cs.outlineStyle, visible: el.matches(":focus-visible") };
      });
    const want: Ring = { width: "2px", style: "solid", visible: true };
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto("/admin/jobs/new");
      const title = page.getByLabel("Job title");
      await title.focus();
      await expect(title).toBeFocused();
      expect(await ring(), `job title input, ${colorScheme}`).toEqual(want);
      // the Tailwind default placeholder is the text colour at half alpha
      const placeholder = await page
        .getByPlaceholder("Add tag…")
        .evaluate((el) => getComputedStyle(el, "::placeholder").color);
      expect(placeholder, `placeholder, ${colorScheme}`).not.toMatch(/\/\s*0?\.\d+\s*\)|rgba\(/);

      await page.goto("/admin/reports");
      const periods = page.getByRole("radiogroup", { name: "Period" }).getByRole("radio");
      await periods.first().focus();
      await page.keyboard.press("ArrowRight"); // roving tabindex: the arrow moves focus and selection
      await expect(periods.nth(1)).toBeFocused();
      expect(await ring(), `period control, ${colorScheme}`).toEqual(want);
    }
    await page.emulateMedia({ colorScheme: null });
  });

  await test.step("on a phone the jobs list is cards and never scrolls sideways", async () => {
    const desktop = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto("/admin/jobs?status=all");
      const cards = page.getByRole("list", { name: "Jobs" });
      await expect(cards.getByRole("link", { name: QUIZ_JOB_TITLE, exact: true })).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width, `page width, ${colorScheme}`).toBeLessThanOrEqual(390);
    }
    await page.emulateMedia({ colorScheme: null });

    // the screening questions editor on the new-job form: the row stacks, so
    // no control leaves its card and the prompt keeps a readable width (card
    // "Screening questions editor: usable on phones, long prompts visible")
    await page.goto("/admin/jobs/new");
    await page.getByRole("button", { name: "Add question" }).click();
    const row = page.getByRole("group", { name: "Question 1" });
    await expect(row).toBeVisible();
    const rowBox = (await row.boundingBox())!;
    const overflow = await row.evaluate((el) => {
      const right = el.getBoundingClientRect().right;
      return Array.from(el.querySelectorAll("*"))
        .map((child) => child.getBoundingClientRect().right - right)
        .filter((over) => over > 0.5);
    });
    expect(overflow, "editor children past the card's right edge").toEqual([]);
    expect(rowBox.width).toBeLessThanOrEqual(390);
    const prompt = row.getByLabel("Prompt");
    await expect(prompt).toHaveJSProperty("tagName", "TEXTAREA");
    const promptBox = (await prompt.boundingBox())!;
    expect(promptBox.width, "prompt width on a phone").toBeGreaterThanOrEqual(200);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      "new-job page width",
    ).toBeLessThanOrEqual(390);
    if (desktop) await page.setViewportSize(desktop);
  });

  await test.step("on a phone the question library and questionnaires are stacked cards", async () => {
    const desktop = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    const pageWidth = () => page.evaluate(() => document.documentElement.scrollWidth);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto("/admin/questions");
      const bank = page.getByRole("list", { name: "Open bank questions" });
      await expect(bank.getByRole("listitem").first()).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
      const action = bank.getByRole("button", { name: /^(Block|Unblock): / }).first();
      const box = (await action.boundingBox())!;
      expect(box.height, `row action height, ${colorScheme}`).toBeGreaterThanOrEqual(40);
      expect(box.x + box.width, `row action inside the phone, ${colorScheme}`).toBeLessThanOrEqual(
        390,
      );
      expect(await pageWidth(), `library width, ${colorScheme}`).toBeLessThanOrEqual(390);

      const companyTab = page.getByRole("tab", { name: "Company questions" });
      await companyTab.click();
      await expect(companyTab).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("tabpanel", { name: "Company questions" })).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
      expect(await pageWidth(), `company tab width, ${colorScheme}`).toBeLessThanOrEqual(390);

      await page.goto("/admin/questionnaires");
      await expect(page.getByRole("heading", { name: "Questionnaires" })).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
      const sets = page.getByRole("list", { name: "Questionnaires" });
      if ((await sets.count()) > 0) {
        const link = sets.getByRole("link").first();
        await expect(link).toBeVisible();
        const linkBox = (await link.boundingBox())!;
        expect(linkBox.height, `questionnaire link height, ${colorScheme}`).toBeGreaterThanOrEqual(40);
      }
      expect(await pageWidth(), `questionnaires width, ${colorScheme}`).toBeLessThanOrEqual(390);
    }
    await page.emulateMedia({ colorScheme: null });
    if (desktop) await page.setViewportSize(desktop);
  });

  await test.step("the builder holds its layout with a long code question, on load and on a phone", async () => {
    // card "Questionnaire builder: layout holds with long questions, on load
    // and on phones": a 300-character stem with an unbroken code token used
    // to widen the left grid column past the viewport (scrollWidth 1636 at
    // 1440), and the list, library and shuffle label moved as data arrived
    const token = `tenant.settings.quiz.${"integrity_telemetry_".repeat(6)}ceiling`;
    const stem = `Which call reads the per-company ceiling at \`${token}\` without touching the cache, given that every tenant-owned query must go through the tenancy dependency and the quiz engine stays domain-agnostic?`;
    expect(stem.length, "the stem is a long code question").toBeGreaterThanOrEqual(300);
    const question = await page.request.post("/api/v1/questions", {
      data: {
        prompt_md: stem,
        options: { a: "settings.get()", b: "settings.read()", c: "settings.load()", d: "settings.fetch()" },
        correct_key: "a",
        explanation_md: "",
        tags: ["python"],
        difficulty: 3,
        time_limit_seconds: 30,
      },
    });
    expect(question.status(), "company question created").toBe(201);
    const questionId = ((await question.json()) as { id: string }).id;
    const created = await page.request.post("/api/v1/questionnaires", {
      data: { name: "E2E layout set", question_refs: [questionId] },
    });
    expect(created.status(), "questionnaire created").toBe(201);
    const questionnaireId = ((await created.json()) as { id: string }).id;

    const desktop = page.viewportSize();
    const pageWidth = () => page.evaluate(() => document.documentElement.scrollWidth);
    // The builder is measured the way it is reached: from the questionnaires
    // list, by client-side navigation, with the admin shell already settled.
    // The shell's advisory banners (email not set up, usage, plan) arrive
    // from their own fetches and move every admin page once on a cold load;
    // that is the shell's own finding, not the builder's. The observer starts
    // on the list page, so every shift it sums belongs to the builder's load.
    type ShiftWindow = Window & { __builderShift?: number };
    const watchShifts = () =>
      page.evaluate(() => {
        const w = window as ShiftWindow;
        w.__builderShift = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            w.__builderShift! += (entry as PerformanceEntry & { value: number }).value;
          }
        }).observe({ type: "layout-shift" });
      });
    const layoutShift = async () => {
      await page.waitForTimeout(300); // observer callbacks are delivered asynchronously
      return page.evaluate(() => (window as ShiftWindow).__builderShift ?? 0);
    };
    const settled = async () => {
      await expect(page.getByRole("list", { name: "Loading questions" })).toHaveCount(0);
      await expect(page.getByLabel("Loading question")).toHaveCount(0);
      await expect(page.getByLabel("Loading library")).toHaveCount(0);
      await expect(page.getByText(/Which call reads the per-company ceiling/).first()).toBeVisible();
      await expect(page.getByRole("button", { name: /^Add / }).first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
    };
    try {
      for (const viewport of [
        { width: 1440, height: 900 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize(viewport);
        await page.goto("/admin/questionnaires");
        const link = page.getByRole("link", { name: /E2E layout set/ });
        await expect(link).toBeVisible();
        await page.waitForLoadState("networkidle");
        await watchShifts();
        // a script click, not a pointer: input within 500ms would mark the
        // shifts as input-caused and hide them
        await link.evaluate((el) => (el as HTMLElement).click());
        await expect(page).toHaveURL(new RegExp(`/admin/questionnaires/${questionnaireId}$`));
        await settled();
        // at most: headless Linux Chromium draws a classic scrollbar inside the viewport
        expect(await pageWidth(), `builder width at ${viewport.width}`).toBeLessThanOrEqual(
          viewport.width,
        );
        expect(
          await layoutShift(),
          `layout shift while loading at ${viewport.width}`,
        ).toBeLessThan(0.05);
        const add = page.getByRole("button", { name: /^Add / }).first();
        const addBox = (await add.boundingBox())!;
        expect(addBox.x + addBox.width, `+ Add inside the viewport at ${viewport.width}`)
          .toBeLessThanOrEqual(viewport.width);
        if (viewport.width < 1024) {
          expect(addBox.height, "phone target height").toBeGreaterThanOrEqual(40);
          const remove = page.getByRole("button", { name: /^Remove / }).first();
          const removeBox = (await remove.boundingBox())!;
          expect(removeBox.height, "phone remove target").toBeGreaterThanOrEqual(40);
        }
      }
    } finally {
      if (desktop) await page.setViewportSize(desktop);
      await page.request.delete(`/api/v1/questionnaires/${questionnaireId}`);
      await page.request.delete(`/api/v1/questions/${questionId}`);
    }
  });

  await test.step("the corner radius setting reaches candidates and the preview", async () => {
    // Branding preview: picking a radius re-styles the sample apply button
    // (rounded-md like the real one: 10px by default) without saving anything
    await page.goto("/admin/branding");
    const preview = page.getByTestId("branding-preview");
    const previewApply = preview.getByText("Apply for this position");
    const radiusOf = (locator: typeof previewApply) =>
      locator.evaluate((el) => getComputedStyle(el).borderRadius);
    await expect(previewApply).toBeVisible();
    const radiusGroup = page.getByRole("radiogroup", { name: "Corner radius" });
    // native radios, sr-only inside segment labels: a user clicks the label
    await radiusGroup.locator("label", { hasText: /^Sharp$/ }).click();
    await expect.poll(() => radiusOf(previewApply), "sharp preview").toBe("4px");
    await radiusGroup.locator("label", { hasText: /^Round$/ }).click();
    await expect.poll(() => radiusOf(previewApply), "round preview").toBe("14px");
    await radiusGroup.locator("label", { hasText: /^Default$/ }).click();
    await expect.poll(() => radiusOf(previewApply), "default preview").toBe("10px");
    // the preview is forced into one theme at a time; the switch never
    // touches the admin page's own theme
    // the radios are sr-only; a user clicks their labels
    const themeSwitch = page.getByRole("group", { name: "Preview theme" });
    await themeSwitch.locator("label", { hasText: /^Dark$/ }).click();
    await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
    await expect(preview).toHaveClass(/theme-dark/);
    await expect
      .poll(() => preview.evaluate((el) => getComputedStyle(el).backgroundColor), "dark surface")
      .toBe("rgb(27, 27, 31)");
    await themeSwitch.locator("label", { hasText: /^Light$/ }).click();
    await expect(preview).toHaveClass(/theme-light/);

    // Candidate job page: the saved radius changes the apply button
    // (rounded-md: 10px by default); the public API is fetched per request
    const candidateApply = async () => {
      await page.goto(`/jobs/${QUIZ_JOB_SLUG}`);
      return radiusOf(page.locator('a[href="#apply"]').first());
    };
    const setRadius = async (radius: "sharp" | "round" | null) => {
      const res = await page.request.patch("/api/v1/company/branding", {
        data: { radius },
      });
      expect(res.ok(), `branding radius ${radius} saved`).toBe(true);
    };
    try {
      await setRadius("sharp");
      expect(await candidateApply(), "sharp apply button").toBe("4px");
      await setRadius("round");
      expect(await candidateApply(), "round apply button").toBe("14px");
    } finally {
      await setRadius(null);
    }
    expect(await candidateApply(), "default apply button").toBe("10px");
    // back in the admin shell for the sign-out step (the public job page has
    // no account menu)
    await page.goto("/admin/branding");
    await expect(page.getByRole("radiogroup", { name: "Corner radius" })).toBeVisible();
  });

  await test.step("in German the settings title and tabs never move between tabs", async () => {
    await page.evaluate(() => window.localStorage.setItem("ganek.admin.locale", "de"));
    try {
      const frame = async (path: string, untranslated: boolean) => {
        await page.goto(path);
        const heading = page.getByRole("heading", { level: 1, name: "Einstellungen" });
        const tabs = page.getByRole("navigation", { name: "Einstellungsbereiche" });
        await expect(tabs).toBeVisible();
        const line = page.getByTestId("not-translated");
        if (untranslated) await expect(line).toHaveCount(1);
        else await expect(line).toHaveCount(0);
        return {
          heading: (await heading.boundingBox())!.y,
          tabs: (await tabs.boundingBox())!.y,
        };
      };
      const privacy = await frame("/admin/privacy", false);
      expect(await frame("/admin/emails", true), "Emails frame").toEqual(privacy);
      expect(await frame("/admin/account", false), "Account frame").toEqual(privacy);
    } finally {
      await page.evaluate(() => window.localStorage.removeItem("ganek.admin.locale"));
    }
    await page.goto("/admin/branding");
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  });

  await test.step("sign out lands on the login page", async () => {
    await page.getByRole("button", { name: /^Account menu/ }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
  });
});
