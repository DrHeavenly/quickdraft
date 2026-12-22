# QuickDraft — CLAUDE.md

Book-drafting web app with Obsidian-style [[wiki-links]] notes. See SPEC.md.

## Stack
- Vanilla JS, ES modules, ZERO runtime dependencies, no bundler. Static site → Vercel.
- Tests: Node's built-in runner (`node:test` + `node:assert`). Run `npm install` first: the UI smoke tests use jsdom.
- All logic in pure modules under `src/`; UI stays thin in `src/ui/`.

## Commands
- Test: `npm test` (runs `node --test test/`)
- Dev: open `index.html` via any static server (`python3 -m http.server 8000`)

## Conventions
- Dark theme (graphite) is the default; the Novel 6×9 page look is the
  default formatting. page setting is false | "6x9" | "letter" (legacy
  boolean true migrates to "6x9"). No decorative animation beyond the
  approved 120–150ms glass transitions. Readability > flair.
- Templates set formatting only, never structure (anti-Bibisco rule).
- Data-loss guards are sacred: corrupted stores raise clear errors and offer
  snapshot recovery — never silently reset. Do not weaken store.js validation.
- Notes and Content docs are the same type; tree membership decides which.
  The Content tree is recursive (schema v2): nodes {docId, children:[node]},
  max depth 8; demote ADOPTS children to the parent, never orphans them.
  v1 stores migrate on load (store.js migrateV1). "Manuscript" is called
  "Content" in the UI; code identifiers keep the old names where renaming
  would churn history.
- Keyboard shortcuts live in the KEYBINDS table in ui/app.js; the Info panel
  renders from it — never hand-write shortcut docs elsewhere.
- Creative/visual decisions belong to Finny — don't invent themes or copy.

## Definition of done
Logic change → tests updated and `npm test` green. UI change → manually
verified in browser. Never mark done without running the verification.
