// store.js — versioned persistence with corruption guards and rolling snapshots.
// Storage is injected (localStorage in app, Map-like mock in tests).

export const SCHEMA_VERSION = 2; // v2: recursive Content tree (nodes all the way down)
const DATA_KEY = "quickdraft:data";
const SNAP_PREFIX = "quickdraft:snap:";
export const SNAP_COUNT = 3;

export class StoreError extends Error {}
export class CorruptStoreError extends StoreError {
  constructor(message, { snapshotsAvailable = [] } = {}) {
    super(message);
    this.name = "CorruptStoreError";
    this.snapshotsAvailable = snapshotsAvailable; // indices with valid snapshots
  }
}

// djb2 — not cryptographic; detects accidental corruption/truncation.
export function checksum(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

function wrap(project, seq) {
  const payload = JSON.stringify(project);
  return JSON.stringify({
    v: SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    seq, // monotonic write counter — disambiguates same-ms snapshots
    sum: checksum(payload),
    payload,
  });
}

function unwrap(raw, label) {
  let envelope;
  try {
    envelope = JSON.parse(raw);
  } catch {
    throw new CorruptStoreError(`${label}: not valid JSON (possibly truncated).`);
  }
  if (!envelope || typeof envelope !== "object")
    throw new CorruptStoreError(`${label}: unexpected shape.`);
  if (envelope.v !== SCHEMA_VERSION && envelope.v !== 1)
    throw new CorruptStoreError(
      `${label}: schema version ${envelope.v}, expected ${SCHEMA_VERSION}.`
    );
  if (typeof envelope.payload !== "string" || checksum(envelope.payload) !== envelope.sum)
    throw new CorruptStoreError(`${label}: checksum mismatch — data is corrupted.`);
  let project;
  try {
    project = JSON.parse(envelope.payload);
  } catch {
    throw new CorruptStoreError(`${label}: payload not valid JSON.`);
  }
  if (envelope.v === 1) project = migrateV1(project, label);
  validateProject(project, label);
  return { project, savedAt: envelope.savedAt, seq: envelope.seq ?? 0 };
}

// v1 tree: [{docId, children: [docId, ...]}] (chapters with scene-id lists).
// v2 tree: recursive [{docId, children: [node, ...]}]. Order is preserved.
export function migrateV1(p, label = "migrate") {
  if (!p || typeof p !== "object" || !Array.isArray(p.tree))
    throw new CorruptStoreError(`${label}: v1 payload has no tree to migrate.`);
  return {
    ...p,
    tree: p.tree.map((ch) => ({
      docId: ch.docId,
      children: (ch.children ?? []).map((sid) => ({ docId: sid, children: [] })),
    })),
  };
}

export function validateProject(p, label = "project") {
  const fail = (why) => {
    throw new CorruptStoreError(`${label}: ${why}`);
  };
  if (!p || typeof p !== "object") fail("not an object");
  if (typeof p.name !== "string") fail("missing name");
  if (!p.docs || typeof p.docs !== "object") fail("missing docs map");
  if (!Array.isArray(p.tree)) fail("missing manuscript tree");
  for (const [id, d] of Object.entries(p.docs)) {
    if (!d || typeof d !== "object" || d.id !== id) fail(`doc ${id}: id mismatch`);
    if (typeof d.title !== "string" || typeof d.text !== "string")
      fail(`doc ${id}: missing title/text`);
  }
  const seen = new Set();
  const walk = (nodes, depth) => {
    if (depth > 8) fail("tree nested deeper than 8 levels");
    for (const node of nodes) {
      if (!node || typeof node !== "object") fail("tree node is not an object");
      if (!p.docs[node.docId]) fail(`tree references missing doc ${node.docId}`);
      if (seen.has(node.docId)) fail(`doc ${node.docId} appears twice in the tree`);
      seen.add(node.docId);
      if (!Array.isArray(node.children)) fail(`node ${node.docId}: bad children`);
      walk(node.children, depth + 1);
    }
  };
  walk(p.tree, 1);
  if (p.settings != null && typeof p.settings !== "object") fail("bad settings");
  return true;
}

export function createStore(storage) {
  let seq = 0;

  function validSnapshots() {
    const out = [];
    for (let i = 0; i < SNAP_COUNT; i++) {
      const raw = storage.getItem(SNAP_PREFIX + i);
      if (raw == null) continue;
      try {
        const { savedAt, seq: s } = unwrap(raw, `snapshot ${i}`);
        out.push({ index: i, savedAt, seq: s });
        seq = Math.max(seq, s); // resume counter across page loads
      } catch {
        /* invalid snapshot — skip */
      }
    }
    return out.sort((a, b) => b.seq - a.seq); // newest first
  }

  return {
    save(project) {
      validateProject(project, "save");
      storage.setItem(DATA_KEY, wrap(project, ++seq));
    },
    // Rotate a snapshot slot. Call at meaningful moments (open, interval).
    snapshot(project) {
      validateProject(project, "snapshot");
      validSnapshots(); // sync seq with what's on disk
      const slots = [];
      for (let i = 0; i < SNAP_COUNT; i++) slots.push(i);
      const existing = validSnapshots();
      const used = new Set(existing.map((s) => s.index));
      const free = slots.find((i) => !used.has(i));
      const target = free ?? existing[existing.length - 1].index; // overwrite oldest
      storage.setItem(SNAP_PREFIX + target, wrap(project, ++seq));
    },
    // Returns null only when nothing was ever saved. Corruption THROWS.
    load() {
      const raw = storage.getItem(DATA_KEY);
      if (raw == null) return null;
      try {
        return unwrap(raw, "main store").project;
      } catch (e) {
        if (e instanceof CorruptStoreError)
          e.snapshotsAvailable = validSnapshots().map((s) => s.index);
        throw e;
      }
    },
    listSnapshots: validSnapshots,
    loadSnapshot(index) {
      const raw = storage.getItem(SNAP_PREFIX + index);
      if (raw == null) throw new StoreError(`No snapshot in slot ${index}.`);
      return unwrap(raw, `snapshot ${index}`).project;
    },
    // Recover: restore newest valid snapshot into the main slot.
    recover() {
      const snaps = validSnapshots();
      if (snaps.length === 0)
        throw new StoreError("No valid snapshots available for recovery.");
      const project = this.loadSnapshot(snaps[0].index);
      this.save(project);
      return project;
    },
  };
}
