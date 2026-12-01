// The normal contenteditable uses block elements. CloudKit selections and Y.Text
// use UTF-16 offsets with a single newline between blocks.
import Delta from "./vendor/collaboration/quill-delta.mjs";

const inlineMarks = { B: "bold", STRONG: "bold", EM: "italic", I: "italic", CODE: "code", U: "underline", STRIKE: "strikethrough", S: "strikethrough", DEL: "strikethrough" };
const block = /^(P|DIV|H[1-6]|LI|UL|OL|BLOCKQUOTE|PRE)$/u;

export function readEditorDocument(root) {
  const delta = new Delta();
  const points = new WeakMap();
  const places = [];
  let length = 0;
  function insert(text, attrs) {
    delta.insert(text, attrs);
    length += text.length;
  }
  function walk(node, inherited) {
    if (node.nodeType === Node.TEXT_NODE) {
      const marker = node.parentElement?.hasAttribute("data-typing-caret") ? node.data.indexOf("\u200b") : -1;
      const text = marker < 0 ? node.data : node.data.slice(0, marker) + node.data.slice(marker + 1);
      const place = { node, start: length, end: length + text.length, marker };
      points.set(node, place);
      places.push(place);
      insert(text, inherited);
      return;
    }
    const offsets = [length];
    points.set(node, offsets);
    const attrs = { ...inherited };
    const tag = node.nodeName;
    if (inlineMarks[tag]) attrs[inlineMarks[tag]] = true;
    if (/^H[1-6]$/u.test(tag)) attrs.heading = Number(tag[1]);
    if (tag === "BLOCKQUOTE") attrs.blockquote = true;
    if (tag === "PRE") attrs.pre = true;
    if (tag === "MARK") attrs.highlight = node.dataset.arborColor || "yellow";
    if (node.dataset?.arborFont) attrs.font = node.dataset.arborFont;
    if (tag === "A") attrs.link = node.getAttribute("href");
    if (tag === "LI") {
      attrs.list = node.parentElement.tagName === "OL" ? "ordered" : "bullet";
      const indent = Number(node.dataset.indentLevel || 0);
      if (indent) attrs.indent = indent;
      if (node.parentElement.dataset.checklist === "true") attrs.checked = !!node.querySelector("input")?.checked;
    }
    if (!node.textContent && block.test(tag)) places.push({ node, start: length, end: length });
    for (const [i, child] of Array.from(node.childNodes).entries()) {
      if (i && (block.test(child.nodeName) || block.test(node.childNodes[i - 1].nodeName))) insert("\n");
      offsets[i] = length;
      if (child.nodeName === "BR") {
        if (child.nextSibling) insert("\n", attrs);
      } else if (child.nodeName !== "INPUT") walk(child, attrs);
      offsets.push(length);
    }
  }
  walk(root, {});
  const at = (node, index) => {
    const offsets = points.get(node);
    if (node.nodeType === Node.TEXT_NODE && offsets) return offsets.start + index - Number(offsets.marker >= 0 && index > offsets.marker);
    return offsets?.[index] ?? length;
  };
  function locate(offset) {
    const place = places.find(p => p.end >= offset) || places.at(-1);
    if (!place) return [root, 0];
    const index = Math.max(0, Math.min(place.end - place.start, offset - place.start));
    return [place.node, index + Number(place.marker >= 0 && index >= place.marker)];
  }
  return {
    delta, locate,
    selection() {
      const s = root.ownerDocument.getSelection();
      if (!root.contains(s.anchorNode) || !root.contains(s.focusNode)) return null;
      return { anchor: at(s.anchorNode, s.anchorOffset), head: at(s.focusNode, s.focusOffset), anchorAffinity: -1, headAffinity: -1 };
    },
  };
}

export function paintSharedNoteBody(element, operations) {
  const doc = element.ownerDocument;
  const fragment = doc.createDocumentFragment();
  let runs = [];
  let list;
  function flush(attrs = {}) {
    const line = runs[0]?.attributes || attrs;
    const level = line.heading || line.header;
    const listTag = line.list === "ordered" ? "ol" : "ul";
    const row = doc.createElement(line.list ? "li" : Number.isInteger(level) && level >= 1 && level <= 6 ? "h"+level : line.pre ? "pre" : line.blockquote ? "blockquote" : "p");
    if (line.list) {
      if (!list || list.localName !== listTag || (list.dataset.checklist === "true") !== ("checked" in line)) {
        list = doc.createElement(listTag);
        if ("checked" in line) list.dataset.checklist = "true";
        fragment.append(list);
      }
      if (line.indent) row.dataset.indentLevel = line.indent;
      if ("checked" in line) {
        const box = doc.createElement("input");
        box.type = "checkbox";
        box.checked = line.checked;
        box.contentEditable = "false";
        row.append(box);
      }
      list.append(row);
    } else { list = null; fragment.append(row); }
    for (const { text, attributes: a } of runs) {
      let child = doc.createTextNode(text);
      function wrap(tag) { const parent = doc.createElement(tag); parent.append(child); child = parent; }
      for (const [key, tag] of Object.entries({ bold:"strong", italic:"em", code:"code", underline:"u", strikethrough:"s" })) {
        if (a[key] === true || (key === "strikethrough" && a.strike)) wrap(tag);
      }
      if (a.highlight) { wrap("mark"); child.dataset.arborColor = a.highlight; }
      if (a.font) { wrap("span"); child.dataset.arborFont = a.font; }
      if (typeof a.link === "string" && /^(https?:|mailto:|tel:)/iu.test(a.link)) {
        wrap("a"); child.href = a.link; child.rel = "noopener noreferrer"; child.target = "_blank";
      }
      row.append(child);
    }
    if (!runs.length) row.append(doc.createElement("br"));
    runs = [];
  }
  for (const { insert, attributes = {} } of operations) {
    if (typeof insert !== "string") continue;
    const parts = insert.split("\n");
    for (const [i, text] of parts.entries()) {
      if (text) runs.push({ text, attributes });
      if (i < parts.length - 1) flush(attributes);
    }
  }
  flush();
  element.replaceChildren(fragment);
}
