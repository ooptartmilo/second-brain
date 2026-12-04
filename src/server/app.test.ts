import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { createApp } from "./app";
import { formatStats, lastDays } from "../../scripts/stats";
import { dailyCounts, openDb, recordEvent } from "./db";

let dir: string;
let db: Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "app-test-"));
  db = openDb(join(dir, "app.db"));
});

afterEach(() => {
  db.close(); // close before deleting: Windows refuses to delete an open file
  rmSync(dir, { recursive: true, force: true });
});

test("health answers ok", async () => {
  const res = await createApp(db, dir).request("/health");
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("ok");
});

const at = () => new Date(2026, 10, 12, 9, 5); // fixed local time, so the tests can't flake at midnight
const capture = (app: ReturnType<typeof createApp>, body: unknown) =>
  app.request("/api/captures", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

test("a capture is returned at once and shows in today's note", async () => {
  const app = createApp(db, dir, at);
  const res = await capture(app, { text: "hello" });
  expect(res.status).toBe(200);
  const note = { name: "2026-11-12", content: "# 2026-11-12\n\n- 09:05 hello\n", backlinks: [] };
  expect(await res.json()).toEqual(note);
  expect(await (await app.request("/api/notes/today")).json()).toEqual(note);
});

test("today's note is read back from the file after a restart", async () => {
  await capture(createApp(db, dir, at), { text: "before restart" });
  db.close();
  db = openDb(join(dir, "app.db"));
  const note = await (await createApp(db, dir, at).request("/api/notes/today")).json();
  expect(note.content).toContain("- 09:05 before restart\n");
  expect(readFileSync(join(dir, "notes", "2026-11-12.md"), "utf8")).toBe(note.content);
});

test("a capture without string text is refused", async () => {
  expect((await capture(createApp(db, dir, at), { text: 42 })).status).toBe(400);
});

test("an empty or whitespace-only capture is not saved", async () => {
  const app = createApp(db, dir, at);
  expect((await capture(app, { text: "" })).status).toBe(400);
  expect((await capture(app, { text: "  \n\t " })).status).toBe(400);
  expect(existsSync(join(dir, "notes", "2026-11-12.md"))).toBe(false);
});

test("a write that errors is reported as a failure, not a save", async () => {
  // a folder where the note should be: writing it throws, on every OS
  mkdirSync(join(dir, "notes", "2026-11-12.md"), { recursive: true });
  expect((await capture(createApp(db, dir, at), { text: "lost?" })).status).toBe(500); // Hono logs the error to stderr
});

test("each capture adds 1 to today's note_captured, by local date", async () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone; // deleting TZ would not switch the zone back
  // bun test runs in UTC, where local and UTC dates agree. In Los Angeles, 23:30 on the 12th is the 13th in UTC.
  process.env.TZ = "America/Los_Angeles";
  try {
    const app = createApp(db, dir, () => new Date(2026, 10, 12, 23, 30));
    await capture(app, { text: "one" });
    expect(dailyCounts(db, ["2026-11-12"])).toEqual([{ date: "2026-11-12", note_captured: 1, old_note_opened: 0, note_created: 0 }]);
    await capture(app, { text: "two" });
    expect(dailyCounts(db, ["2026-11-12"])).toEqual([{ date: "2026-11-12", note_captured: 2, old_note_opened: 0, note_created: 0 }]);
  } finally {
    process.env.TZ = zone;
  }
});

test("a capture still succeeds, and logs, when its event can't be recorded", async () => {
  const app = createApp(db, dir, at);
  db.close(); // recording the event now throws
  const logged = spyOn(console, "error").mockImplementation(() => {});
  try {
    const res = await capture(app, { text: "kept" });
    expect(res.status).toBe(200);
    expect(readFileSync(join(dir, "notes", "2026-11-12.md"), "utf8")).toBe("# 2026-11-12\n\n- 09:05 kept\n");
    expect(logged).toHaveBeenCalled();
  } finally {
    logged.mockRestore();
    db = openDb(join(dir, "app.db")); // so afterEach has an open handle to close
  }
});

test("a database made before events had a note and date gains them, keeping old rows uncounted", () => {
  db.close();
  const path = join(dir, "old.db");
  const old = new Database(path, { create: true });
  old.exec("CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, at TEXT NOT NULL);");
  old.query("INSERT INTO events (type, at) VALUES ('note_captured', ?)").run(new Date().toISOString());
  old.close();
  db = openDb(path);
  recordEvent(db, "note_captured", "2026-11-12", "2026-11-12");
  expect(dailyCounts(db, ["2026-11-12"])).toEqual([{ date: "2026-11-12", note_captured: 1, old_note_opened: 0, note_created: 0 }]);
});

test("a note opens by name with its full text", async () => {
  const app = createApp(db, dir, at);
  await capture(app, { text: "hello" });
  const res = await app.request("/api/note?name=2026-11-12");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ name: "2026-11-12", content: "# 2026-11-12\n\n- 09:05 hello\n", backlinks: [] });
});

test("a note that does not exist answers 404", async () => {
  const res = await createApp(db, dir, at).request("/api/note?name=2020-01-01");
  expect(res.status).toBe(404);
  expect(typeof (await res.json()).error).toBe("string");
});

test("a note name outside the notes folder is refused and nothing outside is read", async () => {
  const app = createApp(db, dir, at);
  writeFileSync(join(dir, "secret.md"), "the secret");
  writeFileSync(join(dir, "app.db.md"), "the secret");
  for (const name of ["../secret", "..%2Fsecret","../app.db", encodeURIComponent(join(dir, "secret"))]) {
    const res = await app.request(`/api/note?name=${name}`);
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain("the secret");
  }
});

test("opening a note without a name is refused", async () => {
  const app = createApp(db, dir, at);
  expect((await app.request("/api/note")).status).toBe(400);
  expect((await app.request("/api/note?name=")).status).toBe(400);
});

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone; // deleting TZ would not switch the zone back
const writeNote = (name: string) => {
  mkdirSync(join(dir, "notes"), { recursive: true });
  writeFileSync(join(dir, "notes", `${name}.md`), `# ${name}\n\n- 09:00 old thought\n`);
};
const opened = (date: string) => dailyCounts(db, [date])[0]?.old_note_opened;

test("opening an 8-day-old note records old_note_opened with its name and today's local date", async () => {
  // Kiritimati is UTC+14: 00:30 on the 20th is still the 19th in UTC, where the note would be only 7 days old.
  process.env.TZ = "Pacific/Kiritimati";
  try {
    writeNote("2026-11-12");
    const res = await createApp(db, dir, () => new Date(2026, 10, 20, 0, 30)).request("/api/note?name=2026-11-12");
    expect(res.status).toBe(200);
    expect(db.query("SELECT type, note, date FROM events").all()).toEqual([
      { type: "old_note_opened", note: "2026-11-12", date: "2026-11-20" },
    ]);
  } finally {
    process.env.TZ = zone;
  }
});

test("opening a 7-day-old or 6-day-old note records nothing", async () => {
  // In Los Angeles, 23:30 on the 20th is the 21st in UTC, where the 7-day-old note would look 8 days old.
  process.env.TZ = "America/Los_Angeles";
  try {
    writeNote("2026-11-13");
    writeNote("2026-11-14");
    const app = createApp(db, dir, () => new Date(2026, 10, 20, 23, 30));
    expect((await app.request("/api/note?name=2026-11-13")).status).toBe(200);
    expect((await app.request("/api/note?name=2026-11-14")).status).toBe(200);
    expect([opened("2026-11-20"), opened("2026-11-21")]).toEqual([0, 0]);
  } finally {
    process.env.TZ = zone;
  }
});

test("an old note counts once per day: again the same day adds nothing, the next day adds 1", async () => {
  writeNote("2026-11-12");
  const day1 = createApp(db, dir, () => new Date(2026, 10, 20, 9, 0));
  await day1.request("/api/note?name=2026-11-12");
  await day1.request("/api/note?name=2026-11-12");
  expect(opened("2026-11-20")).toBe(1);
  await createApp(db, dir, () => new Date(2026, 10, 21, 9, 0)).request("/api/note?name=2026-11-12");
  expect(opened("2026-11-20")).toBe(1);
  expect(opened("2026-11-21")).toBe(1);
});

test("an old note still opens, and logs, when its event can't be recorded", async () => {
  writeNote("2026-11-12");
  const app = createApp(db, dir, () => new Date(2026, 10, 20, 9, 0));
  db.close(); // recording the event now throws
  const logged = spyOn(console, "error").mockImplementation(() => {});
  try {
    const res = await app.request("/api/note?name=2026-11-12");
    expect(res.status).toBe(200);
    expect((await res.json()).name).toBe("2026-11-12");
    expect(logged).toHaveBeenCalled();
  } finally {
    logged.mockRestore();
    db = openDb(join(dir, "app.db")); // so afterEach has an open handle to close
  }
});

test("bun run stats shows an opened old note in today's old_opened and the summary line", async () => {
  const today = new Date(2026, 10, 20, 9, 0);
  writeNote("2026-11-12");
  await createApp(db, dir, () => today).request("/api/note?name=2026-11-12");
  const lines = formatStats(dailyCounts(db, lastDays(today))).split("\n");
  expect(lines[14]).toBe("2026-11-20  0         1");
  expect(lines[16]).toBe("old_opened  total=1 days_with_any=1/14");
});

const follow = (app: ReturnType<typeof createApp>, title: unknown) =>
  app.request("/api/notes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
const createdRows = () => db.query("SELECT note, date FROM events WHERE type = 'note_created'").all();

test("following a link to a missing note creates it with its header and records today's local date", async () => {
  // In Los Angeles, 23:30 on the 12th is the 13th in UTC.
  process.env.TZ = "America/Los_Angeles";
  try {
    const res = await follow(createApp(db, dir, () => new Date(2026, 10, 12, 23, 30)), "Some Title");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: "Some Title", content: "# Some Title\n", backlinks: [] });
    expect(readFileSync(join(dir, "notes", "Some Title.md"), "utf8")).toBe("# Some Title\n");
    expect(createdRows()).toEqual([{ note: "Some Title", date: "2026-11-12" }]);
  } finally {
    process.env.TZ = zone;
  }
});

test("following a link twice changes neither the file nor its created date", async () => {
  await follow(createApp(db, dir, at), "Some Title");
  const res = await follow(createApp(db, dir, () => new Date(2026, 10, 13, 9, 0)), "Some Title");
  expect(await res.json()).toEqual({ name: "Some Title", content: "# Some Title\n", backlinks: [] });
  expect(readFileSync(join(dir, "notes", "Some Title.md"), "utf8")).toBe("# Some Title\n");
  expect(createdRows()).toEqual([{ note: "Some Title", date: "2026-11-12" }]);
});

test("a link without a string title, or with a blank one, is refused", async () => {
  const app = createApp(db, dir, at);
  for (const title of [undefined, 42, "", "   "]) expect((await follow(app, title)).status).toBe(400);
  expect(existsSync(join(dir, "notes"))).toBe(false);
});

test("a note made by following a link is found by search at once", async () => {
  const app = createApp(db, dir, at);
  await follow(app, "Some Title");
  expect(await (await app.request("/api/search?q=some title")).json()).toEqual({
    results: [{ name: "Some Title", lines: ["# Some Title"] }],
  });
});

test("a titled note created 8 days ago counts as an old note opened", async () => {
  await follow(createApp(db, dir, () => new Date(2026, 10, 12, 9, 0)), "Some Title");
  await createApp(db, dir, () => new Date(2026, 10, 20, 9, 0)).request("/api/note?name=Some%20Title");
  expect(opened("2026-11-20")).toBe(1);
});

test("a created note is still returned, and logs, when its event can't be recorded", async () => {
  const app = createApp(db, dir, at);
  db.close(); // recording the event now throws
  const logged = spyOn(console, "error").mockImplementation(() => {});
  try {
    const res = await follow(app, "Kept");
    expect(res.status).toBe(200);
    expect(readFileSync(join(dir, "notes", "Kept.md"), "utf8")).toBe("# Kept\n");
    expect(logged).toHaveBeenCalled();
  } finally {
    logged.mockRestore();
    db = openDb(join(dir, "app.db")); // so afterEach has an open handle to close
  }
});

test("following a link just captured opens its note with today's note under its backlinks", async () => {
  const app = createApp(db, dir, at);
  // The capture links to its own note too, so its answer shows it counts the text just saved.
  const captured = await (await capture(app, { text: "see [[Some Title]] and [[2026-11-12]]" })).json();
  expect(captured.backlinks).toEqual(["2026-11-12"]);
  expect((await (await follow(app, "Some Title")).json()).backlinks).toEqual(["2026-11-12"]);
});

const titledFile = () => join(dir, "notes", "Some Title.md");

test("a capture into a titled note appends the line to it, and search finds it at once", async () => {
  const app = createApp(db, dir, at);
  await follow(app, "Some Title");
  const res = await capture(app, { name: "Some Title", text: "see [[Other]]" });
  expect(res.status).toBe(200);
  const note = { name: "Some Title", content: "# Some Title\n- 09:05 see [[Other]]\n", backlinks: [] };
  expect(await res.json()).toEqual(note);
  expect(readFileSync(titledFile(), "utf8")).toBe(note.content);
  expect(existsSync(join(dir, "notes", "2026-11-12.md"))).toBe(false);
  expect(await (await app.request("/api/search?q=see [[other")).json()).toEqual({
    results: [{ name: "Some Title", lines: ["- 09:05 see [[Other]]"] }],
  });
});

test("bun run stats counts a capture into a titled note in today's captured, by local date", async () => {
  // In Los Angeles, 23:30 on the 12th is the 13th in UTC.
  process.env.TZ = "America/Los_Angeles";
  try {
    const today = new Date(2026, 10, 12, 23, 30);
    const app = createApp(db, dir, () => today);
    await follow(app, "Some Title");
    await capture(app, { name: "Some Title", text: "one" });
    expect(db.query("SELECT note, date FROM events WHERE type = 'note_captured'").all()).toEqual([
      { note: "Some Title", date: "2026-11-12" },
    ]);
    const lines = formatStats(dailyCounts(db, lastDays(today))).split("\n");
    expect(lines[14]).toBe("2026-11-12  1         0");
    expect(lines[15]).toBe("captured    total=1 avg_per_day=0.1 days_with_any=1/14");
  } finally {
    process.env.TZ = zone;
  }
});

test("a capture into a titled note that is empty, missing or outside the notes folder writes nothing", async () => {
  const app = createApp(db, dir, at);
  await follow(app, "Some Title");
  writeFileSync(join(dir, "secret.md"), "the secret");
  expect((await capture(app, { name: "Some Title", text: "  " })).status).toBe(400);
  expect((await capture(app, { name: "Gone", text: "hello" })).status).toBe(404);
  for (const name of ["../secret", "", 42, null]) expect((await capture(app, { name, text: "hello" })).status).toBe(400);
  expect(readFileSync(titledFile(), "utf8")).toBe("# Some Title\n");
  expect(readFileSync(join(dir, "secret.md"), "utf8")).toBe("the secret");
  expect(readdirSync(join(dir, "notes"))).toEqual(["Some Title.md"]);
  expect(dailyCounts(db, ["2026-11-12"])[0]?.note_captured).toBe(0);
});

test("an old titled note opened by other spellings the same day counts once, under its file's name", async () => {
  await follow(createApp(db, dir, () => new Date(2026, 10, 12, 9, 0)), "Python");
  const app = createApp(db, dir, () => new Date(2026, 10, 20, 9, 0));
  for (const name of ["python", "PYTHON"]) expect((await app.request(`/api/note?name=${name}`)).status).toBe(200);
  expect(db.query("SELECT note FROM events WHERE type = 'old_note_opened'").all()).toEqual([{ note: "Python" }]);
  await follow(app, "pYTHON");
  expect(db.query("SELECT note FROM events WHERE type = 'old_note_opened'").all()).toEqual([{ note: "Python" }]);
});

type Picked = { name: string; line: string }[];
const resurfaced = async (app: ReturnType<typeof createApp>) => ((await (await app.request("/api/resurfaced")).json()) as { notes: Picked }).notes;
const tenDaysAgo = () => new Date(2026, 9, 31, 9, 0); // 2026-10-31, against `at`'s 2026-11-12
const oldDailies = (n: number) => Array.from({ length: n }, (_, i) => `2026-10-${String(i + 1).padStart(2, "0")}`);
const filesNow = () => readdirSync(join(dir, "notes")).map((f) => [f, readFileSync(join(dir, "notes", f), "utf8")]);

test("with no old notes, resurfacing shows none", async () => {
  writeNote("2026-11-12"); // today's
  writeNote("2026-11-05"); // 7 days old is not old
  expect(await resurfaced(createApp(db, dir, at))).toEqual([]);
});

test("with 2 old notes, resurfacing shows both: a titled note made 10 days ago counts, one made today does not", async () => {
  writeNote("2026-10-01");
  await follow(createApp(db, dir, tenDaysAgo), "Long Ago");
  const app = createApp(db, dir, at);
  await follow(app, "Made Today");
  await capture(app, { text: "today's line" });
  const picked = await resurfaced(app);
  expect(picked.map((p) => p.name).sort()).toEqual(["2026-10-01", "Long Ago"]);
  expect(picked.find((p) => p.name === "2026-10-01")?.line).toBe("- 09:00 old thought");
});

test("with 10 old notes, resurfacing shows exactly 3, the same after a restart and different the next day, and writes nothing", async () => {
  oldDailies(10).forEach(writeNote);
  const before = filesNow();
  const picked = await resurfaced(createApp(db, dir, at));
  expect(picked).toHaveLength(3);
  for (const p of picked) expect(oldDailies(10)).toContain(p.name);
  expect(await resurfaced(createApp(db, dir, () => new Date(2026, 10, 12, 23, 59)))).toEqual(picked);

  db.close();
  db = openDb(join(dir, "app.db"));
  expect(await resurfaced(createApp(db, dir, at))).toEqual(picked);

  const nextDay = await resurfaced(createApp(db, dir, () => new Date(2026, 10, 13, 9, 0)));
  expect(nextDay).toHaveLength(3);
  expect(nextDay.map((p) => p.name).sort()).not.toEqual(picked.map((p) => p.name).sort());

  expect(filesNow()).toEqual(before);
  expect(db.query("SELECT COUNT(*) AS n FROM events").get()).toEqual({ n: 0 });
});

test("opening a resurfaced note adds 1 to today's old_note_opened, once", async () => {
  oldDailies(10).forEach(writeNote);
  const app = createApp(db, dir, at);
  const [first] = await resurfaced(app);
  expect(opened("2026-11-12")).toBe(0);
  await app.request(`/api/note?name=${encodeURIComponent(first!.name)}`);
  await app.request(`/api/note?name=${encodeURIComponent(first!.name)}`);
  expect(opened("2026-11-12")).toBe(1);
});
