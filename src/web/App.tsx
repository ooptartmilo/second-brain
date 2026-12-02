import { useEffect, useRef, useState } from "react";
import { CAPTURE_KEY, isCaptureKey } from "./captureKey";

type Note = { name: string; content: string };

// The home screen: today's daily note, and the capture box the capture key opens.
export function App() {
  const [note, setNote] = useState<Note | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [text, setText] = useState("");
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
    const res = await fetch("/api/notes/today/captures", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) return; // keeps the typed text; showing the failure is the next slice
    setNote(await res.json());
    setText("");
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
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void save();
            if (e.key === "Escape") setCapturing(false);
          }}
          style={{ width: "100%", boxSizing: "border-box", fontSize: "1rem", padding: "0.5rem" }}
        />
      )}
      <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit" }}>{note?.content}</pre>
    </main>
  );
}
