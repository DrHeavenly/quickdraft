// links.js — [[wiki-link]] extraction, resolution, backlinks, rename cascade.
// Titles resolve case-insensitively; link text preserves what the user typed.

const LINK_RE = /\[\[([^\[\]]+?)\]\]/g;

export function extractLinks(text) {
  const out = [];
  for (const m of text.matchAll(LINK_RE)) out.push(m[1].trim());
  return out;
}

// title (lowercased) -> docId. Later docs never shadow earlier on collision;
// collisions reported so the UI can warn.
export function titleIndex(project) {
  const index = new Map();
  const collisions = [];
  for (const doc of Object.values(project.docs)) {
    const key = doc.title.trim().toLowerCase();
    if (index.has(key)) collisions.push(doc.title);
    else index.set(key, doc.id);
  }
  return { index, collisions };
}

export function resolve(project, name) {
  return titleIndex(project).index.get(name.trim().toLowerCase()) ?? null;
}

// docId -> [{fromId, line, snippet}] for every doc that links to it.
export function backlinks(project) {
  const { index } = titleIndex(project);
  const map = new Map();
  for (const doc of Object.values(project.docs)) {
    const lines = doc.text.split("\n");
    lines.forEach((line, i) => {
      for (const name of extractLinks(line)) {
        const target = index.get(name.toLowerCase());
        if (!target || target === doc.id) continue;
        if (!map.has(target)) map.set(target, []);
        map.get(target).push({ fromId: doc.id, line: i, snippet: line.trim() });
      }
    });
  }
  return map;
}

// Links pointing at no existing doc (candidates for stub creation).
export function danglingLinks(project) {
  const { index } = titleIndex(project);
  const out = new Set();
  for (const doc of Object.values(project.docs))
    for (const name of extractLinks(doc.text))
      if (!index.has(name.toLowerCase())) out.add(name);
  return [...out];
}

// Renaming a doc rewrites every [[old]] to [[new]] across the project.
// Case-insensitive match on the link name; returns count of rewrites.
export function renameCascade(project, oldTitle, newTitle) {
  const target = oldTitle.trim().toLowerCase();
  let count = 0;
  for (const doc of Object.values(project.docs)) {
    doc.text = doc.text.replace(LINK_RE, (whole, name) => {
      if (name.trim().toLowerCase() === target) {
        count++;
        return `[[${newTitle}]]`;
      }
      return whole;
    });
  }
  return count;
}
