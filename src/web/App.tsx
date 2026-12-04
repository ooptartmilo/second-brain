import { useEffect, useRef, useState } from "react";
import { type Note, submitCapture } from "./capture";
import { CAPTURE_KEY, isBackKey, isCaptureKey, isSearchKey, SEARCH_KEY } from "./captureKey";
import { splitLinks } from "../links";
import { followLink, loadToday, openNote, type OpenResult } from "./note";
import { loadResurfaced, type ResurfacedResponse } from "./resurfaced";
import { type SearchResult, searchNotes } from "./search";

// The home screen: the search box (the search key jumps into it, Escape leaves it), "From your past" (today's old notes), today's daily note (or a note opened from search
// or a [[link]]), and the capture box the capture key opens, which saves into the note on screen. Notes are only ever appended to, never edited.
export function App() {
  const [note, setNote] = useState<Note | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null); // shown only while no note is held, so a capture replaces it
  const [capturing, setCapturing] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false); // a ref, not state: two Enters in one tick must not both send
  const input = useRef<HTMLInputElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const latestQuery = useRef(""); // an answer to an older query must not replace a newer one's
  const [opened, setOpened] = useState<Note | null>(null); // shown in place of today's note
  const [openError, setOpenError] = useState<string | null>(null);
  const latestOpen = useRef<string | null>(null); // only the last result clicked is shown
  const back = useRef<HTMLButtonElement>(null);
  const [past, setPast] = useState<ResurfacedResponse | null>(null); // null while loading

  useEffect(() => {
    void loadToday().then((result) => {
      if (!result.ok) return setLoadError(result.error);
      setNote((shown) => shown ?? result.note); // a capture that answered first is newer
    });
  }, []);

  useEffect(() => {
    void loadResurfaced().then(setPast); // its own request, so its failure never touches today's note
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isBackKey(e)) return backToToday();
      if (isSearchKey(e)) {
        e.preventDefault(); // the key moves the cursor; it is not typed into the box
        searchBox.current?.focus();
        searchBox.current?.select(); // the query stays, ready to be typed over
        return;
      }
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
    const into = opened?.name ?? null; // the note on screen; null is today's, as the server reckons it
    const result = await submitCapture(text, into);
    saving.current = false;
    if (!result.ok) return setError(result.error); // the typed text and the open box stay as they are
    const saved = result.note;
    if (into === null) {
      setNote(saved);
      backToToday(); // the capture went to today's note: show it land
    } else {
      // whichever note shows it now (it may have been closed or swapped while the request ran)
      setOpened((o) => (o?.name === saved.name ? saved : o));
      setNote((n) => (n?.name === saved.name ? saved : n));
    }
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

  // Shows a note in place of today's: one from search (by name) or a followed [[link]] (by title).
  async function show(key: string, load: () => Promise<OpenResult>) {
    latestOpen.current = key;
    const result = await load();
    if (latestOpen.current !== key) return;
    if (!result.ok) return setOpenError(result.error); // whatever was on screen stays
    setOpened(result.note);
    setOpenError(null);
  }

  function follow(title: string) {
    void show(title, () => followLink(title));
  }

  function open(name: string) {
    void show(name, () => openNote(name));
  }

  function backToToday() {
    latestOpen.current = null;
    setOpened(null);
    setOpenError(null);
  }

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 640, margin: "2rem auto", padding: "0 1rem" }}>
      <input
        ref={searchBox}
        type="search"
        aria-label="Search notes"
        placeholder="Search notes"
        value={query}
        onChange={(e) => void search(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault(); // browsers clear a search box on Escape; the query and its results stay
          e.currentTarget.blur(); // so the app-wide keys work again at once
        }}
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
              <button type="button" onClick={() => open(r.name)} style={resultButton}>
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
      <p style={{ color: "#666" }}>
        Press {SEARCH_KEY} to search, {CAPTURE_KEY} to capture
      </p>
      {capturing && (
        <input
          ref={input}
          aria-label="Capture a thought"
          aria-describedby="capture-into"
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
      {capturing && (
        <p id="capture-into" style={{ color: "#666", overflowWrap: "anywhere", margin: "0.25rem 0" }}>
          Into: {opened ? opened.name : "today's note"}
        </p>
      )}
      {error && (
        <p role="alert" style={{ color: "#b00020" }}>
          {error}
        </p>
      )}
      {!opened && <FromYourPast past={past} onOpen={open} />}
      {opened ? (
        <>
          <p style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
            <button ref={back} type="button" onClick={backToToday}>
              ← Today's note
            </button>
            <span style={{ color: "#666" }}>Esc to go back</span>
          </p>
          <h2 style={{ overflowWrap: "anywhere" }}>{opened.name}</h2>
          <NoteText content={opened.content} onFollow={follow} />
          <Backlinks names={opened.backlinks} onOpen={open} />
        </>
      ) : !note && loadError ? (
        <p role="alert" style={{ color: "#b00020" }}>
          {loadError}
        </p>
      ) : (
        <>
          <NoteText content={note?.content ?? ""} onFollow={follow} />
          <Backlinks names={note?.backlinks} onOpen={open} />
        </>
      )}
    </main>
  );
}

// A note's text as written, with each [[Title]] shown as a link to that note.
function NoteText({ content, onFollow }: { content: string; onFollow: (title: string) => void }) {
  return (
    <pre style={noteText}>
      {splitLinks(content).map((s, i) =>
        "link" in s ? (
          <a
            key={i}
            href="#"
            onClick={(e) => {
              e.preventDefault();
              onFollow(s.link);
            }}
            style={noteLink}
          >
            {s.link}
          </a>
        ) : (
          s.text
        ),
      )}
    </pre>
  );
}

// Today's old notes, each opening like a search result (which counts it as an old note opened). Nothing while loading.
function FromYourPast({ past, onOpen }: { past: ResurfacedResponse | null; onOpen: (name: string) => void }) {
  if (past === null) return null;
  if (!past.ok)
    return (
      <p role="alert" style={{ color: "#b00020" }}>
        {past.error}
      </p>
    );
  const n = past.notes.length;
  return (
    <section aria-labelledby="from-your-past">
      <h3 id="from-your-past">From your past</h3>
      {n === 0 ? (
        <p style={{ color: "#666" }}>Old notes will appear here once notes are more than a week old.</p>
      ) : (
        <ul style={{ paddingLeft: "1.25rem" }}>
          {past.notes.map((r) => (
            <li key={r.name}>
              <button type="button" onClick={() => onOpen(r.name)} style={resultButton}>
                <strong>{r.name}</strong> {r.line}
              </button>
            </li>
          ))}
        </ul>
      )}
      {n > 0 && n < 3 && <p style={{ color: "#666" }}>Only {n} old {n === 1 ? "note" : "notes"} so far.</p>}
    </section>
  );
}

// The notes that link to the one shown, each opening it. Nothing when none do; an error when they couldn't be read.
function Backlinks({ names, onOpen }: { names: string[] | null | undefined; onOpen: (name: string) => void }) {
  if (names === null)
    return (
      <p role="alert" style={{ color: "#b00020" }}>
        Couldn't load backlinks.
      </p>
    );
  if (!names || names.length === 0) return null;
  return (
    <section aria-labelledby="backlinks">
      <h3 id="backlinks">Backlinks</h3>
      <ul style={{ paddingLeft: "1.25rem" }}>
        {names.map((name) => (
          <li key={name}>
            <button type="button" onClick={() => onOpen(name)} style={resultButton}>
              {name}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const noteText = { whiteSpace: "pre-wrap", fontFamily: "inherit", overflowWrap: "anywhere" } as const;

const noteLink = { color: "#0645ad", textDecoration: "underline", overflowWrap: "anywhere" } as const;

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
