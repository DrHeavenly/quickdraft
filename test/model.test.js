import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createProject,
  createDoc,
  updateDoc,
  deleteDoc,
  treeRole,
  noteIds,
  promoteToChapter,
  promoteToScene,
  demote,
  moveChapter,
  moveScene,
  wordCount,
  chapterWords,
  bookWords,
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

test("roles: chapter/scene/note derived from tree membership", () => {
  const { p, ch1, sc1, note } = setup();
  assert.equal(treeRole(p, ch1.id), "chapter");
  assert.equal(treeRole(p, sc1.id), "scene");
  assert.equal(treeRole(p, note.id), "note");
  assert.deepEqual(noteIds(p), [note.id]);
});

test("promote/demote round-trip: note -> scene -> note", () => {
  const { p, ch1, note } = setup();
  promoteToScene(p, note.id, ch1.id);
  assert.equal(treeRole(p, note.id), "scene");
  demote(p, note.id);
  assert.equal(treeRole(p, note.id), "note");
  assert.ok(p.docs[note.id]); // doc itself untouched
});

test("demoting a chapter frees its scenes to notes", () => {
  const { p, ch1, sc1 } = setup();
  demote(p, ch1.id);
  assert.equal(treeRole(p, ch1.id), "note");
  assert.equal(treeRole(p, sc1.id), "note");
});

test("cannot double-promote", () => {
  const { p, ch1 } = setup();
  assert.throws(() => promoteToChapter(p, ch1.id), /already in the manuscript/);
});

test("moveChapter reorders; index clamped", () => {
  const { p, ch1, ch2 } = setup();
  moveChapter(p, ch1.id, 99);
  assert.deepEqual(
    p.tree.map((c) => c.docId),
    [ch2.id, ch1.id]
  );
});

test("moveScene across chapters", () => {
  const { p, ch2, sc1 } = setup();
  moveScene(p, sc1.id, ch2.id, 0);
  assert.equal(p.tree[0].children.length, 0);
  assert.deepEqual(p.tree[1].children, [sc1.id]);
});

test("deleteDoc removes tree references", () => {
  const { p, ch1, sc1 } = setup();
  deleteDoc(p, sc1.id);
  assert.equal(p.docs[sc1.id], undefined);
  assert.deepEqual(p.tree.find((c) => c.docId === ch1.id).children, []);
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

test("word counts roll up: scene -> chapter -> book; notes excluded", () => {
  const { p, ch1, ch2 } = setup();
  assert.equal(chapterWords(p, ch1.id), 4); // 3 + scene 1
  assert.equal(chapterWords(p, ch2.id), 2);
  assert.equal(bookWords(p), 6); // note's 4 words not counted
});
