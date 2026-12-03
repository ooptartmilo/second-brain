import { expect, test } from "bun:test";
import { openNote } from "./note";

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

test("a missing note gives a message, not a throw", async () => {
  const send = (async () => Response.json({ error: "no such note" }, { status: 404 })) as unknown as typeof fetch;
  expect(await openNote("2020-01-01", send)).toEqual({ ok: false, error: "That note no longer exists." });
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
