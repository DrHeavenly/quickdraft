// editor.js — Google-Docs-flow hybrid editor. One contenteditable surface;
// every logical line is a child div, and every line is ALWAYS rendered
// (Word/Docs behavior) — markdown is the storage format only, never shown
// literally except as unfinished syntax (e.g. an unclosed "**"). Typing is
// native; each edit is reconstructed back into raw markdown via
// serializeLine() and reconciled against a fresh render. Structural edits
// (Enter, merges, paste) are intercepted so the line model stays
// authoritative.
import { renderLine } from "../markdown.js";

// ---- pure line (de)serialization: raw markdown <-> rendered DOM ----

function detectBlockType(el) {
  const child = el.firstElementChild;
  if (!child) return el.textContent === "" ? "blank" : "text";
  if (child.tagName === "BR") return "blank";
  switch (child.tagName) {
    case "H1": return "h1";
    case "H2": return "h2";
    case "H3": return "h3";
    case "HR": return "hr";
    case "BLOCKQUOTE": return "blockquote";
    case "P": return "p";
    case "DIV": return child.classList.contains("li") ? "li" : "text";
    default: return "text";
  }
}

function blockPrefix(type, child) {
  switch (type) {
    case "h1": return "# ";
    case "h2": return "## ";
    case "h3": return "### ";
    case "blockquote": return "> ";
    case "li": {
      const bullet = child?.querySelector(".bullet");
      const m = bullet ? bullet.textContent.match(/^(\d+)\.$/) : null;
      return m ? `${m[1]}. ` : "- ";
    }
    default: return "";
  }
}

function inlineNodesOf(type, child) {
  if (!child) return [];
  if (type === "li") {
    const bullet = child.querySelector(".bullet");
    return [...child.childNodes].filter((n) => n !== bullet);
  }
  return [...child.childNodes];
}

// Markdown markers for the inline nodes parseInline() can produce.
function marker(node) {
  if (node.tagName === "STRONG" || node.tagName === "B") return ["**", "**"];
  if (node.tagName === "EM" || node.tagName === "I") return ["*", "*"];
  if (node.tagName === "A" && node.classList.contains("wikilink")) return ["[[", "]]"];
  return null;
}

const ZWS = "\u200B"; // zero-width-space typing anchor setCaret() leaves
// behind at inline-formatting boundaries (see below) — never legitimate
// content, always stripped wherever raw is reconstructed.

function serializeChildren(nodes) {
  let out = "";
  for (const node of nodes) {
    if (node.nodeType === 3) out += node.textContent.replaceAll(ZWS, "");
    else if (node.nodeType === 1) {
      const m = marker(node);
      const inner = serializeChildren(node.childNodes);
      out += m ? m[0] + inner + m[1] : inner;
    }
  }
  return out;
}

// Reconstruct raw markdown from a rendered .ed-line's DOM. Walks child
// nodes: text -> text, STRONG/B -> **inner**, EM/I -> *inner*,
// a.wikilink -> [[textContent]]; then prepends the block prefix. blockType
// can be passed to skip re-detecting it; otherwise it's inferred from the
// DOM structure (also used as a safety net for un-rendered/bare-text lines).
export function serializeLine(el, blockType) {
  const type = blockType || detectBlockType(el);
  if (type === "blank") return "";
  if (type === "hr") return "---";
  if (type === "text") return el.textContent.replaceAll(ZWS, ""); // unrecognized structure
  const child = el.firstElementChild;
  return blockPrefix(type, child) + serializeChildren(inlineNodesOf(type, child));
}

// Length of the literal prefix a raw line's block markup consumes (e.g.
// "# ", "- ", "3. ") — mirrors markdown.js's line-level regexes, needed to
// adjust the caret when reconciliation changes a line's block type.
function prefixLenFromRaw(raw, type) {
  switch (type) {
    case "h1": case "h2": case "h3": {
      const m = raw.match(/^#{1,3}\s+/);
      return m ? m[0].length : 0;
    }
    case "blockquote": {
      const m = raw.match(/^>\s?/);
      return m ? m[0].length : 0;
    }
    case "li": {
      const ul = raw.match(/^\s*[-*]\s+/);
      if (ul) return ul[0].length;
      const ol = raw.match(/^\s*\d+\.\s+/);
      return ol ? ol[0].length : 0;
    }
    case "hr": return raw.length;
    default: return 0;
  }
}

// A rendered block whose content is empty (e.g. "# " with nothing typed
// after it yet -> <h1></h1>) has no text node for contenteditable to anchor
// a caret to — Chrome refuses to accept typed input into it at all. Give it
// a <br>, the same fix already used for fully blank lines.
function ensureTypeable(el, type) {
  if (type === "blank" || type === "hr" || el.textContent !== "") return;
  el.firstElementChild?.appendChild(document.createElement("br"));
}

// Rendered plain-text length of a raw line, via a throwaway node.
function renderedLengthOf(raw) {
  const r = renderLine(raw);
  if (r.type === "blank") return 0;
  const tmp = document.createElement("div");
  tmp.innerHTML = r.html;
  return tmp.textContent.length;
}

// ---- caret <-> rendered-text offset ----

function caretOffset(el) {
  const sel = document.getSelection();
  if (!sel || sel.rangeCount === 0) return 0;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer)) return 0;
  const pre = range.cloneRange();
  pre.selectNodeContents(el);
  pre.setEnd(range.startContainer, range.startOffset);
  return pre.toString().length;
}

// STRONG/EM/wikilink ancestor of `node` (up to but excluding `root`), or
// null. Returns the outermost one if nested.
function inlineWrapperAncestor(node, root) {
  let wrap = null;
  for (let n = node.parentNode; n && n !== root; n = n.parentNode) {
    if (marker(n)) wrap = n;
  }
  return wrap;
}

function setCaret(el, offset) {
  const sel = document.getSelection();
  if (!sel) return;
  const range = document.createRange();
  let remaining = Math.max(0, Math.min(offset, el.textContent.length));
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (remaining < node.textContent.length) {
      range.setStart(node, remaining);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      return;
    }
    if (remaining === node.textContent.length) {
      // Exactly at the end of this text node. If it's inside a STRONG/EM/
      // wikilink, a collapsed range merely positioned "after" that element
      // isn't enough — Chrome still inherits the adjacent formatting for
      // whatever gets typed next, even into a plain-but-empty sibling text
      // node. It only stays unformatted after a REAL character, so drop an
      // invisible zero-width space and land the caret after that — cleaned
      // up (see serializeChildren) the moment the next keystroke reconciles.
      const wrap = inlineWrapperAncestor(node, el);
      if (wrap) {
        const anchor = document.createTextNode(ZWS);
        wrap.after(anchor);
        range.setStart(anchor, 1);
      } else {
        range.setStart(node, remaining);
      }
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      return;
    }
    remaining -= node.textContent.length;
  }
  // No text nodes: either offset overflowed past all of them (clamp to the
  // very end), or the block is empty (e.g. an unfinished "# " -> <h1><br>
  // </h1>) and there's nothing to overflow past. For the empty case, land
  // right before the <br> — which may be nested inside a heading/
  // blockquote/li, not a direct child of `el` — not just "after el's last
  // child", or the caret ends up outside the block entirely and typing
  // silently goes nowhere.
  const br = el.textContent === "" ? el.querySelector("br") : null;
  if (br) {
    range.setStartBefore(br);
    range.collapse(true);
  } else {
    range.selectNodeContents(el);
    range.collapse(false);
  }
  sel.removeAllRanges();
  sel.addRange(range);
}

function stripZWS(el) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let n;
  while ((n = walker.nextNode())) if (n.textContent.includes(ZWS)) nodes.push(n);
  for (const node of nodes) node.textContent = node.textContent.replaceAll(ZWS, "");
}

// Walks rendered inline nodes counting rendered-text length alongside raw
// markdown length, stopping once `target` rendered chars are consumed.
function walkForOffset(nodes, target) {
  let rendered = 0, raw = 0;
  for (const node of nodes) {
    if (rendered >= target) break;
    if (node.nodeType === 3) {
      const text = node.textContent;
      const take = Math.min(target - rendered, text.length);
      rendered += take;
      raw += take;
      if (take < text.length) break;
    } else if (node.nodeType === 1) {
      const m = marker(node);
      const renderedLen = node.textContent.length;
      if (target - rendered >= renderedLen) {
        rendered += renderedLen;
        const inner = serializeChildren(node.childNodes);
        raw += m ? m[0].length + inner.length + m[1].length : inner.length;
      } else {
        if (m) raw += m[0].length;
        const sub = walkForOffset(node.childNodes, target - rendered);
        rendered += sub.rendered;
        raw += sub.raw;
        break;
      }
    }
  }
  return { rendered, raw };
}

// Maps the caret's current RENDERED-text offset in `el` to the equivalent
// offset in its raw markdown — needed whenever raw strings get sliced or
// spliced (Enter, paste), since collapsed inline syntax shortens rendered
// text relative to raw.
function rawOffsetForCaret(el) {
  const target = caretOffset(el);
  const type = detectBlockType(el);
  if (type === "blank") return 0;
  if (type === "hr") return 3;
  if (type === "text") return target;
  const child = el.firstElementChild;
  const { raw } = walkForOffset(inlineNodesOf(type, child), target);
  return blockPrefix(type, child).length + raw;
}

export function createEditor(container, cb) {
  // cb: { getText, setText(text), onWikiLink(name), getTitles() }
  let lines = [""];
  let activeIndex = -1;
  let acEl = null, acItems = [], acSelected = 0;

  // undo/redo: {text, caretLine, caretOffset} snapshots. Structural ops push
  // immediately; plain typing groups into 500ms-debounced bursts.
  let undoStack = [], redoStack = [];
  let lastSnapshot = null;
  let burstOpen = false;
  let burstTimer = null;

  container.contentEditable = "true";
  container.spellcheck = true;

  // --- line elements ---

  function fillLine(el, raw) {
    el.className = "ed-line";
    el.dataset.raw = raw; // recovery + resync source
    const r = renderLine(raw);
    el.innerHTML = r.type === "blank" ? "<br>" : r.html;
    ensureTypeable(el, r.type);
  }

  function makeLine(raw) {
    const el = document.createElement("div");
    fillLine(el, raw);
    return el;
  }

  function renderAll() {
    container.textContent = "";
    lines.forEach((l) => container.appendChild(makeLine(l)));
  }

  // --- caret-line tracking (rendering no longer depends on this) ---

  function lineIndexOfSelection() {
    const sel = document.getSelection();
    if (!sel || sel.rangeCount === 0) return -1;
    let node = sel.getRangeAt(0).startContainer;
    while (node && node.parentNode !== container) node = node.parentNode;
    return node ? [...container.children].indexOf(node) : -1;
  }

  document.addEventListener("selectionchange", () => {
    if (!container.contains(document.getSelection()?.anchorNode)) return;
    const i = lineIndexOfSelection();
    if (i !== -1 && i !== activeIndex) {
      activeIndex = i;
      closeAutocomplete();
    }
  });

  // --- model sync ---

  function commit() {
    cb.setText(lines.join("\n"));
  }

  // If the DOM diverges from the model (multi-line selection deletes, odd
  // browser edits), rebuild the model from the rendered DOM.
  function resyncIfNeeded() {
    const els = [...container.children];
    if (els.length === lines.length) return false;
    lines = els.length ? els.map((el) => serializeLine(el)) : [""];
    if (els.length === 0) renderAll();
    activeIndex = Math.min(activeIndex, lines.length - 1);
    return true;
  }

  // Reconstructs raw from the line's current (browser-edited) DOM, stores
  // it, and — only if that changes what should be on screen — re-renders
  // and restores the caret at the same rendered-text offset. This is what
  // collapses "**bold**" into bold and "# " into a heading as they're typed,
  // while unfinished syntax stays visible as literal text.
  function reconcileLine(index) {
    const el = container.children[index];
    if (!el) return;
    const oldType = detectBlockType(el);
    const raw = serializeLine(el, oldType);
    lines[index] = raw;
    el.dataset.raw = raw;
    const r = renderLine(raw);
    const newHtml = r.type === "blank" ? "<br>" : r.html;
    if (newHtml === el.innerHTML) return;
    const oldOffset = caretOffset(el);
    let newOffset = oldOffset;
    if ((oldType === "p" || oldType === "text") && r.type !== "p") {
      newOffset = Math.max(0, oldOffset - prefixLenFromRaw(raw, r.type));
    }
    el.innerHTML = newHtml;
    ensureTypeable(el, r.type);
    setCaret(el, newOffset);
  }

  // --- undo/redo ---

  function snapshotNow() {
    const el = container.children[activeIndex];
    return {
      text: lines.join("\n"),
      caretLine: activeIndex,
      caretOffset: el ? caretOffset(el) : 0,
    };
  }

  function pushUndo(snap) {
    if (!snap) return;
    undoStack.push(snap);
    if (undoStack.length > 200) undoStack.shift();
    redoStack = [];
  }

  // Called after every plain-typing input event. The first keystroke of a
  // new burst pushes the pre-burst state; a 500ms pause closes the burst so
  // the next keystroke starts a fresh one.
  function noteTextEdit() {
    if (!burstOpen) {
      pushUndo(lastSnapshot);
      burstOpen = true;
    }
    lastSnapshot = snapshotNow();
    clearTimeout(burstTimer);
    burstTimer = setTimeout(() => { burstOpen = false; }, 500);
  }

  // Called after a discrete structural op (Enter, merge, paste, bold/italic,
  // autocomplete accept) with the state captured before it ran.
  function noteStructuralEdit(before) {
    pushUndo(before);
    lastSnapshot = snapshotNow();
    burstOpen = false;
    clearTimeout(burstTimer);
  }

  function restoreSnapshot(snap) {
    lines = snap.text.split("\n");
    activeIndex = Math.min(Math.max(snap.caretLine, 0), lines.length - 1);
    renderAll();
    const el = container.children[activeIndex];
    if (el) {
      container.focus();
      setCaret(el, snap.caretOffset);
    }
    commit();
    lastSnapshot = snapshotNow();
    burstOpen = false;
    clearTimeout(burstTimer);
    closeAutocomplete();
  }

  function undo() {
    if (!undoStack.length) return;
    const current = snapshotNow();
    const prev = undoStack.pop();
    redoStack.push(current);
    restoreSnapshot(prev);
  }

  function redo() {
    if (!redoStack.length) return;
    const current = snapshotNow();
    const next = redoStack.pop();
    undoStack.push(current);
    restoreSnapshot(next);
  }

  // --- input handling ---

  container.addEventListener("input", () => {
    resyncIfNeeded();
    const el = container.children[activeIndex];
    if (el) {
      // strip stray <br> browsers leave after typing over an empty line
      if (el.textContent !== "" && el.querySelector("br")) {
        const off = caretOffset(el);
        el.querySelectorAll("br").forEach((b) => b.remove());
        setCaret(el, off);
      }
      // strip setCaret's zero-width-space typing anchors once they've done
      // their job, compensating the caret for however many sat before it
      if (el.textContent.includes(ZWS)) {
        const off = caretOffset(el);
        const zwsBefore = el.textContent.slice(0, off).split(ZWS).length - 1;
        stripZWS(el);
        setCaret(el, off - zwsBefore);
      }
      reconcileLine(activeIndex);
    }
    commit();
    updateAutocomplete();
    noteTextEdit();
  });

  container.addEventListener("keydown", (e) => {
    if (acEl) {
      if (e.key === "ArrowDown") { e.preventDefault(); return acMove(1); }
      if (e.key === "ArrowUp") { e.preventDefault(); return acMove(-1); }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); return acAccept(); }
      if (e.key === "Escape") return closeAutocomplete();
    }

    // Undo/redo and bold/italic never reach the browser or native undo —
    // the model is the only source of truth.
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();

    if (mod && key === "z") {
      e.preventDefault();
      return e.shiftKey ? redo() : undo();
    }

    if (mod && (key === "b" || key === "i")) {
      e.preventDefault();
      const before = snapshotNow();
      document.execCommand(key === "b" ? "bold" : "italic");
      reconcileLine(activeIndex);
      commit();
      noteStructuralEdit(before);
      return;
    }

    const els = container.children;
    const el = els[activeIndex];
    if (!el) return;
    const sel = document.getSelection();
    const collapsed = sel && sel.isCollapsed;
    const off = caretOffset(el);

    if (e.key === "Enter") {
      e.preventDefault();
      const before = snapshotNow();
      const raw = serializeLine(el);
      const rawOff = rawOffsetForCaret(el);
      lines.splice(activeIndex, 1, raw.slice(0, rawOff), raw.slice(rawOff));
      fillLine(el, lines[activeIndex]);
      const next = makeLine(lines[activeIndex + 1]);
      el.after(next);
      activeIndex++;
      setCaret(next, 0);
      commit();
      noteStructuralEdit(before);
    } else if (e.key === "Backspace" && collapsed && off === 0 && activeIndex > 0) {
      e.preventDefault();
      const before = snapshotNow();
      const raw = serializeLine(el);
      const prevRaw = lines[activeIndex - 1];
      const caretAt = renderedLengthOf(prevRaw);
      lines.splice(activeIndex - 1, 2, prevRaw + raw);
      el.remove();
      activeIndex--;
      fillLine(els[activeIndex], lines[activeIndex]);
      setCaret(els[activeIndex], caretAt);
      commit();
      noteStructuralEdit(before);
    } else if (
      e.key === "Delete" &&
      collapsed &&
      off === el.textContent.length &&
      activeIndex < lines.length - 1
    ) {
      e.preventDefault();
      const before = snapshotNow();
      const raw = serializeLine(el);
      lines.splice(activeIndex, 2, raw + lines[activeIndex + 1]);
      els[activeIndex + 1].remove();
      fillLine(el, lines[activeIndex]);
      setCaret(el, off);
      commit();
      noteStructuralEdit(before);
    } else if (e.key === "Tab" && sel && sel.rangeCount) {
      // Plain character insertion, not a structural op — indentation is
      // manual now (paragraph:"indent" templates were removed), so Tab
      // types a literal tab instead of shifting focus off the editor.
      // white-space: pre-wrap on .ed-line already preserves it visually.
      e.preventDefault();
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const tabNode = document.createTextNode("\t");
      range.insertNode(tabNode);
      range.setStartAfter(tabNode);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      reconcileLine(activeIndex);
      commit();
      updateAutocomplete();
      noteTextEdit();
    }
  });

  container.addEventListener("paste", (e) => {
    e.preventDefault();
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;
    const el = container.children[activeIndex];
    if (!el) return;
    const before = snapshotNow();
    const raw = serializeLine(el);
    const off = rawOffsetForCaret(el);
    const pasted = text.replace(/\r\n?/g, "\n").split("\n");
    pasted[0] = raw.slice(0, off) + pasted[0];
    const endOff = renderedLengthOf(pasted[pasted.length - 1]);
    pasted[pasted.length - 1] += raw.slice(off);
    lines.splice(activeIndex, 1, ...pasted);
    activeIndex = activeIndex + pasted.length - 1;
    renderAll();
    setCaret(container.children[activeIndex], endOff);
    commit();
    noteStructuralEdit(before);
  });

  // wiki-link navigation (mousedown wins over caret placement)
  container.addEventListener("mousedown", (e) => {
    const link = e.target.closest("a.wikilink");
    if (link) {
      e.preventDefault();
      commit();
      cb.onWikiLink(link.dataset.target);
    }
  });

  // --- [[ autocomplete ---

  function acContext() {
    const el = container.children[activeIndex];
    if (!el) return null;
    // An unclosed "[[query" always renders as literal text (parseInline
    // needs a closing "]]" to do anything), so rendered- and raw-text
    // offsets coincide through the query — safe to slice raw with the
    // rendered caret offset here (verified in ui.smoke.test.js).
    const raw = serializeLine(el);
    const before = raw.slice(0, caretOffset(el));
    const m = before.match(/\[\[([^\[\]]*)$/);
    return m ? { el, query: m[1], start: before.length - m[1].length } : null;
  }

  function updateAutocomplete() {
    const ctx = acContext();
    if (!ctx) return closeAutocomplete();
    const q = ctx.query.toLowerCase();
    acItems = cb.getTitles().filter((t) => t.toLowerCase().includes(q)).slice(0, 8);
    if (!acItems.length) return closeAutocomplete();
    acSelected = 0;
    if (!acEl) {
      acEl = document.createElement("div");
      acEl.id = "autocomplete";
      document.body.appendChild(acEl);
    }
    const sel = document.getSelection();
    const range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    const rect =
      range && typeof range.getBoundingClientRect === "function"
        ? range.getBoundingClientRect()
        : ctx.el.getBoundingClientRect();
    acEl.style.left = Math.max(8, rect.left) + "px";
    acEl.style.top = rect.bottom + 4 + "px";
    acEl.textContent = "";
    acItems.forEach((t, i) => {
      const b = document.createElement("button");
      b.textContent = t;
      if (i === acSelected) b.className = "selected";
      b.addEventListener("mousedown", (e2) => {
        e2.preventDefault();
        acSelected = i;
        acAccept();
      });
      acEl.appendChild(b);
    });
  }

  function acMove(d) {
    acSelected = (acSelected + d + acItems.length) % acItems.length;
    [...acEl.children].forEach((c, i) => c.classList.toggle("selected", i === acSelected));
  }

  function acAccept() {
    const ctx = acContext();
    if (!ctx) return closeAutocomplete();
    const el = ctx.el;
    const before = snapshotNow();
    const raw = serializeLine(el);
    const after = raw.slice(ctx.start + ctx.query.length);
    const closing = after.startsWith("]]") ? "" : "]]";
    const title = acItems[acSelected];
    lines[activeIndex] = raw.slice(0, ctx.start) + title + closing + after;
    fillLine(el, lines[activeIndex]);
    setCaret(el, ctx.start + title.length + (closing ? 2 : 0));
    commit();
    noteStructuralEdit(before);
    closeAutocomplete();
  }

  function closeAutocomplete() {
    if (acEl) { acEl.remove(); acEl = null; }
    acItems = [];
  }

  // --- public API ---

  function load({ focus = true } = {}) {
    lines = cb.getText().split("\n");
    activeIndex = focus ? lines.length - 1 : -1;
    renderAll();
    if (focus) {
      container.focus();
      const el = container.children[activeIndex];
      if (el) setCaret(el, renderedLengthOf(lines[activeIndex])); // type immediately
    }
    closeAutocomplete();
    undoStack = [];
    redoStack = [];
    burstOpen = false;
    clearTimeout(burstTimer);
    lastSnapshot = snapshotNow();
  }

  return {
    load,
    commit: () => {
      const el = container.children[activeIndex];
      if (el) lines[activeIndex] = serializeLine(el);
      commit();
    },
    _test: { getLines: () => [...lines] },
  };
}
