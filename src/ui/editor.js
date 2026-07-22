// editor.js — Google-Docs-flow hybrid editor. One contenteditable surface;
// every logical line is a child div. Inactive lines render markdown; the
// line holding the caret shows raw syntax. Typing is native — no per-line
// click-to-edit. Structural edits (Enter, merges, paste) are intercepted so
// the line model stays authoritative.
import { renderLine } from "../markdown.js";

export function createEditor(container, cb) {
  // cb: { getText, setText(text), onWikiLink(name), getTitles() }
  let lines = [""];
  let activeIndex = -1;
  let acEl = null, acItems = [], acSelected = 0;

  container.contentEditable = "true";
  container.spellcheck = true;

  // --- line elements ---

  function fillLine(el, raw, active) {
    el.className = "ed-line" + (active ? " active" : "");
    el.dataset.raw = raw; // recovery + resync source
    if (active) {
      el.textContent = raw;
      if (raw === "") el.appendChild(document.createElement("br"));
    } else {
      const r = renderLine(raw);
      el.innerHTML = r.type === "blank" ? "<br>" : r.html;
    }
  }

  function makeLine(raw, active = false) {
    const el = document.createElement("div");
    fillLine(el, raw, active);
    return el;
  }

  function renderAll() {
    container.textContent = "";
    lines.forEach((l, i) => container.appendChild(makeLine(l, i === activeIndex)));
  }

  // --- caret helpers ---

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

  function setCaret(el, offset) {
    const sel = document.getSelection();
    if (!sel) return;
    const range = document.createRange();
    let remaining = Math.max(0, Math.min(offset, el.textContent.length));
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (remaining <= node.textContent.length) {
        range.setStart(node, remaining);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        return;
      }
      remaining -= node.textContent.length;
    }
    range.selectNodeContents(el);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function lineIndexOfSelection() {
    const sel = document.getSelection();
    if (!sel || sel.rangeCount === 0) return -1;
    let node = sel.getRangeAt(0).startContainer;
    while (node && node.parentNode !== container) node = node.parentNode;
    return node ? [...container.children].indexOf(node) : -1;
  }

  // --- activation: raw on caret line, rendered elsewhere ---

  function setActive(index, caret = null) {
    if (index === activeIndex) return;
    const els = container.children;
    if (activeIndex >= 0 && els[activeIndex]) {
      lines[activeIndex] = els[activeIndex].textContent;
      fillLine(els[activeIndex], lines[activeIndex], false);
    }
    activeIndex = index;
    if (index >= 0 && els[index]) {
      const wanted = caret ?? caretOffset(els[index]);
      fillLine(els[index], lines[index], true);
      setCaret(els[index], wanted);
    }
    closeAutocomplete();
  }

  document.addEventListener("selectionchange", () => {
    if (!container.contains(document.getSelection()?.anchorNode)) return;
    const i = lineIndexOfSelection();
    if (i !== -1 && i !== activeIndex) {
      setActive(i);
      commit();
    }
  });

  // --- model sync ---

  function commit() {
    cb.setText(lines.join("\n"));
  }

  // If the DOM diverges from the model (multi-line selection deletes, odd
  // browser edits), rebuild the model from dataset.raw / live text.
  function resyncIfNeeded() {
    const els = [...container.children];
    if (els.length === lines.length) return false;
    lines = els.length
      ? els.map((el, i) =>
          i === activeIndex || el.classList.contains("active")
            ? el.textContent
            : el.dataset.raw ?? el.textContent
        )
      : [""];
    if (els.length === 0) renderAll();
    activeIndex = Math.min(activeIndex, lines.length - 1);
    return true;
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
      lines[activeIndex] = el.textContent;
      el.dataset.raw = el.textContent;
    }
    commit();
    updateAutocomplete();
  });

  container.addEventListener("keydown", (e) => {
    if (acEl) {
      if (e.key === "ArrowDown") { e.preventDefault(); return acMove(1); }
      if (e.key === "ArrowUp") { e.preventDefault(); return acMove(-1); }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); return acAccept(); }
      if (e.key === "Escape") return closeAutocomplete();
    }
    const els = container.children;
    const el = els[activeIndex];
    if (!el) return;
    const sel = document.getSelection();
    const collapsed = sel && sel.isCollapsed;
    const off = caretOffset(el);

    if (e.key === "Enter") {
      e.preventDefault();
      const raw = el.textContent;
      lines.splice(activeIndex, 1, raw.slice(0, off), raw.slice(off));
      fillLine(el, lines[activeIndex], false);
      const next = makeLine(lines[activeIndex + 1], true);
      el.after(next);
      activeIndex++;
      setCaret(next, 0);
      commit();
    } else if (e.key === "Backspace" && collapsed && off === 0 && activeIndex > 0) {
      e.preventDefault();
      const prevLen = lines[activeIndex - 1].length;
      lines.splice(activeIndex - 1, 2, lines[activeIndex - 1] + el.textContent);
      el.remove();
      activeIndex--;
      fillLine(els[activeIndex], lines[activeIndex], true);
      setCaret(els[activeIndex], prevLen);
      commit();
    } else if (
      e.key === "Delete" &&
      collapsed &&
      off === el.textContent.length &&
      activeIndex < lines.length - 1
    ) {
      e.preventDefault();
      lines.splice(activeIndex, 2, el.textContent + lines[activeIndex + 1]);
      els[activeIndex + 1].remove();
      fillLine(el, lines[activeIndex], true);
      setCaret(el, off);
      commit();
    }
  });

  container.addEventListener("paste", (e) => {
    e.preventDefault();
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;
    const el = container.children[activeIndex];
    if (!el) return;
    const off = caretOffset(el);
    const raw = el.textContent;
    const pasted = text.replace(/\r\n?/g, "\n").split("\n");
    pasted[0] = raw.slice(0, off) + pasted[0];
    const endOff = pasted[pasted.length - 1].length;
    pasted[pasted.length - 1] += raw.slice(off);
    lines.splice(activeIndex, 1, ...pasted);
    activeIndex = activeIndex + pasted.length - 1;
    renderAll();
    setCaret(container.children[activeIndex], endOff);
    commit();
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
    const before = el.textContent.slice(0, caretOffset(el));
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
    const rect =
      sel && sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : ctx.el.getBoundingClientRect();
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
    const raw = el.textContent;
    const off = caretOffset(el);
    const after = raw.slice(off);
    const closing = after.startsWith("]]") ? "" : "]]";
    const title = acItems[acSelected];
    lines[activeIndex] = raw.slice(0, ctx.start) + title + closing + after;
    fillLine(el, lines[activeIndex], true);
    setCaret(el, ctx.start + title.length + (closing ? 2 : 0));
    commit();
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
      if (el) setCaret(el, lines[activeIndex].length); // type immediately
    }
    closeAutocomplete();
  }

  return {
    load,
    commit: () => {
      const el = container.children[activeIndex];
      if (el) lines[activeIndex] = el.textContent;
      commit();
    },
    _test: { setActive, getLines: () => [...lines] },
  };
}
