import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeSettings, fontStack, DEFAULT_SETTINGS, THEMES, FONTS } from "../src/settings.js";
import { TEMPLATES, applyTemplate } from "../src/templates.js";

test("normalize: empty/garbage input yields defaults", () => {
  assert.deepEqual(normalizeSettings(), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings({ theme: "neon", font: "wingdings", fontSize: "big" }), DEFAULT_SETTINGS);
});

test("normalize: clamps numeric ranges", () => {
  const s = normalizeSettings({ fontSize: 900, lineHeight: 0.1, measure: -5 });
  assert.equal(s.fontSize, 28);
  assert.equal(s.lineHeight, 1.2);
  assert.equal(s.measure, 40);
});

test("normalize: keeps valid choices and custom fonts; drops malformed", () => {
  const s = normalizeSettings({
    theme: "sepia",
    customFonts: [{ name: "MyFont", dataUrl: "data:x" }, { bad: true }, null],
    font: "MyFont",
  });
  assert.equal(s.theme, "sepia");
  assert.equal(s.customFonts.length, 1);
  assert.equal(s.font, "MyFont"); // custom font is a valid selection
});

test("normalize: migrates old theme ids to their new equivalents", () => {
  assert.equal(normalizeSettings({ theme: "dark" }).theme, "midnight");
  assert.equal(normalizeSettings({ theme: "warm" }).theme, "sepia");
  assert.equal(normalizeSettings({ theme: "light" }).theme, "paper");
});

test("normalize: unknown theme id falls back to the default (graphite)", () => {
  assert.equal(normalizeSettings({ theme: "neon" }).theme, "graphite");
  assert.equal(normalizeSettings({}).theme, "graphite");
  assert.equal(DEFAULT_SETTINGS.theme, "graphite");
});

test("fontStack: builtin, custom, and fallback", () => {
  assert.match(fontStack(normalizeSettings({ font: "times" })), /Times New Roman/);
  const s = normalizeSettings({ customFonts: [{ name: "Inky", dataUrl: "d" }], font: "Inky" });
  assert.match(fontStack(s), /^"Inky"/);
});

test("all themes and fonts have unique ids", () => {
  const ids = (a) => new Set(a.map((x) => x.id));
  assert.equal(ids(THEMES).size, THEMES.length);
  assert.equal(ids(FONTS).size, FONTS.length);
});

test("templates: every preset normalizes cleanly (no invalid values)", () => {
  for (const t of TEMPLATES) {
    const applied = applyTemplate(DEFAULT_SETTINGS, t.id);
    assert.deepEqual(applied, normalizeSettings(applied), t.id);
  }
});

test("applyTemplate: sets formatting, preserves theme and imported fonts", () => {
  const cur = normalizeSettings({
    theme: "sepia",
    customFonts: [{ name: "Inky", dataUrl: "d" }],
    font: "Inky",
  });
  const novel = applyTemplate(cur, "novel");
  assert.equal(novel.page, true);
  assert.equal(novel.font, "garamond");
  assert.equal(novel.paragraph, "space"); // templates don't force indent; untouched from cur
  assert.equal(novel.theme, "sepia"); // preserved
  assert.equal(novel.customFonts.length, 1); // preserved
  assert.throws(() => applyTemplate(cur, "nope"), /Unknown template/);
});

test("applyTemplate: blank resets formatting to app defaults", () => {
  const messy = normalizeSettings({ fontSize: 28, page: true, paragraph: "indent", theme: "paper" });
  const blank = applyTemplate(messy, "blank");
  assert.equal(blank.fontSize, DEFAULT_SETTINGS.fontSize);
  assert.equal(blank.page, false);
  assert.equal(blank.paragraph, "space");
  assert.equal(blank.theme, "paper"); // theme untouched
});
