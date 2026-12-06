import { describe, expect, it } from "vitest";

import {
  EMPTY_CAREERS_FILTERS,
  applyCareersFilters,
  careersFilterOptions,
  careersFiltersSearch,
  careersFiltersQuery,
  careersRelaxations,
  groupByDepartment,
  hasActiveFilters,
  parseCareersFiltersSearch,
  sameCareersFilters,
  parseCareersFilters,
} from "@/lib/careers-filters";
import type { PublicJobSummary } from "@/lib/public-api";

function makeJob(overrides: Partial<PublicJobSummary>): PublicJobSummary {
  return {
    slug: "job",
    title: "Job",
    location: "Warsaw",
    remote_policy: "onsite",
    employment_type: "full_time",
    salary_min: null,
    salary_max: null,
    salary_currency: null,
    salary_period: "year",
    tags: [],
    published_at: null,
    department: "",
    ...overrides,
  };
}

const backend = makeJob({
  slug: "backend",
  title: "Backend Engineer",
  location: "Kraków",
  remote_policy: "hybrid",
  department: "Engineering",
  tags: ["python"],
});
const sre = makeJob({
  slug: "sre",
  title: "Site Reliability Engineer",
  location: "Berlin",
  remote_policy: "remote",
  department: "Engineering",
  tags: ["kubernetes", "python"],
});
const designer = makeJob({
  slug: "designer",
  title: "Product Designer",
  employment_type: "contract",
  department: "Design",
  tags: ["figma"],
});
const intern = makeJob({ slug: "intern", title: "Office Intern", employment_type: "internship" });
const jobs = [backend, sre, designer, intern];

describe("parseCareersFilters", () => {
  it("reads, trims and caps the known params", () => {
    const f = parseCareersFilters({
      q: "  python ",
      location: ["Berlin", "Warsaw"],
      dept: "x".repeat(300),
      utm_source: "ignored",
    });
    expect(f.q).toBe("python");
    expect(f.location).toBe("Berlin");
    expect(f.dept).toHaveLength(100);
    expect(f.tag).toBe("");
  });

  it("drops unknown enum values", () => {
    const f = parseCareersFilters({ remote: "moon", type: "gig" });
    expect(f.remote).toBe("");
    expect(f.type).toBe("");
    expect(parseCareersFilters({ remote: "remote", type: "contract" })).toMatchObject({
      remote: "remote",
      type: "contract",
    });
  });
});

describe("careersFiltersQuery", () => {
  it("omits defaults and keeps the source first", () => {
    expect(careersFiltersQuery(EMPTY_CAREERS_FILTERS)).toBe("");
    expect(
      careersFiltersQuery({ ...EMPTY_CAREERS_FILTERS, q: "a b", dept: "R&D" }, { src: "linkedin" }),
    ).toBe("src=linkedin&q=a+b&dept=R%26D");
    expect(hasActiveFilters(EMPTY_CAREERS_FILTERS)).toBe(false);
    expect(hasActiveFilters({ ...EMPTY_CAREERS_FILTERS, tag: "python" })).toBe(true);
  });
});

describe("careersFiltersSearch", () => {
  it("rewrites only the filter params of the current query", () => {
    const next = { ...EMPTY_CAREERS_FILTERS, dept: "R&D" };
    expect(careersFiltersSearch("?utm_source=x&tag=python&ref=y", next)).toBe(
      "utm_source=x&ref=y&dept=R%26D",
    );
    // clearing leaves the unrelated params alone
    expect(careersFiltersSearch("utm_source=x&dept=Design", EMPTY_CAREERS_FILTERS)).toBe(
      "utm_source=x",
    );
    expect(careersFiltersSearch("", EMPTY_CAREERS_FILTERS)).toBe("");
  });

  it("keeps the source bucket: in place when present, added when missing", () => {
    const next = { ...EMPTY_CAREERS_FILTERS, q: "a b" };
    expect(
      careersFiltersSearch("?src=linkedin&utm_medium=social", next, {
        src: "linkedin",
      }),
    ).toBe("src=linkedin&utm_medium=social&q=a+b");
    expect(careersFiltersSearch("?utm_medium=social", next, { src: "linkedin" })).toBe(
      "utm_medium=social&src=linkedin&q=a+b",
    );
  });
});

describe("parseCareersFiltersSearch", () => {
  it("reads location.search like the page reads its params", () => {
    expect(parseCareersFiltersSearch("?q=a+b&remote=hybrid&type=bogus&utm_source=x")).toEqual({
      ...EMPTY_CAREERS_FILTERS,
      q: "a b",
      remote: "hybrid",
    });
    // a repeated param counts once, first value first
    expect(parseCareersFiltersSearch("tag=python&tag=design").tag).toBe("python");
    expect(parseCareersFiltersSearch("")).toEqual(EMPTY_CAREERS_FILTERS);
  });

  it("round-trips a filter state through the URL", () => {
    const filters = {
      ...EMPTY_CAREERS_FILTERS,
      q: "krakow dev",
      dept: "R&D",
      tag: "c++",
    };
    const parsed = parseCareersFiltersSearch(careersFiltersSearch("?ref=1", filters));
    expect(sameCareersFilters(parsed, filters)).toBe(true);
    expect(sameCareersFilters(parsed, EMPTY_CAREERS_FILTERS)).toBe(false);
  });
});

describe("applyCareersFilters", () => {
  const run = (overrides: Partial<typeof EMPTY_CAREERS_FILTERS>) =>
    applyCareersFilters(jobs, { ...EMPTY_CAREERS_FILTERS, ...overrides }).map((j) => j.slug);

  it("passes everything with no filters", () => {
    expect(run({})).toEqual(["backend", "sre", "designer", "intern"]);
  });

  it("filters each dimension and combines them", () => {
    expect(run({ dept: "Engineering" })).toEqual(["backend", "sre"]);
    expect(run({ remote: "remote" })).toEqual(["sre"]);
    expect(run({ type: "contract" })).toEqual(["designer"]);
    expect(run({ location: "Warsaw" })).toEqual(["designer", "intern"]);
    expect(run({ tag: "python", remote: "hybrid" })).toEqual(["backend"]);
  });

  it("searches every word across title, department, location and tags", () => {
    expect(run({ q: "engineer" })).toEqual(["backend", "sre"]);
    expect(run({ q: "krakow" })).toEqual(["backend"]); // accent-insensitive
    expect(run({ q: "KUBERNETES berlin" })).toEqual(["sre"]);
    expect(run({ q: "design" })).toEqual(["designer"]);
    expect(run({ q: "rust" })).toEqual([]);
  });
});

describe("careersFilterOptions", () => {
  it("offers a control only for dimensions with two or more values", () => {
    const options = careersFilterOptions(jobs);
    expect(options.location.map((o) => o.value)).toEqual(["Berlin", "Kraków", "Warsaw"]);
    expect(options.dept.map((o) => o.value)).toEqual(["Design", "Engineering"]);
    expect(options.remote.map((o) => o.label)).toEqual(["Hybrid", "On-site", "Remote"]);
    expect(options.type.map((o) => o.label)).toEqual(["Contract", "Full-time", "Internship"]);
    // python is on two of four jobs; tags on every job filter nothing
    expect(options.tag[0].value).toBe("python");
    expect(options.search).toBe(false);
  });

  it("stays quiet for a small uniform page", () => {
    const options = careersFilterOptions([designer, intern]);
    expect(options.location).toEqual([]);
    expect(options.dept).toEqual([]); // one named department plus none
    expect(options.remote).toEqual([]);
    expect(careersFilterOptions([backend]).tag).toEqual([]);
  });

  it("adds search once the list is long", () => {
    const many = Array.from({ length: 6 }, (_, i) => makeJob({ slug: `j${i}` }));
    expect(careersFilterOptions(many).search).toBe(true);
  });
});

describe("careersFilterOptions with a selection", () => {
  const values = (options: { value: string }[]) => options.map((o) => o.value);

  it("counts every option on all jobs when nothing is selected", () => {
    const options = careersFilterOptions(jobs);
    expect(options.location).toEqual([
      { value: "Berlin", label: "Berlin", count: 1 },
      { value: "Kraków", label: "Kraków", count: 1 },
      { value: "Warsaw", label: "Warsaw", count: 2 },
    ]);
    expect(options.tag[0]).toEqual({ value: "python", label: "python", count: 2 });
  });

  it("narrows the other dimensions to what the selection still reaches", () => {
    const options = careersFilterOptions(jobs, { ...EMPTY_CAREERS_FILTERS, remote: "remote" });
    // only the Berlin SRE is remote
    expect(options.location).toEqual([{ value: "Berlin", label: "Berlin", count: 1 }]);
    expect(values(options.dept)).toEqual(["Engineering"]);
    expect(values(options.tag).sort()).toEqual(["kubernetes", "python"]);
    // the selected dimension keeps its siblings, so switching stays one click
    expect(options.remote).toEqual([
      { value: "hybrid", label: "Hybrid", count: 1 },
      { value: "onsite", label: "On-site", count: 2 },
      { value: "remote", label: "Remote", count: 1 },
    ]);
  });

  it("follows the search too", () => {
    const options = careersFilterOptions(jobs, { ...EMPTY_CAREERS_FILTERS, q: "engineer" });
    expect(values(options.dept)).toEqual(["Engineering"]);
    expect(values(options.location)).toEqual(["Berlin", "Kraków"]);
  });

  it("keeps a selected value that matches nothing, with a zero count", () => {
    // reachable only by a hand-made or stale link, never by option clicks
    const options = careersFilterOptions(jobs, {
      ...EMPTY_CAREERS_FILTERS,
      location: "Warsaw",
      tag: "python",
    });
    expect(options.location).toContainEqual({ value: "Warsaw", label: "Warsaw", count: 0 });
    expect(options.tag).toContainEqual({ value: "python", label: "python", count: 0 });
  });

  it("never offers an option that leads to an empty list", () => {
    // walk every state reachable by clicking offered options (or "All"),
    // starting from the unfiltered page
    const board = [
      ...jobs,
      makeJob({
        slug: "data",
        location: "Berlin",
        remote_policy: "hybrid",
        department: "Data",
        tags: ["python", "sql"],
      }),
      makeJob({
        slug: "sales",
        location: "Kraków",
        remote_policy: "remote",
        employment_type: "contract",
        department: "Sales",
        tags: ["sales"],
      }),
      makeJob({ slug: "support", remote_policy: "remote", tags: ["sql"] }),
    ];
    const keys = ["location", "remote", "type", "dept", "tag"] as const;
    const seen = new Set<string>();
    const queue = [EMPTY_CAREERS_FILTERS];
    let clicks = 0;
    while (queue.length > 0) {
      const state = queue.pop()!;
      const id = careersFiltersQuery(state);
      if (seen.has(id)) continue;
      seen.add(id);
      const options = careersFilterOptions(board, state);
      for (const key of keys) {
        for (const option of options[key]) {
          const next = { ...state, [key]: option.value };
          const listed = applyCareersFilters(board, next).length;
          expect(listed, `${id || "(none)"} + ${key}=${option.value}`).toBe(option.count);
          expect(listed).toBeGreaterThan(0);
          clicks += 1;
          queue.push(next);
        }
        queue.push({ ...state, [key]: "" }); // the "All ..." entry
      }
    }
    expect(seen.size).toBeGreaterThan(50);
    expect(clicks).toBeGreaterThan(200);
  });
});

describe("careersRelaxations", () => {
  it("offers each single removal that brings jobs back", () => {
    // Berlin + Design: no job is both
    const filters = {
      ...EMPTY_CAREERS_FILTERS,
      location: "Berlin",
      dept: "Design",
    };
    expect(applyCareersFilters(jobs, filters)).toHaveLength(0);
    expect(careersRelaxations(jobs, filters)).toEqual([
      {
        key: "location",
        label: "Berlin",
        filters: { ...filters, location: "" },
        count: 1,
      },
      {
        key: "dept",
        label: "Design",
        filters: { ...filters, dept: "" },
        count: 1,
      },
    ]);
  });

  it("skips a removal that still lists nothing and labels values readably", () => {
    const filters = {
      ...EMPTY_CAREERS_FILTERS,
      q: "nobody",
      remote: "remote",
      type: "contract",
    };
    // dropping remote or type still leaves the dead search
    expect(careersRelaxations(jobs, { ...filters, type: "" })).toEqual([
      {
        key: "q",
        label: 'search "nobody"',
        filters: { ...EMPTY_CAREERS_FILTERS, remote: "remote" },
        count: 1,
      },
    ]);
    // two dead ends at once (search, and remote + contract): no single step helps
    expect(careersRelaxations(jobs, filters)).toEqual([]);
    expect(
      careersRelaxations(jobs, {
        ...EMPTY_CAREERS_FILTERS,
        remote: "remote",
        type: "contract",
      }).map((r) => r.label),
    ).toEqual(["Remote", "Contract"]);
  });

  it("offers nothing for a single filter: clearing is the only step", () => {
    expect(careersRelaxations(jobs, { ...EMPTY_CAREERS_FILTERS, q: "nobody" })).toEqual([]);
  });
});

describe("groupByDepartment", () => {
  it("groups in job order with the unassigned jobs last", () => {
    const groups = groupByDepartment([intern, backend, designer, sre]);
    expect(groups?.map((g) => [g.department, g.jobs.map((j) => j.slug)])).toEqual([
      ["Engineering", ["backend", "sre"]],
      ["Design", ["designer"]],
      ["", ["intern"]],
    ]);
  });

  it("is a flat list below two departments", () => {
    expect(groupByDepartment([backend, sre, intern])).toBeNull();
    expect(groupByDepartment([])).toBeNull();
  });
});
