import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { recordEvent, recordEventOncePerDay } from "./db";
import { appendCapture, dailyNoteName, isOldNote, listNotes, type Note, NoteNameError, readDailyNote, readNote } from "./notes";
import { indexNote, rebuildSearchIndex, searchNotes } from "./search";

// The API. Every route the UI calls lives under /api. /health answers once the app can serve.
// `now` is the server's clock; "today" is always the server's local date.
export function createApp(db: Database, dataDir: string, now: () => Date = () => new Date()): Hono {
  // The search index is rebuilt from the files on every start, so edits made while the app was stopped are found.
  // If it can't be built, the app doesn't start.
  rebuildSearchIndex(db, listNotes(dataDir));
  const app = new Hono();
  app.get("/health", (c) => c.text("ok"));
  app.get("/api/notes/today", (c) => c.json(readDailyNote(dataDir, now())));
  app.get("/api/note", (c) => {
    const name = c.req.query("name");
    if (!name) return c.json({ error: "name is required" }, 400);
    let note: Note | null;
    try {
      note = readNote(dataDir, name);
    } catch (err) {
      if (err instanceof NoteNameError) return c.json({ error: "not a note name" }, 400);
      throw err;
    }
    if (note === null) return c.json({ error: "no such note" }, 404);
    // Opening an old note is the bet's second signal. The note is read either way; a failed event write only logs.
    const t = now();
    try {
      if (isOldNote(note.name, t)) recordEventOncePerDay(db, "old_note_opened", note.name, dailyNoteName(t), t);
    } catch (err) {
      console.error("note opened, but its old_note_opened event was not recorded:", err);
    }
    return c.json(note);
  });
  app.get("/api/search", (c) => c.json({ results: searchNotes(db, c.req.query("q") ?? "") }));
  app.post("/api/notes/today/captures", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (typeof body?.text !== "string") return c.json({ error: "text must be a string" }, 400);
    if (body.text.trim() === "") return c.json({ error: "nothing to capture" }, 400);
    const t = now();
    const note = appendCapture(dataDir, body.text, t);
    // The note is saved. A failed event or index write must not fail the request, or a retry would capture the line twice.
    try {
      recordEvent(db, "note_captured", note.name, dailyNoteName(t), t);
    } catch (err) {
      console.error("capture saved, but its note_captured event was not recorded:", err);
    }
    try {
      indexNote(db, note);
    } catch (err) {
      console.error("capture saved, but the search index was not updated:", err);
    }
    return c.json(note);
  });
  return app;
}
