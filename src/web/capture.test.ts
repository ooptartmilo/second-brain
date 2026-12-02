import { expect, test } from "bun:test";
import { submitCapture } from "./capture";

const answering = (res: Response) => (async () => res) as unknown as typeof fetch;

test("a server that can't be reached gives an error, not a throw", async () => {
  const down = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  const result = await submitCapture("hello", down);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).toContain("Couldn't reach the app");
});

test("a server error without a JSON body gives its status", async () => {
  const result = await submitCapture("hello", answering(new Response("Internal Server Error", { status: 500 })));
  expect(result).toEqual({ ok: false, error: "Save failed (500)" });
});

test("a refused capture shows the server's reason", async () => {
  const result = await submitCapture(" ", answering(Response.json({ error: "nothing to capture" }, { status: 400 })));
  expect(result).toEqual({ ok: false, error: "nothing to capture" });
});

test("a saved capture returns the note the server sent and posts the typed text", async () => {
  const note = { name: "2026-11-12", content: "# 2026-11-12\n\n- 09:05 hello\n" };
  let sent: unknown;
  const send = (async (_url: string, init: RequestInit) => {
    sent = JSON.parse(init.body as string).text;
    return Response.json(note);
  }) as unknown as typeof fetch;
  expect(await submitCapture("hello", send)).toEqual({ ok: true, note });
  expect(sent).toBe("hello");
});
