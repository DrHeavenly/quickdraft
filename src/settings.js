// settings.js — themes, fonts, formatting. Pure logic; DOM application in ui/.

export const THEMES = [
  { id: "graphite", label: "Graphite" },
  { id: "midnight", label: "Midnight" },
  { id: "oled", label: "OLED" },
  { id: "paper", label: "Paper" },
  { id: "sepia", label: "Sepia" },
];

// Old theme ids from before the palette rework. Unknown/removed ids fall
// back to the new default (graphite) via the THEMES check below.
const THEME_MIGRATIONS = { dark: "midnight", warm: "sepia", light: "paper" };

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
  theme: "graphite",
  font: "garamond",
  fontSize: 17, // px
  lineHeight: 1.6,
  paragraph: "space", // "space" | "indent"
  measure: 58, // ch (used only when page === false)
  page: "6x9", // false (flow) | "6x9" | "letter"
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
  const theme = THEME_MIGRATIONS[s.theme] ?? s.theme;
  return {
    theme: THEMES.some((t) => t.id === theme) ? theme : d.theme,
    font: fontIds.has(s.font) ? s.font : d.font,
    fontSize: clamp(s.fontSize, 12, 28, d.fontSize),
    lineHeight: clamp(s.lineHeight, 1.2, 2.5, d.lineHeight),
    paragraph: s.paragraph === "indent" ? "indent" : "space",
    measure: clamp(s.measure, 40, 100, d.measure),
    // legacy: page was boolean; true meant the 6x9 sheet
    page: s.page === true ? "6x9" : ["6x9", "letter", false].includes(s.page) ? s.page : d.page,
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
