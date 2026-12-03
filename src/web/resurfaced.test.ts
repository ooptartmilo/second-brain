import { expect, test } from "bun:test";
import { loadResurfaced } from "./resurfaced";

test("a server that can't be reached gives an error, not a throw", async () => {
  const down = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  expect(await loadResurfaced(down)).toEqual({ ok: false, error: "Couldn't load notes from your past." });
});
