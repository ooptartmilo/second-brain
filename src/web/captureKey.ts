// The one key that opens the capture box, from anywhere in the app.
export const CAPTURE_KEY = "c";

type KeyPress = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
};

/** True for the capture key alone, and never while a text field has focus. */
export function isCaptureKey(e: KeyPress): boolean {
  if (e.key !== CAPTURE_KEY || e.ctrlKey || e.metaKey || e.altKey) return false;
  const target = e.target as { tagName?: string; isContentEditable?: boolean } | null;
  if (target?.isContentEditable) return false;
  return !["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "");
}
