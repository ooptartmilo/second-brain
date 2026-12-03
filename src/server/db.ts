import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

// Every event the app records, named once. The server writes them and `bun run stats` reads them,
// so both import this list instead of typing the strings. `note_created` is a titled note's created date
// (architecture.md, Data); stats does not read it.
export const EVENT_TYPES = ["note_captured", "old_note_opened", "note_created"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

// Columns added to `events` after it was first created. Each is added to any database that lacks it,
// so a fresh database and one made by an earlier version end up with the same table.
const ADDED_EVENT_COLUMNS = [
  ["note", "TEXT"], // the note's id
  ["date", "TEXT"], // the local date it happened, YYYY-MM-DD
] as const;

// One SQLite file holds the app's data. Tables are created here, and schema changes
// are additive: add a table or a column, never drop or rename one.
export function openDb(path: string): Database {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path, { create: true });
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(`CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    at TEXT NOT NULL
  );`);
  const have = new Set((db.query("PRAGMA table_info(events)").all() as { name: string }[]).map((c) => c.name));
  for (const [name, type] of ADDED_EVENT_COLUMNS) {
    if (!have.has(name)) db.exec(`ALTER TABLE events ADD COLUMN ${name} ${type};`);
  }
  // The search index's copy of each note's text. Derived from the files: rebuilt on every start
  // (src/server/search.ts), so it is safe to lose.
  db.exec("CREATE TABLE IF NOT EXISTS note_text (name TEXT PRIMARY KEY, content TEXT NOT NULL);");
  return db;
}

/** Records that `type` happened to `note` on the local `date` (YYYY-MM-DD, supplied by the caller). */
export function recordEvent(db: Database, type: EventType, note: string, date: string, at = new Date()): void {
  db.query("INSERT INTO events (type, at, note, date) VALUES (?, ?, ?, ?)").run(type, at.toISOString(), note, date);
}

/** Records `type` for `note` on the local `date`, unless it was already recorded for that note that day. One statement, so it can't race itself. */
export function recordEventOncePerDay(db: Database, type: EventType, note: string, date: string, at = new Date()): void {
  db.query(
    "INSERT INTO events (type, at, note, date) SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM events WHERE type = ? AND note = ? AND date = ?)",
  ).run(type, at.toISOString(), note, date, type, note, date);
}

/** The local date of the latest `type` event for `note`, or null if there is none. */
export function lastEventDate(db: Database, type: EventType, note: string): string | null {
  const row = db.query("SELECT date FROM events WHERE type = ? AND note = ? ORDER BY id DESC LIMIT 1").get(type, note) as
    | { date: string }
    | null;
  return row?.date ?? null;
}

/** One local date's count of each event type. */
export type DayCounts = { date: string } & Record<EventType, number>;

/** Events of each type per local date, one row per given date in the same order, with 0 where none happened. */
export function dailyCounts(db: Database | null, dates: string[]): DayCounts[] {
  const rows = dates.map((date) => ({ date, ...Object.fromEntries(EVENT_TYPES.map((t) => [t, 0])) }) as DayCounts);
  if (!db) return rows;
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const found = db
    .query(`SELECT date, type, COUNT(*) AS n FROM events WHERE date IN (${dates.map(() => "?").join(",")}) GROUP BY date, type`)
    .all(...dates) as { date: string; type: string; n: number }[];
  for (const { date, type, n } of found) {
    const row = byDate.get(date);
    if (row && (EVENT_TYPES as readonly string[]).includes(type)) row[type as EventType] = n;
  }
  return rows;
}
