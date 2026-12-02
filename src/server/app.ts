import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { countEvents } from "./db";
import { appendCapture, readDailyNote } from "./notes";

// The API. Every route the UI calls lives under /api. /health answers once the app can serve.
// `now` is the server's clock; "today" is always the server's local date.
export function createApp(db: Database, dataDir: string, now: () => Date = () => new Date()): Hono {
  const app = new Hono();
  app.get("/health", (c) => c.text("ok"));
  app.get("/api/events/count", (c) => c.json(countEvents(db)));
  app.get("/api/notes/today", (c) => c.json(readDailyNote(dataDir, now())));
  app.post("/api/notes/today/captures", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (typeof body?.text !== "string") return c.json({ error: "text must be a string" }, 400);
    if (body.text.trim() === "") return c.json({ error: "nothing to capture" }, 400);
    return c.json(appendCapture(dataDir, body.text, now()));
  });
  return app;
}
