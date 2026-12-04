import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";

// The markdown notes under <DATA_DIR>/notes/ are the source of truth. This module is the only
// code that touches that folder, and it only ever appends to a note or creates a new one.

export type Note = { name: string; content: string };

const pad = (n: number) => String(n).padStart(2, "0");

/** Today's daily note name, `YYYY-MM-DD`, in local time (never toISOString, which is UTC). */
export function dailyNoteName(now: Date): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** A note's created date, `YYYY-MM-DD` (architecture.md, Data): for a daily note, the date in its name; for any other
 * name, `recorded`, the date the caller found in its `note_created` event (null when it has none, e.g. made by hand). */
export function noteCreatedDate(name: string, recorded: string | null = null): string | null {
  return isDailyNoteName(name) ? name : recorded;
}

/** Whether `name` is a daily note's name: a real local date, `YYYY-MM-DD`. */
export function isDailyNoteName(name: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(name);
  // round-trip, so a name like 2026-13-45 that is not a real date is not a daily note
  return m !== null && dailyNoteName(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) === name;
}

/** Old means created more than 7 days before `today`, by local dates (architecture.md). A note with no created date is not old. */
export function isOldNote(name: string, today: Date, recorded: string | null = null): boolean {
  const created = noteCreatedDate(name, recorded);
  if (created === null) return false;
  // calendar arithmetic on local dates, so DST days and month ends are right; YYYY-MM-DD strings compare as dates
  return created < dailyNoteName(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7));
}

/** A note shown on the home screen from the past: its name and its first non-header line. */
export type Resurfaced = { name: string; line: string };

/** Up to 3 of the notes that are old on `today`, each with its first non-header line. Picked at random with the
 * local date as the seed (architecture.md): each old note is ranked by a hash of the date and its name, so the pick is
 * the same all local day and across restarts whatever order the notes come in, and a fresh draw the next day.
 * `recorded` is a note's `note_created` date, as for isOldNote. Only reads. */
export function resurfaceOldNotes(notes: Note[], today: Date, recorded: (name: string) => string | null): Resurfaced[] {
  const day = dailyNoteName(today);
  const rank = (name: string) => createHash("sha256").update(`${day}\n${name}`).digest("hex");
  return notes
    .filter((n) => isOldNote(n.name, today, recorded(n.name)))
    .map((n) => ({ note: n, rank: rank(n.name) }))
    .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0))
    .slice(0, 3)
    .map(({ note }) => ({ name: note.name, line: firstLine(note.content) }));
}

/** A note's first line that is not blank and not a `#` header, trimmed; "" when it has none. */
function firstLine(content: string): string {
  return content.split(/\r?\n/).map((l) => l.trim()).find((l) => l !== "" && !l.startsWith("#")) ?? "";
}

/** `HH:MM`, local, 24-hour. */
export function localTime(now: Date): string {
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

function notesDir(dataDir: string): string {
  return resolve(dataDir, "notes");
}

/** A note name that would resolve outside <DATA_DIR>/notes/. */
export class NoteNameError extends Error {}

/** The file for a note name. Refuses anything that is not a file directly in <DATA_DIR>/notes/. */
export function notePath(dataDir: string, name: string): string {
  const dir = notesDir(dataDir);
  const path = resolve(dir, `${name}.md`);
  if (dirname(path) !== dir) throw new NoteNameError(`Note name outside the notes folder: ${name}`);
  return path;
}

const header = (name: string) => `# ${name}\n`;

/** The note name for a title (architecture.md, Data): trimmed, with each character that is invalid in a file name on
 * Windows, macOS or Linux replaced by `-`. The one owner of this rule. Throws NoteNameError for a blank title. */
export function noteNameForTitle(title: string): string {
  const name = title.trim().replace(/[<>:"/\\|?*\x00-\x1F]/g, "-");
  if (name === "") throw new NoteNameError("A note title can't be blank");
  return name;
}

/** Two note names mean the same note when they match ignoring case, the same on every OS (architecture.md, Data).
 * The one owner of this rule. */
export function sameNoteName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** The names of the note files directly in `dir` (each `*.md` file, without `.md`), sorted. */
function noteFileNames(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && extname(e.name) === ".md")
    .map((e) => e.name.slice(0, -".md".length))
    .sort();
}

/** The name of the file a note name means: the file with exactly that name, or else the first note on disk whose name
 * is the same note by `sameNoteName`, or else `name` itself when there is none. Throws NoteNameError for a name
 * outside the notes folder, before reading anything. */
function resolveNoteName(dataDir: string, name: string): string {
  notePath(dataDir, name);
  const dir = notesDir(dataDir);
  if (!existsSync(dir)) return name;
  const names = noteFileNames(dir);
  if (names.includes(name)) return name;
  return names.find((n) => sameNoteName(n, name)) ?? name;
}

/** The note titled `title`, created first as just `# <title>` if it has no file yet, ignoring case. Never rewrites a
 * file that exists. `created` says whether this call made it. Throws NoteNameError for a title whose name is refused. */
export function createTitledNote(dataDir: string, title: string): { note: Note; created: boolean } {
  const titleName = noteNameForTitle(title);
  const name = resolveNoteName(dataDir, titleName);
  let created = name === titleName; // false when a file spelled another way already exists
  if (created) {
    mkdirSync(notesDir(dataDir), { recursive: true });
    try {
      writeFileSync(notePath(dataDir, name), header(title.trim()), { flag: "wx" }); // exclusive: fails if the file exists, even in a race
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      created = false;
    }
  }
  return { note: readNote(dataDir, name)!, created };
}

/** The note by that name as it is on disk, or null if there is none. Its name is the file's, which may differ in case
 * from `name` (resolveNoteName). Throws NoteNameError for a name outside the notes folder. Only reads. */
export function readNote(dataDir: string, requested: string): Note | null {
  const name = resolveNoteName(dataDir, requested);
  const path = notePath(dataDir, name);
  try {
    return { name, content: readFileSync(path, "utf8") };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

/** Today's note as it is on disk, or just its header if nothing has been captured yet. Never creates a file. */
export function readDailyNote(dataDir: string, now: Date): Note {
  const name = dailyNoteName(now);
  return readNote(dataDir, name) ?? { name, content: header(name) };
}

/** Every note on disk: each `*.md` file directly in <DATA_DIR>/notes/. None when the folder doesn't exist yet. Only reads. */
export function listNotes(dataDir: string): Note[] {
  const dir = notesDir(dataDir);
  if (!existsSync(dir)) return [];
  return noteFileNames(dir).map((name) => ({ name, content: readFileSync(join(dir, `${name}.md`), "utf8") }));
}

/** Appends `- HH:MM <text>` to the note `name` (today's daily note when none is given) and returns the note. Only ever
 * appends. Today's note is created with its header first; any other note that has no file is not created (following a
 * link owns that, with its created date): null, and nothing is written. `requested` is resolved to the file's name
 * ignoring case, like readNote. Throws NoteNameError for a name outside the notes folder. */
export function appendCapture(dataDir: string, text: string, now: Date, requested: string = dailyNoteName(now)): Note | null {
  const name = resolveNoteName(dataDir, requested);
  const path = notePath(dataDir, name);
  let prefix = "";
  if (!existsSync(path)) {
    if (name !== dailyNoteName(now)) return null;
    mkdirSync(notesDir(dataDir), { recursive: true });
    prefix = `${header(name)}\n`;
  } else if (!readFileSync(path, "utf8").endsWith("\n")) prefix = "\n"; // edited by hand without a final newline
  const line = `- ${localTime(now)} ${text.replace(/\r?\n/g, " ")}\n`;
  appendFileSync(path, prefix + line);
  return readNote(dataDir, name)!;
}
