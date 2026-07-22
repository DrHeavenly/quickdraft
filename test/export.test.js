import { test } from "node:test";
import assert from "node:assert/strict";
import { exportProject, importProject, compileManuscript, EXPORT_VERSION } from "../src/export.js";
import { createProject, createDoc, promote } from "../src/model.js";

function setup() {
  const p = createProject("My Novel");
  const ch1 = createDoc(p, { title: "Beginnings", text: "It began." });
  const sc = createDoc(p, { title: "Scene A", text: "A storm came." });
  const deep = createDoc(p, { title: "Detail", text: "Rain fell." });
  const ch2 = createDoc(p, { title: "Endings", text: "It ended." });
  createDoc(p, { title: "Note", text: "not in manuscript" });
  promote(p, ch1.id);
  promote(p, ch2.id);
  promote(p, sc.id, ch1.id);
  promote(p, deep.id, sc.id);
  return p;
}

test("EXPORT_VERSION is 2", () => {
  assert.equal(EXPORT_VERSION, 2);
});

test("export -> import round-trip is identical (nested tree)", () => {
  const p = setup();
  assert.deepEqual(importProject(exportProject(p)), p);
});

test("import rejects garbage, foreign files, wrong versions, invalid projects", () => {
  assert.throws(() => importProject("{{{"), /not valid JSON/);
  assert.throws(() => importProject(JSON.stringify({ app: "other" })), /not a QuickDraft/);
  assert.throws(
    () => importProject(JSON.stringify({ app: "quickdraft", exportVersion: 1 })),
    /export version 1.*version 2/
  );
  const bad = JSON.parse(exportProject(setup()));
  bad.project.tree.push({ docId: "ghost", children: [] });
  assert.throws(() => importProject(JSON.stringify(bad)), /ghost/);
});

test("compileManuscript: depth-first order, heading level tracks depth, notes excluded", () => {
  const md = compileManuscript(setup());
  assert.ok(md.startsWith("# My Novel"));
  const iCh1 = md.indexOf("## Beginnings");
  const iSc = md.indexOf("### Scene A");
  const iDeep = md.indexOf("#### Detail");
  const iCh2 = md.indexOf("## Endings");
  assert.ok(iCh1 > 0 && iSc > iCh1 && iDeep > iSc && iCh2 > iDeep, "depth-first order");
  assert.ok(md.includes("It began.") && md.includes("Rain fell."));
  assert.ok(!md.includes("not in manuscript"));
  assert.ok(!/\n{3,}/.test(md), "no runaway blank lines");
});

test("compileManuscript: heading level caps at ###### beyond depth 4", () => {
  const p = createProject("Deep");
  let parent = null;
  for (let i = 0; i < 6; i++) {
    const d = createDoc(p, { title: `L${i}`, text: "" });
    promote(p, d.id, parent);
    parent = d.id;
  }
  const md = compileManuscript(p);
  assert.ok(md.includes("###### L4"));
  assert.ok(md.includes("###### L5"), "capped, not #######");
  assert.ok(!md.includes("#######"));
});

test("compileManuscript: empty docs still contribute their headings", () => {
  const p = createProject("Empty");
  const ch = createDoc(p, { title: "Only", text: "" });
  promote(p, ch.id);
  const md = compileManuscript(p);
  assert.ok(md.includes("## Only"));
});
