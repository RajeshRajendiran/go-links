import type { FastifyPluginAsync } from "fastify";
import { SlugSchema } from "../lib/schemas.js";
import type { LinkStore } from "../lib/store.js";
import { redirectsTotal } from "../lib/observability.js";

export interface RedirectOptions {
  store: LinkStore;
}

/**
 * GET /:slug
 *
 * 302 (temporary) on purpose: a 301 is cached aggressively by browsers, so
 * if someone re-points go/oncall to a new page, users with a cached 301
 * would keep landing on the old one and we'd lose the hit count.
 *
 * Unknown slugs get a small HTML page instead of bare JSON, because the person
 * hitting this is a human in a browser who probably wants to create the link.
 */
export const redirectRoutes: FastifyPluginAsync<RedirectOptions> = async (app, { store }) => {
  app.get<{ Params: { slug: string } }>("/:slug", async (req, reply) => {
    const parsed = SlugSchema.safeParse(req.params.slug);
    const slug = parsed.success ? parsed.data : req.params.slug;
    // HEAD requests (link unfurlers, uptime probes) still redirect but don't
    // count as a visit, so `hits` stays a measure of humans.
    const isHead = req.method === "HEAD";
    const link = parsed.success ? (isHead ? await store.get(slug) : await store.recordHit(slug)) : undefined;

    if (!link) {
      redirectsTotal.inc({ outcome: "miss" });
      req.log.info({ slug }, "redirect miss");
      return reply
        .code(404)
        .type("text/html; charset=utf-8")
        .send(notFoundPage(slug, parsed.success));
    }

    redirectsTotal.inc({ outcome: "hit" });
    req.log.info({ slug, target: link.url }, "redirect");
    return reply.header("cache-control", "no-store").redirect(link.url, 302);
  });
};

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Also used by the app-level not-found handler so every browser-facing 404 looks the same. */
export function notFoundPage(slug: string, validSlug: boolean): string {
  const safe = escapeHtml(slug);
  const createLink = validSlug ? `/?slug=${encodeURIComponent(slug)}` : "/";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>go/${safe} doesn't exist</title>
  <link rel="stylesheet" href="/assets/style.css">
</head>
<body>
  <main class="wrap">
    <p class="eyebrow">go links</p>
    <h1><span class="mono">go/${safe}</span> doesn't exist yet</h1>
    <p>${validSlug ? "Nobody has created it. You can be the first." : "That isn't a valid shortcut name — use lowercase letters, digits and hyphens."}</p>
    <p><a class="button" href="${createLink}">${validSlug ? `Create go/${safe}` : "Browse shortcuts"}</a></p>
  </main>
</body>
</html>`;
}
