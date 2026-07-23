// app.js — boot, state, sidebar, autosave, backlinks, import/export UI.
import { createStore, CorruptStoreError } from "../store.js";
import * as M from "../model.js";
import { backlinks, resolve, renameCascade } from "../links.js";
import { exportProject, importProject, compileManuscript } from "../export.js";
import { createEditor } from "./editor.js";
import { THEMES, FONTS, normalizeSettings, fontStack } from "../settings.js";
import { TEMPLATES, applyTemplate } from "../templates.js";

const $ = (id) => document.getElementById(id);
const store = createStore(localStorage);
let project = null;
let currentId = null;
let saveTimer = null;

// --- boot ---

function boot() {
  try {
    project = store.load();
  } catch (e) {
    if (e instanceof CorruptStoreError) return showRecoveryModal(e);
    throw e;
  }
  if (!project) {
    project = M.createProject("My Book");
    const ch = M.createDoc(project, { title: "Chapter One", text: "" });
    M.promoteToChapter(project, ch.id);
    store.save(project);
  }
  store.snapshot(project);
  setInterval(() => store.snapshot(project), 5 * 60 * 1000);
  project.settings = normalizeSettings(project.settings);
  applySettings();
  currentId = project.tree[0]?.docId ?? Object.keys(project.docs)[0] ?? null;
  renderAll();
}

// --- settings ---

function applySettings() {
  const s = normalizeSettings(project.settings);
  document.documentElement.dataset.theme = s.theme;
  const r = document.documentElement.style;
  r.setProperty("--editor-font", fontStack(s));
  r.setProperty("--editor-size", s.fontSize + "px");
  r.setProperty("--editor-lh", String(s.lineHeight));
  r.setProperty("--measure", s.page === "6x9" ? "6in" : s.page === "letter" ? "8.5in" : s.measure + "ch");
  r.setProperty("--page-pad", s.page === "letter" ? "1in" : "0.75in");
  document.body.classList.toggle("para-indent", s.paragraph === "indent");
  document.body.classList.toggle("page-mode", Boolean(s.page));
  for (const f of s.customFonts) registerFont(f);
}

const registeredFonts = new Set();
function registerFont(f) {
  if (registeredFonts.has(f.name)) return;
  try {
    const face = new FontFace(f.name, `url(${f.dataUrl})`);
    face.load().then((loaded) => document.fonts.add(loaded));
    registeredFonts.add(f.name);
  } catch { /* invalid font file — selector just falls back */ }
}

function setSetting(patch) {
  project.settings = normalizeSettings({ ...project.settings, ...patch });
  applySettings();
  scheduleSave();
  renderSettingsPanel();
}

// Rebuilds panel contents on every change (chips, sliders, template picks all
// call this). Interactive elements carry data-action so a single delegated
// listener on the panel (wired once, below) handles clicks — no per-render
// addEventListener calls to accumulate or go stale.
function activeTemplateId(s) {
  return s.page === "6x9" ? "novel" : s.page === "letter" ? "manuscript" : "blank";
}

function renderSettingsPanel() {
  const panel = $("settings-panel");
  const s = normalizeSettings(project.settings);
  panel.textContent = "";
  const add = (html) => panel.insertAdjacentHTML("beforeend", html);

  add(`<div class="settings-head"><span>Settings</span><button class="ghost" data-action="close-settings">✕</button></div>`);

  add(`<div class="set-label">Theme</div><div class="set-row">${THEMES.map(
    (t) => `<button class="chip${s.theme === t.id ? " on" : ""}" data-action="set-theme" data-value="${t.id}">${t.label}</button>`
  ).join("")}</div>`);

  add(`<div class="set-label">Font</div>`);
  const sel = document.createElement("select");
  sel.className = "set-select";
  for (const f of [...FONTS, ...s.customFonts.map((c) => ({ id: c.name, label: c.name + " (imported)" }))]) {
    const o = document.createElement("option");
    o.value = f.id;
    o.textContent = f.label;
    if (s.font === f.id) o.selected = true;
    sel.appendChild(o);
  }
  sel.addEventListener("change", () => setSetting({ font: sel.value }));
  panel.appendChild(sel);
  add(`<button class="ghost" data-action="import-font">Import font…</button>`);

  const slider = (label, key, min, max, step, val) => {
    add(`<div class="set-label">${label} <span class="muted">${val}</span></div>`);
    const i = document.createElement("input");
    Object.assign(i, { type: "range", min, max, step, value: val });
    i.addEventListener("input", () => setSetting({ [key]: Number(i.value) }));
    panel.appendChild(i);
  };
  slider("Text size", "fontSize", 12, 28, 1, s.fontSize);
  slider("Line height", "lineHeight", 1.2, 2.5, 0.1, s.lineHeight);
  if (!s.page) slider("Line width (ch)", "measure", 40, 100, 1, s.measure);

  add(`<div class="set-label">Paragraphs</div><div class="set-row">${[["space", "Spaced"], ["indent", "Indented"]].map(
    ([id, label]) => `<button class="chip${s.paragraph === id ? " on" : ""}" data-action="set-paragraph" data-value="${id}">${label}</button>`
  ).join("")}</div>`);

  add(`<div class="set-label">Templates</div>`);
  for (const t of TEMPLATES) {
    add(`<button class="template-btn" data-action="apply-template" data-value="${t.id}">
      <div class="t-label">${t.label}${activeTemplateId(s) === t.id ? " ✓" : ""}</div>
      <div class="muted">${t.description}</div>
    </button>`);
  }
}

$("settings-panel").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const { action, value } = btn.dataset;
  if (action === "close-settings") closeSettings();
  else if (action === "set-theme") setSetting({ theme: value });
  else if (action === "set-paragraph") setSetting({ paragraph: value });
  else if (action === "apply-template") {
    project.settings = applyTemplate(project.settings, value);
    applySettings();
    scheduleSave();
    renderSettingsPanel();
  } else if (action === "import-font") $("font-file").click();
});

function openSettings() {
  closeInfo(); // one side panel at a time
  $("settings-panel").hidden = false;
  renderSettingsPanel();
}

function closeSettings() {
  $("settings-panel").hidden = true;
}

function toggleSettings() {
  $("settings-panel").hidden ? openSettings() : closeSettings();
}

$("open-settings").addEventListener("click", toggleSettings);

// --- info panel ---

// Single source of truth for shortcuts: the Info page renders from this
// table, so docs can't drift from behavior.
const KEYBINDS = [
  { keys: ["Delete"], description: "Delete the open document (when not typing in it)" },
  { keys: ["Enter"], description: "Confirm an open dialog" },
  { keys: ["Esc"], description: "Close dialog or panel; exit focus mode" },
  { keys: ["⌘/Ctrl", ","], description: "Toggle settings" },
  { keys: ["⌘/Ctrl", "⇧", "F"], description: "Toggle focus mode" },
  { keys: ["⌘/Ctrl", "E"], description: "Switch between sidebar and editor" },
  { keys: ["⌘/Ctrl", "B"], description: "Bold (in the editor)" },
  { keys: ["⌘/Ctrl", "I"], description: "Italic (in the editor)" },
  { keys: ["⌘/Ctrl", "Z"], description: "Undo (⇧ for redo, in the editor)" },
  { keys: ["Tab"], description: "Insert an indent (in the editor)" },
];

function renderInfoPanel() {
  const panel = $("info-panel");
  panel.textContent = "";
  const add = (html) => panel.insertAdjacentHTML("beforeend", html);
  add(`<div class="settings-head"><span>Info</span><button class="ghost" data-action="close-info">✕</button></div>`);

  add(`<div class="set-label">Shortcuts</div>`);
  const rows = KEYBINDS.map(
    (k) =>
      `<tr><td>${k.keys.map((x) => `<kbd>${x}</kbd>`).join(" ")}</td><td>${k.description}</td></tr>`
  ).join("");
  add(`<table class="kb-table">${rows}</table>`);

  add(`<div class="set-label">Writing</div>
  <div class="info-text">Lines format as you type: <kbd>#</kbd>, <kbd>##</kbd>,
  <kbd>###</kbd> for headings, **bold**, *italic*, <kbd>&gt;</kbd> for a
  quote, <kbd>-</kbd> or <kbd>1.</kbd> for lists, <kbd>---</kbd> for a
  divider. Type [[ to link to any document — clicking a link to a name that
  doesn't exist yet creates it as a note. Tab indents.</div>`);

  add(`<div class="set-label">Documents</div>
  <div class="info-text">Content holds your book in order; Notes hold
  everything else. A note and a chapter are the same kind of document —
  move them between sections with the button in the top bar. Backlinks
  (right panel) list every document that links to the open one.</div>`);

  add(`<div class="set-label">Storage</div>
  <div class="info-text">Your project is saved in this browser, with
  rolling snapshots for recovery. Browser storage can be cleared by the
  system — export a JSON backup regularly (File → Export JSON).</div>`);
}

function openInfo() {
  closeSettings();
  $("info-panel").hidden = false;
  renderInfoPanel();
}

function closeInfo() {
  $("info-panel").hidden = true;
}

$("open-info").addEventListener("click", () => {
  $("info-panel").hidden ? openInfo() : closeInfo();
});

$("info-panel").addEventListener("click", (e) => {
  if (e.target.closest("[data-action='close-info']")) closeInfo();
});

// Close settings/file menu on outside click, and settings/file menu/focus
// mode on Escape — one listener each, not per-widget.
//
// Uses composedPath() rather than settingsPanel.contains(e.target) / e.target
// deliberately: a click on a chip runs setSetting() -> renderSettingsPanel(),
// which rebuilds the panel's DOM (panel.textContent = "" then re-adds fresh
// nodes) *before* this listener runs, since it's later in the same click's
// bubble phase. By then the original e.target (the old chip) has already
// been detached, so `.contains(e.target)` sees a node that isn't inside
// anything anymore and misreads the click as "outside" — closing the panel
// out from under itself. composedPath() is captured at dispatch time and
// stays correct regardless of DOM mutations a handler makes along the way.
document.addEventListener("click", (e) => {
  const path = e.composedPath();
  const settingsPanel = $("settings-panel");
  if (!settingsPanel.hidden && !path.includes(settingsPanel) && !path.includes($("open-settings"))) {
    closeSettings();
  }
  const infoPanel = $("info-panel");
  if (!infoPanel.hidden && !path.includes(infoPanel) && !path.includes($("open-info"))) {
    closeInfo();
  }
  const fileMenu = $("file-menu");
  if (!fileMenu.hidden && !path.includes(fileMenu) && !path.includes($("file-menu-btn"))) {
    closeFileMenu();
  }
});

// --- keyboard shortcut layer (see KEYBINDS; Info page renders from it) ---

// True when the keystroke is aimed at text entry — editing bindings must
// never fire from these contexts.
function inEditableContext(e) {
  const t = e.target;
  if (!t || !t.closest) return false;
  return Boolean(
    t.closest("#ed-sheet") ||
      t.isContentEditable ||
      /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)
  );
}

function cycleSidebarEditor() {
  const inSidebar = $("sidebar").contains(document.activeElement);
  if (inSidebar) {
    $("ed-sheet").focus();
  } else {
    const target =
      $("sidebar").querySelector(".doc-item.active") ??
      $("sidebar").querySelector(".doc-item");
    target?.focus();
  }
}

// ArrowUp/Down move through sidebar items in visual order; Enter on a
// button already clicks natively.
$("sidebar").addEventListener("keydown", (e) => {
  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
  const items = [...$("sidebar").querySelectorAll(".doc-item")];
  const i = items.indexOf(document.activeElement);
  if (i === -1) return;
  e.preventDefault();
  const next = items[i + (e.key === "ArrowDown" ? 1 : -1)];
  next?.focus();
});

document.addEventListener("keydown", (e) => {
  const mod = e.metaKey || e.ctrlKey;
  const modalOpen = $("modal-root").childElementCount > 0;

  // Modal has absolute priority: Enter confirms, Escape cancels.
  if (modalOpen) {
    if (e.key === "Enter") {
      e.preventDefault();
      ($("modal-root").querySelector(".primary") ?? $("modal-root").querySelector("button"))?.click();
    } else if (e.key === "Escape") {
      $("modal-root").textContent = "";
    }
    return;
  }

  if (e.key === "Escape") {
    // autocomplete is handled inside the editor before this runs
    if (!$("settings-panel").hidden) return closeSettings();
    if (!$("info-panel").hidden) return closeInfo();
    if (!$("file-menu").hidden) return closeFileMenu();
    if (document.body.classList.contains("focus-mode")) exitFocusMode();
    return;
  }
  if (mod && e.key === ",") {
    e.preventDefault();
    return toggleSettings();
  }
  if (mod && e.shiftKey && e.key.toLowerCase() === "f") {
    e.preventDefault();
    return document.body.classList.contains("focus-mode") ? exitFocusMode() : enterFocusMode();
  }
  if (mod && !e.shiftKey && e.key.toLowerCase() === "e") {
    e.preventDefault();
    return cycleSidebarEditor();
  }
  if ((e.key === "Delete" || e.key === "Backspace") && !mod && !inEditableContext(e)) {
    e.preventDefault();
    requestDeleteCurrentDoc();
  }
});

$("font-file").addEventListener("change", async () => {
  const file = $("font-file").files[0];
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) {
    modal("Font too large", "Imported fonts are stored in browser storage; keep them under 2 MB.", []);
    return;
  }
  const name = file.name.replace(/\.(woff2?|ttf|otf)$/i, "");
  const dataUrl = await new Promise((res) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.readAsDataURL(file);
  });
  const customFonts = [...project.settings.customFonts.filter((f) => f.name !== name), { name, dataUrl }];
  setSetting({ customFonts, font: name });
  $("font-file").value = "";
});

function showRecoveryModal(err) {
  const snaps = store.listSnapshots();
  modal(
    "Stored data is corrupted",
    `${err.message} Your data has NOT been deleted. ` +
      (snaps.length
        ? `${snaps.length} snapshot(s) are available to restore.`
        : "No snapshots are available."),
    snaps.length
      ? [["Restore newest snapshot", () => { project = store.recover(); currentId = project.tree[0]?.docId ?? null; renderAll(); }]]
      : []
  );
}

// --- save ---

function scheduleSave() {
  clearTimeout(saveTimer);
  $("save-status").textContent = "…";
  saveTimer = setTimeout(() => {
    store.save(project);
    $("save-status").textContent = "Saved";
  }, 500);
}

function touch(id, patch) {
  M.updateDoc(project, id, patch);
  scheduleSave();
}

// --- editor wiring ---

const editor = createEditor($("ed-sheet"), {
  getText: () => project.docs[currentId]?.text ?? "",
  setText: (text) => {
    touch(currentId, { text });
    renderCounts();
    renderBacklinks();
  },
  getTitles: () => Object.values(project.docs).map((d) => d.title),
  onWikiLink: (name) => {
    let id = resolve(project, name);
    if (!id) {
      id = M.createDoc(project, { title: name, text: "" }).id; // stub note
      scheduleSave();
    }
    open(id);
  },
});

function open(id) {
  editor.commit();
  currentId = id;
  renderAll();
}

// --- rendering ---

function renderAll() {
  renderSidebar();
  renderDocBar();
  editor.load();
  renderCounts();
  renderBacklinks();
}

function docButton(id, cls) {
  const b = document.createElement("button");
  b.className = `doc-item ${cls}${id === currentId ? " active" : ""}`;
  b.textContent = project.docs[id].title || "Untitled";
  b.addEventListener("click", () => open(id));
  return b;
}

// Collapsed-state is UI preference, not project data — lives in its own key.
const COLLAPSE_KEY = "quickdraft:collapsed";
let collapsedIds;
try {
  collapsedIds = new Set(JSON.parse(localStorage.getItem(COLLAPSE_KEY) ?? "[]"));
} catch {
  collapsedIds = new Set();
}
function saveCollapsed() {
  localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...collapsedIds]));
}

function treeItem(node, depth) {
  const b = docButton(node.docId, "content");
  b.style.paddingLeft = 8 + depth * 14 + "px";
  b.draggable = true;
  b.dataset.docId = node.docId;
  const t = document.createElement("span");
  t.className = "tree-toggle";
  if (node.children.length) {
    t.textContent = collapsedIds.has(node.docId) ? "▸" : "▾";
    t.addEventListener("click", (e) => {
      e.stopPropagation();
      collapsedIds.has(node.docId) ? collapsedIds.delete(node.docId) : collapsedIds.add(node.docId);
      saveCollapsed();
      renderSidebar();
    });
  } else {
    t.textContent = ""; // keeps text aligned with expandable siblings
  }
  b.prepend(t);
  return b;
}

function renderSidebar() {
  $("project-name").textContent = project.name;
  const tree = $("tree");
  tree.textContent = "";
  const emit = (nodes, depth) => {
    for (const node of nodes) {
      tree.appendChild(treeItem(node, depth));
      if (node.children.length && !collapsedIds.has(node.docId)) emit(node.children, depth + 1);
    }
  };
  emit(project.tree, 0);
  const notes = $("notes");
  notes.textContent = "";
  for (const id of M.noteIds(project)) {
    const b = docButton(id, "note");
    b.draggable = true;
    b.dataset.docId = id;
    notes.appendChild(b);
  }
  $("book-words").textContent = pluralWords(M.bookWords(project));
}

// --- sidebar drag & drop: reorder as sibling (top/bottom zones) or nest
// inside (middle zone). Notes dragged into the tree are promoted. ---

let dragId = null;

function parentAndIndexOf(id) {
  let out = null;
  M.walkTree(project, (node, parent, _d, siblings) => {
    if (node.docId === id) {
      out = { parentId: parent ? parent.docId : null, index: siblings.indexOf(node) };
      return false;
    }
  });
  return out;
}

function clearDropMarkers() {
  for (const el of document.querySelectorAll(".drop-before, .drop-after, .drop-into"))
    el.classList.remove("drop-before", "drop-after", "drop-into");
}

function dropZone(e, item) {
  const r = item.getBoundingClientRect();
  const y = (e.clientY - r.top) / r.height;
  return y < 0.25 ? "before" : y > 0.75 ? "after" : "into";
}

for (const container of ["tree", "notes"]) {
  $(container).addEventListener("dragstart", (e) => {
    const item = e.target.closest(".doc-item");
    if (!item) return;
    dragId = item.dataset.docId;
    e.dataTransfer.effectAllowed = "move";
  });
}

$("tree").addEventListener("dragover", (e) => {
  if (!dragId) return;
  e.preventDefault();
  clearDropMarkers();
  const item = e.target.closest(".doc-item");
  if (item && item.dataset.docId !== dragId) item.classList.add("drop-" + dropZone(e, item));
});

$("tree").addEventListener("dragleave", clearDropMarkers);

$("tree").addEventListener("drop", (e) => {
  e.preventDefault();
  clearDropMarkers();
  if (!dragId) return;
  const item = e.target.closest(".doc-item");
  const isNote = M.treeRole(project, dragId) === "note";
  try {
    if (!item || item.dataset.docId === dragId) {
      // empty area: append at root
      if (isNote) M.promote(project, dragId);
      else M.move(project, dragId, null, null);
    } else {
      const targetId = item.dataset.docId;
      const zone = dropZone(e, item);
      if (zone === "into") {
        if (isNote) M.promote(project, dragId, targetId);
        else M.move(project, dragId, targetId, null);
      } else {
        const pos = parentAndIndexOf(targetId);
        const index = pos.index + (zone === "after" ? 1 : 0);
        if (isNote) M.promote(project, dragId, pos.parentId, index);
        else M.move(project, dragId, pos.parentId, index);
      }
    }
    scheduleSave();
    renderSidebar();
  } catch (err) {
    $("save-status").textContent = err.message; // cycle/depth guard, loudly
  }
  dragId = null;
});

// Dragging a content doc onto the Notes list demotes it (children adopted).
$("notes").addEventListener("dragover", (e) => {
  if (dragId && M.treeRole(project, dragId) === "content") e.preventDefault();
});
$("notes").addEventListener("drop", (e) => {
  e.preventDefault();
  if (dragId && M.treeRole(project, dragId) === "content") {
    M.demote(project, dragId);
    scheduleSave();
    renderSidebar();
  }
  dragId = null;
});

function renderDocBar() {
  const doc = project.docs[currentId];
  if (!doc) return;
  $("doc-title").value = doc.title;
  const role = M.treeRole(project, currentId);
  $("toggle-role").textContent = role === "note" ? "Add to Content" : "Move to Notes";
  $("add-subdoc").hidden = role !== "content";
}

function pluralWords(n) {
  return `${n} ${n === 1 ? "word" : "words"}`;
}

function renderCounts() {
  const doc = project.docs[currentId];
  if (doc) $("doc-words").textContent = pluralWords(M.wordCount(doc.text));
  $("book-words").textContent = pluralWords(M.bookWords(project));
}

function renderBacklinks() {
  const el = $("backlinks");
  el.textContent = "";
  const list = backlinks(project).get(currentId) ?? [];
  if (list.length === 0) {
    el.innerHTML = '<div class="muted" style="padding:6px 8px">No backlinks yet.</div>';
    return;
  }
  for (const b of list) {
    const btn = document.createElement("button");
    btn.className = "backlink";
    btn.innerHTML = `<div class="from"></div><div class="snippet"></div>`;
    btn.querySelector(".from").textContent = project.docs[b.fromId].title;
    btn.querySelector(".snippet").textContent = b.snippet;
    btn.addEventListener("click", () => open(b.fromId));
    el.appendChild(btn);
  }
}

// --- doc bar actions ---

$("doc-title").addEventListener("change", () => {
  const doc = project.docs[currentId];
  const newTitle = $("doc-title").value.trim() || "Untitled";
  if (newTitle !== doc.title) {
    const n = renameCascade(project, doc.title, newTitle);
    touch(currentId, { title: newTitle });
    if (n > 0) $("save-status").textContent = `Saved · ${n} link(s) updated`;
    renderAll();
  }
});

$("toggle-role").addEventListener("click", () => {
  const role = M.treeRole(project, currentId);
  if (role === "note") M.promoteToChapter(project, currentId);
  else M.demote(project, currentId);
  scheduleSave();
  renderAll();
});

let focusRevealTimer = null;

function enterFocusMode() {
  document.body.classList.add("focus-mode");
  clearTimeout(focusRevealTimer);
  $("doc-bar").hidden = true;
  $("save-status").hidden = true;
}

function exitFocusMode() {
  document.body.classList.remove("focus-mode");
  clearTimeout(focusRevealTimer);
  $("doc-bar").hidden = false;
  $("save-status").hidden = false;
}

$("toggle-focus").addEventListener("click", () => {
  document.body.classList.contains("focus-mode") ? exitFocusMode() : enterFocusMode();
});

// Reveal the doc bar (and its Focus/role/Delete controls) while the mouse is
// near the top edge OR already over the revealed bar itself — moving onto
// the bar must not immediately re-hide it just because its own height
// pushes past the 60px zone. Hiding is debounced by ~300ms so a pointer
// sitting right at the boundary doesn't flap the bar in and out. No
// transition on the reveal itself — instant per the no-decorative-animation
// rule; the debounce is about when we decide to hide, not how it animates.
document.addEventListener("mousemove", (e) => {
  if (!document.body.classList.contains("focus-mode")) return;
  const docBar = $("doc-bar");
  const rect = docBar.getBoundingClientRect();
  const overBar =
    e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
  clearTimeout(focusRevealTimer);
  if (e.clientY <= 60 || overBar) {
    docBar.hidden = false;
  } else {
    focusRevealTimer = setTimeout(() => { docBar.hidden = true; }, 300);
  }
});

function requestDeleteCurrentDoc() {
  const doc = project.docs[currentId];
  if (!doc) return;
  modal("Delete document?", `“${doc.title}” will be permanently deleted.`, [
    ["Delete", () => {
      M.deleteDoc(project, currentId);
      currentId = project.tree[0]?.docId ?? Object.keys(project.docs)[0] ?? null;
      if (!currentId) {
        const ch = M.createDoc(project, { title: "Untitled", text: "" });
        currentId = ch.id;
      }
      scheduleSave();
      renderAll();
    }],
  ]);
}

$("delete-doc").addEventListener("click", requestDeleteCurrentDoc);

// --- sidebar actions ---

$("add-chapter").addEventListener("click", () => {
  const d = M.createDoc(project, { title: "New Chapter", text: "" });
  M.promoteToChapter(project, d.id);
  scheduleSave();
  open(d.id);
});

$("add-note").addEventListener("click", () => {
  const d = M.createDoc(project, { title: "New Note", text: "" });
  scheduleSave();
  open(d.id);
});

$("add-subdoc").addEventListener("click", () => {
  const d = M.createDoc(project, { title: "New Document", text: "" });
  try {
    M.promote(project, d.id, currentId);
  } catch (err) {
    M.deleteDoc(project, d.id); // depth cap — don't leave a stray note
    $("save-status").textContent = err.message;
    return;
  }
  collapsedIds.delete(currentId); // reveal the new child
  saveCollapsed();
  scheduleSave();
  open(d.id);
});

$("project-name").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    $("project-name").blur();
  } else if (e.key === "Escape") {
    $("project-name").textContent = project.name;
    $("project-name").blur();
  }
});

$("project-name").addEventListener("blur", () => {
  const el = $("project-name");
  const name = el.textContent.trim() || project.name;
  el.textContent = name;
  if (name !== project.name) {
    project.name = name;
    scheduleSave();
  }
});

// --- import/export ---

function download(filename, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function openFileMenu() {
  $("file-menu").hidden = false;
}

function closeFileMenu() {
  $("file-menu").hidden = true;
}

$("file-menu-btn").addEventListener("click", () => {
  $("file-menu").hidden ? openFileMenu() : closeFileMenu();
});

$("export-json").addEventListener("click", () => {
  closeFileMenu();
  editor.commit();
  download(`${project.name}.quickdraft.json`, exportProject(project), "application/json");
});

$("export-md").addEventListener("click", () => {
  closeFileMenu();
  editor.commit();
  download(`${project.name}.md`, compileManuscript(project), "text/markdown");
});

$("import-json").addEventListener("click", () => {
  closeFileMenu();
  $("import-file").click();
});
$("import-file").addEventListener("change", async () => {
  const file = $("import-file").files[0];
  if (!file) return;
  try {
    const imported = importProject(await file.text());
    modal(
      "Replace current project?",
      `Importing “${imported.name}” will replace the project currently open. Export first if unsure.`,
      [["Import", () => {
        project = imported;
        store.save(project);
        store.snapshot(project);
        currentId = project.tree[0]?.docId ?? Object.keys(project.docs)[0] ?? null;
        renderAll();
      }]]
    );
  } catch (e) {
    modal("Import failed", e.message, []);
  }
  $("import-file").value = "";
});

// --- modal helper ---

function modal(title, body, actions) {
  const root = $("modal-root");
  root.textContent = "";
  const box = document.createElement("div");
  box.className = "modal";
  const h = document.createElement("h2");
  h.textContent = title;
  const p = document.createElement("p");
  p.textContent = body;
  const row = document.createElement("div");
  row.className = "actions";
  const cancel = document.createElement("button");
  cancel.className = "ghost";
  cancel.textContent = actions.length ? "Cancel" : "Close";
  cancel.addEventListener("click", () => (root.textContent = ""));
  row.appendChild(cancel);
  for (const [label, fn] of actions) {
    const b = document.createElement("button");
    b.className = "primary";
    b.textContent = label;
    b.addEventListener("click", () => { root.textContent = ""; fn(); });
    row.appendChild(b);
  }
  box.append(h, p, row);
  root.appendChild(box);
}

// flush pending edits before the tab closes
window.addEventListener("beforeunload", () => {
  editor.commit();
  clearTimeout(saveTimer);
  if (project) store.save(project);
});

boot();
