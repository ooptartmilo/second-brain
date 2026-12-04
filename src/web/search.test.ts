import { expect, test } from "bun:test";
import { searchNotes } from "./search";

test("a server that can't be reached gives an error, not a throw", async () => {
  const down = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  const result = await searchNotes("milk", down);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).not.toBe("");
});

test("a server error gives its status", async () => {
  const send = (async () => new Response("Internal Server Error", { status: 500 })) as unknown as typeof fetch;
  const result = await searchNotes("milk", send);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).toContain("500");
});

test("a blank query finds nothing and sends no request", async () => {
  let sent = 0;
  const send = (async () => {
    sent++;
    return Response.json({ results: [] });
  }) as unknown as typeof fetch;
  expect(await searchNotes("", send)).toEqual({ ok: true, results: [] });
  expect(await searchNotes("  ", send)).toEqual({ ok: true, results: [] });
  expect(sent).toBe(0);
});

test("the query is URL-encoded and the server's results are passed through", async () => {
  const results = [{ name: "2026-11-12", lines: ["- 09:05 fish & chips?", "- 10:00 more fish"] }];
  let url = "";
  const send = (async (u: string) => {
    url = u;
    return Response.json({ results });
  }) as unknown as typeof fetch;
  expect(await searchNotes("fish & chips?", send)).toEqual({ ok: true, results });
  expect(url).toBe("/api/search?q=fish%20%26%20chips%3F");
});
