// Sends one capture to the server and turns every outcome into a value the screen can show.

/** A note as the server answers with it. `backlinks` names the notes linking to it; null when they couldn't be read. */
export type Note = { name: string; content: string; backlinks?: string[] | null };

export type CaptureResult = { ok: true; note: Note } | { ok: false; error: string };

/** Saves `text` into the note named `into`, or into today's note when it is null (the server decides what today is).
 * An unreachable server or a refused save comes back as `{ ok: false, error }`. */
export async function submitCapture(text: string, into: string | null = null, send: typeof fetch = fetch): Promise<CaptureResult> {
  let res: Response;
  try {
    res = await send("/api/captures", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(into === null ? { text } : { text, name: into }),
    });
  } catch {
    return { ok: false, error: "Couldn't reach the app. Your text is still here; press Enter to try again." };
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    return { ok: false, error: typeof body?.error === "string" ? body.error : `Save failed (${res.status})` };
  }
  return { ok: true, note: await res.json() };
}
