// Asks the server for today's notes from the past, and turns every outcome into a value the screen can show.

/** Mirrors the server's Resurfaced: a note's name and its first non-header line. */
export type Resurfaced = { name: string; line: string };

export type ResurfacedResponse = { ok: true; notes: Resurfaced[] } | { ok: false; error: string };

/** Today's old notes to show. An unreachable server or a failed answer comes back as `{ ok: false, error }`. */
export async function loadResurfaced(send: typeof fetch = fetch): Promise<ResurfacedResponse> {
  const failed = { ok: false, error: "Couldn't load notes from your past." } as const;
  let res: Response;
  try {
    res = await send("/api/resurfaced");
  } catch {
    return failed;
  }
  if (!res.ok) return failed;
  return { ok: true, notes: (await res.json()).notes };
}
