import Fastify, { LogController, type FastifyError, type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { apiRoutes } from "./routes/api.js";
import { notFoundPage, redirectRoutes } from "./routes/redirect.js";
import { SlugSchema } from "./lib/schemas.js";
import type { LinkStore } from "./lib/store.js";
import { httpRequestDuration, registry, sendError } from "./lib/observability.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface AppOptions {
  store: LinkStore;
  logger?: boolean | object;
}

/**
 * buildApp is separated from index.ts so tests can spin up the app with an
 * in-memory store and use fastify.inject() without opening a port.
 */
export function buildApp({ store, logger = true }: AppOptions): FastifyInstance {
  const app = Fastify({
    logger,
    // Honour an inbound X-Request-Id (from a proxy/gateway) so one ID follows
    // the request across services; otherwise mint one.
    requestIdHeader: "x-request-id",
    genReqId: () => randomUUID(),
    // go/oncall/ should behave like go/oncall — people paste these around.
    ignoreTrailingSlash: true,
    // Suppress the default two-lines-per-request logging; we emit one structured line in onResponse.
    logController: new LogController({ disableRequestLogging: true }),
  });

  // Echo the request ID so users/clients can report it.
  app.addHook("onSend", async (req, reply, payload) => {
    reply.header("x-request-id", req.id);
    return payload;
  });

  // One log line + one histogram sample per request.
  app.addHook("onResponse", async (req, reply) => {
    const route = req.routeOptions.url ?? "unmatched";
    const seconds = reply.elapsedTime / 1000;
    httpRequestDuration.observe({ method: req.method, route, status: String(reply.statusCode) }, seconds);
    req.log.info(
      { method: req.method, url: req.url, route, status: reply.statusCode, ms: Math.round(reply.elapsedTime) },
      "request",
    );
  });

  app.setErrorHandler((err: FastifyError, req, reply) => {
    // Fastify raises these for malformed JSON bodies etc.
    const status = typeof err.statusCode === "number" ? err.statusCode : 500;
    if (status >= 500) {
      req.log.error({ err }, "unhandled error");
      return sendError(reply, 500, "internal_error", "Something went wrong. Include the requestId when reporting this.");
    }
    return sendError(reply, status, "bad_request", err.message);
  });

  app.get("/healthz", async () => ({ status: "ok" }));

  app.get("/metrics", async (_req, reply) => {
    reply.type(registry.contentType);
    return registry.metrics();
  });

  app.register(fastifyStatic, {
    root: path.join(__dirname, "..", "public"),
    prefix: "/assets/",
    index: false,
  });
  app.get("/", (_req, reply) => reply.sendFile("index.html"));

  app.register(apiRoutes, { prefix: "/api", store });
  app.register(redirectRoutes, { store });

  // Anything no route matched: multi-segment paths (go/jira/PROJ-123), unknown
  // API endpoints, missing assets. API callers get the JSON envelope; everyone
  // else gets the same "create it?" page as a single-segment miss.
  app.setNotFoundHandler((req, reply) => {
    if (req.url === "/api" || req.url.startsWith("/api/")) {
      return sendError(reply, 404, "not_found", "No such endpoint");
    }
    let path = req.url.split("?")[0] ?? "";
    try {
      path = decodeURIComponent(path);
    } catch {
      // leave it encoded; it's only displayed (escaped) on the 404 page
    }
    const slug = path.replace(/^\/+|\/+$/g, "");
    const parsed = SlugSchema.safeParse(slug);
    return reply
      .code(404)
      .type("text/html; charset=utf-8")
      .send(notFoundPage(parsed.success ? parsed.data : slug, parsed.success));
  });

  return app;
}
