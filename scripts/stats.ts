// `bun run stats`: prints the PRD's bet signal for the 14 local days ending today, in the format in
// architecture.md. It prints the same format whether or not any data exists yet (zeros on a fresh
// clone, without creating the database), and reads event names through EventType.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { type DayCounts, dailyCounts, openDb } from "../src/server/db";
import { dailyNoteName } from "../src/server/notes";

/** The `n` local dates ending on `today`, oldest first. Calendar arithmetic, so DST days and month ends are right. */
export function lastDays(today: Date, n = 14): string[] {
  const [y, m, d] = [today.getFullYear(), today.getMonth(), today.getDate()];
  return Array.from({ length: n }, (_, i) => dailyNoteName(new Date(y, m, d - (n - 1 - i))));
}

/** The table and two summary lines from architecture.md, "`bun run stats` output". */
export function formatStats(days: DayCounts[]): string {
  const row = (a: string, b: string | number, c: string | number) => a.padEnd(12) + String(b).padEnd(10) + String(c);
  const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const withAny = (xs: number[]) => `${xs.filter((x) => x > 0).length}/${days.length}`;
  const captured = days.map((d) => d.note_captured);
  const opened = days.map((d) => d.old_note_opened);
  return [
    row("date", "captured", "old_opened"),
    ...days.map((d) => row(d.date, d.note_captured, d.old_note_opened)),
    `captured    total=${total(captured)} avg_per_day=${(total(captured) / days.length).toFixed(1)} days_with_any=${withAny(captured)}`,
    `old_opened  total=${total(opened)} days_with_any=${withAny(opened)}`,
  ].join("\n");
}

if (import.meta.main) {
  const path = join(process.env.DATA_DIR ?? "data", "app.db");
  const db = existsSync(path) ? openDb(path) : null; // never create the database just to read it
  const days = dailyCounts(db, lastDays(new Date()));
  db?.close();
  console.log(formatStats(days));
}
