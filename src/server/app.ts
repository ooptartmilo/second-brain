import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { recordEvent } from "./db";
import { appendCapture, dailyNoteName, readDailyNote } from "./notes";

// The API. Every route the UI calls lives under /api. /health answers once the app can serve.
// `now` is the server's clock; "today" is always the server's local date.
export function createApp(db: Database, dataDir: string, now: () => Date = () => new Date()): Hono {
  const app = new Hono();
  app.get("/health", (c) => c.text("ok"));
  app.get("/api/notes/today", (c) => c.json(readDailyNote(dataDir, now())));
  app.post("/api/notes/today/captures", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (typeof body?.text !== "string") return c.json({ error: "text must be a string" }, 400);
    if (body.text.trim() === "") return c.json({ error: "nothing to capture" }, 400);
    const t = now();
    const note = appendCapture(dataDir, body.text, t);
    // The note is saved. A failed event must not fail the request, or a retry would capture the line twice.
    try {
      recordEvent(db, "note_captured", note.name, dailyNoteName(t), t);
    } catch (err) {
      console.error("capture saved, but its note_captured event was not recorded:", err);
    }
    return c.json(note);
  });
  return app;
}
