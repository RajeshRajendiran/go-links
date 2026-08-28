import { Counter, Histogram, Registry, collectDefaultMetrics } from "prom-client";
import type { FastifyReply } from "fastify";

export const registry = new Registry();
collectDefaultMetrics({ register: registry });

export const httpRequestDuration = new Histogram({
  name: "http_request_duration_seconds",
  help: "HTTP request latency by route and status",
  labelNames: ["method", "route", "status"] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1],
  registers: [registry],
});

export const redirectsTotal = new Counter({
  name: "golinks_redirects_total",
  help: "Redirects served, by outcome",
  labelNames: ["outcome"] as const, // "hit" | "miss"
  registers: [registry],
});

export const linksCreatedTotal = new Counter({
  name: "golinks_links_created_total",
  help: "Links created",
  registers: [registry],
});

/**
 * Every error the API returns has the same shape, so clients (and the UI)
 * only need one error-handling path. requestId lets a user paste it into a
 * bug report and lets an operator grep the logs.
 */
export interface ApiError {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  requestId: string;
}

export function sendError(
  reply: FastifyReply,
  status: number,
  code: string,
  message: string,
  details?: unknown,
): FastifyReply {
  const body: ApiError = {
    error: { code, message, ...(details !== undefined ? { details } : {}) },
    requestId: reply.request.id,
  };
  return reply.code(status).send(body);
}
