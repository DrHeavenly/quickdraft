// templates.js — formatting presets. Templates set formatting ONLY, never
// structure (anti-Bibisco rule). Theme and imported fonts are always preserved.
import { normalizeSettings, DEFAULT_SETTINGS } from "./settings.js";

export const TEMPLATES = [
  {
    id: "novel",
    label: "Novel (6×9)",
    description: "Book-like page column, Garamond, first-line indents.",
    settings: { font: "garamond", fontSize: 17, lineHeight: 1.6, paragraph: "indent", measure: 58, page: true },
  },
  {
    id: "manuscript",
    label: "Manuscript",
    description: "Submission style: Times, double-spaced, indents.",
    settings: { font: "times", fontSize: 16, lineHeight: 2.2, paragraph: "indent", measure: 65, page: false },
  },
  {
    id: "blank",
    label: "Blank (purist)",
    description: "No presets. Pure flow editor, app defaults.",
    settings: {
      font: DEFAULT_SETTINGS.font,
      fontSize: DEFAULT_SETTINGS.fontSize,
      lineHeight: DEFAULT_SETTINGS.lineHeight,
      paragraph: DEFAULT_SETTINGS.paragraph,
      measure: DEFAULT_SETTINGS.measure,
      page: DEFAULT_SETTINGS.page,
    },
  },
];

// Returns NEW settings with the template applied; theme + customFonts kept.
export function applyTemplate(current, templateId) {
  const t = TEMPLATES.find((x) => x.id === templateId);
  if (!t) throw new Error(`Unknown template: ${templateId}`);
  const cur = normalizeSettings(current);
  return normalizeSettings({
    ...cur,
    ...t.settings,
    theme: cur.theme,
    customFonts: cur.customFonts,
  });
}
