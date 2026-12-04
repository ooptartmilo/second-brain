import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { createApp } from "../server/app";
import { openDb } from "../server/db";
import { dailyNoteName } from "../server/notes";
import { CAPTURE_KEY, SEARCH_KEY } from "./captureKey";

// The DOM exists only in this file: register it before React and Testing Library load (they read
// `document` and `window` when imported), and unregister it after, so other test files never see it.
GlobalRegistrator.register();
const { cleanup, fireEvent, render, screen, waitFor } = await import("@testing-library/react");
const { App } = await import("./App");

// The note on screen as text: its lines are styled in parts, so one line is no longer one text node.
const noteShown = () => document.querySelector("pre")?.textContent ?? "";

let dir: string;
let db: Database;
const realFetch = globalThis.fetch;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "app-ui-test-"));
  db = openDb(join(dir, "app.db"));
  const app = createApp(db, dir);
  // The screen talks to the real API over a temporary DATA_DIR. async: app.request can return a Response, not a Promise.
  globalThis.fetch = (async (url: string, init?: RequestInit) => app.request(url, init)) as unknown as typeof fetch;
});

afterEach(() => {
  cleanup(); // unmount before closing the db
  globalThis.fetch = realFetch;
  db.close(); // close before deleting: Windows refuses to delete an open file
  rmSync(dir, { recursive: true, force: true });
});

afterAll(() => GlobalRegistrator.unregister());

test("a capture shows at once in the open search results", async () => {
  render(<App />);
  fireEvent.change(screen.getByLabelText("Search notes"), { target: { value: "zebra" } });
  await screen.findByText("No notes contain 'zebra'");

  fireEvent.keyDown(window, { key: CAPTURE_KEY });
  const box = await screen.findByLabelText("Capture a thought");
  fireEvent.change(box, { target: { value: "saw a zebra today" } });
  fireEvent.keyDown(box, { key: "Enter" });

  // A result's button, not just today's note below it, which shows the line either way.
  expect(await screen.findByRole("button", { name: /saw a zebra today/ })).toBeTruthy();
});

async function captureLine(text: string) {
  fireEvent.keyDown(window, { key: CAPTURE_KEY });
  const box = await screen.findByLabelText("Capture a thought");
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: "Enter" });
}

const searchFor = (q: string) => fireEvent.change(screen.getByLabelText("Search notes"), { target: { value: q } });

test("two matching lines in one note both show under its name, once, and each opens the note", async () => {
  render(<App />);
  await captureLine("a bow and arrow");
  await screen.findByText(/a bow and arrow/);
  await captureLine("take a bow");
  await screen.findByText(/take a bow/);
  const today = (await (await globalThis.fetch("/api/notes/today")).json()).name as string;

  searchFor("bow");
  expect(await screen.findByRole("button", { name: /a bow and arrow/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /take a bow/ })).toBeTruthy();
  expect([...document.querySelectorAll(".result-name")].map((e) => e.textContent)).toEqual([today]);

  fireEvent.click(screen.getByRole("button", { name: /take a bow/ }));
  expect(await screen.findByRole("heading", { name: today })).toBeTruthy();
});

test("a result line shows like a note line: the time quiet, no `- ` mark, a [[link]] as its plain title", async () => {
  render(<App />);
  await captureLine("read [[Bow Tie]]");
  await screen.findByRole("link", { name: "Bow Tie" });

  searchFor("bow");
  const result = await screen.findByRole("button", { name: /read Bow Tie/ });
  expect(result.querySelector("time.note-time")?.textContent).toMatch(/^\d\d:\d\d$/);
  expect(result.textContent).toMatch(/^\d\d:\d\d read Bow Tie$/);
  expect(result.querySelector("a")).toBeNull();
});

test("a note with more than 5 matching lines shows 5 and a control that shows the rest", async () => {
  render(<App />);
  for (let i = 1; i <= 7; i++) {
    await captureLine(`kiwi ${i}`);
    await screen.findByText(new RegExp(`kiwi ${i}$`));
  }

  searchFor("kiwi");
  await screen.findByRole("button", { name: /kiwi 1$/ });
  expect(screen.getAllByRole("button", { name: /kiwi \d$/ })).toHaveLength(5);
  expect(screen.queryByRole("button", { name: /kiwi 6$/ })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
  expect(screen.getAllByRole("button", { name: /kiwi \d$/ })).toHaveLength(7);
  expect(screen.queryByRole("button", { name: /more$/ })).toBeNull();
});

test("a [[link]] in today's note shows as a link that opens its note, and Esc or the back control comes back", async () => {
  render(<App />);
  await captureLine("see [[Some Title]] now");
  const link = await screen.findByRole("link", { name: "Some Title" });
  expect(link.closest("pre")?.textContent).toMatch(/see Some Title now\n$/);

  fireEvent.click(link);
  expect(await screen.findByRole("heading", { name: "Some Title" })).toBeTruthy();
  expect(noteShown()).toMatch(/^# Some Title\n/);

  fireEvent.keyDown(window, { key: "Escape" });
  expect(await screen.findByRole("link", { name: "Some Title" })).toBeTruthy();
  expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
  fireEvent.click(screen.getByRole("link", { name: "Some Title" }));
  fireEvent.click(await screen.findByRole("button", { name: /Today's note/ }));
  expect(await screen.findByRole("link", { name: "Some Title" })).toBeTruthy();
  expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
});

test("a [[link]] in a note opened from search opens its target", async () => {
  render(<App />);
  await captureLine("go to [[Elsewhere]]");
  await screen.findByRole("link", { name: "Elsewhere" });
  fireEvent.change(screen.getByLabelText("Search notes"), { target: { value: "go to" } });
  fireEvent.click(await screen.findByRole("button", { name: /go to/ }));
  await screen.findByRole("button", { name: /Today's note/ });

  fireEvent.click(screen.getByRole("link", { name: "Elsewhere" }));
  expect(await screen.findByRole("heading", { name: "Elsewhere" })).toBeTruthy();
});

test("a link that fails to open shows an error and today's note stays", async () => {
  render(<App />);
  await captureLine("see [[Some Title]]");
  const link = await screen.findByRole("link", { name: "Some Title" });
  const serve = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) =>
    url === "/api/notes" ? new Response("broken", { status: 500 }) : serve(url, init)) as unknown as typeof fetch;

  fireEvent.click(link);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Some Title" })).toBeTruthy();
  expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
});

test("today's note that fails to load shows an error, and a capture still lands", async () => {
  const api = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) =>
    url === "/api/notes/today" && (init?.method ?? "GET") === "GET"
      ? new Response("boom", { status: 500 })
      : api(url, init)) as unknown as typeof fetch;
  render(<App />);
  expect((await screen.findByRole("alert")).textContent).toContain("500");

  fireEvent.keyDown(window, { key: CAPTURE_KEY });
  const box = await screen.findByLabelText("Capture a thought");
  fireEvent.change(box, { target: { value: "still here" } });
  fireEvent.keyDown(box, { key: "Enter" });

  expect(await screen.findByText(/still here/)).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("following a link just captured shows today's note under its Backlinks, which opens it", async () => {
  render(<App />);
  await captureLine("see [[Some Title]]");
  const today = (await (await globalThis.fetch("/api/notes/today")).json()).name as string; // the real clock's date
  expect(screen.queryByRole("heading", { name: "Backlinks" })).toBeNull(); // nothing links to today's note

  fireEvent.click(await screen.findByRole("link", { name: "Some Title" }));
  expect(await screen.findByRole("heading", { name: "Backlinks" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: today }));
  expect(await screen.findByRole("heading", { name: today })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Some Title" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Backlinks" })).toBeNull();
});

test("backlinks that can't be read show an error, and the capture still lands", async () => {
  render(<App />);
  await waitFor(() => expect(noteShown()).toMatch(/^# /)); // today's note has loaded
  db.exec("DROP TABLE note_text"); // the server can no longer read backlinks
  const logged = spyOn(console, "error").mockImplementation(() => {});
  try {
    await captureLine("kept");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(noteShown()).toMatch(/- \d\d:\d\d kept/);
  } finally {
    logged.mockRestore();
  }
});

test("the capture box says which note it saves into, and saves into the note on screen", async () => {
  render(<App />);
  fireEvent.keyDown(window, { key: CAPTURE_KEY });
  expect((await screen.findByText(/^Into:/)).textContent).toBe("Into: today's note");
  fireEvent.change(screen.getByLabelText("Capture a thought"), { target: { value: "see [[Some Title]]" } });
  fireEvent.keyDown(screen.getByLabelText("Capture a thought"), { key: "Enter" });
  fireEvent.click(await screen.findByRole("link", { name: "Some Title" }));
  await screen.findByRole("heading", { name: "Some Title" });

  fireEvent.keyDown(window, { key: CAPTURE_KEY });
  expect((await screen.findByText(/^Into:/)).textContent).toBe("Into: Some Title");
  const box = screen.getByLabelText("Capture a thought");
  fireEvent.change(box, { target: { value: "idea [[Other]]" } });
  fireEvent.keyDown(box, { key: "Enter" });

  const link = await screen.findByRole("link", { name: "Other" });
  expect(link.closest("pre")?.textContent).toMatch(/^# Some Title\n- \d\d:\d\d idea Other\n$/);
  expect(screen.getByRole("heading", { name: "Some Title" })).toBeTruthy(); // still on that note
  expect(screen.queryByLabelText("Capture a thought")).toBeNull();
  expect(readFileSync(join(dir, "notes", "Some Title.md"), "utf8")).toMatch(/^# Some Title\n- \d\d:\d\d idea \[\[Other\]\]\n$/);
});

test("into the note on screen, an empty capture or a failed save shows an error and keeps the box and text", async () => {
  render(<App />);
  await captureLine("see [[Some Title]]");
  fireEvent.click(await screen.findByRole("link", { name: "Some Title" }));
  await screen.findByRole("heading", { name: "Some Title" });

  await captureLine("   ");
  expect((await screen.findByRole("alert")).textContent).toBe("nothing to capture");

  rmSync(join(dir, "notes", "Some Title.md")); // gone from disk while open
  const box = screen.getByLabelText("Capture a thought") as HTMLInputElement;
  fireEvent.change(box, { target: { value: "keep me" } });
  fireEvent.keyDown(box, { key: "Enter" });
  expect((await screen.findByRole("alert")).textContent).toBe("That note no longer exists.");
  expect(box.value).toBe("keep me");
  expect(screen.getByText("Into: Some Title")).toBeTruthy();
  expect(existsSync(join(dir, "notes", "Some Title.md"))).toBe(false);
});

// Daily notes dated `daysAgo` local days before the real clock, which this file's createApp uses.
function writeOldNotes(...daysAgo: number[]) {
  mkdirSync(join(dir, "notes"), { recursive: true });
  const t = new Date();
  for (const d of daysAgo) {
    const name = dailyNoteName(new Date(t.getFullYear(), t.getMonth(), t.getDate() - d));
    writeFileSync(join(dir, "notes", `${name}.md`), `# ${name}\n\n- 09:00 thought from ${d} days ago\n`);
  }
}

test("with no old notes, From your past says they will appear once notes are a week old", async () => {
  writeOldNotes(7);
  render(<App />);
  expect(await screen.findByText("Old notes will appear here once notes are more than a week old.")).toBeTruthy();
});

test("with 2 old notes, From your past shows both and says how many, and one opens like a search result", async () => {
  writeOldNotes(20, 30);
  render(<App />);
  expect(await screen.findByText("Only 2 old notes so far.")).toBeTruthy();
  expect(screen.getByRole("button", { name: /thought from 30 days ago/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /thought from 20 days ago/ }));
  await screen.findByRole("button", { name: /Today's note/ });
  expect(screen.getByRole("heading", { level: 2 }).textContent).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(screen.queryByRole("heading", { name: "From your past" })).toBeNull();
});

test("From your past that fails to load shows an error, and today's note and a capture still work", async () => {
  writeOldNotes(20);
  const api = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) =>
    url === "/api/resurfaced" ? new Response("boom", { status: 500 }) : api(url, init)) as unknown as typeof fetch;
  render(<App />);
  expect(await screen.findByRole("alert")).toBeTruthy();
  await waitFor(() => expect(noteShown()).toMatch(/^# /)); // today's note
  await captureLine("still works");
  expect(await screen.findByText(/still works/)).toBeTruthy();
});

// Keys go to the focused element, as a browser sends them, so the "not while a text field has focus" rule is exercised.
const pressKey = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });

test("s jumps into search, keeping and selecting its text, without typing into it", async () => {
  render(<App />);
  expect(screen.getByText((_, el) => el?.tagName === "P" && /Press s to search, c to capture/.test(el.textContent ?? ""))).toBeTruthy();
  const box = screen.getByLabelText("Search notes") as HTMLInputElement;
  fireEvent.change(box, { target: { value: "zebra" } });
  await screen.findByText("No notes contain 'zebra'");
  box.blur();

  expect(pressKey(SEARCH_KEY)).toBe(false); // default prevented: no "s" is typed
  expect(document.activeElement).toBe(box);
  expect(box.value).toBe("zebra");
  expect([box.selectionStart, box.selectionEnd]).toEqual([0, 5]);
});

test("s typed in the capture box stays there", async () => {
  render(<App />);
  pressKey(CAPTURE_KEY);
  const box = await screen.findByLabelText("Capture a thought");
  expect(document.activeElement).toBe(box);
  expect(pressKey(SEARCH_KEY)).toBe(true); // not prevented: the browser types the "s"
  expect(document.activeElement).toBe(box);
});

test("Escape in search leaves the box with its results kept, and c then opens capture", async () => {
  render(<App />);
  await captureLine("saw a zebra today");
  await screen.findByText(/saw a zebra today/); // saved: today's note shows it
  pressKey(SEARCH_KEY);
  const box = screen.getByLabelText("Search notes") as HTMLInputElement;
  expect(document.activeElement).toBe(box);
  fireEvent.change(box, { target: { value: "zebra" } });
  await screen.findByRole("button", { name: /saw a zebra today/ });

  expect(pressKey("Escape")).toBe(false); // default prevented: the browser doesn't clear the box
  expect(document.activeElement).not.toBe(box);
  expect(box.value).toBe("zebra");
  expect(screen.getByRole("button", { name: /saw a zebra today/ })).toBeTruthy();

  pressKey(CAPTURE_KEY);
  expect(await screen.findByLabelText("Capture a thought")).toBeTruthy();
});

// The note's lines as shown: each line without its kept-hidden parts (the `# `/`- ` marks), and without a title line the heading repeats.
function linesOnScreen() {
  return [...document.querySelectorAll("pre .note-line:not(.kept-hidden)")].map((line) => {
    const shown = line.cloneNode(true) as Element;
    shown.querySelectorAll(".kept-hidden").forEach((e) => e.remove());
    return shown.textContent;
  });
}

test("an opened note leaves out only a first title line that repeats its heading", async () => {
  mkdirSync(join(dir, "notes"), { recursive: true });
  writeFileSync(join(dir, "notes", "Trip plan.md"), "# Trip plan\n\nIntro line.\n\n# Packing\n- 12:00 boots\n");
  render(<App />);
  await captureLine("see [[Trip plan]] and [[Q: pricing?]]");

  fireEvent.click(await screen.findByRole("link", { name: "Trip plan" }));
  await screen.findByRole("heading", { name: "Trip plan" });
  expect(linesOnScreen()).toEqual(["", "Intro line.", "", "Packing", "12:00 boots", ""]);

  fireEvent.keyDown(window, { key: "Escape" });
  fireEvent.click(await screen.findByRole("link", { name: "Q: pricing?" }));
  await screen.findByRole("heading", { name: "Q- pricing-" }); // the file's name; its title says what was typed
  expect(linesOnScreen()).toEqual(["Q: pricing?", ""]);
});
