// Asks the server for one note by name, and turns every outcome into a value the screen can show.
import type { Note } from "./capture";

export type OpenResult = { ok: true; note: Note } | { ok: false; error: string };

/** The note called `name`, read-only. A missing note, a refused name or an unreachable server comes back as `{ ok: false, error }`. */
export async function openNote(name: string, send: typeof fetch = fetch): Promise<OpenResult> {
  let res: Response;
  try {
    res = await send(`/api/note?name=${encodeURIComponent(name)}`);
  } catch {
    return { ok: false, error: "Couldn't reach the app to open that note." };
  }
  if (res.status === 404) return { ok: false, error: "That note no longer exists." };
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    return { ok: false, error: typeof body?.error === "string" ? body.error : `Opening the note failed (${res.status})` };
  }
  return { ok: true, note: await res.json() };
}
