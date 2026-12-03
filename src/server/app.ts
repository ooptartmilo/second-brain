import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { lastEventDate, recordEvent, recordEventOncePerDay } from "./db";
import { appendCapture, createTitledNote, dailyNoteName, isOldNote, listNotes, type Note, NoteNameError, readDailyNote, readNote, resurfaceOldNotes } from "./notes";
import { backlinksTo, indexNote, rebuildSearchIndex, searchNotes } from "./search";

// The API. Every route the UI calls lives under /api. /health answers once the app can serve.
// `now` is the server's clock; "today" is always the server's local date.
export function createApp(db: Database, dataDir: string, now: () => Date = () => new Date()): Hono {
  // The search index is rebuilt from the files on every start, so edits made while the app was stopped are found.
  // If it can't be built, the app doesn't start.
  rebuildSearchIndex(db, listNotes(dataDir));
  // Opening an old note is the bet's second signal, however it is opened. The note is shown either way; a failed
  // event write only logs.
  const recordIfOld = (note: Note, t: Date) => {
    try {
      if (isOldNote(note.name, t, lastEventDate(db, "note_created", note.name)))
        recordEventOncePerDay(db, "old_note_opened", note.name, dailyNoteName(t), t);
    } catch (err) {
      console.error("note opened, but its old_note_opened event was not recorded:", err);
    }
  };
  // Every note the API answers with carries its backlinks. A failed read logs and answers `backlinks: null`, so the
  // note (and a capture that already saved) still comes back.
  const withBacklinks = (note: Note) => {
    try {
      return { ...note, backlinks: backlinksTo(db, note.name) };
    } catch (err) {
      console.error("note read, but its backlinks were not read:", err);
      return { ...note, backlinks: null };
    }
  };
  const app = new Hono();
  app.get("/health", (c) => c.text("ok"));
  app.get("/api/notes/today", (c) => c.json(withBacklinks(readDailyNote(dataDir, now()))));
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
    recordIfOld(note, now());
    return c.json(withBacklinks(note));
  });
  // Following a [[link]]: the note with that title, created first as an empty note if it has no file yet.
  app.post("/api/notes", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (typeof body?.title !== "string" || body.title.trim() === "") return c.json({ error: "a link needs a title" }, 400);
    const t = now();
    let opened: { note: Note; created: boolean };
    try {
      opened = createTitledNote(dataDir, body.title);
    } catch (err) {
      if (err instanceof NoteNameError) return c.json({ error: "not a note name" }, 400);
      throw err;
    }
    const { note, created } = opened;
    if (created) {
      // The file is saved. A failed event or index write must not fail the request; following again changes nothing.
      try {
        recordEvent(db, "note_created", note.name, dailyNoteName(t), t);
      } catch (err) {
        console.error("note created, but its note_created event was not recorded:", err);
      }
      try {
        indexNote(db, note);
      } catch (err) {
        console.error("note created, but the search index was not updated:", err);
      }
    }
    recordIfOld(note, t);
    return c.json(withBacklinks(note));
  });
  // Today's notes from the past. Only reads: opening one counts through GET /api/note, like any other note.
  app.get("/api/resurfaced", (c) =>
    c.json({ notes: resurfaceOldNotes(listNotes(dataDir), now(), (name) => lastEventDate(db, "note_created", name)) }),
  );
  app.get("/api/search", (c) => c.json({ results: searchNotes(db, c.req.query("q") ?? "") }));
  // A capture goes into the note named in the body, or into today's note when no name is given.
  app.post("/api/captures", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (typeof body?.text !== "string") return c.json({ error: "text must be a string" }, 400);
    if (body.text.trim() === "") return c.json({ error: "nothing to capture" }, 400);
    if (body.name !== undefined && (typeof body.name !== "string" || body.name === "")) return c.json({ error: "not a note name" }, 400);
    const t = now();
    let note: Note | null;
    try {
      note = appendCapture(dataDir, body.text, t, body.name);
    } catch (err) {
      if (err instanceof NoteNameError) return c.json({ error: "not a note name" }, 400);
      throw err;
    }
    if (note === null) return c.json({ error: "That note no longer exists." }, 404);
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
    return c.json(withBacklinks(note));
  });
  return app;
}
