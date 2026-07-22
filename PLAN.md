# QuickDraft — Build Plan v1

Incorporates Finny's direction notes (2026-07-22) on top of SPEC.md.

## Name

Working name: **QuickDraft** (quickdraft). Alternatives if wanted:
Draftless, Inkline, Foliant, Vellum-alikes are taken — QuickDraft is
clear and honest; fine to ship with. Your call.

## Direction locked in

- **Dark mode is the default theme.** Light theme exists but secondary.
- **Design language:** simple + sleek + modern = zero decorative
  animation, no gradients-for-vibes; every choice serves readability and
  comfort. Optimized for focused writing: high-contrast-enough dark
  palette (not pure black on pure white inversion), comfortable measure,
  generous line height, quiet chrome that recedes while typing.
- **Settings page** (not a modal buried in a menu):
  - Themes: dark (default), light, plus 1–2 comfortable variants
    (e.g., warm dark / sepia light).
  - Formatting: line height, paragraph spacing vs. first-line indent,
    text size, measure width.
  - Fonts: curated set of common novel/book faces (e.g., Garamond-class,
    Georgia, Baskerville-class, Palatino-class via system/web-safe
    stacks), system fonts, monospace option — **plus import your own
    font file** (woff2/ttf/otf, stored locally, applied to the editor).
- **Freeform templates ("automatic settings"):** on creating a document/
  project, pick a template that pre-configures format:
  - *Novel* — 6×9 in page proportions, book-like margins, indent-style
    paragraphs, serif default.
  - *Manuscript* — standard submission format (double-spaced feel, 12pt
    serif).
  - *Blank (purist)* — no page simulation, pure flow editor, zero
    presets.
  Templates only set initial formatting; everything stays overridable in
  settings. No template ever adds structure/forms (anti-Bibisco rule).

## Architecture

Static single-page app → Vercel. No framework lock decision forced yet;
default: **vanilla JS + Vite** (fast, no runtime deps, matches
stdlib-first habits) unless you want the React rep. Modules:

```
src/
  store.js        // versioned localStorage store, snapshots, corruption guards
  model.js        // docs, manuscript tree, promote/demote, word counts
  markdown.js     // parser + inline live renderer
  links.js        // [[wiki-link]] index, backlinks, rename cascade
  editor.js       // editing surface, live rendering, autocomplete
  settings.js     // themes, formatting, fonts (incl. font import via FontFace)
  templates.js    // novel / manuscript / blank presets
  export.js       // project JSON export/import, compiled Markdown export
  ui/             // sidebar, backlinks panel, settings page, distraction-free
```

All logic modules are pure and unit-tested (Vitest); UI stays thin.

## Build order (riskiest / most foundational first)

| Phase | What | Verify |
|---|---|---|
| 1 | store.js + model.js with corruption guards, snapshots | unit tests incl. garbage/truncated/wrong-version stores |
| 2 | App shell: sidebar (manuscript tree + notes), plain editor, autosave | manual e2e + tree op tests |
| 3 | Hybrid live markdown (render inline, raw on active line) | fixture tests + manual |
| 4 | Wiki-links: autocomplete, stub creation, backlinks panel, rename cascade | links.js test suite |
| 5 | Settings page: themes (dark default), formatting controls, font set + font import | manual + settings persistence tests |
| 6 | Templates: novel (6×9), manuscript, blank | template presets applied correctly |
| 7 | Export/import: project JSON, compiled .md | round-trip test: export → wipe → import → identical |
| 8 | Design polish pass against "sleek/modern/no-vibes" bar; distraction-free mode | your review |
| 9 | Deploy to Vercel, auto-deploy on push | live URL, fresh-browser check |
| S | Stretch: graph view | — |

Minimum bar: phases 1–9. ~12h scope holds; templates/settings absorbed
the hours the graph view would have taken — graph is stretch.

## Decisions needed from you (before or during phase 5/8)

1. Confirm name: QuickDraft?
2. Vanilla JS or React? (Default: vanilla unless you want React practice.)
3. Dark palette direction: neutral graphite, warm/amber-tinted, or
   cool/blue-tinted? (I'll mock 2–3 in phase 8 for you to pick.)

## Workflow

Direction (done — this doc) → Planning (this doc; approve it) →
Execution: I build phases in order in the mounted folder, verifying
tests in my sandbox each phase; you review at phase boundaries. Your
console gets the Vercel + GitHub steps at phase 9.
