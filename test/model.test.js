import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createProject,
  createDoc,
  updateDoc,
  deleteDoc,
  treeRole,
  noteIds,
  promote,
  promoteToChapter,
  promoteToScene,
  demote,
  move,
  moveChapter,
  walkTree,
  flatTree,
  wordCount,
  subtreeWords,
  bookWords,
  MAX_DEPTH,
} from "../src/model.js";

function setup() {
  const p = createProject("Book");
  const ch1 = createDoc(p, { title: "Chapter One", text: "one two three" });
  const ch2 = createDoc(p, { title: "Chapter Two", text: "four five" });
  const sc1 = createDoc(p, { title: "Scene A", text: "six" });
  const note = createDoc(p, { title: "Villain", text: "seven eight nine ten" });
  promoteToChapter(p, ch1.id);
  promoteToChapter(p, ch2.id);
  promoteToScene(p, sc1.id, ch1.id);
  return { p, ch1, ch2, sc1, note };
}

test("roles: content vs note derived from tree membership", () => {
  const { p, ch1, sc1, note } = setup();
  assert.equal(treeRole(p, ch1.id), "content");
  assert.equal(treeRole(p, sc1.id), "content");
  assert.equal(treeRole(p, note.id), "note");
  assert.deepEqual(noteIds(p), [note.id]);
});

test("flatTree: depth-first reading order with depths", () => {
  const { p, ch1, ch2, sc1 } = setup();
  assert.deepEqual(flatTree(p), [
    { docId: ch1.id, depth: 0 },
    { docId: sc1.id, depth: 1 },
    { docId: ch2.id, depth: 0 },
  ]);
});

test("promote nests to arbitrary depth; cannot double-promote", () => {
  const { p, sc1 } = setup();
  const deep = createDoc(p, { title: "Deep", text: "" });
  promote(p, deep.id, sc1.id); // depth 2
  assert.equal(flatTree(p).find((n) => n.docId === deep.id).depth, 2);
  assert.throws(() => promote(p, deep.id), /already in Content/);
});

test("depth cap enforced on promote and move", () => {
  const p = createProject("Deep");
  let parent = null;
  const ids = [];
  for (let i = 0; i < MAX_DEPTH; i++) {
    const d = createDoc(p, { title: `L${i}`, text: "" });
    promote(p, d.id, parent);
    parent = d.id;
    ids.push(d.id);
  }
  const extra = createDoc(p, { title: "Too deep", text: "" });
  assert.throws(() => promote(p, extra.id, parent), /deeper than/);
  // moving a 2-deep subtree under the deepest node must also fail
  const subRoot = createDoc(p, { title: "S", text: "" });
  const subChild = createDoc(p, { title: "SC", text: "" });
  promote(p, subRoot.id);
  promote(p, subChild.id, subRoot.id);
  assert.throws(() => move(p, subRoot.id, ids[MAX_DEPTH - 2]), /deeper than/);
});

test("demote adopts children into the parent at the same position", () => {
  const { p, ch1, ch2, sc1 } = setup();
  demote(p, ch1.id); // root-level: sc1 adopted to root at ch1's position
  assert.equal(treeRole(p, ch1.id), "note");
  assert.equal(treeRole(p, sc1.id), "content");
  assert.deepEqual(
    flatTree(p).map((n) => n.docId),
    [sc1.id, ch2.id]
  );
});

test("demote of a mid-tree node hands children to the grandparent list", () => {
  const { p, ch1, sc1 } = setup();
  const grand = createDoc(p, { title: "G", text: "" });
  promote(p, grand.id, sc1.id);
  demote(p, sc1.id);
  // grand now a direct child of ch1
  const flat = flatTree(p);
  assert.deepEqual(flat.find((n) => n.docId === grand.id).depth, 1);
  assert.equal(treeRole(p, sc1.id), "note");
});

test("move: reorder at root, nest under sibling, cycle guard", () => {
  const { p, ch1, ch2 } = setup();
  moveChapter(p, ch1.id, 99); // clamped
  assert.deepEqual(
    p.tree.map((n) => n.docId),
    [ch2.id, ch1.id]
  );
  move(p, ch2.id, ch1.id); // nest ch2 under ch1
  assert.equal(flatTree(p).find((n) => n.docId === ch2.id).depth, 1);
  assert.throws(() => move(p, ch1.id, ch2.id), /own descendant/);
  assert.throws(() => move(p, ch1.id, ch1.id), /own descendant/);
});

test("move within same sibling list adjusts index after removal", () => {
  const p = createProject("Order");
  const ids = ["A", "B", "C"].map((t) => {
    const d = createDoc(p, { title: t, text: "" });
    promote(p, d.id);
    return d.id;
  });
  move(p, ids[0], null, 2); // A after B
  assert.deepEqual(
    p.tree.map((n) => n.docId),
    [ids[1], ids[0], ids[2]]
  );
});

test("deleteDoc removes tree references and adopts children", () => {
  const { p, ch1, sc1 } = setup();
  deleteDoc(p, ch1.id);
  assert.equal(p.docs[ch1.id], undefined);
  assert.equal(treeRole(p, sc1.id), "content"); // adopted to root, not lost
});

test("updateDoc patches and bumps updated; unknown doc throws", () => {
  const { p, note } = setup();
  const before = p.docs[note.id].updated;
  updateDoc(p, note.id, { text: "new text" });
  assert.equal(p.docs[note.id].text, "new text");
  assert.ok(p.docs[note.id].updated >= before);
  assert.throws(() => updateDoc(p, "nope", { text: "x" }));
});

test("wordCount edge cases: empty, whitespace, punctuation, newlines", () => {
  assert.equal(wordCount(""), 0);
  assert.equal(wordCount("   \n\t  "), 0);
  assert.equal(wordCount("one"), 1);
  assert.equal(wordCount("don't stop—ever"), 2);
  assert.equal(wordCount("line one\nline two\n\n"), 4);
});

test("word counts roll up recursively; notes excluded", () => {
  const { p, ch1, ch2, sc1 } = setup();
  const deep = createDoc(p, { title: "Deep", text: "eleven twelve" });
  promote(p, deep.id, sc1.id);
  assert.equal(subtreeWords(p, ch1.id), 6); // 3 + 1 + 2
  assert.equal(subtreeWords(p, ch2.id), 2);
  assert.equal(bookWords(p), 8); // note's 4 words not counted
});

test("walkTree early exit works", () => {
  const { p } = setup();
  let visits = 0;
  walkTree(p, () => {
    visits++;
    return false;
  });
  assert.equal(visits, 1);
});
