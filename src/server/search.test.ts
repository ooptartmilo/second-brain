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
  return (await res.json()).results as { name: string; line: string }[];
};
const capture = (app: ReturnType<typeof createApp>, text: string) =>
  app.request("/api/notes/today/captures", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });

test("a word in several notes lists each with its matching line, and leaves out notes without it", async () => {
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 bought milk\n- 08:30 garden plans\n");
  writeNote("2026-11-11", "# 2026-11-11\n\n- 10:00 nothing here\n");
  writeNote("Recipes", "# Recipes\n\nPancakes need milk and eggs.\r\n");
  const results = await search(createApp(db, dir, at), "milk");
  expect(results).toEqual([
    { name: "Recipes", line: "Pancakes need milk and eggs." },
    { name: "2026-11-10", line: "- 08:00 bought milk" },
  ]);
});

test("a word in no note gives no results", async () => {
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 bought milk\n");
  expect(await search(createApp(db, dir, at), "zebra")).toEqual([]);
});

test("search ignores letter case", async () => {
  const app = createApp(db, dir, at);
  await capture(app, "Hello World");
  const found = [{ name: "2026-11-12", line: "- 09:05 Hello World" }];
  expect(await search(app, "hello")).toEqual(found);
  expect(await search(app, "WORLD")).toEqual(found);
});

test("a capture is found at once, without a restart", async () => {
  const app = createApp(db, dir, at);
  expect(await search(app, "kiwi")).toEqual([]);
  await capture(app, "eat a kiwi");
  expect(await search(app, "kiwi")).toEqual([{ name: "2026-11-12", line: "- 09:05 eat a kiwi" }]);
});

test("a note edited while the app was stopped is found by its new text, not the removed text", async () => {
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 oldword\n");
  expect(await search(createApp(db, dir, at), "oldword")).toHaveLength(1);
  db.close(); // the app stops
  writeNote("2026-11-10", "# 2026-11-10\n\n- 08:00 newword\n"); // edited in a text editor
  db = openDb(join(dir, "app.db")); // the app starts again
  const app = createApp(db, dir, at);
  expect(await search(app, "newword")).toEqual([{ name: "2026-11-10", line: "- 08:00 newword" }]);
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

test("a capture still succeeds, and logs, when the search index can't be updated", async () => {
  const app = createApp(db, dir, at);
  db.exec("DROP TABLE note_text"); // writing the index now throws
  const logged = spyOn(console, "error").mockImplementation(() => {});
  try {
    expect((await capture(app, "kept")).status).toBe(200);
    expect(readFileSync(join(notes(), "2026-11-12.md"), "utf8")).toBe("# 2026-11-12\n\n- 09:05 kept\n");
    expect(logged).toHaveBeenCalled();
    expect(dailyCounts(db, ["2026-11-12"])[0]?.note_captured).toBe(1); // the event is still recorded
  } finally {
    logged.mockRestore();
  }
});

test("with 1,000 notes on disk, a search returns within 500 ms", async () => {
  mkdirSync(notes(), { recursive: true });
  const day = new Date(2024, 0, 1);
  const expected: string[] = [];
  for (let i = 0; i < 1000; i++) {
    const name = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    const lines = [`# ${name}`, ""];
    for (let j = 0; j < 20; j++) lines.push(`- 09:${String(j).padStart(2, "0")} thought number ${j} about the day`);
    if (i % 250 === 7) {
      lines.push("- 18:00 the quokka was here");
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
  expect(results.every((r) => r.line === "- 18:00 the quokka was here")).toBe(true);
});
