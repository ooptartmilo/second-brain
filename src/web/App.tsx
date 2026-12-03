import { useEffect, useRef, useState } from "react";
import { type Note, submitCapture } from "./capture";
import { CAPTURE_KEY, isCaptureKey } from "./captureKey";
import { type SearchResult, searchNotes } from "./search";

// The home screen: the search box, today's daily note, and the capture box the capture key opens.
export function App() {
  const [note, setNote] = useState<Note | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false); // a ref, not state: two Enters in one tick must not both send
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const latestQuery = useRef(""); // an answer to an older query must not replace a newer one's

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
    void search(latestQuery.current); // open results come from the server again, so they include the line just saved
    setText("");
    setError(null);
    setCapturing(false);
  }

  async function search(q: string) {
    setQuery(q);
    latestQuery.current = q;
    const result = await searchNotes(q);
    if (latestQuery.current !== q) return;
    setSearchError(result.ok ? null : result.error);
    setResults(result.ok ? result.results : []);
  }

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 640, margin: "2rem auto", padding: "0 1rem" }}>
      <input
        type="search"
        aria-label="Search notes"
        placeholder="Search notes"
        value={query}
        onChange={(e) => void search(e.target.value)}
        style={{ width: "100%", boxSizing: "border-box", fontSize: "1rem", padding: "0.5rem" }}
      />
      {searchError && (
        <p role="alert" style={{ color: "#b00020" }}>
          {searchError}
        </p>
      )}
      {query.trim() !== "" && !searchError && results.length === 0 && <p>No notes contain '{query.trim()}'</p>}
      {results.length > 0 && (
        <ul style={{ paddingLeft: "1.25rem" }}>
          {results.map((r) => (
            <li key={r.name} style={{ overflowWrap: "anywhere" }}>
              <strong>{r.name}</strong> {r.line}
            </li>
          ))}
        </ul>
      )}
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
