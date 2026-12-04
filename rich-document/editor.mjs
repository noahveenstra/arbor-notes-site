// The editable DOM is a view. Only validated v1 document nodes enter the journal.
import { renderBody } from "./writer.mjs";
import Delta from "../vendor/collaboration/quill-delta.mjs";

// Offsets are DOM text offsets in UTF-16. Use the same position transform as
// the collaboration editor, including when a selection runs backwards.
export function remapTextSelection(saved, before, after) {
  const delta = new Delta().insert(before).diff(new Delta().insert(after));
  return { anchorTextOffset: delta.transformPosition(saved.anchorTextOffset, true),
    focusTextOffset: delta.transformPosition(saved.focusTextOffset, true) };
}

const marksByTag = { B: "bold", STRONG: "bold", I: "italic", EM: "italic",
  U: "underline", S: "strike", STRIKE: "strike", DEL: "strike", CODE: "code" };
const containers = /^(P|DIV|H[1-6]|PRE|BLOCKQUOTE|UL|OL)$/;
const dividerMarker = "────────────";

export function editableDocument(body, document, safeHref, textOf) {
  renderBody(body, document, safeHref);
  Array.from(body.children).forEach(node => {
    if (node.tagName === "P" && node.textContent === dividerMarker) {
      node.dataset.arborDivider = "true";
      node.setAttribute("role", "separator");
      node.setAttribute("aria-label", "Divider");
    }
  });
  const original = new WeakMap();
  const attachmentLabels = new Map(Array.from(body.querySelectorAll("[data-attachment-id]"), node => [node.dataset.attachmentId, node.textContent]));
  Array.from(body.children).forEach((node, index) => {
    node.querySelectorAll('input[type="checkbox"]').forEach(input => {
      input.disabled = false;
      input.contentEditable = "false";
      input.closest("ul").dataset.checklist = "true";
    });
    original.set(node, { view: node.cloneNode(true), block: document.blocks[index] });
  });

  function runsFrom(nodes) {
    const runs = [];
    function append(text, marks) {
      if (text) runs.push(Object.keys(marks).length ? { text, marks } : { text });
    }
    function visit(node, inherited) {
      if (node.nodeType === 3) { append(textOf(node), inherited); return; }
      if (node.nodeType !== 1) return;
      const tag = node.tagName;
      if (tag === "BR") { append("\n", inherited); return; }
      const marks = { ...inherited };
      if (marksByTag[tag]) marks[marksByTag[tag]] = true;
      else if (tag === "A") marks.link = node.getAttribute("href");
      else if (node.dataset.arborInactiveLink) marks.link = node.dataset.arborInactiveLink;
      else if (tag === "MARK" && node.dataset.arborColor) marks.highlight = node.dataset.arborColor;
      else if (tag === "SPAN" && node.dataset.arborFont) marks.font = node.dataset.arborFont;
      else if (tag !== "SPAN" && tag !== "MARK") throw new Error("This content cannot be represented by the rich-note editor.");
      if (tag === "SPAN" && node.style.length) {
        // Browsers also produce CSS spans for their native formatting commands.
        const style = node.style;
        if (style.fontWeight === "bold" || Number(style.fontWeight) >= 600) marks.bold = true;
        if (style.fontStyle === "italic") marks.italic = true;
        const decoration = style.textDecorationLine || style.textDecoration;
        if (decoration.includes("underline")) marks.underline = true;
        if (decoration.includes("line-through")) marks.strike = true;
      }
      for (const child of node.childNodes) visit(child, marks);
    }
    if (nodes.length === 1 && nodes[0].nodeName === "BR") return [];
    for (const node of nodes) visit(node, {});
    return runs;
  }

  function children(nodes) {
    const blocks = [];
    let inline = [];
    function flush() {
      if (inline.length) blocks.push({ type: "paragraph", runs: runsFrom(inline) });
      inline = [];
    }
    for (const node of nodes) {
      if (node.nodeType === 1 && (containers.test(node.tagName) || node.hasAttribute("data-attachment-id"))) {
        flush();
        blocks.push(...readBlock(node));
      } else inline.push(node);
    }
    flush();
    return blocks.length ? blocks : [{ type: "paragraph", runs: [] }];
  }

  function readBlock(node) {
    const saved = original.get(node);
    // Live checkbox state is a property, not an attribute compared by isEqualNode.
    if (saved && !node.querySelector('input') && node.isEqualNode(saved.view)) return [saved.block];
    if (node.hasAttribute("data-attachment-id")) {
      if (!attachmentLabels.has(node.dataset.attachmentId)) throw new Error("This attachment is unavailable in the note.");
      return [{ type: "attachment", attachmentId: node.dataset.attachmentId, label: attachmentLabels.get(node.dataset.attachmentId) }];
    }
    if (node.tagName === "BLOCKQUOTE") return [{ type: "quote", blocks: children(node.childNodes) }];
    if (node.tagName === "PRE") {
      const code = node.querySelector("code");
      return [{ type: "codeBlock", text: node.textContent, ...(code?.dataset.language ? { language: code.dataset.language } : {}) }];
    }
    if (node.matches("ol,ul")) {
      const task = node.dataset.checklist === "true" || node.querySelector(":scope > li > input[type=checkbox]");
      const kind = node.tagName === "OL" ? "ordered" : task ? "task" : "bullet";
      const items = Array.from(node.children, row => {
        if (row.tagName !== "LI" || row.dataset.indent?.length) throw new Error("Unsupported rich list layout.");
        const box = row.querySelector(":scope > input[type=checkbox]");
        return { ...(kind === "task" ? { checked: Boolean(box?.checked) } : {}),
          blocks: children(Array.from(row.childNodes).filter(n => n !== box)) };
      });
      return [{ type: "list", kind, ...(kind === "ordered" && node.hasAttribute("start") ? { start: node.start } : {}), items }];
    }
    if (/^H[1-6]$/.test(node.tagName)) return [{ type: "heading", level: Number(node.tagName[1]), runs: runsFrom(node.childNodes) }];
    return children(node.childNodes);
  }
  const read = () => ({ format: "arbor.rich-text", version: 1, blocks: children(body.childNodes) });
  read.afterBlock = node => {
    const nodes = Array.from(body.childNodes);
    const index = nodes.indexOf(node);
    return index < 0 ? null : children(nodes.slice(0, index + 1)).length;
  };
  return read;
}
