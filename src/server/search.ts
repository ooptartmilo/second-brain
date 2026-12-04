import type { Database } from "bun:sqlite";
import { splitLinks } from "../links";
import { isDailyNoteName, type Note, noteNameForTitle, sameNoteName } from "./notes";

// The search index: the note_text table, a copy of each note's text taken from the files.
// This module is the only code that reads or writes it, and the one place the matching rule lives.
// It also answers backlinks from the same copy, so they are as fresh as search: rebuilt on start, updated on each write.

/** A note that matched, and every one of its lines that did, trimmed, in file order. */
export type SearchResult = { name: string; lines: string[] };

/** Replaces the whole index with `notes`, so text removed in an editor, or a deleted file, leaves it. */
export function rebuildSearchIndex(db: Database, notes: Note[]): void {
  const insert = db.query("INSERT INTO note_text (name, content) VALUES (?, ?)");
  db.transaction(() => {
    db.exec("DELETE FROM note_text");
    for (const n of notes) insert.run(n.name, n.content);
  })();
}

/** Puts one note's current text in the index. */
export function indexNote(db: Database, note: Note): void {
  db.query(
    "INSERT INTO note_text (name, content) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET content = excluded.content",
  ).run(note.name, note.content);
}

/**
 * Every note containing `query` (trimmed, case-insensitive substring), with every matching line. A `# ` header line
 * counts only when it is the only match in a titled note, so a daily note is never found by its date header alone.
 * Daily notes come first, newest first, then titled notes by name. An empty query matches nothing. Matching is done
 * here in JS, not with SQL LIKE, because LIKE folds case only for ASCII letters.
 */
export function searchNotes(db: Database, query: string): SearchResult[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [];
  const rows = db.query("SELECT name, content FROM note_text").all() as Note[];
  const found: (SearchResult & { daily: boolean })[] = [];
  for (const { name, content } of rows) {
    const daily = isDailyNoteName(name);
    const matching = content.split(/\r?\n/).filter((l) => l.toLowerCase().includes(q)).map((l) => l.trim());
    const body = matching.filter((l) => !l.startsWith("# ")); // a header, by the same rule the screen styles titles
    const lines = body.length > 0 || daily ? body : matching;
    if (lines.length > 0) found.push({ name, lines, daily });
  }
  return found
    .sort((a, b) => {
      if (a.daily !== b.daily) return a.daily ? -1 : 1;
      return a.daily ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name);
    })
    .map(({ name, lines }) => ({ name, lines }));
}

/**
 * The names of the notes whose text links to the note called `name`, each once, newest daily notes first.
 * A link counts when following it would open this note: its title goes through notes.ts's title-to-name rule, and
 * the name it gives is the same note by notes.ts's same-note rule (so `[[python]]` counts for `Python`).
 */
export function backlinksTo(db: Database, name: string): string[] {
  const rows = db.query("SELECT name, content FROM note_text ORDER BY name DESC").all() as Note[];
  return rows
    .filter((row) => splitLinks(row.content).some((s) => "link" in s && sameNoteName(noteNameForTitle(s.link), name)))
    .map((row) => row.name);
}
