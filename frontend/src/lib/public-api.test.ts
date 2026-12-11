import { afterEach, describe, expect, it, vi } from "vitest";

// the module is server-only; the guard package throws under jsdom
vi.mock("server-only", () => ({}));

const { incoming } = vi.hoisted(() => ({
  incoming: { headers: new Headers() },
}));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(incoming.headers),
}));

import {
  BackendBusyError,
  clearKnownCompanies,
  fetchInstanceInfo,
  knownCompany,
  orBusy,
  publicApi,
  resolveJobView,
  type PublicJobDetail,
} from "./public-api";

const job = { slug: "draft-role", title: "Draft Role" } as PublicJobDetail;

describe("resolveJobView", () => {
  it("fetches once and never previews without a token", async () => {
    const fetchJob = vi.fn().mockResolvedValue(job);
    await expect(resolveJobView(fetchJob)).resolves.toEqual({
      job,
      previewing: false,
    });
    expect(fetchJob).toHaveBeenCalledTimes(1);
    expect(fetchJob).toHaveBeenCalledWith(undefined);
  });

  it("treats a live job opened with a token as the live page", async () => {
    const fetchJob = vi.fn().mockResolvedValue(job);
    await expect(resolveJobView(fetchJob, "tok")).resolves.toEqual({
      job,
      previewing: false,
    });
  });

  it("previews only when the plain lookup would 404", async () => {
    const fetchJob = vi.fn((preview?: string) =>
      Promise.resolve(preview ? job : null),
    );
    await expect(resolveJobView(fetchJob, "tok")).resolves.toEqual({
      job,
      previewing: true,
    });
  });

  it("returns no job when the token is wrong or expired", async () => {
    const fetchJob = vi.fn().mockResolvedValue(null);
    await expect(resolveJobView(fetchJob, "bad")).resolves.toEqual({
      job: null,
      previewing: false,
    });
    expect(fetchJob).toHaveBeenCalledTimes(1);
  });
});

describe("publicApi job fetch headers", () => {
  const ok = { ok: true, status: 200, json: () => Promise.resolve(job) };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends the view headers when the page says the load counts", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok);
    vi.stubGlobal("fetch", fetchMock);
    await publicApi.singleCompanyJob("draft-role", undefined, {
      "X-Ganek-View": "1",
      "X-Ganek-Source": "direct",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/v1\/public\/company\/jobs\/draft-role$/);
    expect(init.cache).toBe("no-store");
    expect(init.headers).toEqual({
      "X-Ganek-View": "1",
      "X-Ganek-Source": "direct",
    });
  });

  it("sends no view header by default (metadata, previews)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok);
    vi.stubGlobal("fetch", fetchMock);
    await publicApi.companyJob("acme", "draft-role", "tok");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(
      /\/api\/v1\/public\/companies\/acme\/jobs\/draft-role\?preview=tok$/,
    );
    expect(init.headers ?? {}).not.toHaveProperty("X-Ganek-View");
  });
});

describe("fetchInstanceInfo", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const respond = (body: unknown) =>
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue({
          ok: true,
          status: 200,
          json: () => Promise.resolve(body),
        }),
    );

  it("carries the CV size limit the apply form prints", async () => {
    respond({ mode: "multi", demo: false, cv_max_size_mb: 10 });
    await expect(fetchInstanceInfo()).resolves.toEqual({
      mode: "multi",
      demo: false,
      cvMaxSizeMb: 10,
    });
  });

  it("reports no limit when the backend names none or cannot be reached", async () => {
    respond({ mode: "single" });
    await expect(fetchInstanceInfo()).resolves.toEqual({
      mode: "single",
      demo: false,
      cvMaxSizeMb: null,
    });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    await expect(fetchInstanceInfo()).resolves.toEqual({
      mode: "single",
      demo: false,
      cvMaxSizeMb: null,
    });
  });
});

describe("server-side fetches carry the visitor's address", () => {
  const ok = { ok: true, status: 200, json: () => Promise.resolve({}) };

  afterEach(() => {
    vi.unstubAllGlobals();
    incoming.headers = new Headers();
  });

  it("forwards the first X-Forwarded-For hop the reverse proxy set", async () => {
    incoming.headers = new Headers({
      "x-forwarded-for": "203.0.113.7, 10.0.0.1",
    });
    const fetchMock = vi.fn().mockResolvedValue(ok);
    vi.stubGlobal("fetch", fetchMock);
    await publicApi.companyPage("acme");
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.headers).toEqual({ "X-Forwarded-For": "203.0.113.7" });
  });

  it("falls back to X-Real-IP and keeps the view headers alongside", async () => {
    incoming.headers = new Headers({ "x-real-ip": "198.51.100.4" });
    const fetchMock = vi.fn().mockResolvedValue(ok);
    vi.stubGlobal("fetch", fetchMock);
    await publicApi.singleCompanyJob("dev", undefined, { "X-Ganek-View": "1" });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.headers).toEqual({
      "X-Forwarded-For": "198.51.100.4",
      "X-Ganek-View": "1",
    });
  });

  it("sends no address header when the request carries none", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok);
    vi.stubGlobal("fetch", fetchMock);
    await publicApi.companyPage("acme");
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.headers).toBeUndefined();
  });
});

describe("a busy backend", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearKnownCompanies();
  });

  it("throws BackendBusyError on 429 and 5xx, a plain error otherwise", async () => {
    for (const status of [429, 500, 502, 503]) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status }));
      await expect(publicApi.companyPage("acme")).rejects.toBeInstanceOf(
        BackendBusyError,
      );
    }
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 400 }),
    );
    const plain = await publicApi.companyPage("acme").catch((e: unknown) => e);
    expect(plain).toBeInstanceOf(Error);
    expect(plain).not.toBeInstanceOf(BackendBusyError);
  });

  it("remembers the company an earlier careers fetch returned", async () => {
    const company = { slug: "acme", name: "ACME Ganek" };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ company, jobs: [] }),
      }),
    );
    expect(knownCompany("acme")).toBeNull();
    await publicApi.companyPage("acme");
    expect(knownCompany("acme")).toEqual(company);
    // single mode: the one remembered company
    expect(knownCompany()).toEqual(company);
    expect(knownCompany("other")).toBeNull();
  });

  it("orBusy swaps only the busy error for the fallback", async () => {
    const busy = () => Promise.reject(new BackendBusyError(429, "/x"));
    await expect(orBusy(busy, () => "busy")).resolves.toBe("busy");
    const broken = () => Promise.reject(new Error("boom"));
    await expect(orBusy(broken, () => "busy")).rejects.toThrow("boom");
  });
});
