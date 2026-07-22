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
  r.setProperty("--measure", s.page ? "6in" : s.measure + "ch");
  document.body.classList.toggle("para-indent", s.paragraph === "indent");
  document.body.classList.toggle("page-mode", s.page);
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

function renderSettingsPanel() {
  const panel = $("settings-panel");
  if (panel.hidden) return;
  const s = normalizeSettings(project.settings);
  panel.textContent = "";
  const add = (html) => panel.insertAdjacentHTML("beforeend", html);

  add(`<div class="settings-head"><span>Settings</span><button class="ghost" id="close-settings">✕</button></div>`);

  add(`<div class="set-label">Theme</div><div class="set-row" id="set-themes"></div>`);
  for (const t of THEMES) {
    const b = document.createElement("button");
    b.className = "chip" + (s.theme === t.id ? " on" : "");
    b.textContent = t.label;
    b.addEventListener("click", () => setSetting({ theme: t.id }));
    panel.querySelector("#set-themes").appendChild(b);
  }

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
  const imp = document.createElement("button");
  imp.className = "ghost";
  imp.textContent = "Import font file…";
  imp.addEventListener("click", () => $("font-file").click());
  panel.appendChild(imp);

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

  add(`<div class="set-label">Paragraphs</div><div class="set-row" id="set-para"></div>`);
  for (const [id, label] of [["space", "Spaced"], ["indent", "Indented"]]) {
    const b = document.createElement("button");
    b.className = "chip" + (s.paragraph === id ? " on" : "");
    b.textContent = label;
    b.addEventListener("click", () => setSetting({ paragraph: id }));
    panel.querySelector("#set-para").appendChild(b);
  }

  add(`<div class="set-label">Templates</div>`);
  for (const t of TEMPLATES) {
    const b = document.createElement("button");
    b.className = "template-btn";
    b.innerHTML = `<div class="t-label"></div><div class="muted"></div>`;
    b.querySelector(".t-label").textContent = t.label + (t.id === "novel" ? (s.page ? " ✓" : "") : "");
    b.querySelector(".muted").textContent = t.description;
    b.addEventListener("click", () => {
      project.settings = applyTemplate(project.settings, t.id);
      applySettings();
      scheduleSave();
      renderSettingsPanel();
    });
    panel.appendChild(b);
  }

  panel.querySelector("#close-settings").addEventListener("click", () => {
    panel.hidden = true;
  });
}

$("open-settings").addEventListener("click", () => {
  const panel = $("settings-panel");
  panel.hidden = !panel.hidden;
  renderSettingsPanel();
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
        : "No snapshots are available — export the raw data and contact support... which is you."),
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

const editor = createEditor($("editor"), {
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

function renderSidebar() {
  $("project-name").textContent = project.name;
  const tree = $("tree");
  tree.textContent = "";
  for (const ch of project.tree) {
    tree.appendChild(docButton(ch.docId, "chapter"));
    for (const s of ch.children) tree.appendChild(docButton(s, "scene"));
  }
  const notes = $("notes");
  notes.textContent = "";
  for (const id of M.noteIds(project)) notes.appendChild(docButton(id, "note"));
  $("book-words").textContent = `${M.bookWords(project)} words`;
}

function renderDocBar() {
  const doc = project.docs[currentId];
  if (!doc) return;
  $("doc-title").value = doc.title;
  const role = M.treeRole(project, currentId);
  $("toggle-role").textContent =
    role === "note" ? "→ Manuscript" : `→ Note (${role})`;
}

function renderCounts() {
  const doc = project.docs[currentId];
  if (doc) $("doc-words").textContent = `${M.wordCount(doc.text)} words`;
  $("book-words").textContent = `${M.bookWords(project)} words`;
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

$("toggle-focus").addEventListener("click", () =>
  document.body.classList.toggle("focus-mode")
);

$("delete-doc").addEventListener("click", () => {
  const doc = project.docs[currentId];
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
});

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

$("project-name").addEventListener("click", () => {
  const name = prompt("Project name:", project.name);
  if (name?.trim()) {
    project.name = name.trim();
    scheduleSave();
    renderSidebar();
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

$("export-json").addEventListener("click", () => {
  editor.commit();
  download(`${project.name}.quickdraft.json`, exportProject(project), "application/json");
});

$("export-md").addEventListener("click", () => {
  editor.commit();
  download(`${project.name}.md`, compileManuscript(project), "text/markdown");
});

$("import-json").addEventListener("click", () => $("import-file").click());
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
