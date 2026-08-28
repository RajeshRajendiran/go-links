# go links

A small internal URL shortcut service. Create `go/oncall`, and anyone on the
network who types it lands on the right page.

Built for the "Technical Discussion Project" (Option 1) in roughly an hour.

## Run it

```sh
npm install
npm run dev        # http://localhost:3000, restarts on change
```

Other scripts:

```sh
npm test           # vitest, ~1s, no port needed
npm run typecheck
npm run build && npm start   # compiled output in dist/
```

In development the server seeds two example links so the UI isn't empty.
`PORT` and `HOST` are the only config knobs.

To get the real `go/oncall` experience (no `localhost:3000` prefix), add
`go` to `/etc/hosts` pointing at the machine and run on port 80 — or, in a
real deployment, a DNS search-domain entry. That's an ops concern, not an app
one, so it isn't automated here.

## What it does

| Route | Purpose |
|---|---|
| `GET /` | UI: create a shortcut, search/browse existing ones, delete |
| `GET /:slug` | **The product.** 302 to the target, counts the hit; unknown slugs get a "create it?" page |
| `GET /api/links?q=` | List (sorted by slug, optional substring search) |
| `POST /api/links` | Create → `201` + `Location`, `400` with per-field errors, `409` if taken |
| `GET /api/links/:slug` | Read one |
| `DELETE /api/links/:slug` | Remove → `204` |
| `GET /healthz` | Liveness |
| `GET /metrics` | Prometheus text format |

Every error response has the same shape:

```json
{ "error": { "code": "slug_taken", "message": "go/payroll already exists" }, "requestId": "…" }
```

`details` is added for validation failures (a `{ field: [messages] }` map the UI
renders inline next to the offending input).

## Layout

```
src/
  index.ts            entrypoint: config, seed data, signals, listen
  app.ts              buildApp(): plugins, hooks, error handler, routes
  routes/api.ts       JSON API
  routes/redirect.ts  GET /:slug
  lib/schemas.ts      Zod: slug + URL rules, reserved slugs
  lib/store.ts        LinkStore interface + in-memory implementation
  lib/observability.ts  metrics registry, error envelope helper
public/               UI (static, no build step)
test/                 API tests via fastify.inject()
```

`buildApp()` takes a `LinkStore` so tests construct the app with a fresh store
and never open a port.

## Assumptions

- **Trusted network, single tenant.** Anyone who can reach the service can
  create, read and delete links. No auth, no ownership, no audit trail. On a
  real internal network you'd put this behind SSO and record `createdBy`.
- **Slugs are typed by humans.** So the alphabet is small (`a-z`, `0-9`, `-`),
  input is lowercased rather than rejected for case, and whitespace is trimmed.
- **Targets are http(s) only.** Since the service redirects to whatever is
  stored, `javascript:`, `data:` and friends are rejected at validation.
- **A handful of slugs are reserved** (`api`, `metrics`, `healthz`, `assets`)
  because they'd shadow the service's own routes. Validation and routing share
  one list so they can't drift.
- **Editing a link = delete + recreate.** `PUT`/`PATCH` was an easy add but not
  needed for a first iteration; see "another day".

## Tradeoffs I chose on purpose

**302, not 301.** A 301 is cached indefinitely by browsers. If `go/oncall` is
re-pointed at a new page, users with the cached 301 keep going to the old one
and the service never sees (or counts) the request again. 302 + `Cache-Control:
no-store` costs one extra round trip per visit, which is fine for an internal
tool, and keeps the link editable and the hit count honest.

**In-memory store behind an interface.** Persistence is the obvious gap. I
chose a `LinkStore` interface with async methods and one in-memory
implementation over wiring up SQLite because (a) the storage choice is the
decision a team would want to make together, not have made for them in an
interview, and (b) native SQLite bindings are the single most common
"doesn't build on my machine" failure in a take-home. Swapping in
`better-sqlite3` or Postgres touches one file and zero routes.

**Fastify over Express/Next.** Fastify gives structured JSON logs, request IDs,
schema-friendly routing and `inject()` for tests out of the box, with almost no
ceremony. A React/Next app would have spent most of the hour on tooling for a
UI that is one form and one table.

**Plain JS for the ~150-line frontend.** The prompt asks for TypeScript and the
server is all TypeScript. Adding a bundler so the client script could also be
TypeScript would have cost more time than the type safety would buy for a
script this size. If the UI grew, that's the first thing I'd revisit (Vite, or
just `tsc` with a second `tsconfig`).

**Hit counting on the redirect path.** It's a single in-memory increment, so
it's cheap and atomic here. HEAD requests (chat apps unfurling a pasted link,
uptime probes) still get the redirect but don't count as a visit, so `hits`
stays a rough measure of humans. With a real database I'd move it off the request
path (fire-and-forget update, or a counter in Redis flushed periodically) so a
slow write can never slow down a redirect.

**No Docker / CI / auth.** Per the brief. `npm install && npm run dev` is the
whole setup, and a `Dockerfile` for a single Node process is not interesting.

## Observability

- **Request IDs.** An inbound `X-Request-Id` (from a gateway) is honoured;
  otherwise a UUID is minted. It's echoed on every response and included in
  every error body, so a user can paste it into a bug report and an operator
  can grep the logs for it.
- **Logs.** One structured JSON line per request (`reqId`, method, route,
  status, ms) via pino, plus explicit lines for create/delete/redirect/miss.
  Unhandled errors log the stack and return a generic 500 so internals never
  leak to clients.
- **Metrics.** `/metrics` exposes `http_request_duration_seconds` (by method,
  route, status), `golinks_redirects_total{outcome="hit|miss"}` and
  `golinks_links_created_total`, plus Node runtime defaults. The miss counter
  is the interesting one: a spike means people are guessing a slug that should
  exist.

## Accessibility

Real `<label>`s, `role="alert"` on field errors, `aria-live` status regions for
create/delete outcomes, `aria-invalid` on failed fields with focus moved to the
first one, visible focus rings, a semantic table with a caption, and
`prefers-reduced-motion` respected. Tested by keyboard only.

## If I had another day

Roughly in the order I'd do them:

1. **Persistence** — SQLite via `better-sqlite3` implementing `LinkStore`, with
   a `UNIQUE` constraint doing the duplicate check instead of application code.
2. **Edit in place** — `PATCH /api/links/:slug` for the URL/description, and an
   edit affordance in the UI. Right now you delete and recreate.
3. **Ownership and history** — `createdBy` from an SSO header, `updatedAt`,
   and a "who changed this and when" view. Internal tools rot when nobody knows
   whose link something is.
4. **Path pass-through** — `go/jira/PROJ-123` → target + `/PROJ-123`, which is
   the feature people ask for first once they've used go links.
5. **Frontend in TypeScript** with a tiny Vite setup, and Playwright smoke
   tests for the create → redirect flow.
6. **Rate-limit creates** and cap total links, so a misbehaving script can't
   fill memory or a database.
7. **Structured audit log of misses** so the top guessed-but-missing slugs can
   be surfaced ("12 people tried `go/vpn` this week").
