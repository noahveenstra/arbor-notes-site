const inline = new Map([
  ["STRONG", "bold"], ["B", "bold"], ["I", "italic"], ["EM", "italic"],
  ["CODE", "code"], ["S", "strikethrough"], ["DEL", "strikethrough"], ["U", "underline"],
]);

// Turn the same Markdown used by the private editor into the iPhone delta.
// Keep the authored Markdown verbatim in the first CloudKit checkpoint.
export function sharedNoteSource({ title, body }, markdownHTML) {
  const template = document.createElement("template");
  template.innerHTML = markdownHTML(body);
  const bodyDelta = [];
  const put = (text, attributes) => {
    if (!text) return;
    const item = { insert: text };
    if (Object.keys(attributes).length) item.attributes = attributes;
    bodyDelta.push(item);
  };
  const newline = () => put("\n", {});

  function text(node, attributes) {
    if (node.nodeType === Node.TEXT_NODE) { put(node.data, attributes); return; }
    const tag = node.tagName;
    if (!tag) return;
    if (tag === "BR") { newline(); return; }
    const mark = inline.get(tag);
    let next = mark ? { ...attributes, [mark]: true } : attributes;
    if (tag === "A" && node.getAttribute("href")) next = { ...next, link: node.getAttribute("href") };
    for (const child of node.childNodes) text(child, next);
  }

  function block(node, attributes = {}) {
    const tag = node.tagName;
    if (tag === "OL" || tag === "UL") {
      const list = tag === "OL" ? "ordered" : "bullet";
      Array.from(node.children).forEach((child, index) => {
        if (index) newline();
        block(child, { ...attributes, list });
      });
      return;
    }
    if (tag === "BLOCKQUOTE") {
      Array.from(node.children).forEach((child, index) => {
        if (index) newline();
        block(child, { ...attributes, blockquote: true });
      });
      return;
    }
    const next = /^H[1-6]$/u.test(tag) ? { ...attributes, heading: Number(tag.slice(1)) } : attributes;
    if (!node.childNodes.length || (node.childNodes.length === 1 && node.firstChild.tagName === "BR")) return;
    for (const child of node.childNodes) {
      if (child.tagName === "OL" || child.tagName === "UL") { newline(); block(child, next); }
      else text(child, next);
    }
  }

  Array.from(template.content.children).forEach((node, index) => {
    if (index) newline();
    block(node);
  });
  return { title, bodyMarkdown: body, bodyPlainText: bodyDelta.map(({ insert }) => insert).join(""), bodyDelta };
}
