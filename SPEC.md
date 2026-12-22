# QuickDraft — Spec v1

A comfortable, modern, sleek web app for drafting a book, with an
Obsidian-style notes system: you connect things yourself; the app never
guides you the way Bibisco does. Static site, deployed on Vercel, no
backend, no API key.

## Users & core idea

One writer, one or more book projects. Two kinds of documents live
side by side and interlink freely:

- **Manuscript docs** — ordered, belong to the book's structure, count
  toward the draft.
- **Notes** — freeform (characters, places, lore, research, anything);
  no imposed categories, no forms to fill in.

Any doc can `[[link]]` to any other. Structure is optional, not imposed.

## Book model (hybrid: chapters/scenes + freeform)

- A project has a **manuscript tree**: chapters, with optional scenes
  inside them. Drag to reorder; word counts roll up per scene/chapter/book.
- A project also has a flat **notes space**. Notes are untyped documents —
  a "character" is just a note you decided is about a character.
- A doc can be promoted/demoted: a note can become a scene and vice versa
  (it's the same document type under the hood; only its position in the
  manuscript tree differs). This is the mechanism that makes hybrid work.

## Editor (hybrid markdown)

- Obsidian-style live markdown: syntax renders inline (bold shows bold,
  headings sized), raw syntax reveals on the active line.
- Supported v1 syntax: headings, bold/italic, blockquote, lists,
  horizontal rule, `[[wiki-links]]`. No tables/images in v1 (non-goal).
- Focused writing surface: comfortable measure (~65ch), generous line
  height, serif body option, distraction-free mode (hide sidebars).
- Live word count (session + total), autosave indicator.

## Linking (v1 core)

- `[[Name]]` autocompletes against all docs; creates a stub note if the
  target doesn't exist yet (Obsidian behavior).
- Clicking a link opens the target; backlinks panel on every doc shows
  what references it, with surrounding context snippet.
- Works identically in manuscript docs and notes — chapters can link to
  character notes and the character note back-links every scene they
  appear in, for free.
- **Stretch:** interactive graph view of docs + links.

## Persistence (non-negotiable rigor)

- localStorage, debounced autosave on every edit.
- Versioned schema with an integrity check on load; a corrupt store
  raises a clear error and offers recovery from the last good snapshot —
  never silently resets. Keep N rolling snapshots.
- One-click **export** of the whole project to a single JSON file, and
  matching **import**. Also per-doc / whole-manuscript export to
  Markdown (compile chapters in order → one .md you can turn into a
  real manuscript).
- Prominent, honest storage warning: browser storage can be cleared by
  the OS; export regularly. (We don't hide this.)

## Design direction

Modern, comfortable and quiet. Dark graphite is the default theme, the page looks
like a 6×9 novel, and nothing animates beyond short functional transitions.

## Non-goals (v1)

No accounts/sync/collab, no rich media, no revision history beyond
snapshots, no writing goals/streaks/gamification, no templates or
character sheets (that's the Bibisco-ness we're avoiding), no mobile
optimization (usable, not optimized).

## Testable subsystems (where the tests live)

1. Markdown parser/renderer — known-answer fixture tests.
2. Link index (parse `[[links]]`, resolve, backlink map) — pure functions,
   heavily tested incl. rename cascades and dangling links.
3. Store (save/load/migrate/corrupt-recovery) — tests feed it garbage,
   truncated JSON, wrong versions.
4. Manuscript tree ops (reorder, promote/demote, word counts).
