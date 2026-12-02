import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { createApp } from "./app";
import { openDb, recordEvent } from "./db";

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

test("events are counted by type, with zeros for types not seen", async () => {
  expect(await (await createApp(db, dir).request("/api/events/count")).json()).toEqual({ opened: 0 });
  recordEvent(db, "opened");
  recordEvent(db, "opened");
  expect(await (await createApp(db, dir).request("/api/events/count")).json()).toEqual({ opened: 2 });
});

test("stats prints the same format with no database at all", () => {
  const empty = mkdtempSync(join(tmpdir(), "stats-test-"));
  try {
    const p = Bun.spawnSync(["bun", "scripts/stats.ts"], { env: { ...process.env, DATA_DIR: empty }, stdout: "pipe" });
    expect(p.stdout.toString().trim()).toBe("opened 0");
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

const at = () => new Date(2026, 10, 12, 9, 5); // fixed local time, so the tests can't flake at midnight
const capture = (app: ReturnType<typeof createApp>, body: unknown) =>
  app.request("/api/notes/today/captures", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

test("a capture is returned at once and shows in today's note", async () => {
  const app = createApp(db, dir, at);
  const res = await capture(app, { text: "hello" });
  expect(res.status).toBe(200);
  const note = { name: "2026-11-12", content: "# 2026-11-12\n\n- 09:05 hello\n" };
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

test("a failed write saves nothing, and a retry writes the line once", async () => {
  const app = createApp(db, dir, at);
  const path = join(dir, "notes", "2026-11-12.md");
  mkdirSync(path, { recursive: true }); // a folder where the note should be: the append throws, on every OS
  expect((await capture(app, { text: "retry me" })).status).toBe(500); // Hono logs the error to stderr
  rmSync(path, { recursive: true });
  expect((await capture(app, { text: "retry me" })).status).toBe(200);
  expect(readFileSync(path, "utf8")).toBe("# 2026-11-12\n\n- 09:05 retry me\n");
});
