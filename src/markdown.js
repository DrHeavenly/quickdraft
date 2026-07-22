// markdown.js — minimal line-based markdown for the hybrid editor.
// Supported: # h1-h3, > blockquote, - and 1. lists, --- hr, **bold**,
// *italic*, [[wiki-links]]. Pure functions, HTML always escaped first.

export function escapeHtml(s) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Inline pass. Input is RAW text; output is safe HTML.
export function parseInline(raw) {
  let s = escapeHtml(raw);
  // wiki-links first so their inner text isn't styled away
  s = s.replace(/\[\[([^\[\]]+?)\]\]/g, (_, name) => {
    const t = name.trim();
    return `<a class="wikilink" data-target="${t}" href="#">${t}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  return s;
}

// Classify a single line. Returns {type, html} where html is safe.
export function renderLine(line) {
  if (/^\s*$/.test(line)) return { type: "blank", html: "" };
  const h = line.match(/^(#{1,3})\s+(.*)$/);
  if (h) {
    const level = h[1].length;
    return { type: `h${level}`, html: `<h${level}>${parseInline(h[2])}</h${level}>` };
  }
  if (/^\s*---+\s*$/.test(line)) return { type: "hr", html: "<hr>" };
  const bq = line.match(/^>\s?(.*)$/);
  if (bq)
    return { type: "blockquote", html: `<blockquote>${parseInline(bq[1])}</blockquote>` };
  const ul = line.match(/^(\s*)[-*]\s+(.*)$/);
  if (ul)
    return { type: "li", html: `<div class="li"><span class="bullet">•</span>${parseInline(ul[2])}</div>` };
  const ol = line.match(/^(\s*)(\d+)\.\s+(.*)$/);
  if (ol)
    return { type: "li", html: `<div class="li"><span class="bullet">${ol[2]}.</span>${parseInline(ol[3])}</div>` };
  return { type: "p", html: `<p>${parseInline(line)}</p>` };
}

// Full-document render (used for preview/compile contexts, not the editor).
export function renderDoc(text) {
  return text
    .split("\n")
    .map((l) => {
      const r = renderLine(l);
      return r.type === "blank" ? '<p class="blank">&nbsp;</p>' : r.html;
    })
    .join("\n");
}
