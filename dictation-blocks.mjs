// A marker is meaningful only within a formatted dictation. Never reparse
// surrounding typed Markdown, pasted text or verbatim speech.
const marker = /^(?:(#{2,3}) |(- \[[ x]\]) |(-) |(\d{1,2})\. )(?=\S)/u;

export function markersFor(text, offset = 0) {
  const markers = [];
  for (const line of text.split("\n")) {
    const match = line.match(marker);
    if (match) markers.push({ offset, prefix: match[0] });
    offset += line.length + 1;
  }
  return markers;
}

export function moveMarkers(markers, before, after) {
  if (!markers?.length || typeof before !== "string" || before === after) return markers || [];
  let left = 0;
  while (left < before.length && before[left] === after[left]) left++;
  let right = before.length;
  const delta = after.length - before.length;
  while (right > left && right + delta > left && before[right - 1] === after[right + delta - 1]) right--;
  const retained = [];
  for (const item of markers) {
    const offset = item.offset >= right ? item.offset + delta : item.offset;
    if (item.offset < right && item.offset + item.prefix.length > left) continue;
    if ((offset === 0 || after[offset - 1] === "\n") && after.startsWith(item.prefix, offset)) {
      retained.push({ offset, prefix: item.prefix });
    }
  }
  return retained;
}

const paragraph = text => ({ type: "paragraph", runs: text ? [{ text }] : [] });
export function dictationBlocks(text, markers = markersFor(text)) {
  const known = new Map(markers.map(item => [item.offset, item.prefix]));
  const blocks = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    const m = line.match(marker);
    const formatted = m && known.get(offset) === m[0];
    offset += line.length + 1;
    if (!formatted) { blocks.push(paragraph(line)); continue; }
    const content = paragraph(line.slice(m[0].length));
    if (m[1]) { blocks.push({ ...content, type: "heading", level: m[1].length }); continue; }
    const kind = m[2] ? "task" : m[3] ? "bullet" : "ordered";
    let list = blocks.at(-1);
    if (list?.kind !== kind || (m[4] && Number(m[4]) !== (list.start || 1) + list.items.length)) {
      list = { type: "list", kind, items: [] };
      if (m[4] && Number(m[4]) > 1) list.start = Number(m[4]);
      blocks.push(list);
    }
    const item = { blocks: [content] };
    if (kind === "task") item.checked = m[2] === "- [x]";
    list.items.push(item);
  }
  return blocks;
}

function nodeFor(block) {
  const node = document.createElement(block.type === "heading" ? "h" + block.level :
    block.type === "list" ? block.kind === "ordered" ? "ol" : "ul" : "p");
  if (block.type !== "list") {
    node.append(block.runs[0]?.text || document.createElement("br"));
    return node;
  }
  if (block.start) node.start = block.start;
  if (block.kind === "task") node.dataset.checklist = "true";
  if (block.kind === "bullet") node.dataset.marker = "-";
  for (const item of block.items) {
    const li = document.createElement("li");
    if (block.kind === "task") {
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = item.checked;
      box.contentEditable = "false";
      box.setAttribute("aria-label", "Checklist item");
      li.append(box);
    }
    li.append(item.blocks[0].runs[0].text);
    node.append(li);
  }
  return node;
}

export function caretContext(body, range) {
  if (!range || !body.contains(range.endContainer)) return {};
  const el = range.endContainer.nodeType === 3 ? range.endContainer.parentElement : range.endContainer;
  const list = el.closest("ol,ul");
  const p = el.closest("p,li");
  if (!p) return {};
  const left = range.cloneRange(), right = range.cloneRange();
  left.setStart(p, 0);
  right.collapse(false);
  right.setEnd(p, p.childNodes.length);
  const prefix = left.toString().trimEnd();
  return {
    inline: prefix && !/[.!?:]$/.test(prefix) ? "continuation" : null,
    following: !!right.toString().trim(),
    list: list && (list.dataset.checklist ? "task" : list.tagName === "OL" ? "ordered" : "bullet"),
    contextBefore: prefix.slice(-180), contextAfter: right.toString().slice(0, 180)
  };
}

export function insertDictation(body, caret, transcript, formatted = true) {
  const blocks = dictationBlocks(transcript, formatted ? markersFor(transcript) : []);
  const start = caret?.endContainer;
  const el = start?.nodeType === Node.TEXT_NODE ? start.parentElement : start;
  const block = el?.closest("p,li,h1,h2,h3");
  const target = block?.parentElement === body ? block : block?.closest("ol,ul");
  const at = target?.parentElement === body && !el.closest('[contenteditable="false"]');
  let anchor = at ? target : body.lastElementChild;
  let end;
  let tail;
  if (at && block.matches("li") && blocks[0]?.type === "list" &&
      blocks[0].kind === caretContext(body, caret).list && !block.closest("li li")) {
    const items = [...nodeFor(blocks.shift()).children];
    if (!block.textContent.trim()) block.replaceWith(...items);
    else block.after(...items);
    end = items.at(-1).lastChild;
  } else if (at && block.matches("p,li") && blocks[0]?.type === "paragraph" && !block.closest("li li")) {
    const range = caret.cloneRange();
    range.collapse(false);
    const remainder = range.cloneRange();
    remainder.setEnd(block, block.childNodes.length);
    const before = range.cloneRange();
    before.setStart(block, 0);
    const value = blocks.shift().runs[0]?.text || "";
    const prefix = /\S$/u.test(before.toString()) && !/^[.,:;!?]/.test(value) ? " " : "";
    const suffix = !blocks.length && /^\S/u.test(remainder.toString()) && !/^[.,:;!?]/.test(remainder.toString()) ? " " : "";
    if (blocks.length && block === target) tail = remainder.extractContents();
    end = document.createTextNode(prefix + value + suffix);
    if (block.childNodes.length === 1 && block.firstChild.nodeName === "BR") block.replaceChildren(end);
    else range.insertNode(end);
  } else if (anchor?.matches("p") && !anchor.textContent && !anchor.querySelector("input,img,[contenteditable=false]")) {
    const previous = anchor.previousElementSibling;
    anchor.remove();
    anchor = previous;
  }
  for (const value of blocks) {
    const node = nodeFor(value);
    if (anchor) anchor.after(node);
    else body.prepend(node);
    anchor = node;
    end = (node.lastElementChild?.matches("li") ? node.lastElementChild : node).lastChild;
  }
  if (tail?.childNodes.length) {
    if (anchor.matches("p")) {
      if (end?.nodeType === Node.TEXT_NODE && /\S$/.test(end.data) && /^[\p{L}\p{N}]/u.test(tail.textContent)) end.after(" ");
      anchor.append(tail);
    } else if (tail.textContent || tail.querySelector("img,input")) {
      const p = document.createElement("p");
      p.append(tail);
      anchor.after(p);
    }
  }
  body.focus({ preventScroll: true });
  if (end?.nodeType === Node.TEXT_NODE) getSelection().collapse(end, end.length);
  else if (anchor) getSelection().collapse(anchor, 0);
  anchor?.scrollIntoView({ block: "nearest" });
}
