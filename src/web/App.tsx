import { useEffect, useRef, useState } from "react";
import { type Note, submitCapture } from "./capture";
import { CAPTURE_KEY, isCaptureKey } from "./captureKey";

// The home screen: today's daily note, and the capture box the capture key opens.
export function App() {
  const [note, setNote] = useState<Note | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false); // a ref, not state: two Enters in one tick must not both send
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/notes/today")
      .then((res) => res.json())
      .then((loaded: Note) => setNote((shown) => shown ?? loaded)); // a capture that answered first is newer
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isCaptureKey(e)) return;
      e.preventDefault();
      setCapturing(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (capturing) input.current?.focus();
  }, [capturing]);

  async function save() {
    if (saving.current) return;
    saving.current = true;
    const result = await submitCapture(text);
    saving.current = false;
    if (!result.ok) return setError(result.error); // the typed text and the open box stay as they are
    setNote(result.note);
    setText("");
    setError(null);
    setCapturing(false);
  }

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 640, margin: "2rem auto", padding: "0 1rem" }}>
      <p style={{ color: "#666" }}>Press {CAPTURE_KEY} to capture</p>
      {capturing && (
        <input
          ref={input}
          aria-label="Capture a thought"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") void save();
            if (e.key === "Escape") {
              setCapturing(false);
              setError(null); // the message speaks to the open box; it goes when the box does
            }
          }}
          style={{ width: "100%", boxSizing: "border-box", fontSize: "1rem", padding: "0.5rem" }}
        />
      )}
      {error && (
        <p role="alert" style={{ color: "#b00020" }}>
          {error}
        </p>
      )}
      <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit" }}>{note?.content}</pre>
    </main>
  );
}
