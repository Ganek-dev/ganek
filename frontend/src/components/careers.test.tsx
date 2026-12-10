import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { PublicCompany, PublicJobDetail, PublicJobSummary } from "@/lib/public-api";

import {
  CareersFooter,
  CompanyHero,
  GANEK_SITE_URL,
  HowWeHireStrip,
  formatPostedAgo,
  formatSalary,
  hiringSteps,
  jobMetaLine,
} from "./careers";
import { JobList } from "./careers-list";
import { LOGO_MAX_WIDTH_PX, logoShape } from "./CompanyLogo";
import { EMPTY_CAREERS_FILTERS } from "@/lib/careers-filters";
import { jobPostingJsonLd } from "@/lib/job-posting";

const company: PublicCompany = {
  slug: "acme",
  name: "Acme",
  description: "We make anvils.",
  logo_url: null,
  website: "https://www.acme.test",
  socials: {},
  theme: {},
};

const job: PublicJobDetail = {
  screening_questions: [],
  slug: "senior-python-developer",
  title: "Senior Python Developer",
  location: "Warsaw",
  remote_policy: "hybrid",
  employment_type: "full_time",
  salary_min: 15000,
  salary_max: 25000,
  salary_currency: "PLN",
  salary_period: "year",
  tags: ["python", "fastapi"],
  published_at: "2026-07-21T12:00:00Z",
  description_md: "# Role\nBuild things.",
  closes_at: null,
};

const designJob: PublicJobSummary = {
  slug: "product-designer",
  title: "Product Designer",
  location: "London",
  remote_policy: "remote",
  employment_type: "full_time",
  salary_min: null,
  salary_max: null,
  salary_currency: null,
  salary_period: "year",
  tags: ["design"],
  published_at: null,
};

describe("careers hero", () => {
  it("renders the statement, company name, meta and website", () => {
    render(<CompanyHero company={company} jobCount={2} />);
    expect(screen.getByRole("heading", { name: "We make anvils." })).toBeInTheDocument();
    expect(screen.getByText("Acme")).toBeInTheDocument();
    expect(screen.getByText("2 open positions")).toBeInTheDocument();
    const website = screen.getByRole("link", { name: /acme\.test/ });
    expect(website).toHaveAttribute("href", "https://www.acme.test");
    expect(website).toHaveTextContent("acme.test"); // hostname, www stripped
  });

  it("falls back to 'Careers at' when the description is empty", () => {
    render(<CompanyHero company={{ ...company, description: " " }} jobCount={1} />);
    expect(screen.getByRole("heading", { name: "Careers at Acme" })).toBeInTheDocument();
    expect(screen.getByText("1 open position")).toBeInTheDocument();
  });

  it("drops the count when nothing is open", () => {
    render(<CompanyHero company={company} jobCount={0} />);
    expect(screen.queryByText(/open position/)).toBeNull();
    expect(screen.getByRole("heading", { name: "We make anvils." })).toBeInTheDocument();
  });
});

describe("careers hero on phones and with real logos", () => {
  const withLogo = { ...company, logo_url: "https://cdn.acme.test/logo.png" };

  /** jsdom never decodes an image: give it the size a browser would report. */
  function loadLogo(container: HTMLElement, width: number, height: number): HTMLImageElement {
    const img = container.querySelector("img")!;
    Object.defineProperty(img, "complete", { value: true, configurable: true });
    Object.defineProperty(img, "naturalWidth", { value: width, configurable: true });
    Object.defineProperty(img, "naturalHeight", { value: height, configurable: true });
    fireEvent.load(img);
    return img;
  }

  it("shows the website link on phones with a 44px tap target", () => {
    render(<CompanyHero company={company} jobCount={2} />);
    const classes = screen.getByRole("link", { name: /acme\.test/ }).className.split(/\s+/);
    expect(classes).toContain("inline-flex");
    expect(classes).not.toContain("hidden");
    expect(classes).toContain("min-h-11");
    // the larger target is a phone thing: desktop keeps the compact row
    expect(classes).toContain("sm:min-h-0");
  });

  it("lets the top row wrap instead of cutting the link off", () => {
    render(<CompanyHero company={company} jobCount={2} />);
    const row = screen.getByRole("link", { name: /acme\.test/ }).parentElement!;
    expect(row.className.split(/\s+/)).toContain("flex-wrap");
    expect(screen.getByText("Acme").className.split(/\s+/)).toContain("truncate");
  });

  it("sizes the logo by height with its own width up to 160px", () => {
    const { container } = render(<CompanyHero company={withLogo} jobCount={2} />);
    const classes = container.querySelector("img")!.className.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(["h-7", "sm:h-8", "w-auto", "object-contain"]));
    expect(classes).toContain(`max-w-[${LOGO_MAX_WIDTH_PX}px]`);
    expect(classes).not.toContain("w-7");
  });

  it("puts no tile behind a logo before its shape is known", () => {
    const { container } = render(<CompanyHero company={withLogo} jobCount={2} />);
    const img = container.querySelector("img")!;
    expect(img.className).not.toContain("bg-white");
    expect(img).not.toHaveAttribute("data-shape");
  });

  it("leaves a wide wordmark without a tile", () => {
    const { container } = render(<CompanyHero company={withLogo} jobCount={2} />);
    const img = loadLogo(container, 640, 120);
    expect(img).toHaveAttribute("data-shape", "wide");
    expect(img.className).not.toContain("bg-white");
  });

  it("gives a square mark the white tile", () => {
    const { container } = render(<CompanyHero company={withLogo} jobCount={2} />);
    const img = loadLogo(container, 256, 256);
    expect(img).toHaveAttribute("data-shape", "square");
    expect(img.className.split(/\s+/)).toEqual(expect.arrayContaining(["bg-white", "rounded-sm"]));
  });

  it("keeps the logo decorative next to the printed company name", () => {
    const { container } = render(<CompanyHero company={withLogo} jobCount={2} />);
    expect(container.querySelector("img")).toHaveAttribute("alt", "");
    expect(screen.getByText("Acme")).toBeInTheDocument();
  });

  it("classifies logo shapes and treats unknown sizes as no shape", () => {
    expect(logoShape(100, 100)).toBe("square");
    expect(logoShape(120, 100)).toBe("square");
    expect(logoShape(100, 140)).toBe("square"); // a tall mark still fits a tile
    expect(logoShape(300, 100)).toBe("wide");
    expect(logoShape(0, 0)).toBeNull();
    expect(logoShape(Number.NaN, 10)).toBeNull();
  });

  it("clamps a long statement to three lines and keeps the full text for readers", () => {
    const long = "We build the robots that move the boxes. ".repeat(8).trim();
    render(<CompanyHero company={{ ...company, description: long }} jobCount={2} />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.className.split(/\s+/)).toContain("line-clamp-3");
    expect(heading).toHaveTextContent(long);
  });

  it("server-renders the logo without a tile or a client-only shape", () => {
    const html = renderToString(<CompanyHero company={withLogo} jobCount={2} />);
    expect(html).toContain("max-w-[160px]");
    expect(html).not.toContain("bg-white");
    expect(html).not.toContain("data-shape");
  });
});

describe("how we hire strip", () => {
  const assessed = { has_assessment: true };
  const plain = { has_assessment: false };

  it("lists apply, assessment and interviews when every job is assessed", () => {
    render(<HowWeHireStrip jobs={[assessed, assessed]} />);
    const strip = screen.getByRole("region", { name: "How we hire" });
    expect(within(strip).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "01Apply - no account needed",
      "02A skills assessment - timed, one attempt",
      "03Interviews with the team",
    ]);
  });

  it("says the assessment is for some roles when only some jobs have one", () => {
    expect(hiringSteps([assessed, plain])).toEqual([
      "Apply - no account needed",
      "A skills assessment for some roles - timed, one attempt",
      "Interviews with the team",
    ]);
  });

  it("omits the assessment step when no job has one, also on older backends", () => {
    render(<HowWeHireStrip jobs={[plain, {}]} />);
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["01Apply - no account needed", "02Interviews with the team"]);
    expect(screen.queryByText(/assessment/i)).toBeNull();
  });

  it("renders nothing when no position is open", () => {
    const { container } = render(<HowWeHireStrip jobs={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders on the server with themed step numbers and no dashes in copy", () => {
    const html = renderToString(<HowWeHireStrip jobs={[assessed, plain]} />);
    expect(html).toContain("How we hire");
    expect(html).toContain("A skills assessment for some roles");
    expect(html).toContain("text-brand-text");
    expect(html).not.toMatch(/[\u2013\u2014]/);
  });
});

describe("job list", () => {
  it("renders job cards with meta line and detail links", () => {
    render(<JobList jobs={[job]} hrefPrefix="/jobs" />);
    const link = screen.getByRole("link", { name: /Senior Python Developer/ });
    expect(link).toHaveAttribute("href", "/jobs/senior-python-developer");
    expect(link).toHaveTextContent(/Warsaw · Hybrid · Full-time/);
    expect(link).toHaveTextContent(/15,000-25,000 PLN\/yr/);
  });

  it("splits the card meta into facts and a foreground salary that never wrap inside", () => {
    render(<JobList jobs={[job]} hrefPrefix="/jobs" />);
    const link = screen.getByRole("link", { name: /Senior Python Developer/ });
    const facts = [...link.querySelectorAll('[data-meta="fact"]')];
    expect(facts.map((fact) => fact.textContent)).toEqual(["Warsaw", "Hybrid", "Full-time"]);
    const salary = link.querySelector('[data-meta="salary"]');
    expect(salary).toHaveTextContent("15,000-25,000 PLN/yr");
    expect(salary?.className).toContain("text-foreground");
    // the salary sits on its own row, after the facts row
    expect(salary?.closest(".font-mono")).not.toBe(facts[0].closest(".font-mono"));
    for (const item of [...facts, salary]) {
      // `truncate` carries white-space: nowrap
      expect(item?.className).toContain("truncate");
    }
    // 12px on phones
    expect(salary?.closest(".font-mono")?.className).toContain("text-xs");
  });

  it("drops the salary row when the job has neither salary nor a publish date", () => {
    render(<JobList jobs={[designJob]} hrefPrefix="/jobs" />);
    const link = screen.getByRole("link", { name: /Product Designer/ });
    expect(link.querySelector('[data-meta="salary"]')).toBeNull();
    expect(link.querySelector('[data-meta="posted"]')).toBeNull();
    expect(link).toHaveTextContent(/London · Remote · Full-time/);
  });

  it("shows a visible Skills label and Any skill instead of All", () => {
    render(<JobList jobs={[job, designJob]} hrefPrefix="/jobs" />);
    const pills = screen.getByRole("navigation", { name: "Filter by skill" });
    const label = within(pills).getByText("Skills");
    expect(label.className).not.toContain("sr-only");
    expect(within(pills).getByRole("link", { name: "Any skill" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(within(pills).queryByRole("link", { name: "All" })).toBeNull();
  });

  it("shows up to three skills on a card and counts the rest", () => {
    const many = { ...job, tags: ["python", "fastapi", "sql", "docker", "aws"] };
    render(<JobList jobs={[many, designJob]} hrefPrefix="/jobs" />);
    const link = screen.getByRole("link", { name: /Senior Python Developer/ });
    const tags = [...link.querySelectorAll("[data-tag]")].map((tag) => tag.textContent);
    expect(tags).toEqual(["python", "fastapi", "sql"]);
    expect(link.querySelector("[data-card-tags]")).toHaveTextContent("+2 more");
    expect(link.querySelector("[data-active]")).toBeNull();
    // the link still reads as the job, with its skills named
    expect(link).toHaveAccessibleName(/Skills:\s*python/);
  });

  it("puts the filtered skill first on the card and highlights it", async () => {
    const user = userEvent.setup();
    const many = { ...job, tags: ["python", "fastapi", "sql", "docker"] };
    render(<JobList jobs={[many, designJob]} hrefPrefix="/jobs" />);
    const pills = screen.getByRole("navigation", { name: "Filter by skill" });
    await user.click(within(pills).getByRole("link", { name: "docker (1)" }));
    const link = screen.getByRole("link", { name: /Senior Python Developer/ });
    const tags = [...link.querySelectorAll("[data-tag]")];
    expect(tags.map((tag) => tag.getAttribute("data-tag"))).toEqual([
      "docker",
      "python",
      "fastapi",
    ]);
    expect(tags[0]).toHaveAttribute("data-active", "true");
    expect(tags[0]).toHaveTextContent("docker (matches your filter)");
    expect(tags[0].className).toContain("text-brand-text");
    expect(tags[1]).not.toHaveAttribute("data-active");
    window.history.replaceState(null, "", "/");
  });

  it("renders no skills row on a card without tags", () => {
    render(<JobList jobs={[{ ...job, tags: [] }]} hrefPrefix="/jobs" />);
    const link = screen.getByRole("link", { name: /Senior Python Developer/ });
    expect(link.querySelector("[data-card-tags]")).toBeNull();
  });

  it("carries the source suffix on every job link (careers-list hop)", () => {
    render(<JobList jobs={[job]} hrefPrefix="/jobs" hrefSuffix="?src=linkedin" />);
    const link = screen.getByRole("link", { name: /Senior Python Developer/ });
    expect(link).toHaveAttribute("href", "/jobs/senior-python-developer?src=linkedin");
  });

  it("shows the empty state without pills when there are no jobs", () => {
    render(<JobList jobs={[]} hrefPrefix="/jobs" />);
    expect(screen.getByText(/No open positions right now/)).toBeInTheDocument();
    expect(screen.queryByRole("search")).not.toBeInTheDocument();
    // no company passed: no link to nowhere
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("gives a way forward when the company has no open jobs", () => {
    render(<JobList jobs={[]} hrefPrefix="/jobs" company={company} />);
    expect(
      screen.getByRole("heading", {
        name: "Acme has no open positions right now.",
      }),
    ).toBeInTheDocument();
    const website = screen.getByRole("link", { name: /Visit acme\.test/ });
    expect(website).toHaveAttribute("href", "https://www.acme.test");
    expect(website.className).toContain("min-h-11");
  });

  it("names the company without a link when it has no website", () => {
    render(<JobList jobs={[]} hrefPrefix="/jobs" company={{ ...company, website: null }} />);
    expect(
      screen.getByRole("heading", {
        name: "Acme has no open positions right now.",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("filters by tag pill link and resets via Any skill", async () => {
    const user = userEvent.setup();
    render(<JobList jobs={[job, designJob]} hrefPrefix="/jobs" />);

    const pills = screen.getByRole("navigation", { name: "Filter by skill" });
    const design = within(pills).getByRole("link", { name: "design (1)" });
    // a plain link: filters without JS on the SSR page
    expect(design).toHaveAttribute("href", "?tag=design");

    await user.click(design);
    expect(screen.queryByRole("link", { name: /Senior Python Developer/ })).toBeNull();
    expect(screen.getByRole("link", { name: /Product Designer/ })).toBeInTheDocument();
    expect(within(pills).getByRole("link", { name: "design (1)" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(window.location.search).toBe("?tag=design");

    await user.click(within(pills).getByRole("link", { name: "Any skill" }));
    expect(screen.getByRole("link", { name: /Senior Python Developer/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Product Designer/ })).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("filters by work model in place", async () => {
    const user = userEvent.setup();
    render(<JobList jobs={[job, designJob]} hrefPrefix="/jobs" />);
    await user.selectOptions(screen.getByRole("combobox", { name: "Work model" }), "remote");
    expect(screen.getByRole("link", { name: /Product Designer/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Senior Python Developer/ })).toBeNull();
    expect(screen.getByText("1 of 2 positions")).toBeInTheDocument();
    window.history.replaceState(null, "", "/");
  });

  it("labels every option with its count and drops dead ends", async () => {
    const user = userEvent.setup();
    render(<JobList jobs={[job, designJob]} hrefPrefix="/jobs" />);
    const location = screen.getByRole("combobox", { name: "Location" });
    expect(within(location).getByRole("option", { name: "London (1)" })).toBeInTheDocument();
    expect(within(location).getByRole("option", { name: "Warsaw (1)" })).toBeInTheDocument();

    await user.selectOptions(screen.getByRole("combobox", { name: "Work model" }), "remote");
    // only the London designer is remote: Warsaw and the python pill would
    // list nothing, so they are no longer offered
    expect(within(location).getByRole("option", { name: "London (1)" })).toBeInTheDocument();
    expect(within(location).queryByRole("option", { name: /Warsaw/ })).toBeNull();
    const pills = screen.getByRole("navigation", { name: "Filter by skill" });
    expect(within(pills).getByRole("link", { name: "design (1)" })).toBeInTheDocument();
    expect(within(pills).queryByRole("link", { name: /python/ })).toBeNull();
    // the picked dimension still shows its siblings for a one-click switch
    const model = screen.getByRole("combobox", { name: "Work model" });
    expect(within(model).getByRole("option", { name: "Hybrid (1)" })).toBeInTheDocument();
    window.history.replaceState(null, "", "/");
  });

  it("keeps the controls in place when a search matches nothing", () => {
    render(
      <JobList
        jobs={[job, designJob]}
        hrefPrefix="/jobs"
        initialFilters={{ ...EMPTY_CAREERS_FILTERS, q: "kubernetes" }}
      />,
    );
    expect(screen.getByRole("combobox", { name: "Location" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Filter by skill" })).toBeInTheDocument();
  });

  it("renders the SSR filter state from the query params", () => {
    render(
      <JobList
        jobs={[job, designJob]}
        hrefPrefix="/jobs"
        hrefSuffix="?src=linkedin"
        initialFilters={{ ...EMPTY_CAREERS_FILTERS, location: "Warsaw" }}
      />,
    );
    expect(screen.queryByRole("link", { name: /Product Designer/ })).toBeNull();
    expect(screen.getByRole("combobox", { name: "Location" })).toHaveValue("Warsaw");
    // server-rendered options already follow the selection (no JS needed)
    expect(screen.getByRole("option", { name: "Warsaw (1)" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Remote/ })).toBeNull();
    // the filter form and the clear link keep the source bucket
    const form = screen.getByRole("search", { name: "Filter jobs" });
    expect(form).toHaveAttribute("method", "get");
    expect(form.querySelector('input[name="src"]')).toHaveValue("linkedin");
    const clear = screen.getByRole("link", { name: "Clear filters" });
    expect(clear).toHaveAttribute("href", "?src=linkedin");
    // 44px hit area on touch; the filter controls (search box included)
    // share one class with an AA placeholder colour
    expect(clear.className).toContain("pointer-coarse:min-h-11");
    expect(screen.getByRole("combobox", { name: "Location" }).className).toContain(
      "placeholder:text-g500",
    );
  });

  it("says so when nothing matches", () => {
    render(
      <JobList
        jobs={[job, designJob]}
        hrefPrefix="/jobs"
        initialFilters={{ ...EMPTY_CAREERS_FILTERS, q: "kubernetes" }}
      />,
    );
    expect(
      screen.getByRole("heading", {
        name: "No positions match these filters.",
      }),
    ).toBeInTheDocument();
  });

  it("offers a 44px clear button and the full list when nothing matches", async () => {
    const user = userEvent.setup();
    render(
      <JobList
        jobs={[job, designJob]}
        hrefPrefix="/jobs"
        hrefSuffix="?src=linkedin"
        initialFilters={{ ...EMPTY_CAREERS_FILTERS, q: "kubernetes" }}
      />,
    );
    // one clear control, in the empty state, sized for touch on every pointer
    const clear = screen.getByRole("link", { name: "Clear filters" });
    expect(clear.className).toContain("min-h-11");
    expect(clear).toHaveAttribute("href", "?src=linkedin");
    // a single active filter has no smaller step than clearing it
    expect(screen.queryByRole("link", { name: /^Remove / })).toBeNull();
    // the candidate still sees every open job, with attributed links
    const all = screen.getByRole("region", { name: "All open positions (2)" });
    expect(within(all).getByRole("link", { name: /Senior Python Developer/ })).toHaveAttribute(
      "href",
      "/jobs/senior-python-developer?src=linkedin",
    );
    expect(within(all).getByRole("link", { name: /Product Designer/ })).toBeInTheDocument();

    await user.click(clear);
    expect(screen.queryByRole("heading", { name: /No positions match/ })).toBeNull();
    expect(screen.queryByRole("region", { name: /All open positions/ })).toBeNull();
    expect(screen.getAllByRole("link", { name: /Developer|Designer/ })).toHaveLength(2);
    window.history.replaceState(null, "", "/");
  });

  it("offers one-step relaxations that bring results back", async () => {
    const user = userEvent.setup();
    // Warsaw + remote: no job is both, either filter alone lists one
    render(
      <JobList
        jobs={[job, designJob]}
        hrefPrefix="/jobs"
        initialFilters={{
          ...EMPTY_CAREERS_FILTERS,
          location: "Warsaw",
          remote: "remote",
        }}
      />,
    );
    const dropLocation = screen.getByRole("link", {
      name: "Remove Warsaw (1)",
    });
    expect(dropLocation).toHaveAttribute("href", "?remote=remote");
    expect(dropLocation.className).toContain("min-h-11");
    expect(screen.getByRole("link", { name: "Remove Remote (1)" })).toHaveAttribute(
      "href",
      "?location=Warsaw",
    );

    await user.click(dropLocation);
    expect(screen.queryByRole("heading", { name: /No positions match/ })).toBeNull();
    expect(screen.getByRole("link", { name: /Product Designer/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Senior Python Developer/ })).toBeNull();
    expect(screen.getByRole("combobox", { name: "Work model" })).toHaveValue("remote");
    window.history.replaceState(null, "", "/");
  });

  it("groups jobs by department once there are two", () => {
    render(
      <JobList
        jobs={[
          { ...job, department: "Engineering" },
          { ...designJob, department: "Design" },
        ]}
        hrefPrefix="/jobs"
      />,
    );
    expect(screen.getByRole("heading", { name: /Engineering/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Design/ })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Department" })).toBeInTheDocument();
  });

  it("hides the filter controls for a single job", () => {
    render(<JobList jobs={[job]} hrefPrefix="/jobs" />);
    expect(screen.queryByRole("search")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });
});

describe("job list filters and browser history", () => {
  // six jobs: enough for the search box to show
  const jobs: PublicJobSummary[] = [
    job,
    designJob,
    ...["Data Analyst", "QA Engineer", "Support Lead", "Office Manager"].map((title) => ({
      ...designJob,
      slug: title.toLowerCase().replace(/ /g, "-"),
      title,
      location: "Berlin",
      remote_policy: "onsite" as const,
      tags: [],
    })),
  ];
  const listed = (name: RegExp) => screen.queryByRole("link", { name });
  const back = async (search: string) => {
    window.history.back();
    await waitFor(() => expect(window.location.search).toBe(search));
  };

  beforeEach(() => {
    // a fresh entry to start from, so each test owns the steps after it
    window.history.pushState(null, "", "/c/acme");
  });
  afterEach(() => {
    window.history.replaceState(null, "", "/");
  });

  it("walks back through the filter steps one at a time", async () => {
    const user = userEvent.setup();
    render(<JobList jobs={jobs} hrefPrefix="/jobs" />);
    const model = screen.getByRole("combobox", { name: "Work model" });
    const location = screen.getByRole("combobox", { name: "Location" });

    await user.selectOptions(model, "remote");
    await user.selectOptions(location, "London");
    expect(window.location.search).toBe("?location=London&remote=remote");
    expect(listed(/Senior Python Developer/)).toBeNull();

    // Back: the previous filter state, still on the careers page
    await back("?remote=remote");
    await waitFor(() => expect(location).toHaveValue(""));
    expect(model).toHaveValue("remote");
    expect(window.location.pathname).toBe("/c/acme");
    expect(screen.getByText("1 of 6 positions")).toBeInTheDocument();

    // Back again: the first state, nothing filtered
    await back("");
    await waitFor(() => expect(model).toHaveValue(""));
    expect(window.location.pathname).toBe("/c/acme");
    expect(listed(/Senior Python Developer/)).toBeInTheDocument();
    expect(screen.queryByText(/of 6 positions/)).toBeNull();

    // and Forward replays the step
    window.history.forward();
    await waitFor(() => expect(model).toHaveValue("remote"));
    expect(window.location.search).toBe("?remote=remote");
  });

  it("gives pills and Clear filters their own history entries", async () => {
    const user = userEvent.setup();
    render(<JobList jobs={jobs} hrefPrefix="/jobs" />);
    const pills = screen.getByRole("navigation", { name: "Filter by skill" });

    await user.click(within(pills).getByRole("link", { name: "design (1)" }));
    await user.click(screen.getByRole("link", { name: "Clear filters" }));
    expect(window.location.search).toBe("");
    expect(listed(/Senior Python Developer/)).toBeInTheDocument();

    await back("?tag=design");
    await waitFor(() => expect(listed(/Senior Python Developer/)).toBeNull());
    expect(within(pills).getByRole("link", { name: "design (1)" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("adds no history entry when the state does not change", async () => {
    const user = userEvent.setup();
    render(<JobList jobs={jobs} hrefPrefix="/jobs" />);
    const before = window.history.length;
    const pills = screen.getByRole("navigation", { name: "Filter by skill" });
    await user.click(within(pills).getByRole("link", { name: "Any skill" }));
    expect(window.history.length).toBe(before);
  });

  it("keeps a typed search to one entry, closed by Enter", async () => {
    const user = userEvent.setup();
    render(<JobList jobs={jobs} hrefPrefix="/jobs" />);
    const search = screen.getByRole("searchbox", { name: "Search jobs" });
    const before = window.history.length;

    await user.type(search, "design");
    expect(window.location.search).toBe("?q=design");
    expect(window.history.length).toBe(before + 1);

    // Enter closes the burst: what is typed next is a step of its own
    await user.type(search, "{Enter}");
    expect(window.history.length).toBe(before + 1);
    await user.type(search, "er");
    expect(window.location.search).toBe("?q=designer");
    expect(window.history.length).toBe(before + 2);

    await back("?q=design");
    await waitFor(() => expect(search).toHaveValue("design"));
    await back("");
    await waitFor(() => expect(search).toHaveValue(""));
    expect(window.location.pathname).toBe("/c/acme");
    expect(listed(/Senior Python Developer/)).toBeInTheDocument();
  });

  it("starts a new entry for typing after the search box lost focus", async () => {
    const user = userEvent.setup();
    render(<JobList jobs={jobs} hrefPrefix="/jobs" />);
    const search = screen.getByRole("searchbox", { name: "Search jobs" });
    const before = window.history.length;

    await user.type(search, "qa");
    await user.tab(); // blur
    await user.type(search, " engineer");
    expect(window.location.search).toBe("?q=qa+engineer");
    expect(window.history.length).toBe(before + 2);

    await back("?q=qa");
    await waitFor(() => expect(search).toHaveValue("qa"));
  });

  it("keeps unrelated query params and the hash through filter changes", async () => {
    window.history.replaceState(null, "", "/c/acme?utm_source=newsletter&ref=x#jobs");
    const user = userEvent.setup();
    render(<JobList jobs={jobs} hrefPrefix="/jobs" hrefSuffix="?src=newsletter" />);

    await user.selectOptions(screen.getByRole("combobox", { name: "Work model" }), "remote");
    expect(window.location.search).toBe(
      "?utm_source=newsletter&ref=x&src=newsletter&remote=remote",
    );
    expect(window.location.hash).toBe("#jobs");

    await user.click(screen.getByRole("link", { name: "Clear filters" }));
    expect(window.location.search).toBe("?utm_source=newsletter&ref=x&src=newsletter");
    expect(window.location.hash).toBe("#jobs");

    await back("?utm_source=newsletter&ref=x&src=newsletter&remote=remote");
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Work model" })).toHaveValue("remote"),
    );
  });
});

describe("meta helpers", () => {
  it("formats salary bounds", () => {
    expect(formatSalary({ ...job, salary_max: null })).toBe("from 15,000 PLN/yr");
    expect(formatSalary({ ...job, salary_min: null, salary_max: null })).toBeNull();
  });

  it("formats posted-ago buckets", () => {
    const now = new Date("2026-07-24T12:00:00Z");
    expect(formatPostedAgo("2026-07-24T02:00:00Z", now)).toBe("today");
    expect(formatPostedAgo("2026-07-21T12:00:00Z", now)).toBe("3d ago");
    expect(formatPostedAgo("2026-07-07T12:00:00Z", now)).toBe("2w ago");
    expect(formatPostedAgo("2026-05-20T12:00:00Z", now)).toBe("2mo ago");
    expect(formatPostedAgo(null, now)).toBeNull();
    expect(formatPostedAgo("not-a-date", now)).toBeNull();
  });

  it("joins the meta line and skips missing parts", () => {
    const now = new Date("2026-07-24T12:00:00Z");
    expect(jobMetaLine(job, now)).toBe("Warsaw · Hybrid · Full-time · 15,000-25,000 PLN/yr · 3d ago");
    expect(jobMetaLine(designJob, now)).toBe("London · Remote · Full-time");
  });
});

describe("JSON-LD", () => {
  it("emits valid JobPosting JSON-LD", () => {
    const ld = jobPostingJsonLd(company, job) as Record<string, unknown>;
    expect(ld["@type"]).toBe("JobPosting");
    expect(ld.employmentType).toBe("FULL_TIME");
    expect(ld.hiringOrganization).toMatchObject({ name: "Acme" });
    expect(ld.baseSalary).toMatchObject({ currency: "PLN" });
  });

  it("renders the description as HTML, not raw markdown", () => {
    const ld = jobPostingJsonLd(company, job) as Record<string, unknown>;
    expect(ld.description).toContain("<h1>Role</h1>");
    expect(ld.description).not.toContain("# Role");
  });

  it("declares the salary unit from the job's period", () => {
    const yearly = jobPostingJsonLd(company, job) as { baseSalary: { value: object } };
    expect(yearly.baseSalary.value).toMatchObject({ unitText: "YEAR" });
    const monthly = jobPostingJsonLd(company, { ...job, salary_period: "month" }) as {
      baseSalary: { value: object };
    };
    expect(monthly.baseSalary.value).toMatchObject({ unitText: "MONTH" });
  });

  it("emits validThrough only when the job has a deadline", () => {
    expect(jobPostingJsonLd(company, job)).not.toHaveProperty("validThrough");
    const withDeadline = jobPostingJsonLd(company, {
      ...job,
      closes_at: "2026-12-01T00:00:00Z",
    }) as Record<string, unknown>;
    expect(withDeadline.validThrough).toBe("2026-12-01T00:00:00Z");
  });
});

describe("job fields on the careers page", () => {
  it("leads the meta line with department and seniority", () => {
    const line = jobMetaLine(
      { ...designJob, department: "Design", seniority: "senior" },
      new Date("2026-07-22T00:00:00Z"),
    );
    expect(line.startsWith("Design · Senior · London")).toBe(true);
  });

  it("leaves them out when unset", () => {
    const line = jobMetaLine({ ...designJob, department: "", seniority: null });
    expect(line.startsWith("London")).toBe(true);
  });
});

describe("CareersFooter attribution (BM10)", () => {
  it("shows the linked badge on Free, with no tracking parameters", () => {
    render(<CareersFooter privacyHref="/privacy" poweredBy="badge" />);
    const badge = screen.getByRole("link", { name: "Powered by Ganek" });
    expect(badge).toHaveAttribute("href", GANEK_SITE_URL);
    const url = new URL(badge.getAttribute("href") ?? "");
    expect(url.search).toBe("");
    expect(url.hash).toBe("");
    expect(badge).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByRole("link", { name: "Privacy" })).toBeInTheDocument();
  });

  it.each(["none", "credit", undefined] as const)("shows no badge for %s", (mode) => {
    render(<CareersFooter privacyHref="/privacy" poweredBy={mode} />);
    expect(screen.queryByRole("link", { name: "Powered by Ganek" })).toBeNull();
    expect(screen.getByRole("link", { name: "Privacy" })).toBeInTheDocument();
  });

  it("keeps the plain self-host credit, unlinked", () => {
    render(<CareersFooter poweredBy="credit" />);
    expect(screen.getByText("Careers powered by Ganek")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("keeps the fine print readable: 12px, g500, never g400", () => {
    render(<CareersFooter privacyHref="/privacy" poweredBy="credit" />);
    for (const el of [
      screen.getByText("Careers powered by Ganek"),
      screen.getByText("·"),
      screen.getByRole("link", { name: "Privacy" }),
    ]) {
      expect(el.className).toContain("text-xs");
      expect(el.className).toContain("text-g500");
      expect(el.className).not.toContain("text-g400");
      expect(el.className).not.toMatch(/text-\[1[01]/);
    }
  });

  it("gives the Privacy link a 44px touch target and a foreground hover", () => {
    render(<CareersFooter privacyHref="/privacy" poweredBy="none" />);
    const privacy = screen.getByRole("link", { name: "Privacy" });
    expect(privacy.className).toContain("pointer-coarse:min-h-11");
    expect(privacy.className).toContain("pointer-coarse:min-w-11");
    expect(privacy.className).toContain("hover:text-foreground");
  });

  it("sets the Free badge at 12px", () => {
    render(<CareersFooter poweredBy="badge" />);
    const badge = screen.getByRole("link", { name: "Powered by Ganek" });
    expect(badge.className).toContain("text-xs");
    expect(badge.className).not.toMatch(/text-\[1[01]/);
  });

  it("drops every attribution on paid plans", () => {
    render(<CareersFooter privacyHref="/privacy" poweredBy="none" />);
    expect(screen.queryByText(/powered by ganek/i)).toBeNull();
    expect(screen.queryByText("·")).toBeNull();
  });
});

describe("job list filters on phones", () => {
  const jobs = [job, designJob];

  it("keeps the dropdowns in a collapsed <details> that counts the active ones", async () => {
    const user = userEvent.setup();
    render(<JobList jobs={jobs} hrefPrefix="/jobs" />);
    const location = screen.getByRole("combobox", { name: "Location", hidden: true });
    const details = location.closest("details");
    expect(details).not.toBeNull();
    expect(details).toHaveClass("careers-filters");
    // collapsed on load: the first job stays above the fold on a phone
    expect(details).not.toHaveAttribute("open");
    const summary = details!.querySelector("summary")!;
    expect(summary).toHaveTextContent(/^Filters$/);
    // every dropdown of the form sits inside it
    const form = screen.getByRole("search", { name: "Filter jobs" });
    for (const select of form.querySelectorAll("select")) {
      expect(details).toContainElement(select as HTMLElement);
    }

    await user.click(summary);
    expect(details).toHaveAttribute("open");
    await user.selectOptions(location, "Warsaw");
    expect(summary).toHaveTextContent("Filters (1 active)");
    // filtering leaves the panel as the visitor put it
    expect(details).toHaveAttribute("open");
  });

  it("server-renders the active count, still collapsed (no JS needed)", () => {
    const html = renderToString(
      <JobList
        jobs={jobs}
        hrefPrefix="/jobs"
        initialFilters={{ ...EMPTY_CAREERS_FILTERS, location: "Warsaw", tag: "python" }}
      />,
    );
    // the tag pill is not a dropdown: it does not count
    expect(html.replace(/<!-- -->/g, "")).toContain("Filters (1 active)");
    expect(html).not.toMatch(/<details[^>]*\sopen/);
  });

  it("puts the dropdowns on one row from sm up", () => {
    render(<JobList jobs={jobs} hrefPrefix="/jobs" />);
    const form = screen.getByRole("search", { name: "Filter jobs" });
    const count = form.querySelectorAll("select").length;
    const row = form.querySelector(".careers-filters-row")!;
    expect(count).toBeGreaterThan(0);
    expect(row.className).toContain(
      count === 4 ? "md:grid-cols-4" : `sm:grid-cols-${count}`,
    );
    // globals.css lays the <details> out open, without its summary, from sm up
    const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
    expect(css).toMatch(
      /@media \(min-width: 40rem\) \{\s*@supports selector\(::details-content\) \{\s*\.careers-filters::details-content \{\s*content-visibility: visible;/,
    );
    expect(css).toMatch(/\.careers-filters > summary \{\s*display: none;/);
  });

  it("keeps the no-JS Filter button in a noscript, so hydration shifts nothing", () => {
    const html = renderToString(<JobList jobs={jobs} hrefPrefix="/jobs" />);
    expect(html).toMatch(/<noscript[^>]*>\s*<button type="submit"[^>]*>Filter<\/button>/);
    // an unstyled noscript: a class like "contents" overrides the browser's
    // display: none and prints the button markup as text with JS on
    expect(html).toMatch(/<noscript>\s*<button/);
    expect(html).not.toMatch(/<noscript\s[^>]*(class|style)=/);
    // with scripts running the button never renders
    render(<JobList jobs={jobs} hrefPrefix="/jobs" />);
    expect(screen.queryByRole("button", { name: "Filter" })).toBeNull();
  });

  it("never shows the no-JS button markup as visible text", () => {
    const { container } = render(<JobList jobs={jobs} hrefPrefix="/jobs" />);
    expect(container.textContent).not.toContain("<button");
    for (const el of container.querySelectorAll("noscript")) {
      expect(el.getAttribute("class")).toBeNull();
      expect(el.getAttribute("style")).toBeNull();
    }
  });
});
