import type { FastifyPluginAsync } from "fastify";
import { CreateLinkSchema, ListLinksQuerySchema, SlugSchema } from "../lib/schemas.js";
import { SlugTakenError, type LinkStore } from "../lib/store.js";
import { linksCreatedTotal, sendError } from "../lib/observability.js";

export interface ApiOptions {
  store: LinkStore;
}

export const apiRoutes: FastifyPluginAsync<ApiOptions> = async (app, { store }) => {
  app.get("/links", async (req, reply) => {
    const parsed = ListLinksQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return sendError(reply, 400, "invalid_query", "Invalid query parameters", parsed.error.flatten());
    }
    const links = await store.list(parsed.data.q);
    return { links };
  });

  app.post("/links", async (req, reply) => {
    const parsed = CreateLinkSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(
        reply,
        400,
        "validation_failed",
        "The link could not be created",
        parsed.error.flatten().fieldErrors,
      );
    }
    try {
      const link = await store.create(parsed.data);
      linksCreatedTotal.inc();
      req.log.info({ slug: link.slug }, "link created");
      return reply.code(201).header("location", `/api/links/${link.slug}`).send(link);
    } catch (err) {
      if (err instanceof SlugTakenError) {
        return sendError(reply, 409, "slug_taken", `go/${err.slug} already exists`);
      }
      throw err; // let the global handler log it and return a 500
    }
  });

  app.get<{ Params: { slug: string } }>("/links/:slug", async (req, reply) => {
    const slug = SlugSchema.safeParse(req.params.slug);
    if (!slug.success) return sendError(reply, 404, "not_found", "No such link");
    const link = await store.get(slug.data);
    if (!link) return sendError(reply, 404, "not_found", "No such link");
    return link;
  });

  app.delete<{ Params: { slug: string } }>("/links/:slug", async (req, reply) => {
    const slug = SlugSchema.safeParse(req.params.slug);
    if (!slug.success) return sendError(reply, 404, "not_found", "No such link");
    const removed = await store.delete(slug.data);
    if (!removed) return sendError(reply, 404, "not_found", "No such link");
    req.log.info({ slug: slug.data }, "link deleted");
    return reply.code(204).send();
  });
};
