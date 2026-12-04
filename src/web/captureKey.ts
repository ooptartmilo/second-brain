// The app-wide keys: the one that opens the capture box, the one that jumps into search, and the one that goes back to today's note.
export const CAPTURE_KEY = "c";
export const SEARCH_KEY = "s";
export const BACK_KEY = "Escape";

type KeyPress = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
};

/** App-wide keys never fire while a text field has focus: there the key belongs to the typing. */
function inTextField(target: EventTarget | null): boolean {
  const t = target as { tagName?: string; isContentEditable?: boolean } | null;
  if (t?.isContentEditable) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(t?.tagName ?? "");
}

const plain = (e: KeyPress, key: string) => e.key === key && !e.ctrlKey && !e.metaKey && !e.altKey && !inTextField(e.target);

/** True for the capture key alone, and never while a text field has focus. */
export function isCaptureKey(e: KeyPress): boolean {
  return plain(e, CAPTURE_KEY);
}

/** True for the search key alone, and never while a text field has focus. */
export function isSearchKey(e: KeyPress): boolean {
  return plain(e, SEARCH_KEY);
}

/** True for the back key alone, and never while a text field has focus. */
export function isBackKey(e: KeyPress): boolean {
  return plain(e, BACK_KEY);
}
