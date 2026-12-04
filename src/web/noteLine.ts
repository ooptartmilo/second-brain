// One line of a note, cut into the parts the screen styles differently. It reads the line shapes
// `src/server/notes.ts` writes (`# Title`, `- HH:MM text`) only to style them; it does not own them.
// A line that matches neither is plain text, so the whole line is always shown: mark + time + text === line.

export type NoteLine = { kind: "title" | "capture" | "text"; mark: string; time: string; text: string };

export function noteLine(line: string): NoteLine {
  const title = /^(# )(.*)$/.exec(line);
  if (title) return { kind: "title", mark: title[1]!, time: "", text: title[2]! };
  const capture = /^(- )(\d\d:\d\d)( .*)?$/.exec(line);
  if (capture) return { kind: "capture", mark: capture[1]!, time: capture[2]!, text: capture[3] ?? "" };
  return { kind: "text", mark: "", time: "", text: line };
}
