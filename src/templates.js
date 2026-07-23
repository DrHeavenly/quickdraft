// templates.js — formatting presets. Templates set formatting ONLY, never
// structure (anti-Bibisco rule). Theme and imported fonts are always preserved.
import { normalizeSettings } from "./settings.js";

export const TEMPLATES = [
  {
    id: "novel",
    label: "Novel (6×9)",
    description: "6×9 page, Garamond.",
    settings: { font: "garamond", fontSize: 17, lineHeight: 1.6, measure: 58, page: "6x9" },
  },
  {
    id: "manuscript",
    label: "Manuscript (Letter)",
    description: "8.5×11 page, Times, double-spaced.",
    settings: { font: "times", fontSize: 16, lineHeight: 2.2, measure: 65, page: "letter" },
  },
  {
    id: "blank",
    label: "Flow",
    description: "No page. Just text on the theme background.",
    settings: { font: "georgia", fontSize: 17, lineHeight: 1.7, measure: 65, page: false },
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
