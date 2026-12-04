// Shared notes keep the title in its own field. The rich list title is the first
// line of the document, so that line is not repeated in the collaborative body.
// Underline, highlight, and font have no Markdown equivalent; they stay in the
// body delta. Attachments are reported and never omitted from the result.

const markNames = ["bold", "italic", "strike", "underline", "code", "highlight", "font", "link"];

function assertDocument(doc) {
  if (!doc || doc.format !== "arbor.rich-text" || doc.version !== 1 || !Array.isArray(doc.blocks) || !doc.blocks.length) {
    throw new Error("This note is not a rich-text document Arbor can share.");
  }
}

function blockAttrs(block, quoted) {
  const attrs = {};
  if (quoted) attrs.blockquote = true;
  if (block?.type === "heading") attrs.heading = block.level;
  if (block?.type === "codeBlock") {
    attrs.pre = true;
    if (block.language) attrs.language = block.language;
  }
  return attrs;
}

function splitRuns(runs) {
  const lines = [[]];
  for (const run of runs || []) {
    const text = typeof run?.text === "string" ? run.text : "";
    const marks = {};
    for (const name of markNames) if (run?.marks?.[name]) marks[name] = run.marks[name];
    const parts = text.split("\n");
    parts.forEach((part, index) => {
      if (index) lines.push([]);
      if (part) lines[lines.length - 1].push(Object.keys(marks).length ? { text: part, marks } : { text: part });
    });
  }
  return lines;
}

function textPiece(runs, attrs) {
  return { kind: "text", runs, attrs, text: runs.map(run => run.text).join("") };
}

function linesOf(block) {
  if (block.type === "codeBlock") return splitRuns([{ text: block.text || "" }]);
  if (Array.isArray(block.runs)) return splitRuns(block.runs);
  throw new Error("This note contains content Arbor can’t share yet.");
}

function pushText(block, quoted, into, listAttrs) {
  const base = blockAttrs(block, quoted);
  linesOf(block).forEach((runs, index) => {
    const attrs = { ...base };
    if (index === 0 && listAttrs) Object.assign(attrs, listAttrs);
    into.push(textPiece(runs, attrs));
  });
}

function walk(blocks, depth, quoted, into) {
  for (const block of blocks || []) {
    if (!block || typeof block.type !== "string") throw new Error("This note contains content Arbor can’t share yet.");
    if (block.type === "attachment") {
      if (typeof block.attachmentId !== "string" || !block.attachmentId) throw new Error("This note contains content Arbor can’t share yet.");
      into.push({ kind: "attachment", id: block.attachmentId, label: typeof block.label === "string" && block.label ? block.label : "Attachment",
        silent: block.attachmentId.startsWith("web-asset-v1:") });
      continue;
    }
    if (block.type === "quote") {
      walk(block.blocks, depth, true, into);
      continue;
    }
    if (block.type === "list") {
      if (!Array.isArray(block.items) || !block.items.length) throw new Error("This note contains content Arbor can’t share yet.");
      block.items.forEach((item, index) => walkItem(item, block, index, depth + 1, quoted, into));
      continue;
    }
    if (block.type !== "paragraph" && block.type !== "heading" && block.type !== "codeBlock") {
      throw new Error("This note contains content Arbor can’t share yet.");
    }
    pushText(block, quoted, into);
  }
}

function listAttrsFor(list, item, index, depth) {
  const attrs = { list: list.kind === "ordered" ? "ordered" : "bullet" };
  if (list.kind === "task") attrs.checked = item.checked === true;
  if (list.kind === "ordered" && index === 0 && Number.isInteger(list.start) && list.start > 1) attrs.start = list.start;
  if (depth > 1) attrs.indent = depth - 1;
  return attrs;
}

function walkItem(item, list, index, depth, quoted, into) {
  if (!item || !Array.isArray(item.blocks)) throw new Error("This note contains content Arbor can’t share yet.");
  const marker = listAttrsFor(list, item, index, depth);
  let headed = false;
  for (const block of item.blocks) {
    if (block?.type === "list" || block?.type === "quote" || block?.type === "attachment") {
      walk([block], depth, quoted, into);
      headed = true;
      continue;
    }
    const base = blockAttrs(block, quoted);
    linesOf(block).forEach((runs, line) => {
      const attrs = { ...base };
      if (!headed && line === 0) Object.assign(attrs, marker);
      else if (depth > 1) attrs.indent = depth - 1;
      into.push(textPiece(runs, attrs));
      headed = true;
    });
  }
  if (!headed) into.push(textPiece([], marker));
}

function deltaBlock(attrs) {
  const out = {};
  if (attrs.heading) out.heading = attrs.heading;
  if (attrs.blockquote) out.blockquote = true;
  if (attrs.pre) out.pre = true;
  if (attrs.list) out.list = attrs.list;
  if (attrs.indent) out.indent = attrs.indent;
  if (Object.hasOwn(attrs, "checked")) out.checked = attrs.checked === true;
  return out;
}

function deltaInline(marks = {}) {
  const out = {};
  if (marks.bold) out.bold = true;
  if (marks.italic) out.italic = true;
  if (marks.strike) out.strikethrough = true;
  if (marks.underline) out.underline = true;
  if (marks.code) out.code = true;
  if (marks.highlight) out.highlight = marks.highlight;
  if (marks.font) out.font = marks.font;
  if (marks.link) out.link = marks.link;
  return out;
}

function operation(insert, attributes) {
  return Object.keys(attributes).length ? { insert, attributes } : { insert };
}

function sliceRuns(runs, start) {
  const out = [];
  let offset = 0;
  for (const run of runs) {
    const end = offset + run.text.length;
    if (end > start) {
      const text = run.text.slice(Math.max(0, start - offset));
      if (text) out.push({ ...run, text });
    }
    offset = end;
  }
  return out;
}

function inlineMarkdown(run) {
  let text = run.text;
  if (run.marks?.code) text = "`" + text + "`";
  if (run.marks?.strike) text = "~~" + text + "~~";
  if (run.marks?.italic) text = "*" + text + "*";
  if (run.marks?.bold) text = "**" + text + "**";
  if (run.marks?.link) text = "[" + text + "](" + run.marks.link + ")";
  return text;
}

function linePrefix(attrs) {
  const indent = attrs.indent ? "  ".repeat(attrs.indent) : "";
  let lead = attrs.blockquote ? "> " : "";
  if (attrs.list === "ordered") lead += indent + (attrs.start ? attrs.start + ". " : "1. ");
  else if (attrs.list === "bullet" && Object.hasOwn(attrs, "checked")) lead += indent + (attrs.checked ? "- [x] " : "- [ ] ");
  else if (attrs.list === "bullet") lead += indent + "- ";
  else if (attrs.heading) lead += "#".repeat(attrs.heading) + " ";
  else lead += indent;
  return lead;
}

function markdownFrom(lines) {
  const out = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.attrs.pre) {
      const language = line.attrs.language || "";
      const rows = [];
      while (index < lines.length && lines[index].attrs.pre && (lines[index].attrs.language || "") === language) {
        rows.push(lines[index].runs.map(run => run.text).join(""));
        index += 1;
      }
      index -= 1;
      out.push("```" + language + "\n" + rows.join("\n") + "\n```");
      continue;
    }
    out.push(linePrefix(line.attrs) + line.runs.map(inlineMarkdown).join(""));
  }
  return out.join("\n");
}

function previewLines(pieces) {
  const lines = [];
  for (const piece of pieces) {
    if (piece.kind === "attachment") {
      if (!piece.silent) lines.push({ piece, text: piece.label });
    } else lines.push({ piece, text: piece.text });
  }
  return lines;
}

function sharedTitle(pieces) {
  const lines = previewLines(pieces);
  const raw = lines.map(line => line.text).join("\n");
  const trimmed = raw.trim();
  if (!trimmed) return { title: "Untitled", source: null, overflow: [] };
  const titleLine = trimmed.split("\n")[0];
  const lead = raw.length - raw.trimStart().length;
  let cursor = 0;
  for (const line of lines) {
    const from = cursor;
    const to = from + line.text.length;
    if (lead >= from && lead <= to) {
      const overflow = line.piece.kind === "text" && titleLine.length > 180
        ? sliceRuns(line.piece.runs, lead - from + 180) : [];
      return { title: titleLine.slice(0, 180) || "Untitled", source: line.piece, overflow };
    }
    cursor = to + 1;
  }
  return { title: titleLine.slice(0, 180) || "Untitled", source: null, overflow: [] };
}

export function richDocumentToSharedSource(doc) {
  assertDocument(doc);
  const pieces = [];
  walk(doc.blocks, 0, false, pieces);
  const title = sharedTitle(pieces);
  const body = [];
  const attachments = [];
  const ops = [];
  let passed = false;
  let skipBlank = false;
  let needBreak = false;

  function length() {
    return ops.reduce((total, item) => total + item.insert.length, 0);
  }
  function emit(runs, attrs) {
    const block = deltaBlock(attrs);
    const visible = runs.filter(run => run.text);
    if (!visible.length) {
      if (needBreak) ops.push(operation("\n", {}));
      ops.push(operation("\n", block));
      needBreak = false;
      body.push({ attrs, runs: [] });
      return;
    }
    if (needBreak) ops.push(operation("\n", {}));
    for (const run of visible) ops.push(operation(run.text, { ...block, ...deltaInline(run.marks) }));
    needBreak = true;
    body.push({ attrs, runs: visible });
  }

  for (const piece of pieces) {
    if (!title.source) {
      if (piece.kind === "attachment") attachments.push({ attachmentId: piece.id, label: piece.label, offset: 0 });
      continue;
    }
    if (piece.kind === "attachment") {
      if (!passed && piece === title.source) {
        passed = true;
        skipBlank = true;
      }
      attachments.push({ attachmentId: piece.id, label: piece.label, offset: length() });
      continue;
    }
    if (!passed) {
      if (piece === title.source) {
        passed = true;
        skipBlank = true;
        if (title.overflow.length) emit(title.overflow, {});
      }
      continue;
    }
    if (skipBlank) {
      skipBlank = false;
      if (piece.text === "") continue;
    }
    emit(piece.runs, piece.attrs);
  }

  return {
    title: title.title,
    bodyMarkdown: markdownFrom(body),
    bodyPlainText: ops.map(item => item.insert).join(""),
    bodyDelta: ops,
    attachments,
  };
}
