# QuickDraft

A browser app for drafting a book. Chapters sit in a nested outline, notes sit beside them, and either can link to the other with `[[wiki links]]`.

**[Open the app](https://quickdraft-sepia.vercel.app)**. There is no account, and your writing stays in your browser.

![The QuickDraft editor](docs/images/editor.png)

## What it does

- Renders Markdown as you type, with autocompleted links and a backlinks panel
- Nests chapters and scenes up to eight levels deep, with word counts that roll up
- Offers novel (6×9) and Letter page layouts, several themes, and imported fonts
- Exports a project as JSON or the finished draft as Markdown

## How it's built

Plain JavaScript modules with no framework, bundler or runtime dependencies. The logic lives in pure modules under `src/`, and `src/ui/` stays thin.

The part that took the most care is storage. Everything is in `localStorage`, so the store checks its data on load, keeps rolling snapshots, migrates older versions, and offers recovery when something is corrupt instead of silently starting over.

## Run it

```bash
python3 -m http.server 8000   # then open http://localhost:8000
npm install && npm test       # 99 tests
```

See [SPEC.md](SPEC.md) for the design.
