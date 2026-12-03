// Asks the server for a note (today's, one by name, or the one a [[link]]'s title points to), and turns every outcome into a value the screen can show.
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
  return answer(res);
}

/** The note a [[link]] titled `title` points to, created first by the server if it has no file yet. Every failure comes back as `{ ok: false, error }`. */
export async function followLink(title: string, send: typeof fetch = fetch): Promise<OpenResult> {
  let res: Response;
  try {
    res = await send("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });
  } catch {
    return { ok: false, error: "Couldn't reach the app to open that note." };
  }
  return answer(res);
}

/** The note the server answered with, or its error message (or status) when it refused. */
async function answer(res: Response): Promise<OpenResult> {
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    return { ok: false, error: typeof body?.error === "string" ? body.error : `Opening the note failed (${res.status})` };
  }
  return { ok: true, note: await res.json() };
}

/** Today's daily note (the server's local date). An unreachable server or a failed load comes back as `{ ok: false, error }`. */
export async function loadToday(send: typeof fetch = fetch): Promise<OpenResult> {
  let res: Response;
  try {
    res = await send("/api/notes/today");
  } catch {
    return { ok: false, error: "Couldn't reach the app to load today's note. Your notes are safe; reload the page to try again." };
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    return { ok: false, error: typeof body?.error === "string" ? body.error : `Loading today's note failed (${res.status})` };
  }
  return { ok: true, note: await res.json() };
}
