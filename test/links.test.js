import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractLinks,
  titleIndex,
  resolve,
  backlinks,
  danglingLinks,
  renameCascade,
} from "../src/links.js";
import { createProject, createDoc } from "../src/model.js";

function setup() {
  const p = createProject("Book");
  const hero = createDoc(p, { title: "Hero", text: "Brave. Hates [[Villain]]." });
  const villain = createDoc(p, {
    title: "Villain",
    text: "Feared by [[Hero]].\nRules [[The Keep]].",
  });
  const ch1 = createDoc(p, {
    title: "Chapter One",
    text: "[[hero]] meets [[Villain]] twice: [[Villain]].",
  });
  return { p, hero, villain, ch1 };
}

test("extractLinks: multiple, trimmed, none", () => {
  assert.deepEqual(extractLinks("[[A]] and [[ B ]]"), ["A", "B"]);
  assert.deepEqual(extractLinks("no links"), []);
  assert.deepEqual(extractLinks("[[]]"), []); // empty link ignored by regex
});

test("resolve is case-insensitive", () => {
  const { p, hero } = setup();
  assert.equal(resolve(p, "hero"), hero.id);
  assert.equal(resolve(p, "HERO "), hero.id);
  assert.equal(resolve(p, "nobody"), null);
});

test("titleIndex reports collisions", () => {
  const { p } = setup();
  createDoc(p, { title: "hero", text: "" });
  assert.deepEqual(titleIndex(p).collisions, ["hero"]);
});

test("backlinks: per-occurrence, with snippets, self-links excluded", () => {
  const { p, hero, villain, ch1 } = setup();
  const bl = backlinks(p);
  const toVillain = bl.get(villain.id);
  assert.equal(toVillain.length, 3); // 1 from Hero, 2 from Chapter One
  assert.deepEqual(new Set(toVillain.map((b) => b.fromId)), new Set([hero.id, ch1.id]));
  assert.ok(toVillain[0].snippet.includes("[[Villain]]"));
  // self-link excluded
  createDoc(p, { title: "Self", text: "[[Self]]" });
  assert.equal(backlinks(p).get(resolve(p, "Self")), undefined);
});

test("danglingLinks finds unresolved targets once", () => {
  const { p } = setup();
  assert.deepEqual(danglingLinks(p), ["The Keep"]);
});

test("renameCascade rewrites case-insensitively, counts, preserves others", () => {
  const { p, villain, ch1 } = setup();
  p.docs[villain.id].title = "The Baron"; // real flow: rename doc, then cascade
  const n = renameCascade(p, "villain", "The Baron");
  assert.equal(n, 3); // 1 in Hero, 2 in Chapter One
  assert.equal(
    p.docs[ch1.id].text,
    "[[hero]] meets [[The Baron]] twice: [[The Baron]]."
  );
  assert.ok(p.docs[ch1.id].text.includes("[[hero]]")); // untouched
  assert.deepEqual(danglingLinks(p), ["The Keep"]); // still dangling, unrenamed
});
