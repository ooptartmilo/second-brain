import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { createApp } from "../server/app";
import { openDb } from "../server/db";
import { CAPTURE_KEY } from "./captureKey";

// The DOM exists only in this file: register it before React and Testing Library load (they read
// `document` and `window` when imported), and unregister it after, so other test files never see it.
GlobalRegistrator.register();
const { cleanup, fireEvent, render, screen } = await import("@testing-library/react");
const { App } = await import("./App");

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
