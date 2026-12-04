import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { readdirSync } from "node:fs";
import {
  appendCapture,
  createTitledNote,
  isOldNote,
  listNotes,
  noteCreatedDate,
  NoteNameError,
  noteNameForTitle,
  notePath,
  sameNoteName,
  readDailyNote,
  readNote,
  resurfaceOldNotes,
} from "./notes";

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
  expect(note!.content).toBe(`${before}- 23:59 two\n`);
  expect(readFileSync(file(), "utf8")).toBe(note!.content);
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

const titled = () => join(dir, "notes", "Some Title.md");

test("a capture into a titled note appends the same line after its text, which stays byte for byte", () => {
  createTitledNote(dir, "Some Title");
  const before = readFileSync(titled(), "utf8");
  const note = appendCapture(dir, "see [[Other]]", now, "Some Title");
  expect(note).toEqual({ name: "Some Title", content: `${before}- 09:05 see [[Other]]\n` });
  expect(readFileSync(titled(), "utf8")).toBe(note!.content);
  expect(existsSync(file())).toBe(false); // not into today's note
});

test("a capture into a titled note with no file returns null and creates nothing", () => {
  expect(appendCapture(dir, "hello", now, "Some Title")).toBeNull();
  expect(existsSync(join(dir, "notes"))).toBe(false);
});

test("a capture into a name outside the notes folder is refused and writes nothing", () => {
  expect(() => appendCapture(dir, "hello", now, "../evil")).toThrow(NoteNameError);
  expect(readdirSync(dir)).toEqual([]);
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
  // the 8/7/6-day boundary in a time zone is proven by the app tests; this one covers what they don't
  const december = new Date(2026, 11, 3, 12, 0); // across a month end
  expect(isOldNote("2026-11-25", december)).toBe(true);
  expect(isOldNote("2026-11-26", december)).toBe(false);
  // both sort before the cutoff as strings, so only having no created date keeps them from counting
  expect(isOldNote("1 Ideas", december)).toBe(false);
  expect(isOldNote("2026-02-30", december)).toBe(false);
});

test("a title's note name has each character invalid in a file name replaced by -", () => {
  expect(noteNameForTitle("  a<b>c:d\"e/f\\g|h?i*j\u0001k  ")).toBe("a-b-c-d-e-f-g-h-i-j-k");
  expect(noteNameForTitle("Some Title")).toBe("Some Title");
  expect(() => noteNameForTitle("  ")).toThrow(NoteNameError);
});

test("a titled note is created with only its header, and creating it again changes nothing", () => {
  const path = join(dir, "notes", "Some Title.md");
  expect(createTitledNote(dir, "Some Title")).toEqual({ note: { name: "Some Title", content: "# Some Title\n" }, created: true });
  expect(readFileSync(path, "utf8")).toBe("# Some Title\n");
  expect(createTitledNote(dir, " Some Title ")).toEqual({ note: { name: "Some Title", content: "# Some Title\n" }, created: false });
  expect(readFileSync(path, "utf8")).toBe("# Some Title\n");
});

test("a titled note that already exists is left as it is", () => {
  mkdirSync(join(dir, "notes"));
  writeFileSync(join(dir, "notes", "Recipes.md"), "my own words");
  expect(createTitledNote(dir, "Recipes")).toEqual({ note: { name: "Recipes", content: "my own words" }, created: false });
  expect(readFileSync(join(dir, "notes", "Recipes.md"), "utf8")).toBe("my own words");
});

test("a title that tries to leave the notes folder makes a note inside it", () => {
  const { note } = createTitledNote(dir, "../../evil");
  expect(note.name).toBe("..-..-evil");
  expect(readFileSync(join(dir, "notes", "..-..-evil.md"), "utf8")).toBe("# ../../evil\n");
  expect(readdirSync(dir)).toEqual(["notes"]);
});

test("a titled note's created date is the recorded one; a daily note's is its name", () => {
  expect(noteCreatedDate("Some Title", "2026-11-01")).toBe("2026-11-01");
  expect(noteCreatedDate("Some Title")).toBeNull();
  expect(noteCreatedDate("2026-11-12", "2026-11-01")).toBe("2026-11-12");
  const december = new Date(2026, 11, 3, 12, 0);
  expect(isOldNote("Some Title", december, "2026-11-25")).toBe(true);
  expect(isOldNote("Some Title", december, "2026-11-26")).toBe(false);
});

// Note names match ignoring case on every OS. These tests write exact-case files, so they mean the same on a
// case-sensitive file system (Linux CI) as on Windows and macOS.
const writeTitled = (name: string, content = `# ${name}\n`) => {
  mkdirSync(join(dir, "notes"), { recursive: true });
  writeFileSync(join(dir, "notes", `${name}.md`), content);
};

test("two note names are the same note when they match ignoring case", () => {
  expect(sameNoteName("Python", "PYTHON")).toBe(true);
  expect(sameNoteName("Python", "Pythons")).toBe(false);
});

test("a note opened by another spelling has the name of its file on disk", () => {
  writeTitled("Python");
  expect(readNote(dir, "python")).toEqual({ name: "Python", content: "# Python\n" });
  expect(readNote(dir, "PYTHON")).toEqual({ name: "Python", content: "# Python\n" });
});

test("following a link spelled another way opens the note that exists, and writes no second file", () => {
  writeTitled("Python", "my own words");
  expect(createTitledNote(dir, "python")).toEqual({ note: { name: "Python", content: "my own words" }, created: false });
  expect(readdirSync(join(dir, "notes"))).toEqual(["Python.md"]);
});

test("a capture into a note spelled another way appends to its file", () => {
  writeTitled("Python");
  expect(appendCapture(dir, "loops", now, "python")).toEqual({ name: "Python", content: "# Python\n- 09:05 loops\n" });
  expect(readdirSync(join(dir, "notes"))).toEqual(["Python.md"]);
});

test("when files differ only in case, a name opens the file it matches exactly", () => {
  writeTitled("Python");
  writeTitled("python");
  if (readdirSync(join(dir, "notes")).length < 2) return; // the file system folds case: there is only one file
  expect(readNote(dir, "python")?.name).toBe("python");
  expect(readNote(dir, "Python")?.name).toBe("Python");
});

const daily = (name: string, body = "- 09:00 old thought\n") => ({ name, content: `# ${name}\n\n${body}` });
const none = () => null;

test("resurfacing picks at most 3 notes, all old, the same for the same day whatever order they come in", () => {
  const old = Array.from({ length: 10 }, (_, i) => daily(`2026-10-${String(i + 10).padStart(2, "0")}`));
  const recent = [daily("2026-11-05"), daily("2026-11-12")];
  const picked = resurfaceOldNotes([...recent, ...old], now, none);
  expect(picked).toHaveLength(3);
  for (const p of picked) expect(old.map((n) => n.name)).toContain(p.name);
  expect(resurfaceOldNotes([...old].reverse().concat(recent), new Date(2026, 10, 12, 23, 59), none)).toEqual(picked);
});

test("a resurfaced note shows its first line that is neither blank nor a header, or nothing", () => {
  const notes = [
    daily("2026-10-01", "\n  ## Sub\n  - 09:00 first  \r\n- 10:00 second\n"),
    { name: "2026-10-02", content: "# 2026-10-02\n" },
  ];
  expect(resurfaceOldNotes(notes, now, none).sort((a, b) => a.name.localeCompare(b.name))).toEqual([
    { name: "2026-10-01", line: "- 09:00 first" },
    { name: "2026-10-02", line: "" },
  ]);
});

test("a titled note resurfaces when created more than 7 days ago, not when created today or with no created date", () => {
  const notes = ["Long Ago", "Made Today", "By Hand"].map((name) => ({ name, content: `# ${name}\n\n- 09:00 x\n` }));
  const recorded = (name: string) => ({ "Long Ago": "2026-11-02", "Made Today": "2026-11-12" })[name] ?? null;
  expect(resurfaceOldNotes(notes, now, recorded)).toEqual([{ name: "Long Ago", line: "- 09:00 x" }]);
});
