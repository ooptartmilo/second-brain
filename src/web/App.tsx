import { useEffect, useRef, useState } from "react";
import { type Note, submitCapture } from "./capture";
import { CAPTURE_KEY, isBackKey, isCaptureKey, isSearchKey, SEARCH_KEY } from "./captureKey";
import { splitLinks } from "../links";
import { noteLine } from "./noteLine";
import { followLink, loadToday, openNote, type OpenResult } from "./note";
import { loadResurfaced, type ResurfacedResponse } from "./resurfaced";
import { type SearchResult, searchNotes } from "./search";

// The home screen: the search box (the search key jumps into it, Escape leaves it) with its results grouped by note, "From your past" (today's old notes), today's daily note (or a note opened from search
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
    <main className="app">
      <header>
        <h1 className="app-name">Second Brain</h1>
      </header>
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
        className="search"
      />
      {searchError && (
        <p role="alert" className="error">
          {searchError}
        </p>
      )}
      {query.trim() !== "" && !searchError && results.length === 0 && <p className="hint">No notes contain '{query.trim()}'</p>}
      {results.length > 0 && <SearchResults key={query.trim()} results={results} onOpen={open} />}
      {openError && (
        <p role="alert" className="error">
          {openError}
        </p>
      )}
      <p className="hint">
        Press <kbd>{SEARCH_KEY}</kbd> to search, <kbd>{CAPTURE_KEY}</kbd> to capture
      </p>
      {capturing && (
        <div className="composer">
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
          />
          <p id="capture-into" className="hint">
            Into: {opened ? opened.name : "today's note"}
          </p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <p className="hint">
            <kbd>Enter</kbd> to save · <kbd>Esc</kbd> to close
          </p>
        </div>
      )}
      {!opened && <FromYourPast past={past} onOpen={open} />}
      {opened ? (
        <>
          <p className="back-row">
            <button ref={back} type="button" className="back" onClick={backToToday}>
              ← Today's note
            </button>
            <span className="hint">Esc to go back</span>
          </p>
          <h2 className="note-heading">{opened.name}</h2>
          <NoteText content={opened.content} heading={opened.name} onFollow={follow} />
          <Backlinks names={opened.backlinks} onOpen={open} />
        </>
      ) : !note && loadError ? (
        <p role="alert" className="error">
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

// A note's text as written, one line per row: a capture's time quiet beside its text, the `# ` and `- ` marks
// hidden but kept, so the text on screen is the note exactly. Each [[Title]] is a link to that note. Under a
// heading, a first `# ` line that says the same name is kept but not shown, so the name appears once.
function NoteText({ content, heading, onFollow }: { content: string; heading?: string; onFollow: (title: string) => void }) {
  return (
    <pre className="note-text">
      {content.split("\n").map((raw, i) => {
        const line = noteLine(raw);
        return [
          i > 0 && "\n", // between the line blocks, so the text stays the note's own
          <span
            key={i}
            className={
              line.kind !== "title" ? "note-line" : i === 0 && line.text === heading ? "note-line kept-hidden" : "note-line note-title"
            }
          >
            {line.mark && <span className="kept-hidden">{line.mark}</span>}
            {line.time && <time className="note-time">{line.time}</time>}
            {splitLinks(line.text).map((s, j) =>
              "link" in s ? (
                <a
                  key={j}
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    onFollow(s.link);
                  }}
                >
                  {s.link}
                </a>
              ) : (
                s.text
              ),
            )}
          </span>,
        ];
      })}
    </pre>
  );
}

// Search results grouped by note: its name once, then each matching line, each opening the note. A note's lines fold
// after 5 behind a "Show N more" control. Keyed by the query, so a new query folds them again and a refresh keeps them.
function SearchResults({ results, onOpen }: { results: SearchResult[]; onOpen: (name: string) => void }) {
  const [unfolded, setUnfolded] = useState<Set<string>>(new Set());
  return (
    <ul className="list results">
      {results.map((r) => {
        const all = unfolded.has(r.name);
        return (
          <li key={r.name}>
            <strong className="result-name">{r.name}</strong>
            <ul className="list">
              {(all ? r.lines : r.lines.slice(0, 5)).map((line, i) => (
                <li key={i}>
                  <button type="button" className="row" onClick={() => onOpen(r.name)}>
                    <LineText raw={line} />
                  </button>
                </li>
              ))}
            </ul>
            {!all && r.lines.length > 5 && (
              <button type="button" className="more" onClick={() => setUnfolded((u) => new Set(u).add(r.name))}>
                Show {r.lines.length - 5} more
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// One note line as reading text, for a line shown outside its note: the time quiet, the `# ` and `- ` marks left out,
// each [[Title]] as its plain title (it sits inside a button, so it can't be a link of its own).
function LineText({ raw }: { raw: string }) {
  const line = noteLine(raw);
  return (
    <>
      {line.time && <time className="note-time">{line.time}</time>}
      <span className="serif">{splitLinks(line.text).map((s) => ("link" in s ? s.link : s.text)).join("")}</span>
    </>
  );
}

// Today's old notes, each opening like a search result (which counts it as an old note opened). Nothing while loading.
function FromYourPast({ past, onOpen }: { past: ResurfacedResponse | null; onOpen: (name: string) => void }) {
  if (past === null) return null;
  if (!past.ok)
    return (
      <p role="alert" className="error">
        {past.error}
      </p>
    );
  const n = past.notes.length;
  return (
    <section aria-labelledby="from-your-past">
      <h3 id="from-your-past">From your past</h3>
      {n === 0 ? (
        <p className="hint">Old notes will appear here once notes are more than a week old.</p>
      ) : (
        <ul className="list">
          {past.notes.map((r) => (
            <li key={r.name}>
              <button type="button" className="row card" onClick={() => onOpen(r.name)}>
                <strong>{r.name}</strong> <span className="serif">{r.line}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {n > 0 && n < 3 && <p className="hint">Only {n} old {n === 1 ? "note" : "notes"} so far.</p>}
    </section>
  );
}

// The notes that link to the one shown, each opening it. Nothing when none do; an error when they couldn't be read.
function Backlinks({ names, onOpen }: { names: string[] | null | undefined; onOpen: (name: string) => void }) {
  if (names === null)
    return (
      <p role="alert" className="error">
        Couldn't load backlinks.
      </p>
    );
  if (!names || names.length === 0) return null;
  return (
    <section aria-labelledby="backlinks" className="rule">
      <h3 id="backlinks">Backlinks</h3>
      <ul className="list">
        {names.map((name) => (
          <li key={name}>
            <button type="button" className="row" onClick={() => onOpen(name)}>
              {name}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
