import { expect, test } from "bun:test";
import { loadToday, openNote } from "./note";

test("the name is URL-encoded and the server's note is passed through", async () => {
  const note = { name: "2026-11-12", content: "# 2026-11-12\n\n- 09:05 hello\n" };
  let url = "";
  const send = (async (u: string) => {
    url = u;
    return Response.json(note);
  }) as unknown as typeof fetch;
  expect(await openNote("fish & chips?", send)).toEqual({ ok: true, note });
  expect(url).toBe("/api/note?name=fish%20%26%20chips%3F");
});

test("a server error without a message gives its status", async () => {
  const send = (async () => new Response("Internal Server Error", { status: 500 })) as unknown as typeof fetch;
  const result = await openNote("2026-11-12", send);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).toContain("500");
});

test("a server that can't be reached gives an error, not a throw", async () => {
  const down = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  const result = await openNote("2026-11-12", down);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).not.toBe("");
});

test("today's note is asked for and the server's note is passed through", async () => {
  const note = { name: "2026-11-12", content: "# 2026-11-12\n\n- 09:05 hello\n" };
  let url = "";
  const send = (async (u: string) => {
    url = u;
    return Response.json(note);
  }) as unknown as typeof fetch;
  expect(await loadToday(send)).toEqual({ ok: true, note });
  expect(url).toBe("/api/notes/today");
});

test("today's note from a server that can't be reached gives an error, not a throw", async () => {
  const down = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  const result = await loadToday(down);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).not.toBe("");
});

test("today's note failing without a message gives its status", async () => {
  const send = (async () => new Response("Internal Server Error", { status: 500 })) as unknown as typeof fetch;
  const result = await loadToday(send);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).toContain("500");
});

test("today's note failing with a JSON error gives that error, not a note", async () => {
  const send = (async () => Response.json({ error: "disk on fire" }, { status: 500 })) as unknown as typeof fetch;
  expect(await loadToday(send)).toEqual({ ok: false, error: "disk on fire" });
});
