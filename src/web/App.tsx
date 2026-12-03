import { useEffect, useRef, useState } from "react";
import { type Note, submitCapture } from "./capture";
import { CAPTURE_KEY, isBackKey, isCaptureKey } from "./captureKey";
import { loadToday, openNote } from "./note";
import { type SearchResult, searchNotes } from "./search";

// The home screen: the search box, today's daily note (or a note opened from search, read-only), and the capture box the capture key opens.
export function App() {
  const [note, setNote] = useState<Note | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null); // shown only while no note is held, so a capture replaces it
  const [capturing, setCapturing] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false); // a ref, not state: two Enters in one tick must not both send
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const latestQuery = useRef(""); // an answer to an older query must not replace a newer one's
  const [opened, setOpened] = useState<Note | null>(null); // shown in place of today's note
  const [openError, setOpenError] = useState<string | null>(null);
  const latestOpen = useRef<string | null>(null); // only the last result clicked is shown
  const back = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    void loadToday().then((result) => {
      if (!result.ok) return setLoadError(result.error);
      setNote((shown) => shown ?? result.note); // a capture that answered first is newer
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isBackKey(e)) return backToToday();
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

  useEffect(() => {
    if (opened) back.current?.focus(); // keyboard users land on the way back
  }, [opened]);

  async function save() {
    if (saving.current) return;
    saving.current = true;
    const result = await submitCapture(text);
    saving.current = false;
    if (!result.ok) return setError(result.error); // the typed text and the open box stay as they are
    setNote(result.note);
    backToToday(); // the capture went to today's note: show it land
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

  async function open(name: string) {
    latestOpen.current = name;
    const result = await openNote(name);
    if (latestOpen.current !== name) return;
    if (!result.ok) return setOpenError(result.error); // whatever was on screen stays
    setOpened(result.note);
    setOpenError(null);
  }

  function backToToday() {
    latestOpen.current = null;
    setOpened(null);
    setOpenError(null);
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
            <li key={r.name}>
              <button type="button" onClick={() => void open(r.name)} style={resultButton}>
                <strong>{r.name}</strong> {r.line}
              </button>
            </li>
          ))}
        </ul>
      )}
      {openError && (
        <p role="alert" style={{ color: "#b00020" }}>
          {openError}
        </p>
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
      {opened ? (
        <>
          <p style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
            <button ref={back} type="button" onClick={backToToday}>
              ← Today's note
            </button>
            <span style={{ color: "#666" }}>Esc to go back</span>
          </p>
          <h2 style={{ overflowWrap: "anywhere" }}>{opened.name}</h2>
          <pre style={noteText}>{opened.content}</pre>
        </>
      ) : !note && loadError ? (
        <p role="alert" style={{ color: "#b00020" }}>
          {loadError}
        </p>
      ) : (
        <pre style={noteText}>{note?.content}</pre>
      )}
    </main>
  );
}

const noteText = { whiteSpace: "pre-wrap", fontFamily: "inherit", overflowWrap: "anywhere" } as const;

const resultButton = {
  width: "100%",
  textAlign: "left",
  background: "none",
  border: 0,
  padding: "0.25rem 0",
  font: "inherit",
  color: "inherit",
  cursor: "pointer",
  overflowWrap: "anywhere",
} as const;
