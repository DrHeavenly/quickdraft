// serialize.test.js — round-trips raw markdown through render -> serialize
// for the always-rendered editor (serializeLine in src/ui/editor.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { renderLine } from "../src/markdown.js";
import { serializeLine } from "../src/ui/editor.js";

const { document } = new JSDOM("<!doctype html>").window;

function render(raw) {
  const el = document.createElement("div");
  const r = renderLine(raw);
  el.innerHTML = r.type === "blank" ? "<br>" : r.html;
  return el;
}

const fixtures = [
  "plain",
  "# Head",
  "## H2",
  "> quote",
  "- item",
  "3. item",
  "---",
  "**b** mid *i*",
  "see [[The Keep]]",
  "**[[X]] inside**",
  "**unclosed",
  "a * b",
];

for (const raw of fixtures) {
  test(`serializeLine(render(${JSON.stringify(raw)})) round-trips to the original raw`, () => {
    assert.equal(serializeLine(render(raw)), raw);
  });
}

test("blank line round-trips", () => {
  assert.equal(serializeLine(render("")), "");
});
