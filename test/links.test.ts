import { beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { InMemoryLinkStore } from "../src/lib/store.js";

let app: ReturnType<typeof buildApp>;

beforeEach(() => {
  app = buildApp({ store: new InMemoryLinkStore(), logger: false });
});

describe("POST /api/links", () => {
  it("creates a link and normalises the slug", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/links",
      payload: { slug: "  Design-System ", url: "https://example.com/ds" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.headers.location).toBe("/api/links/design-system");
    expect(res.json()).toMatchObject({ slug: "design-system", url: "https://example.com/ds", hits: 0 });
  });

  it("rejects bad slugs and non-http URLs with field-level details", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/links",
      payload: { slug: "bad slug!", url: "javascript:alert(1)" },
    });
    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.error.code).toBe("validation_failed");
    expect(body.error.details.slug).toBeDefined();
    expect(body.error.details.url).toBeDefined();
    expect(body.requestId).toBeTruthy();
  });

  it("rejects reserved slugs", async () => {
    const res = await app.inject({ method: "POST", url: "/api/links", payload: { slug: "api", url: "https://x.io" } });
    expect(res.statusCode).toBe(400);
  });

  it("returns 409 on duplicate slug", async () => {
    const payload = { slug: "oncall", url: "https://example.com/oncall" };
    await app.inject({ method: "POST", url: "/api/links", payload });
    const res = await app.inject({ method: "POST", url: "/api/links", payload });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("slug_taken");
  });

  it("returns the consistent error shape for malformed JSON", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/links",
      headers: { "content-type": "application/json" },
      payload: "{not json",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("bad_request");
  });
});

describe("GET /:slug", () => {
  it("302-redirects and counts the hit", async () => {
    await app.inject({ method: "POST", url: "/api/links", payload: { slug: "oncall", url: "https://example.com/oncall" } });

    const res = await app.inject({ method: "GET", url: "/oncall" });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("https://example.com/oncall");
    expect(res.headers["cache-control"]).toBe("no-store");

    const link = (await app.inject({ method: "GET", url: "/api/links/oncall" })).json();
    expect(link.hits).toBe(1);
  });

  it("serves an HTML 'create it' page for unknown slugs", async () => {
    const res = await app.inject({ method: "GET", url: "/nope" });
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.body).toContain("go/nope");
    expect(res.body).toContain("/?slug=nope");
  });

  it("escapes HTML in unknown slugs", async () => {
    const res = await app.inject({ method: "GET", url: "/%3Cscript%3E" });
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain("<script>");
  });

  it("treats a trailing slash like the bare slug", async () => {
    await app.inject({ method: "POST", url: "/api/links", payload: { slug: "oncall", url: "https://example.com/oncall" } });
    const res = await app.inject({ method: "GET", url: "/oncall/" });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("https://example.com/oncall");
  });

  it("serves the HTML 404 page for multi-segment paths", async () => {
    const res = await app.inject({ method: "GET", url: "/jira/PROJ-123" });
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toContain("text/html");
  });

  it("redirects HEAD requests without counting a hit", async () => {
    await app.inject({ method: "POST", url: "/api/links", payload: { slug: "oncall", url: "https://example.com/oncall" } });
    const res = await app.inject({ method: "HEAD", url: "/oncall" });
    expect(res.statusCode).toBe(302);

    const link = (await app.inject({ method: "GET", url: "/api/links/oncall" })).json();
    expect(link.hits).toBe(0);
  });
});

describe("unknown API endpoints", () => {
  it("returns the JSON error envelope, not an HTML page", async () => {
    const res = await app.inject({ method: "GET", url: "/api/nope" });
    expect(res.statusCode).toBe(404);
    const body = res.json();
    expect(body.error.code).toBe("not_found");
    expect(body.requestId).toBeTruthy();
  });
});

describe("observability", () => {
  it("echoes an inbound X-Request-Id and mints one otherwise", async () => {
    const given = await app.inject({ method: "GET", url: "/healthz", headers: { "x-request-id": "abc-123" } });
    expect(given.headers["x-request-id"]).toBe("abc-123");

    const minted = await app.inject({ method: "GET", url: "/healthz" });
    expect(minted.headers["x-request-id"]).toMatch(/[0-9a-f-]{36}/);
  });

  it("exposes Prometheus metrics", async () => {
    await app.inject({ method: "GET", url: "/missing" });
    const res = await app.inject({ method: "GET", url: "/metrics" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('golinks_redirects_total{outcome="miss"}');
    expect(res.body).toContain("http_request_duration_seconds");
  });
});

describe("GET /api/links", () => {
  it("lists sorted by slug and filters by q", async () => {
    for (const slug of ["zeta", "alpha", "payroll"]) {
      await app.inject({ method: "POST", url: "/api/links", payload: { slug, url: `https://example.com/${slug}` } });
    }
    const all = (await app.inject({ method: "GET", url: "/api/links" })).json().links;
    expect(all.map((l: { slug: string }) => l.slug)).toEqual(["alpha", "payroll", "zeta"]);

    const filtered = (await app.inject({ method: "GET", url: "/api/links?q=pay" })).json().links;
    expect(filtered).toHaveLength(1);
  });
});
