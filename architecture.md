# Architecture

## Stack
- Bun (runtime, package manager, test runner, SQLite), TypeScript strict, React + Vite for the UI, Hono on Bun for the API, SQLite through `bun:sqlite`, tests with `bun test`, type check with `tsc --noEmit`.
- Why: the bootcamp's supported stack, with the same commands on Windows, macOS and Linux. It is already scaffolded from the kit's `stack/` folder, so Phase 1 does not scaffold.

## How it runs
- Install: `bun install`
- Develop: `bun run dev` (Vite dev server for the UI, with the API server beside it)
- Start (production mode): `bun run start`, one Bun process serving the API and the built UI, reading the port from `PORT` (default 3000), bound to `127.0.0.1`
- Build the UI: `bun run build` (into `dist/`)
- Health: `GET /health` answers `200 ok` once the app is ready
- Test everything: `bun run check` (`tsc --noEmit`, then `bun test`). CI runs exactly this.
- The bet's command: `bun run stats`

## Shape
- Browser UI -> HTTP API under `/api` -> markdown files and one SQLite file.
- `src/server/app.ts`: the API routes under `/api`, plus `/health`. `GET /api/resurfaced` answers today's pick of old notes and writes nothing; opening one goes through `GET /api/note` like any note.
- `src/server/db.ts`: the SQLite file and its tables (schema changes are additive), and `EVENT_TYPES`, the one list of event names the server writes and `bun run stats` reads.
- `src/server/notes.ts` (new in Phase 1): reads and appends markdown note files, and reads any note by name (`GET /api/note?name=`). A capture (`POST /api/captures`) appends to today's daily note, or to the note on screen by name; it never creates a titled note. The only code that touches the notes folder. Also creates a titled note when a `[[link]]` is followed (`POST /api/notes {title}`), never rewriting one that exists, and owns the title-to-file-name rule and the same-note rule (names match ignoring case; the name returned is the file's). Also the one place a note's created date and the "old" rule live; opening an old note, by name or by a link, records `old_note_opened`. Also owns the daily resurfacing pick (`resurfaceOldNotes`), which only reads.
- `src/server/search.ts` (new in Phase 2): the search index (the `note_text` table), rebuilt from the files in `createApp` on every start and updated on each capture. The one place the matching rule lives: the trimmed query as a case-insensitive substring, with every matching line of each note (a `# ` header line counts only as a titled note's only match); daily notes newest first, then titled notes by name. Also answers backlinks from the same `note_text`: every note the API returns carries `backlinks`, the notes whose text has a `[[link]]` (by `links.ts`'s rule) whose title names it (by `notes.ts`'s title-to-name and same-note rules).
- `src/links.ts` (new in Phase 3): the one place the `[[...]]` link rule lives. Pure and import-free, shared by the UI and the server.
- `src/server/main.ts`: production entry; reads `PORT` and `DATA_DIR` (default `data/`).
- `src/web/`: the React UI. `App.tsx` is the home screen: the search box with its results grouped by note (each note's lines fold after 5), then "From your past" (today's 3 old notes, each opening like a search result), then today's daily note with the capture box. Under the note shown, its Backlinks list. Choosing a search result, a backlink, or a `[[link]]` in the note shown, shows that note in place of today's, until Back or Esc. The capture box saves into the note on screen and says which one.
- `src/web/styles.css`: the one place the look lives (colours for light and dark by `prefers-color-scheme`, fonts, sizes); `App.tsx` uses its class names and sets no inline styles. `src/web/main.tsx` imports it and the two bundled fonts (Source Serif 4 for note text, Inter for controls, from `@fontsource-variable/*`), so no font is fetched from outside.
- `src/web/noteLine.ts`: cuts a note line into its mark, `HH:MM` time and text, only so the note shows as a page (title, then lines with a quiet time). It reads the line shapes `notes.ts` writes without owning them; a line it doesn't recognise shows as plain text.
- `scripts/stats.ts`: the bet's command. `scripts/dev.ts`: the dev servers.
- Tests are `*.test.ts` (or `*.test.tsx` for screen tests) beside the code.

## Data
- **Notes are markdown files**, the source of truth, under `<DATA_DIR>/notes/`.
  - A daily note is `YYYY-MM-DD.md` (local date), starting with `# YYYY-MM-DD`. Each capture appends one line: `- HH:MM <text>` (local time). A blank capture is refused and writes nothing.
  - A titled note (Phase 3) is `<Title>.md`, with characters that are invalid in file names on Windows, macOS or Linux replaced by `-`. It starts with `# <Title>`. A capture into it appends the same `- HH:MM <text>` line (local time).
  - A note name means the file with exactly that name, or else the note whose name matches ignoring case, the same on every OS. Every name the app shows or stores is the file's name as it is on disk, so `[[Python]]`, `[[python]]` and `[[PYTHON]]` are one note with one name, one backlinks list and one open per day, and following any of them never makes a second file. A folder edited by hand to hold names that differ only in case (possible on Linux) keeps each file, each opened by its exact name, and each lists the backlinks of every spelling.
  - A note's created date: the date in a daily note's name; for a titled note, the date it was first created, recorded in SQLite.
- **SQLite at `<DATA_DIR>/app.db`**, created on first start, never committed. Holds:
  - Events: `note_captured`, `old_note_opened` and `note_created` (the note's id and the local date). `note_created` is a titled note's created date, written once when a link creates it. `bun run stats` reads only `note_captured` and `old_note_opened`.
  - Phase 2: a search index of note text, rebuilt from the files on start and updated on each capture.
  - Phase 3: links between notes have no table of their own: backlinks are found at read time from the search index's copy of note text, so they are rebuilt and updated with it.
- "Old" means a note created more than 7 days before the day it is opened. `old_note_opened` is written at most once per note per day.
- Resurfacing (Phase 4) picks 3 old notes at random with the local date as the seed, so the list is stable all day and across restarts. Each old note is ranked by a SHA-256 of the local date and its name; nothing is stored, so the next day is a fresh draw (which can, rarely, repeat the same 3).

## `bun run stats` output
Prints, for the 14 local days ending today:
```
date        captured  old_opened
2026-10-30  0         0
...
2026-11-12  3         1
captured    total=<n> avg_per_day=<x.x> days_with_any=<d>/14
old_opened  total=<n> days_with_any=<d>/14
```
With no data (or no database file yet), it prints 14 zero rows and zero totals, and exits 0.

## Boundaries
- Local only: the server binds to `127.0.0.1`, no auth because it is single user on localhost.
- No outside network calls in this release. No API keys are needed; `.env.example` exists for the later optional `ANTHROPIC_API_KEY`.
- The app never deletes or rewrites a note file. Writes are appends, or creating a new file.
- Path safety: note names from the browser are never used as paths directly; `src/server/notes.ts` resolves them and refuses anything outside `<DATA_DIR>/notes/`.

## Decisions deferred
- Search ranking beyond "contains the word": settle when search results exceed one screen in real use.
- Watching the notes folder for edits while the app runs: Phase 2 rebuilds the index on start only, so backlinks from such edits show after a restart too. Settle if the owner edits files with the app open and misses results.
- Asking notes with an AI model: a later release, using the Anthropic SDK with `ANTHROPIC_API_KEY`, and a fake in tests.
