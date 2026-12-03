// The one place the [[link]] rule lives. Pure and free of imports: Vite bundles it into the UI, and the
// server imports it too (backlinks, #20). Use it from here; never copy the pattern.

/** A run of note text: plain text, or a [[link]] to the note with that title. */
export type Segment = { text: string } | { link: string };

// `[[Title]]` on one line, with no brackets inside the title.
const LINK = /\[\[([^\[\]\r\n]+)\]\]/g;

/** `text` cut into plain text and [[links]], in order. A title is the text between the brackets, trimmed; an empty one stays plain text. */
export function splitLinks(text: string): Segment[] {
  const out: Segment[] = [];
  const pushText = (t: string) => {
    if (t === "") return;
    const last = out[out.length - 1];
    if (last && "text" in last) last.text += t;
    else out.push({ text: t });
  };
  let at = 0;
  for (const m of text.matchAll(LINK)) {
    const title = m[1]!.trim();
    if (title === "") continue; // stays in the plain text taken below
    pushText(text.slice(at, m.index));
    out.push({ link: title });
    at = m.index! + m[0].length;
  }
  pushText(text.slice(at));
  return out;
}
