import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createStore,
  CorruptStoreError,
  StoreError,
  checksum,
  SNAP_COUNT,
} from "../src/store.js";
import { createProject, createDoc } from "../src/model.js";

function mockStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    _map: m,
  };
}

function sampleProject() {
  const p = createProject("Test Book");
  const d = createDoc(p, { title: "Ch 1", text: "hello world" });
  p.tree.push({ docId: d.id, children: [] });
  return p;
}

test("save/load round-trip", () => {
  const s = createStore(mockStorage());
  const p = sampleProject();
  s.save(p);
  assert.deepEqual(s.load(), p);
});

test("load returns null on empty storage (fresh start, not corruption)", () => {
  assert.equal(createStore(mockStorage()).load(), null);
});

test("truncated data throws CorruptStoreError, never resets", () => {
  const st = mockStorage();
  const s = createStore(st);
  s.save(sampleProject());
  const raw = st.getItem("quickdraft:data");
  st.setItem("quickdraft:data", raw.slice(0, raw.length - 20));
  assert.throws(() => s.load(), CorruptStoreError);
  // data untouched after failed load
  assert.equal(st.getItem("quickdraft:data"), raw.slice(0, raw.length - 20));
});

test("bit-flip inside payload caught by checksum", () => {
  const st = mockStorage();
  const s = createStore(st);
  s.save(sampleProject());
  const env = JSON.parse(st.getItem("quickdraft:data"));
  env.payload = env.payload.replace("hello", "hellx");
  st.setItem("quickdraft:data", JSON.stringify(env));
  assert.throws(() => s.load(), /checksum mismatch/);
});

test("garbage and non-JSON throw with clear message", () => {
  const st = mockStorage();
  st.setItem("quickdraft:data", "not json at all {{{");
  assert.throws(() => createStore(st).load(), /not valid JSON/);
});

test("wrong schema version throws", () => {
  const st = mockStorage();
  const s = createStore(st);
  s.save(sampleProject());
  const env = JSON.parse(st.getItem("quickdraft:data"));
  env.v = 999;
  st.setItem("quickdraft:data", JSON.stringify(env));
  assert.throws(() => s.load(), /schema version 999/);
});

test("structurally invalid project rejected (tree points at missing doc)", () => {
  const s = createStore(mockStorage());
  const p = sampleProject();
  p.tree.push({ docId: "ghost", children: [] });
  assert.throws(() => s.save(p), /missing doc ghost/);
});

test("snapshots rotate through SNAP_COUNT slots and recover() restores newest", () => {
  const st = mockStorage();
  const s = createStore(st);
  for (let i = 0; i < SNAP_COUNT + 2; i++) {
    const p = createProject(`v${i}`);
    s.snapshot(p);
  }
  assert.equal(s.listSnapshots().length, SNAP_COUNT);
  // corrupt main store, then recover
  st.setItem("quickdraft:data", "garbage");
  let err;
  try {
    s.load();
  } catch (e) {
    err = e;
  }
  assert.ok(err instanceof CorruptStoreError);
  assert.ok(err.snapshotsAvailable.length > 0);
  const recovered = s.recover();
  assert.equal(recovered.name, `v${SNAP_COUNT + 1}`); // newest snapshot
  assert.deepEqual(s.load(), recovered); // main slot restored
});

test("recover() with no snapshots throws StoreError", () => {
  assert.throws(() => createStore(mockStorage()).recover(), StoreError);
});

test("corrupt snapshot skipped in listing, not fatal", () => {
  const st = mockStorage();
  const s = createStore(st);
  s.snapshot(createProject("good"));
  st.setItem("quickdraft:snap:1", "junk");
  assert.equal(s.listSnapshots().length, 1);
  assert.equal(s.recover().name, "good");
});

test("checksum is stable and order-sensitive", () => {
  assert.equal(checksum("abc"), checksum("abc"));
  assert.notEqual(checksum("abc"), checksum("acb"));
  assert.notEqual(checksum(""), checksum(" "));
});

// --- schema v2: recursive tree ---

import { migrateV1, SCHEMA_VERSION } from "../src/store.js";
import { promote } from "../src/model.js";

test("SCHEMA_VERSION is 2", () => {
  assert.equal(SCHEMA_VERSION, 2);
});

test("migrateV1 converts scene-id lists to nodes, preserving order", () => {
  const v1 = {
    name: "Old",
    docs: {
      a: { id: "a", title: "A", text: "" },
      b: { id: "b", title: "B", text: "" },
      c: { id: "c", title: "C", text: "" },
    },
    tree: [{ docId: "a", children: ["b", "c"] }],
    settings: {},
  };
  const v2 = migrateV1(v1);
  assert.deepEqual(v2.tree, [
    { docId: "a", children: [{ docId: "b", children: [] }, { docId: "c", children: [] }] },
  ]);
  assert.equal(Object.keys(v2.docs).length, 3, "every doc preserved");
});

test("a stored v1 envelope loads via migration (no data loss)", () => {
  const st = mockStorage();
  // hand-build a v1 envelope the way v1 wrap() did
  const v1project = {
    name: "Legacy",
    docs: {
      a: { id: "a", title: "A", text: "one" },
      b: { id: "b", title: "B", text: "two" },
    },
    tree: [{ docId: "a", children: ["b"] }],
    settings: {},
  };
  const payload = JSON.stringify(v1project);
  st.setItem(
    "quickdraft:data",
    JSON.stringify({ v: 1, savedAt: "2026-01-01T00:00:00Z", seq: 1, sum: checksum(payload), payload })
  );
  const loaded = createStore(st).load();
  assert.equal(loaded.name, "Legacy");
  assert.deepEqual(loaded.tree, [{ docId: "a", children: [{ docId: "b", children: [] }] }]);
});

test("v2 validation rejects duplicate tree membership and over-deep nesting", () => {
  const s = createStore(mockStorage());
  const p = createProject("Bad");
  const d = createDoc(p, { title: "D", text: "" });
  p.tree = [
    { docId: d.id, children: [] },
    { docId: d.id, children: [] },
  ];
  assert.throws(() => s.save(p), /appears twice/);

  const deep = createProject("Deep");
  let parent = null;
  for (let i = 0; i < 8; i++) {
    const doc = createDoc(deep, { title: `L${i}`, text: "" });
    promote(deep, doc.id, parent);
    parent = doc.id;
  }
  // force a 9th level directly, bypassing the model guard
  let nodes = deep.tree;
  while (nodes[0]?.children.length) nodes = nodes[0].children;
  const extra = createDoc(deep, { title: "X", text: "" });
  nodes[0].children.push({ docId: extra.id, children: [] });
  assert.throws(() => s.save(deep), /deeper than 8/);
});
