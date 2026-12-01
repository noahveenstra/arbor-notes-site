import { readEditorDocument } from "./shared-note-document.mjs";

export function sharedNoteSource({ title, body }, markdownHTML) {
  const template = document.createElement("template");
  template.innerHTML = markdownHTML(body);
  const bodyDelta = readEditorDocument(template.content).delta.ops;
  return { title, bodyMarkdown: body, bodyPlainText: bodyDelta.map(({ insert }) => insert).join(""), bodyDelta };
}
