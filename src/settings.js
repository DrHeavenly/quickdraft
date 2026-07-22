// settings.js — themes, fonts, formatting. Pure logic; DOM application in ui/.

export const THEMES = [
  { id: "dark", label: "Dark" },
  { id: "warm", label: "Warm Dark" },
  { id: "light", label: "Light" },
  { id: "sepia", label: "Sepia" },
];

export const FONTS = [
  { id: "georgia", label: "Georgia", stack: `Georgia, "Times New Roman", serif` },
  { id: "garamond", label: "Garamond", stack: `Garamond, "EB Garamond", "Apple Garamond", serif` },
  { id: "palatino", label: "Palatino", stack: `"Palatino Linotype", Palatino, "Book Antiqua", serif` },
  { id: "baskerville", label: "Baskerville", stack: `Baskerville, "Libre Baskerville", "Baskerville Old Face", serif` },
  { id: "times", label: "Times New Roman", stack: `"Times New Roman", Times, serif` },
  { id: "charter", label: "Charter", stack: `Charter, "Bitstream Charter", Cambria, serif` },
  { id: "system", label: "System Sans", stack: `system-ui, -apple-system, "Segoe UI", sans-serif` },
  { id: "mono", label: "Monospace", stack: `"Courier New", Courier, monospace` },
];

export const DEFAULT_SETTINGS = {
  theme: "dark",
  font: "georgia",
  fontSize: 17, // px
  lineHeight: 1.7,
  paragraph: "space", // "space" | "indent"
  measure: 65, // ch
  page: false, // 6x9-style page column
  customFonts: [], // [{ name, dataUrl }]
};

const clamp = (n, lo, hi, fallback) =>
  typeof n === "number" && !Number.isNaN(n) ? Math.max(lo, Math.min(hi, n)) : fallback;

// Merge partial/unknown settings into a valid full settings object.
export function normalizeSettings(s = {}) {
  const d = DEFAULT_SETTINGS;
  const customFonts = Array.isArray(s.customFonts)
    ? s.customFonts.filter(
        (f) => f && typeof f.name === "string" && typeof f.dataUrl === "string"
      )
    : [];
  const fontIds = new Set([...FONTS.map((f) => f.id), ...customFonts.map((f) => f.name)]);
  return {
    theme: THEMES.some((t) => t.id === s.theme) ? s.theme : d.theme,
    font: fontIds.has(s.font) ? s.font : d.font,
    fontSize: clamp(s.fontSize, 12, 28, d.fontSize),
    lineHeight: clamp(s.lineHeight, 1.2, 2.5, d.lineHeight),
    paragraph: s.paragraph === "indent" ? "indent" : "space",
    measure: clamp(s.measure, 40, 100, d.measure),
    page: s.page === true,
    customFonts,
  };
}

// CSS font-family stack for the current font (built-in or imported).
export function fontStack(settings) {
  const builtin = FONTS.find((f) => f.id === settings.font);
  if (builtin) return builtin.stack;
  const custom = settings.customFonts.find((f) => f.name === settings.font);
  return custom ? `"${custom.name}", Georgia, serif` : FONTS[0].stack;
}
