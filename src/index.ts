import { buildApp } from "./app.js";
import { InMemoryLinkStore } from "./lib/store.js";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";

const store = new InMemoryLinkStore();

// A couple of seed links so the UI isn't empty on first run. Dev-only.
if (process.env.NODE_ENV !== "production") {
  await store.create({ slug: "oncall", url: "https://example.com/oncall", description: "Who's on call this week" });
  await store.create({ slug: "design-system", url: "https://example.com/design", description: "Component library docs" });
}

const app = buildApp({
  store,
  logger: process.env.NODE_ENV === "production" ? true : { transport: undefined, level: "info" },
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    app.log.info({ signal }, "shutting down");
    await app.close();
    process.exit(0);
  });
}

try {
  await app.listen({ port, host });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
