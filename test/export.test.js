import { test } from "node:test";
import assert from "node:assert/strict";
import { exportProject, importProject, compileManuscript } from "../src/export.js";
import { createProject, createDoc, promoteToChapter, promoteToScene } from "../src/model.js";

function setup() {
  const p = createProject("My Novel");
  const ch1 = createDoc(p, { title: "Beginnings", text: "It began." });
  const sc = createDoc(p, { title: "Scene A", text: "A storm came." });
  const ch2 = createDoc(p, { title: "Endings", text: "It ended." });
  createDoc(p, { title: "Note", text: "not in manuscript" });
  promoteToChapter(p, ch1.id);
  promoteToChapter(p, ch2.id);
  promoteToScene(p, sc.id, ch1.id);
  return p;
}

test("export -> import round-trip is identical", () => {
  const p = setup();
  assert.deepEqual(importProject(exportProject(p)), p);
});

test("import rejects garbage, foreign files, wrong versions, invalid projects", () => {
  assert.throws(() => importProject("{{{"), /not valid JSON/);
  assert.throws(() => importProject(JSON.stringify({ app: "other" })), /not a QuickDraft/);
  assert.throws(
    () => importProject(JSON.stringify({ app: "quickdraft", exportVersion: 99 })),
    /version 99/
  );
  const bad = JSON.parse(exportProject(setup()));
  bad.project.tree.push({ docId: "ghost", children: [] });
  assert.throws(() => importProject(JSON.stringify(bad)), /ghost/);
});

test("compileManuscript: order, headings, scene breaks, notes excluded", () => {
  const md = compileManuscript(setup());
  assert.ok(md.startsWith("# My Novel"));
  const iCh1 = md.indexOf("## Beginnings");
  const iScene = md.indexOf("A storm came.");
  const iCh2 = md.indexOf("## Endings");
  assert.ok(iCh1 > 0 && iScene > iCh1 && iCh2 > iScene);
  assert.ok(md.includes("* * *")); // scene break between chapter text and scene
  assert.ok(!md.includes("not in manuscript"));
  assert.ok(!/\n{3,}/.test(md)); // no runaway blank lines
});

test("compileManuscript: empty chapters don't leave breaks", () => {
  const p = createProject("Empty");
  const ch = createDoc(p, { title: "Only", text: "" });
  promoteToChapter(p, ch.id);
  const md = compileManuscript(p);
  assert.ok(md.includes("## Only"));
  assert.ok(!md.includes("* * *"));
});
