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
});

test("typing markdown persists via debounced autosave", async () => {
  const el = selectLine(0);
  typeInto(el, "# Hello **world**");
  await new Promise((r) => setTimeout(r, 700));
  const raw = win.localStorage.getItem("quickdraft:data");
  assert.ok(raw.includes("Hello **world**"));
  assert.equal(doc.getElementById("save-status").textContent, "Saved");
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

test("focus mode collapses to a single column and back", () => {
  doc.getElementById("toggle-focus").click();
  assert.ok(doc.body.classList.contains("focus-mode"));
  doc.getElementById("toggle-focus").click();
  assert.ok(!doc.body.classList.contains("focus-mode"));
});

test("settings panel opens; theme chip switches theme", () => {
  doc.getElementById("open-settings").click();
  const panel = doc.getElementById("settings-panel");
  assert.ok(!panel.hidden);
  const sepia = [...panel.querySelectorAll(".chip")].find((c) => c.textContent === "Sepia");
  sepia.click();
  assert.equal(doc.documentElement.dataset.theme, "sepia");
});

test("novel template applies page mode + indents, preserves theme", () => {
  const panel = doc.getElementById("settings-panel");
  const novel = [...panel.querySelectorAll(".template-btn")].find((b) =>
    b.textContent.includes("Novel")
  );
  novel.click();
  assert.ok(doc.body.classList.contains("page-mode"));
  assert.ok(doc.body.classList.contains("para-indent"));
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
