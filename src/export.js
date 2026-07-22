// export.js — project JSON export/import and compiled-manuscript Markdown.
import { validateProject } from "./store.js";

export const EXPORT_VERSION = 2; // v2: recursive Content tree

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
    throw new Error(
      `Import failed: this file is export version ${obj.exportVersion}; this app reads version ${EXPORT_VERSION}. Re-export from the current app.`
    );
  validateProject(obj.project, "import"); // throws CorruptStoreError with reason
  return obj.project;
}

// Compile the Content tree depth-first into one Markdown document.
// Heading level tracks depth: root docs get ##, their children ###, etc.,
// capped at ###### (markdown's limit).
export function compileManuscript(project) {
  const parts = [`# ${project.name}`, ""];
  const emit = (node, depth) => {
    const doc = project.docs[node.docId];
    parts.push(`${"#".repeat(Math.min(depth + 2, 6))} ${doc.title}`, "");
    if (doc.text.trim()) parts.push(doc.text.trim(), "");
    node.children.forEach((child) => emit(child, depth + 1));
  };
  project.tree.forEach((node) => emit(node, 0));
  return parts.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}
