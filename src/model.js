// model.js — project/doc/tree operations. Pure functions, no I/O.
// A doc is a doc; the manuscript tree decides whether it's a chapter/scene.
// Docs not referenced by the tree are notes.

export function createProject(name = "Untitled") {
  return { name, docs: {}, tree: [], settings: {} };
}

let idCounter = 0;
export function makeId(now = Date.now()) {
  return `d${now.toString(36)}${(idCounter++).toString(36)}`;
}

export function createDoc(project, { title = "Untitled", text = "" } = {}) {
  const id = makeId();
  const now = new Date().toISOString();
  project.docs[id] = { id, title, text, created: now, updated: now };
  return project.docs[id];
}

export function updateDoc(project, id, patch) {
  const doc = project.docs[id];
  if (!doc) throw new Error(`No doc ${id}`);
  if (patch.title != null) doc.title = patch.title;
  if (patch.text != null) doc.text = patch.text;
  doc.updated = new Date().toISOString();
  return doc;
}

export function deleteDoc(project, id) {
  if (!project.docs[id]) throw new Error(`No doc ${id}`);
  demote(project, id); // remove any tree references first
  delete project.docs[id];
}

// --- tree ---

export function treeRole(project, id) {
  for (const ch of project.tree) {
    if (ch.docId === id) return "chapter";
    if (ch.children.includes(id)) return "scene";
  }
  return "note";
}

export function isNote(project, id) {
  return treeRole(project, id) === "note";
}

export function noteIds(project) {
  return Object.keys(project.docs).filter((id) => isNote(project, id));
}

export function promoteToChapter(project, id, index = project.tree.length) {
  requireDoc(project, id);
  if (treeRole(project, id) !== "note")
    throw new Error(`Doc ${id} is already in the manuscript.`);
  project.tree.splice(index, 0, { docId: id, children: [] });
}

export function promoteToScene(project, id, chapterDocId, index) {
  requireDoc(project, id);
  if (treeRole(project, id) !== "note")
    throw new Error(`Doc ${id} is already in the manuscript.`);
  const ch = project.tree.find((c) => c.docId === chapterDocId);
  if (!ch) throw new Error(`No chapter ${chapterDocId}`);
  ch.children.splice(index ?? ch.children.length, 0, id);
}

// Remove from tree → becomes a note. Demoting a chapter demotes its scenes too.
export function demote(project, id) {
  const i = project.tree.findIndex((c) => c.docId === id);
  if (i !== -1) {
    project.tree.splice(i, 1);
    return;
  }
  for (const ch of project.tree) {
    const j = ch.children.indexOf(id);
    if (j !== -1) {
      ch.children.splice(j, 1);
      return;
    }
  }
}

export function moveChapter(project, id, newIndex) {
  const i = project.tree.findIndex((c) => c.docId === id);
  if (i === -1) throw new Error(`No chapter ${id}`);
  const [ch] = project.tree.splice(i, 1);
  project.tree.splice(clamp(newIndex, 0, project.tree.length), 0, ch);
}

export function moveScene(project, id, toChapterDocId, newIndex) {
  let from = null;
  for (const ch of project.tree)
    if (ch.children.includes(id)) from = ch;
  if (!from) throw new Error(`No scene ${id}`);
  const to = project.tree.find((c) => c.docId === toChapterDocId);
  if (!to) throw new Error(`No chapter ${toChapterDocId}`);
  from.children.splice(from.children.indexOf(id), 1);
  to.children.splice(clamp(newIndex ?? to.children.length, 0, to.children.length), 0, id);
}

// --- word counts ---

export function wordCount(text) {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

export function docWords(project, id) {
  return wordCount(requireDoc(project, id).text);
}

export function chapterWords(project, chapterDocId) {
  const ch = project.tree.find((c) => c.docId === chapterDocId);
  if (!ch) throw new Error(`No chapter ${chapterDocId}`);
  return (
    docWords(project, ch.docId) +
    ch.children.reduce((n, s) => n + docWords(project, s), 0)
  );
}

export function bookWords(project) {
  return project.tree.reduce((n, ch) => n + chapterWords(project, ch.docId), 0);
}

// --- helpers ---

function requireDoc(project, id) {
  const doc = project.docs[id];
  if (!doc) throw new Error(`No doc ${id}`);
  return doc;
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}
