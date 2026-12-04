import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { createApp } from "./app";
import { dailyCounts, openDb } from "./db";

// Search goes through createApp, so every test also covers the rebuild main.ts runs on start.

let dir: string;
let db: Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "search-test-"));
  db = openDb(join(dir, "app.db"));
});

afterEach(() => {
  db.close(); // close before deleting: Windows refuses to delete an open file
  rmSync(dir, { recursive: true, force: true });
});

const at = () => new Date(2026, 10, 12, 9, 5);
const notes = () => join(dir, "notes");
const writeNote = (name: string, content: string) => {
  mkdirSync(notes(), { recursive: true });
  writeFileSync(join(notes(), `${name}.md`), content);
};
const search = async (app: ReturnType<typeof createApp>, q: string) => {
  const res = await app.request(`/api/search?q=${encodeURIComponent(q)}`);
  expect(res.status).toBe(200);
  return (await res.json()).results as { name: string; lines: string[] }[];
};
const capture = (app: ReturnType<typeof createApp>, text: string) =>
  app.request("/api/captures", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });

test("a word in several notes lists each with its matching lines, and leaves out notes without it", async () => {
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 bought milk\n- 08:30 garden plans\n");
  writeNote("2026-11-11", "# 2026-11-11\n\n- 10:00 nothing here\n");
  writeNote("Recipes", "# Recipes\n\nPancakes need milk and eggs.\r\n");
  const results = await search(createApp(db, dir, at), "milk");
  expect(results).toEqual([
    { name: "2026-11-10", lines: ["- 08:00 bought milk"] },
    { name: "Recipes", lines: ["Pancakes need milk and eggs."] },
  ]);
});

test("every matching line of a note is returned, in file order and whatever its case", async () => {
  writeNote("2026-12-02", "# 2026-12-02\n\n- 08:00 a bow and arrow\n- 09:00 nothing\n- 10:00 Take a BOW\n");
  expect(await search(createApp(db, dir, at), "bow")).toEqual([
    { name: "2026-12-02", lines: ["- 08:00 a bow and arrow", "- 10:00 Take a BOW"] },
  ]);
});

test("daily notes come newest first, then titled notes by name, each with its lines in file order", async () => {
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 tea one\n- 09:00 tea two\n");
  writeNote("Zeta", "# Zeta\n\nmint tea\n");
  writeNote("2026-11-12", "# 2026-11-12\n\n- 07:00 tea\n");
  writeNote("Alpha", "# Alpha\n\ngreen tea\nblack TEA\n");
  expect(await search(createApp(db, dir, at), "tea")).toEqual([
    { name: "2026-11-12", lines: ["- 07:00 tea"] },
    { name: "2026-11-10", lines: ["- 08:00 tea one", "- 09:00 tea two"] },
    { name: "Alpha", lines: ["green tea", "black TEA"] },
    { name: "Zeta", lines: ["mint tea"] },
  ]);
});

test("a header line counts only as the only match in a titled note", async () => {
  writeNote("Bow Ties", "# Bow Ties\n\nknots and silk\n");
  writeNote("Bow", "# Bow\n\n- 08:00 bow again\n");
  writeNote("2026-12-02", "# 2026-12-02\n\n- 08:00 nothing\n");
  const app = createApp(db, dir, at);
  expect(await search(app, "bow")).toEqual([
    { name: "Bow", lines: ["- 08:00 bow again"] },
    { name: "Bow Ties", lines: ["# Bow Ties"] },
  ]);
  expect(await search(app, "2026-12")).toEqual([]); // a daily note's date header alone
});

test("a word in no note gives no results", async () => {
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 bought milk\n");
  expect(await search(createApp(db, dir, at), "zebra")).toEqual([]);
});

test("search ignores letter case", async () => {
  const app = createApp(db, dir, at);
  await capture(app, "Hello World");
  const found = [{ name: "2026-11-12", lines: ["- 09:05 Hello World"] }];
  expect(await search(app, "hello")).toEqual(found);
  expect(await search(app, "WORLD")).toEqual(found);
});

test("a capture is found at once, without a restart", async () => {
  const app = createApp(db, dir, at);
  expect(await search(app, "kiwi")).toEqual([]);
  await capture(app, "eat a kiwi");
  expect(await search(app, "kiwi")).toEqual([{ name: "2026-11-12", lines: ["- 09:05 eat a kiwi"] }]);
});

test("a note edited while the app was stopped is found by its new text, not the removed text", async () => {
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 oldword\n");
  expect(await search(createApp(db, dir, at), "oldword")).toHaveLength(1);
  db.close(); // the app stops
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 newword\n"); // edited in a text editor
  db = openDb(join(dir, "app.db")); // the app starts again
  const app = createApp(db, dir, at);
  expect(await search(app, "newword")).toEqual([{ name: "2026-11-10", lines: ["- 08:00 newword"] }]);
  expect(await search(app, "oldword")).toEqual([]);
});

test("an empty or blank search gives no results and no error", async () => {
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 bought milk\n");
  const app = createApp(db, dir, at);
  expect(await search(app, "")).toEqual([]);
  expect(await search(app, "   ")).toEqual([]);
  const res = await app.request("/api/search");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ results: [] });
});

test("search never writes to a note file", async () => {
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 bought milk\n");
  writeNote("Recipes", "# Recipes\n\nmilk\n");
  const snapshot = () =>
    readdirSync(notes()).map((f) => [f, readFileSync(join(notes(), f), "utf8"), statSync(join(notes(), f)).mtimeMs]);
  const before = snapshot();
  const app = createApp(db, dir, at);
  for (const q of ["milk", "", "nothing", "MILK"]) await search(app, q);
  expect(snapshot()).toEqual(before);
});

test("a capture still succeeds, and logs, when the search index can't be updated or its backlinks read", async () => {
  const app = createApp(db, dir, at);
  db.exec("DROP TABLE note_text"); // writing the index, and reading backlinks from it, now throw
  const logged = spyOn(console, "error").mockImplementation(() => {});
  try {
    const res = await capture(app, "kept");
    expect(res.status).toBe(200);
    expect((await res.json()).backlinks).toBeNull();
    expect(readFileSync(join(notes(), "2026-11-12.md"), "utf8")).toBe("# 2026-11-12\n\n- 09:05 kept\n");
    expect(logged).toHaveBeenCalled();
    expect(dailyCounts(db, ["2026-11-12"])[0]?.note_captured).toBe(1); // the event is still recorded
  } finally {
    logged.mockRestore();
  }
});

test("with 1,000 notes on disk, a search returns within 500 ms, however many lines match", async () => {
  mkdirSync(notes(), { recursive: true });
  const day = new Date(2024, 0, 1);
  const expected: string[] = [];
  const quokkas = ["- 18:00 the quokka was here", "- 18:30 a quokka again", "- 19:00 Quokka, once more"];
  for (let i = 0; i < 1000; i++) {
    const name = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    const lines = [`# ${name}`, ""];
    for (let j = 0; j < 20; j++) lines.push(`- 09:${String(j).padStart(2, "0")} thought number ${j} about the day`);
    if (i % 250 === 7) {
      lines.push(...quokkas);
      expected.push(name);
    }
    writeFileSync(join(notes(), `${name}.md`), `${lines.join("\n")}\n`);
    day.setDate(day.getDate() + 1);
  }
  const app = createApp(db, dir, at);
  const start = performance.now();
  const results = await search(app, "Quokka");
  const took = performance.now() - start;
  expect(took).toBeLessThan(500);
  expect(results.map((r) => r.name)).toEqual(expected.reverse());
  expect(results.map((r) => r.lines)).toEqual(expected.map(() => quokkas));

  const startAll = performance.now();
  const all = await search(app, "thought"); // 20 lines in every note
  expect(performance.now() - startAll).toBeLessThan(500);
  expect(all).toHaveLength(1000);
  expect(all.every((r) => r.lines.length === 20)).toBe(true);
});

const backlinks = async (app: ReturnType<typeof createApp>, name: string) => {
  const res = await app.request(`/api/note?name=${encodeURIComponent(name)}`);
  expect(res.status).toBe(200);
  return (await res.json()).backlinks as string[];
};

test("a note lists the notes that link to it, newest first, and a note nothing links to lists none", async () => {
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 read [[Some Title]]\n");
  writeNote("2026-11-11", "# 2026-11-11\n\n- 10:00 more on [[Some Title]]\n");
  writeNote("Some Title", "# Some Title\n");
  writeNote("Other", "# Other\n\nnot a link: Some Title, [Some Title]\n");
  const app = createApp(db, dir, at);
  expect(await backlinks(app, "Some Title")).toEqual(["2026-11-11", "2026-11-10"]);
  expect(await backlinks(app, "Other")).toEqual([]);
});

test("a note linking a title twice, or linking to itself, is listed once", async () => {
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 [[Some Title]] then [[ Some Title ]] again\n");
  writeNote("Some Title", "# Some Title\n\nsee [[Some Title]] and [[Some Title]]\n");
  expect(await backlinks(createApp(db, dir, at), "Some Title")).toEqual(["Some Title", "2026-11-10"]);
});

test("a link added, then removed, in an editor while the app was stopped shows, then stops showing, after a start", async () => {
  writeNote("Some Title", "# Some Title\n");
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 nothing\n");
  expect(await backlinks(createApp(db, dir, at), "Some Title")).toEqual([]);
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 [[Some Title]]\n"); // added while stopped
  expect(await backlinks(createApp(db, dir, at), "Some Title")).toEqual(["2026-11-10"]);
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 nothing\n"); // removed while stopped
  expect(await backlinks(createApp(db, dir, at), "Some Title")).toEqual([]);
});

test("a link counts for the note following it opens, so [[a/b]] is a backlink of a-b", async () => {
  writeNote("a-b", "# a/b\n");
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 [[a/b]]\n");
  expect(await backlinks(createApp(db, dir, at), "a-b")).toEqual(["2026-11-10"]);
});

test("links spelled in different case are all backlinks of one note, however it is opened", async () => {
  writeNote("Python", "# Python\n");
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 read [[Python]]\n");
  writeNote("2026-11-11", "# 2026-11-11\n\n- 10:00 more [[python]]\n");
  const app = createApp(db, dir, at);
  const expected = { name: "Python", content: "# Python\n", backlinks: ["2026-11-11", "2026-11-10"] };
  for (const title of ["python", "Python"]) {
    const res = await app.request("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });
    expect(await res.json()).toEqual(expected);
  }
  expect(await (await app.request("/api/note?name=PYTHON")).json()).toEqual(expected);
});
