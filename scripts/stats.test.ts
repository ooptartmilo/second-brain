import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dailyCounts, openDb, recordEvent } from "../src/server/db";
import { dailyNoteName } from "../src/server/notes";
import { formatStats, lastDays } from "./stats";

let dir: string;
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
// The script runs in its own process and only sees a zone passed in its env: setting process.env.TZ here
// changes this process's zone but is not copied by {...process.env}. Kiritimati is UTC+14, so its date
// differs from UTC's for most of the day.
const scriptZone = "Pacific/Kiritimati";

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "stats-test-"));
});

afterEach(() => {
  process.env.TZ = zone;
  rmSync(dir, { recursive: true, force: true });
});

const runStats = () => {
  const p = Bun.spawnSync(["bun", "scripts/stats.ts"], { env: { ...process.env, DATA_DIR: dir, TZ: scriptZone }, stdout: "pipe" });
  return { code: p.exitCode, lines: p.stdout.toString().trimEnd().split(/\r?\n/) };
};

test("the 14 local days end today, oldest first, across a month end and a DST change", () => {
  process.env.TZ = "America/New_York"; // clocks go forward on 2026-03-08
  const days = lastDays(new Date(2026, 2, 15));
  expect(days).toHaveLength(14);
  expect(days[0]).toBe("2026-03-02");
  expect(days[13]).toBe("2026-03-15");
  expect(new Set(days).size).toBe(14);
  expect(lastDays(new Date(2026, 2, 3)).slice(0, 2)).toEqual(["2026-02-18", "2026-02-19"]);
});

test("the 14 days are local dates, not UTC dates", () => {
  // Kiritimati is UTC+14: 12:00 UTC on 2026-03-15 is 02:00 on the 16th there.
  process.env.TZ = "Pacific/Kiritimati";
  const days = lastDays(new Date("2026-03-15T12:00:00Z"));
  expect(days[13]).toBe("2026-03-16");
  expect(days[0]).toBe("2026-03-03");
});

test("stats prints a row per day and the two summary lines, exactly", () => {
  const days = dailyCounts(null, lastDays(new Date(2026, 10, 12)));
  days[12] = { date: "2026-11-11", note_captured: 2, old_note_opened: 0, note_created: 0 };
  days[13] = { date: "2026-11-12", note_captured: 1, old_note_opened: 1, note_created: 0 };
  const zeros = days.slice(0, 12).map((d) => `${d.date}  0         0`);
  expect(formatStats(days)).toBe(
    [
      "date        captured  old_opened",
      ...zeros,
      "2026-11-11  2         0",
      "2026-11-12  1         1",
      "captured    total=3 avg_per_day=0.2 days_with_any=2/14",
      "old_opened  total=1 days_with_any=1/14",
    ].join("\n"),
  );
});

test("with no database yet, stats prints 14 zero rows and zero totals, exits 0, and creates nothing", () => {
  process.env.TZ = scriptZone;
  const { code, lines } = runStats();
  expect(code).toBe(0);
  expect(lines).toHaveLength(17); // header, 14 days, 2 summary lines
  expect(lines.slice(1, 15).every((l) => /^\d{4}-\d{2}-\d{2} {2}0 {9}0$/.test(l))).toBe(true);
  expect(lines[14]).toStartWith(dailyNoteName(new Date()));
  expect(lines.slice(15)).toEqual([
    "captured    total=0 avg_per_day=0.0 days_with_any=0/14",
    "old_opened  total=0 days_with_any=0/14",
  ]);
  expect(existsSync(join(dir, "app.db"))).toBe(false);
});

test("stats reads today's captures from <DATA_DIR>/app.db", () => {
  process.env.TZ = scriptZone;
  const db = openDb(join(dir, "app.db"));
  const today = dailyNoteName(new Date());
  recordEvent(db, "note_captured", today, today);
  db.close(); // close before the script opens it, and before deleting it
  const { code, lines } = runStats();
  expect(code).toBe(0);
  expect(lines[14]).toBe(`${today}  1         0`);
  expect(lines[15]).toBe("captured    total=1 avg_per_day=0.1 days_with_any=1/14");
});
