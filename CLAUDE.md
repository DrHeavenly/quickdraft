# QuickDraft — CLAUDE.md

Book-drafting web app with Obsidian-style [[wiki-links]] notes. See SPEC.md and PLAN.md.

## Stack
- Vanilla JS, ES modules, ZERO runtime dependencies, no bundler. Static site → Vercel.
- Tests: Node's built-in runner (`node:test` + `node:assert`). No npm installs needed.
- All logic in pure modules under `src/`; UI stays thin in `src/ui/`.

## Commands
- Test: `npm test` (runs `node --test test/`)
- Dev: open `index.html` via any static server (`python3 -m http.server 8000`)

## Conventions
- Dark theme is the default. No decorative animation, ever. Readability > flair.
- Templates set formatting only, never structure (anti-Bibisco rule).
- Data-loss guards are sacred: corrupted stores raise clear errors and offer
  snapshot recovery — never silently reset. Do not weaken store.js validation.
- Notes and manuscript docs are the same type; tree membership decides which.
- Creative/visual decisions belong to Finny — don't invent themes or copy.

## Definition of done
Logic change → tests updated and `npm test` green. UI change → manually
verified in browser. Never mark done without running the verification.
