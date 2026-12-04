// Asks the server which notes contain a word, and turns every outcome into a value the screen can show.

/** A note that matched, and every one of its matching lines, in file order. */
export type SearchResult = { name: string; lines: string[] };

export type SearchResponse = { ok: true; results: SearchResult[] } | { ok: false; error: string };

/** Notes containing `query`, each with every line that does. A blank query finds nothing without asking the server. Failures come back as `{ ok: false, error }`. */
export async function searchNotes(query: string, send: typeof fetch = fetch): Promise<SearchResponse> {
  if (query.trim() === "") return { ok: true, results: [] };
  let res: Response;
  try {
    res = await send(`/api/search?q=${encodeURIComponent(query)}`);
  } catch {
    return { ok: false, error: "Couldn't reach the app to search." };
  }
  if (!res.ok) return { ok: false, error: `Search failed (${res.status})` };
  return { ok: true, results: (await res.json()).results };
}
