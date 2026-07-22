// UI smoke test: boots index.html + app.js in jsdom and exercises core flows
// of the contenteditable editor, settings, and templates. jsdom can't measure
// feel — Finny's browser is the real gate — but this catches wiring breaks.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";

let dom, doc, win;

function selectLine(i, offset = 0) {
  const el = doc.getElementById("editor").children[i];
  const range = doc.createRange();
  const textNode = el.firstChild;
  if (textNode && textNode.nodeType === 3) {
    range.setStart(textNode, Math.min(offset, textNode.textContent.length));
  } else {
    range.selectNodeContents(el);
    range.collapse(true);
  }
  const sel = win.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  doc.dispatchEvent(new win.Event("selectionchange"));
  return el;
}

function typeInto(el, text) {
  el.textContent = text;
  selectLineEl(el, text.length);
  el.dispatchEvent(new win.Event("input", { bubbles: true }));
}

function selectLineEl(el, offset) {
  const range = doc.createRange();
  if (el.firstChild && el.firstChild.nodeType === 3) {
    range.setStart(el.firstChild, Math.min(offset, el.firstChild.textContent.length));
    range.collapse(true);
  } else {
    range.selectNodeContents(el);
    range.collapse(false);
  }
  const sel = win.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

function key(el, k) {
  el.dispatchEvent(new win.KeyboardEvent("keydown", { key: k, bubbles: true }));
}

// Unlike selectLineEl (which only special-cases a bare first text node, and
// otherwise anchors at el's own child-index — fine for offset-only checks
// but not precise enough for Range.insertNode), this finds the actual last
// text node in a rendered (possibly nested) line and anchors there.
function selectDeepEnd(el) {
  const walker = doc.createTreeWalker(el, win.NodeFilter.SHOW_TEXT);
  let lastText = null, n;
  while ((n = walker.nextNode())) lastText = n;
  const range = doc.createRange();
  if (lastText) range.setStart(lastText, lastText.textContent.length);
  else range.selectNodeContents(el);
  range.collapse(true);
  const sel = win.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

before(async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  dom = new JSDOM(html, { url: "http://localhost/", runScripts: "outside-only", pretendToBeVisual: true });
  win = dom.window;
  doc = win.document;
  global.document = doc;
  global.window = win;
  global.localStorage = win.localStorage;
  global.Blob = win.Blob;
  global.NodeFilter = win.NodeFilter;
  global.FileReader = win.FileReader;
  global.FontFace = class { load() { return Promise.resolve(this); } };
  doc.fonts = { add() {} };
  global.URL.createObjectURL ??= () => "blob:mock";
  global.URL.revokeObjectURL ??= () => {};
  await import("../src/ui/app.js");
});

test("boot: starter project, contenteditable editor with a focused line", () => {
  assert.equal(doc.getElementById("project-name").textContent, "My Book");
  const editor = doc.getElementById("editor");
  assert.equal(editor.contentEditable, "true");
  assert.ok(editor.querySelectorAll(".ed-line").length >= 1);
  assert.equal(doc.querySelectorAll("textarea").length, 0, "no textarea anywhere");
  assert.equal(editor.querySelectorAll(".ed-line.active").length, 0, "no .active line");
});

test("typing markdown persists via debounced autosave, always rendered (no raw mode)", async () => {
  const el = selectLine(0);
  typeInto(el, "# Hello **world**");
  // Every line is rendered immediately — no raw-text "active" mode and no
  // textarea, ever, regardless of what's mid-edit.
  assert.equal(doc.querySelectorAll("textarea").length, 0);
  assert.equal(doc.querySelectorAll(".ed-line.active").length, 0);
  const h1 = el.querySelector("h1");
  assert.ok(h1, "line renders as a heading as soon as '# ' + text lands");
  assert.ok(h1.innerHTML.includes("<strong>world</strong>"), "bold collapses inline, live");
  await new Promise((r) => setTimeout(r, 700));
  const raw = win.localStorage.getItem("quickdraft:data");
  assert.ok(raw.includes("Hello **world**"), "storage keeps raw markdown, not rendered HTML");
  assert.equal(doc.getElementById("save-status").textContent, "Saved");
  assert.equal(doc.querySelectorAll(".ed-line.active").length, 0);
});

test("Enter splits the line; previous line renders as markdown HTML", () => {
  const editor = doc.getElementById("editor");
  const el = editor.children[0];
  selectLineEl(el, el.textContent.length);
  key(el, "Enter");
  assert.equal(editor.children.length, 2);
  const h1 = editor.children[0].querySelector("h1");
  assert.ok(h1, "first line should render as h1");
  assert.ok(h1.innerHTML.includes("<strong>world</strong>"));
});

test("wiki-link renders on inactive line; mousedown creates stub and opens it", () => {
  const editor = doc.getElementById("editor");
  typeInto(editor.children[1], "See [[Mysterious Stranger]]");
  selectLine(0); // deactivate line 1 → it renders
  const link = editor.querySelector("a.wikilink");
  assert.ok(link, "wikilink anchor should render");
  link.dispatchEvent(new win.MouseEvent("mousedown", { bubbles: true }));
  assert.equal(doc.getElementById("doc-title").value, "Mysterious Stranger");
});

test("backlinks panel lists the linking doc with snippet", () => {
  const bl = doc.querySelectorAll("#backlinks .backlink");
  assert.equal(bl.length, 1);
  assert.ok(bl[0].querySelector(".snippet").textContent.includes("[[Mysterious Stranger]]"));
});

test("autocomplete: unclosed [[query keeps rendered- and raw-text offsets aligned", () => {
  const editor = doc.getElementById("editor");
  const last = editor.children[editor.children.length - 1];
  selectLineEl(last, last.textContent.length);
  key(last, "Enter");
  const newLine = editor.children[editor.children.length - 1];
  typeInto(newLine, "Another [[Myst");
  const ac = doc.getElementById("autocomplete");
  assert.ok(ac, "autocomplete opens for an unclosed [[query");
  const match = [...ac.querySelectorAll("button")].find((b) => b.textContent === "Mysterious Stranger");
  assert.ok(match, "query extracted as 'Myst' correctly despite preceding plain text");
  match.dispatchEvent(new win.MouseEvent("mousedown", { bubbles: true }));
  const link = newLine.querySelector("a.wikilink");
  assert.ok(link, "accepted suggestion renders as a wikilink");
  assert.equal(link.textContent, "Mysterious Stranger");
});

test("Tab inserts a literal tab character instead of moving focus", () => {
  const editor = doc.getElementById("editor");
  const el = editor.children[editor.children.length - 1];
  editor.focus();
  selectDeepEnd(el);
  key(el, "Tab");
  assert.equal(doc.activeElement, editor, "focus stays in the editor, not shifted away");
  assert.ok(el.dataset.raw.includes("\t"), "raw line contains a literal tab character");
});

test("focus mode collapses to a single column and back", () => {
  doc.getElementById("toggle-focus").click();
  assert.ok(doc.body.classList.contains("focus-mode"));
  doc.getElementById("toggle-focus").click();
  assert.ok(!doc.body.classList.contains("focus-mode"));
});

test("focus mode hides the doc bar and save status; Escape exits", () => {
  const docBar = doc.getElementById("doc-bar");
  const saveStatus = doc.getElementById("save-status");
  doc.getElementById("toggle-focus").click();
  assert.ok(doc.body.classList.contains("focus-mode"));
  assert.ok(docBar.hidden, "doc bar hidden in focus mode");
  assert.ok(saveStatus.hidden, "save status hidden in focus mode");
  key(doc.body, "Escape");
  assert.ok(!doc.body.classList.contains("focus-mode"));
  assert.ok(!docBar.hidden, "doc bar restored after Escape");
  assert.ok(!saveStatus.hidden, "save status restored after Escape");
});

test("focus mode reveals the doc bar when the mouse nears the top, hides after a debounced grace period", async () => {
  const docBar = doc.getElementById("doc-bar");
  doc.getElementById("toggle-focus").click();
  assert.ok(docBar.hidden);
  doc.dispatchEvent(new win.MouseEvent("mousemove", { bubbles: true, clientY: 10 }));
  assert.ok(!docBar.hidden, "revealed near top edge");
  doc.dispatchEvent(new win.MouseEvent("mousemove", { bubbles: true, clientY: 300 }));
  assert.ok(!docBar.hidden, "not hidden immediately — debounce grace period hasn't elapsed");
  await new Promise((r) => setTimeout(r, 350));
  assert.ok(docBar.hidden, "hidden once the ~300ms grace period passes without returning");
  key(doc.body, "Escape"); // exit focus mode so later tests start clean
});

test("settings panel: open and close via the toggle button", () => {
  const btn = doc.getElementById("open-settings");
  const panel = doc.getElementById("settings-panel");
  assert.ok(panel.hidden, "starts closed");
  btn.click();
  assert.ok(!panel.hidden, "opens on click");
  btn.click();
  assert.ok(panel.hidden, "closes when clicked again while open");
});

test("settings panel: close via the ✕ button", () => {
  const panel = doc.getElementById("settings-panel");
  doc.getElementById("open-settings").click();
  assert.ok(!panel.hidden);
  panel.querySelector('[data-action="close-settings"]').click();
  assert.ok(panel.hidden);
});

test("settings panel: close via Escape", () => {
  const panel = doc.getElementById("settings-panel");
  doc.getElementById("open-settings").click();
  assert.ok(!panel.hidden);
  key(doc.body, "Escape");
  assert.ok(panel.hidden);
});

test("settings panel opens; theme chip switches theme; panel stays open through it", () => {
  doc.getElementById("open-settings").click();
  const panel = doc.getElementById("settings-panel");
  assert.ok(!panel.hidden);
  const sepia = [...panel.querySelectorAll(".chip")].find((c) => c.textContent === "Sepia");
  sepia.click();
  assert.equal(doc.documentElement.dataset.theme, "sepia");
  // The chip click rebuilds the panel's DOM (setSetting -> renderSettingsPanel)
  // before the document-level outside-click handler runs in the same click's
  // bubble phase. That handler must not mistake the now-detached old chip
  // for a click outside the panel and close it.
  assert.ok(!panel.hidden, "panel stays open after a click on a control inside it");
});

test("novel template applies page mode + indents, preserves theme", () => {
  const panel = doc.getElementById("settings-panel");
  const novel = [...panel.querySelectorAll(".template-btn")].find((b) =>
    b.textContent.includes("Novel")
  );
  novel.click();
  assert.ok(doc.body.classList.contains("page-mode"));
  assert.ok(!doc.body.classList.contains("para-indent"), "templates no longer force indent");
  assert.equal(doc.documentElement.dataset.theme, "sepia"); // preserved
  assert.equal(doc.documentElement.style.getPropertyValue("--measure"), "6in");
});

test("blank template restores defaults; settings persist to storage", async () => {
  const panel = doc.getElementById("settings-panel");
  const blank = [...panel.querySelectorAll(".template-btn")].find((b) =>
    b.textContent.includes("Blank")
  );
  blank.click();
  assert.ok(!doc.body.classList.contains("page-mode"));
  await new Promise((r) => setTimeout(r, 700));
  assert.ok(win.localStorage.getItem("quickdraft:data").includes('\\"theme\\":\\"sepia\\"'));
});
