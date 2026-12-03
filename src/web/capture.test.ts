import { expect, test } from "bun:test";
import { submitCapture } from "./capture";

const answering = (res: Response) => (async () => res) as unknown as typeof fetch;

test("a server that can't be reached gives an error, not a throw", async () => {
  const down = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  const result = await submitCapture("hello", null, down);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).not.toBe("");
});

test("a server error without a JSON body gives its status", async () => {
  const result = await submitCapture("hello", null, answering(new Response("Internal Server Error", { status: 500 })));
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).toContain("500");
});

test("a refused capture shows the server's reason", async () => {
  const result = await submitCapture(" ", null, answering(Response.json({ error: "nothing to capture" }, { status: 400 })));
  expect(result).toEqual({ ok: false, error: "nothing to capture" });
});

test("a saved capture returns the note the server sent, and posts the typed text with the note's name only when given", async () => {
  const note = { name: "2026-11-12", content: "# 2026-11-12\n\n- 09:05 hello\n" };
  let sent: unknown;
  const send = (async (_url: string, init: RequestInit) => {
    sent = JSON.parse(init.body as string);
    return Response.json(note);
  }) as unknown as typeof fetch;
  expect(await submitCapture("hello", null, send)).toEqual({ ok: true, note });
  expect(sent).toEqual({ text: "hello" }); // no name: the server's today
  await submitCapture("hello", "Some Title", send);
  expect(sent).toEqual({ text: "hello", name: "Some Title" });
});
