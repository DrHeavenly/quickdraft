// model.js — project/doc/tree operations. Pure functions, no I/O.
// The Content tree is recursive: nodes are { docId, children: [node, ...] }
// to any depth (capped). A "folder" is just a doc with children. Docs not
// referenced by the tree are notes.

export const MAX_DEPTH = 8;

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
  demote(project, id); // children are adopted by the parent, then ref removed
  delete project.docs[id];
}

// --- tree walking helpers ---

// Visit every node depth-first. cb(node, parentNode|null, depth, siblings).
// Return false from cb to stop early.
export function walkTree(project, cb) {
  const walk = (nodes, parent, depth) => {
    for (const node of nodes) {
      if (cb(node, parent, depth, nodes) === false) return false;
      if (walk(node.children, node, depth + 1) === false) return false;
    }
    return true;
  };
  walk(project.tree, null, 0);
}

function findNode(project, id) {
  let found = null;
  walkTree(project, (node, parent, depth, siblings) => {
    if (node.docId === id) {
      found = { node, parent, depth, siblings };
      return false;
    }
  });
  return found;
}

// Depth-first flattened view: [{docId, depth}] in reading order.
export function flatTree(project) {
  const out = [];
  walkTree(project, (node, _p, depth) => {
    out.push({ docId: node.docId, depth });
  });
  return out;
}

function subtreeDepth(node) {
  return 1 + Math.max(0, ...node.children.map(subtreeDepth));
}

function isDescendant(node, id) {
  return node.children.some((c) => c.docId === id || isDescendant(c, id));
}

// --- roles ---

export function treeRole(project, id) {
  return findNode(project, id) ? "content" : "note";
}

export function isNote(project, id) {
  return treeRole(project, id) === "note";
}

export function noteIds(project) {
  return Object.keys(project.docs).filter((id) => isNote(project, id));
}

// --- structure ops ---

// Insert a note into the tree: at root (no parent) or under parentDocId.
export function promote(project, id, parentDocId = null, index = null) {
  requireDoc(project, id);
  if (findNode(project, id)) throw new Error(`Doc ${id} is already in Content.`);
  const target = parentDocId === null ? { siblings: project.tree, depth: -1 } : mustFind(project, parentDocId);
  const siblings = parentDocId === null ? project.tree : target.node.children;
  const depth = parentDocId === null ? 0 : target.depth + 1;
  if (depth + 1 > MAX_DEPTH) throw new Error(`Nesting deeper than ${MAX_DEPTH} levels is not allowed.`);
  siblings.splice(index ?? siblings.length, 0, { docId: id, children: [] });
}

// Remove a node from the tree → its doc becomes a note. The node's children
// are ADOPTED by its parent (spliced in at its position) — never orphaned.
export function demote(project, id) {
  const found = findNode(project, id);
  if (!found) return;
  const i = found.siblings.indexOf(found.node);
  found.siblings.splice(i, 1, ...found.node.children);
}

// Move a node (with its subtree) to a new parent (null = root) at index.
export function move(project, id, newParentDocId = null, index = null) {
  const found = mustFind(project, id);
  if (newParentDocId === id || isDescendant(found.node, newParentDocId))
    throw new Error(`Cannot move a document into its own descendant.`);
  let destSiblings, destDepth;
  if (newParentDocId === null) {
    destSiblings = project.tree;
    destDepth = 0;
  } else {
    const dest = mustFind(project, newParentDocId);
    destSiblings = dest.node.children;
    destDepth = dest.depth + 1;
  }
  if (destDepth + subtreeDepth(found.node) > MAX_DEPTH)
    throw new Error(`Nesting deeper than ${MAX_DEPTH} levels is not allowed.`);
  const from = found.siblings.indexOf(found.node);
  found.siblings.splice(from, 1);
  // if moving within the same sibling list, removal may shift the index
  let to = index ?? destSiblings.length;
  if (found.siblings === destSiblings && index !== null && index > from) to = index - 1;
  destSiblings.splice(clamp(to, 0, destSiblings.length), 0, found.node);
}

// --- legacy-shaped conveniences (root-level) ---

export function promoteToChapter(project, id, index = null) {
  promote(project, id, null, index);
}

export function promoteToScene(project, id, parentDocId, index = null) {
  promote(project, id, parentDocId, index);
}

export function moveChapter(project, id, newIndex) {
  move(project, id, null, newIndex);
}

// --- word counts ---

export function wordCount(text) {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

export function docWords(project, id) {
  return wordCount(requireDoc(project, id).text);
}

// Words in a doc plus its whole subtree.
export function subtreeWords(project, id) {
  const found = mustFind(project, id);
  const sum = (node) =>
    docWords(project, node.docId) + node.children.reduce((n, c) => n + sum(c), 0);
  return sum(found.node);
}

export const chapterWords = subtreeWords;

export function bookWords(project) {
  return project.tree.reduce((n, node) => n + subtreeWords(project, node.docId), 0);
}

// --- helpers ---

function mustFind(project, id) {
  const found = findNode(project, id);
  if (!found) throw new Error(`No content node ${id}`);
  return found;
}

function requireDoc(project, id) {
  const doc = project.docs[id];
  if (!doc) throw new Error(`No doc ${id}`);
  return doc;
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}
