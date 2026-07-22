// export.js — project JSON export/import and compiled-manuscript Markdown.
import { validateProject } from "./store.js";

export const EXPORT_VERSION = 1;

export function exportProject(project) {
  validateProject(project, "export");
  return JSON.stringify(
    { app: "quickdraft", exportVersion: EXPORT_VERSION, exportedAt: new Date().toISOString(), project },
    null,
    2
  );
}

export function importProject(jsonString) {
  let obj;
  try {
    obj = JSON.parse(jsonString);
  } catch {
    throw new Error("Import failed: file is not valid JSON.");
  }
  if (obj?.app !== "quickdraft")
    throw new Error("Import failed: not a QuickDraft export file.");
  if (obj.exportVersion !== EXPORT_VERSION)
    throw new Error(`Import failed: export version ${obj.exportVersion} not supported.`);
  validateProject(obj.project, "import"); // throws CorruptStoreError with reason
  return obj.project;
}

// Compile manuscript tree in order into one Markdown document.
// Chapter doc text under "# Title"; scenes separated by scene breaks.
export function compileManuscript(project) {
  const parts = [`# ${project.name}`, ""];
  project.tree.forEach((ch, i) => {
    const chDoc = project.docs[ch.docId];
    parts.push(`## ${chDoc.title}`, "");
    if (chDoc.text.trim()) parts.push(chDoc.text.trim(), "");
    ch.children.forEach((sid, j) => {
      if (j > 0 || chDoc.text.trim()) parts.push("* * *", "");
      parts.push(project.docs[sid].text.trim(), "");
    });
    if (i < project.tree.length - 1) parts.push("");
  });
  return parts.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}
