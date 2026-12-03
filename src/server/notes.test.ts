import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { appendCapture, isOldNote, listNotes, NoteNameError, notePath, readDailyNote, readNote } from "./notes";

let dir: string;
const now = new Date(2026, 10, 12, 9, 5); // local time
const file = () => join(dir, "notes", "2026-11-12.md");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "notes-test-"));
});

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone; // deleting TZ would not switch the zone back

afterEach(() => {
  process.env.TZ = zone;
  rmSync(dir, { recursive: true, force: true });
});

test("the first capture creates today's note with its header, in local date and time", () => {
  // bun test runs in UTC, where local and UTC agree. Kiritimati is UTC+14: local 09:05 on the 12th is 19:05 on the 11th in UTC.
  process.env.TZ = "Pacific/Kiritimati";
  appendCapture(dir, "hello", new Date(2026, 10, 12, 9, 5));
  expect(readFileSync(file(), "utf8")).toBe("# 2026-11-12\n\n- 09:05 hello\n");
});

test("captures append, and what was in the note stays byte for byte", () => {
  appendCapture(dir, "one", now);
  const before = readFileSync(file(), "utf8");
  const note = appendCapture(dir, "two", new Date(2026, 10, 12, 23, 59));
  expect(note.content).toBe(`${before}- 23:59 two\n`);
  expect(readFileSync(file(), "utf8")).toBe(note.content);
});

test("a note edited by hand without a final newline keeps its last line", () => {
  mkdirSync(join(dir, "notes"));
  writeFileSync(file(), "# 2026-11-12\n\nmy own words");
  appendCapture(dir, "hello", now);
  expect(readFileSync(file(), "utf8")).toBe("# 2026-11-12\n\nmy own words\n- 09:05 hello\n");
});

test("a capture with newlines stays one line", () => {
  appendCapture(dir, "a\nb\r\nc", now);
  expect(readFileSync(file(), "utf8")).toBe("# 2026-11-12\n\n- 09:05 a b c\n");
});

test("reading a note that does not exist yet shows its header and creates nothing", () => {
  expect(readDailyNote(dir, now)).toEqual({ name: "2026-11-12", content: "# 2026-11-12\n" });
  expect(existsSync(join(dir, "notes"))).toBe(false);
});

test("note paths outside the notes folder are refused", () => {
  expect(notePath(dir, "2026-11-12")).toBe(resolve(dir, "notes", "2026-11-12.md"));
  expect(() => notePath(dir, "../evil")).toThrow(NoteNameError);
  expect(() => notePath(dir, "sub/evil")).toThrow(NoteNameError);
  expect(() => notePath(dir, resolve(dir, "evil"))).toThrow(NoteNameError);
});

test("readNote returns a note's exact text", () => {
  mkdirSync(join(dir, "notes"));
  const text = "# 2026-11-12\r\n\r\nmy own words"; // edited by hand: CRLF, no final newline
  writeFileSync(file(), text);
  expect(readNote(dir, "2026-11-12")).toEqual({ name: "2026-11-12", content: text });
});

test("readNote returns null for a note that does not exist, and creates nothing", () => {
  expect(readNote(dir, "2020-01-01")).toBeNull();
  expect(existsSync(join(dir, "notes"))).toBe(false);
});

test("readNote refuses names outside the notes folder, without reading them", () => {
  writeFileSync(join(dir, "secret.md"), "secret");
  writeFileSync(join(dir, "app.db.md"), "secret");
  for (const name of ["../secret", "../app.db", "sub/x", resolve(dir, "secret")]) {
    expect(() => readNote(dir, name)).toThrow(NoteNameError);
  }
});

test("listNotes returns every .md note in the notes folder with its content, and nothing else", () => {
  mkdirSync(join(dir, "notes", "sub.md"), { recursive: true }); // a folder, not a note
  writeFileSync(join(dir, "notes", "2026-11-12.md"), "# 2026-11-12\n");
  writeFileSync(join(dir, "notes", "Recipes.md"), "# Recipes\n");
  writeFileSync(join(dir, "notes", "todo.txt"), "not a note");
  const found = listNotes(dir).sort((a, b) => a.name.localeCompare(b.name));
  expect(found).toEqual([
    { name: "2026-11-12", content: "# 2026-11-12\n" },
    { name: "Recipes", content: "# Recipes\n" },
  ]);
});

test("listNotes returns no notes when the notes folder doesn't exist yet", () => {
  expect(listNotes(dir)).toEqual([]);
});

test("a note is old when created more than 7 local days before today; only daily names have a created date", () => {
  const today = new Date(2026, 10, 20, 12, 0);
  expect(isOldNote("2026-11-12", today)).toBe(true); // 8 days
  expect(isOldNote("2026-11-13", today)).toBe(false); // 7 days
  expect(isOldNote("2026-11-14", today)).toBe(false); // 6 days
  expect(isOldNote("Ideas", today)).toBe(false);
  expect(isOldNote("2026-13-45", today)).toBe(false);
  const december = new Date(2026, 11, 3, 12, 0); // across a month end
  expect(isOldNote("2026-11-25", december)).toBe(true);
  expect(isOldNote("2026-11-26", december)).toBe(false);
});
