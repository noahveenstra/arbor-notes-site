(function attachArborMarkdown(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ArborMarkdown = api;
})(globalThis, function createArborMarkdown() {
  function escapeHTML(value) {
    return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function safeMarkdownHref(value) {
    const href = String(value || "").trim();
    if (!href || /[\\\u0000-\u0020\u007f]/.test(href) || href.startsWith("//")) return null;
    if (/^(?:https?:|mailto:|tel:)/i.test(href)) return href;
    if (/^[a-z][a-z\d+.-]*:/i.test(href)) return null;
    return href;
  }

  function escapedAt(source, index) {
    let backslashes = 0;
    for (let cursor = index - 1; cursor >= 0 && source[cursor] === "\\"; cursor--) backslashes++;
    return backslashes % 2 === 1;
  }

  function parseMarkdownLinkAt(source, start) {
    let labelDepth = 0;
    let labelEnd = -1;
    for (let cursor = start + 1; cursor < source.length; cursor++) {
      if (source[cursor] === "\\") { cursor++; continue; }
      if (source[cursor] === "\n") return null;
      if (source[cursor] === "[") labelDepth++;
      else if (source[cursor] === "]") {
        if (labelDepth === 0) { labelEnd = cursor; break; }
        labelDepth--;
      }
    }
    if (labelEnd < 0 || source[labelEnd + 1] !== "(") return null;

    let destinationDepth = 0;
    let destinationEnd = -1;
    for (let cursor = labelEnd + 2; cursor < source.length; cursor++) {
      if (source[cursor] === "\\") { cursor++; continue; }
      if (source[cursor] === "\n") return null;
      if (source[cursor] === "(") destinationDepth++;
      else if (source[cursor] === ")") {
        if (destinationDepth === 0) { destinationEnd = cursor; break; }
        destinationDepth--;
      }
    }
    if (destinationEnd < 0) return null;

    const inside = source.slice(labelEnd + 2, destinationEnd).trim();
    let destinationSource = inside;
    let titleSource = "";
    let href = inside;
    if (inside.startsWith("<")) {
      const angle = inside.match(/^(<[^<>]*>)(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\)))?$/);
      if (!angle) return null;
      destinationSource = angle[1];
      titleSource = inside.slice(destinationSource.length).trim();
      href = destinationSource.slice(1, -1);
    } else {
      const title = inside.match(/^(\S+)\s+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\))$/);
      if (title) {
        destinationSource = title[1];
        titleSource = inside.slice(destinationSource.length).trim();
        href = destinationSource;
      } else if (/\s/.test(inside)) return null;
    }
    href = href.replace(/\\([\\()[\]{}<>])/g, "$1");
    return {
      end: destinationEnd + 1,
      label: source.slice(start + 1, labelEnd),
      href: href,
      destinationSource: destinationSource,
      titleSource: titleSource,
      raw: source.slice(start, destinationEnd + 1)
    };
  }

  const RICH_FOOTER = "<!-- arbor-format:1 -->";
  const RICH_FONT_FOOTER = "<!-- arbor-format:2 -->";
  const AVERIA_FONT_VARIANTS = Object.freeze({
    "averia-light": "Light",
    averia: "Regular",
    "averia-bold": "Bold",
    "averia-light-italic": "Light Italic",
    "averia-italic": "Italic",
    "averia-bold-italic": "Bold Italic"
  });
  const RICH_COLORS = ["yellow", "green", "blue", "pink"];

  function richMarkDelimiters(tag, color, font) {
    if (tag === "U") return ["<u>", "</u>"];
    if (tag === "MARK" && RICH_COLORS.includes(color)) return ['<mark data-arbor-color="' + color + '">', "</mark>"];
    if (tag === "SPAN" && Object.hasOwn(AVERIA_FONT_VARIANTS, font)) {
      return ['<span data-arbor-font="' + font + '">', "</span>"];
    }
    return null;
  }

  function markdownFence(prefix, line) {
    const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!match) return prefix;
    if (!prefix) return match[1];
    return match[1][0] === prefix[0] && match[1].length >= prefix.length && !match[2].trim() ? "" : prefix;
  }

  function splitRichMarkdown(raw) {
    const source = String(raw || "");
    const lastLine = source.endsWith("\n") ? source.slice(0, source.endsWith("\r\n") ? -2 : -1) : source;
    if (!lastLine.endsWith(RICH_FOOTER) && !lastLine.endsWith(RICH_FONT_FOOTER)) return { body: source, footer: "" };
    const suffix = /(?:^|\r?\n)<!-- arbor-format:[12] -->(?:\r?\n)?$/.exec(source);
    if (!suffix) return { body: source, footer: "" };
    const body = source.slice(0, suffix.index);
    let fence = "";
    for (const line of body.split(/\r?\n/)) {
      if (!fence && /^<!-- arbor-format:/.test(line)) return { body: source, footer: "" };
      fence = markdownFence(fence, line);
    }
    if (fence) return { body: source, footer: "" };
    return { body, footer: suffix[0] };
  }

  const richInlineTags = /<\/?u>|<mark data-arbor-color="(?:yellow|green|blue|pink)">|<\/mark>/g;
  const richInlineTagsWithFonts = new RegExp(
    richInlineTags.source + '|<span data-arbor-font="(?:' + Object.keys(AVERIA_FONT_VARIANTS).join("|") + ')">|</span>', "g"
  );

  function richPreviewText(raw) {
    const { body, footer } = splitRichMarkdown(raw);
    if (!footer) return body;
    const tags = footer.includes(RICH_FONT_FOOTER) ? richInlineTagsWithFonts : richInlineTags;
    return body.replace(tags, "");
  }

  // Interpret only balanced, exact delimiters. The intervening text still
  // goes through the ordinary Markdown renderer and escaping.
  function renderRichInline(source, hold, allowFonts) {
    const tags = allowFonts ? richInlineTagsWithFonts : richInlineTags;
    const stack = [];
    const replacements = [];
    for (const match of source.matchAll(tags)) {
      if (escapedAt(source, match.index)) continue;
      const tag = match[0];
      if (tag[1] !== "/") {
        stack.push(match);
        continue;
      }
      const openerTag = tag === "</u>" ? "<u>" : "<" + tag.slice(2, -1) + " ";
      if (!stack.length || !stack[stack.length - 1][0].startsWith(openerTag)) return source;
      const opener = stack.pop();
      if (opener.index + opener[0].length === match.index) continue;
      replacements.push(opener, match);
    }
    if (stack.length || !replacements.length) return source;
    let result = "", offset = 0;
    for (const match of replacements.sort((left, right) => left.index - right.index)) {
      result += source.slice(offset, match.index) + hold(match[0]);
      offset = match.index + match[0].length;
    }
    return result + source.slice(offset);
  }

  function inlineHTML(raw, allowLinks = true, context = null, rich = false) {
    const root = !context;
    if (!context) {
      const source = String(raw || "");
      let prefix = "\u0000ARBOR_MARKDOWN_" + Math.random().toString(36).slice(2) + "_";
      while (source.includes(prefix)) prefix += "X";
      context = { prefix: prefix, tokens: [] };
    }
    const hold = function (html) {
      const token = context.prefix + context.tokens.length + "\u0000";
      context.tokens.push(html);
      return token;
    };
    let source = String(raw || "").replace(/`([^`]+)`/g, function (_, value) {
      return hold("<code>" + escapeHTML(value) + "</code>");
    });
    if (allowLinks) {
      let rendered = "";
      for (let index = 0; index < source.length;) {
        if (source[index] === "\\" && index + 1 < source.length) {
          rendered += source.slice(index, index + 2);
          index += 2;
          continue;
        }
        const imageMarker = index > 0 && source[index - 1] === "!" && !escapedAt(source, index - 1);
        if (source[index] === "[" && !imageMarker && !escapedAt(source, index)) {
          const link = parseMarkdownLinkAt(source, index);
          if (link) {
            const href = safeMarkdownHref(link.href);
            if (href) {
              const titleValue = link.titleSource ? link.titleSource.replace(/^(?:"([\s\S]*)"|'([\s\S]*)'|\(([\s\S]*)\))$/, "$1$2$3") : "";
              const titleAttribute = link.titleSource ? ' title="' + escapeHTML(titleValue) + '" data-markdown-title-source="' + escapeHTML(link.titleSource) + '"' : "";
              const anchor = '<a href="' + escapeHTML(href) + '" target="_blank" rel="noopener noreferrer" contenteditable="false" data-markdown-destination="' + escapeHTML(link.destinationSource) + '"' + titleAttribute + '>' + inlineHTML(link.label, false, context, rich) + "</a>";
              rendered += hold(anchor);
            } else rendered += hold(escapeHTML(link.raw));
            index = link.end;
            continue;
          }
        }
        rendered += source[index++];
      }
      source = rendered;
    }
    if (rich) source = renderRichInline(source, hold, rich.includes(RICH_FONT_FOOTER));
    let html = escapeHTML(source)
      .replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>")
      .replace(/\*\*((?:[^*]|\*(?!\*)[^*]+\*)+)\*\*/g, "<strong>$1</strong>")
      .replace(/~~([^~]+)~~/g, "<s>$1</s>")
      .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
    if (!root) return html;
    function restore(value, depth = 0) {
      if (depth > context.tokens.length) return value;
      const pattern = new RegExp(context.prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(\\d+)\\u0000", "g");
      return value.replace(pattern, function (_, index) {
        const replacement = context.tokens[Number(index)];
        return replacement == null ? "" : restore(replacement, depth + 1);
      });
    }
    return restore(html);
  }

  function parseMarkdownListItem(line) {
    const match = String(line || "").match(/^([ \t]*)(?:([-*+])[ \t]+\[([ xX])\](?:[ \t]+(.*))?|([-*+])(?:[ \t]+(.*))?|([0-9]+)([.)])(?:[ \t]+(.*))?)$/);
    if (!match) return null;
    if (match[2]) return { indentation: match[1], marker: match[2], checklist: true, checked: match[3].toLowerCase() === "x", content: match[4] || "", number: 0, ordered: false };
    if (match[5]) return { indentation: match[1], marker: match[5], checklist: false, content: match[6] || "", number: 0, ordered: false };
    const number = Number(match[7]);
    const item = { indentation: match[1], marker: "", checklist: false, content: match[9] || "", number, delimiter: match[8], ordered: true };
    if (String(number) !== match[7]) item.numberSpelling = match[7];
    return item;
  }

  function splitMarkdownDocument(raw) {
    const lines = String(raw || "").split(/\r?\n/);
    let titleIndex = -1;
    for (let index = 0; index < lines.length; index += 1) {
      if (lines[index].replace(/^#+\s*/, "").trim()) { titleIndex = index; break; }
    }
    if (titleIndex < 0) return { title: "", body: "" };
    return {
      title: lines[titleIndex],
      body: lines.slice(titleIndex + 1).join("\n").replace(/^\n/, "")
    };
  }

  function markdownHTML(raw, allowRich = true) {
    const document = allowRich ? splitRichMarkdown(raw) : { body: String(raw || ""), footer: "" };
    const source = document.body.replace(/\r/g, "");
    const lineHTML = line => inlineHTML(line, true, null, document.footer);
    if (!source) return "";
    const lines = source.split("\n");
    const blocks = [];
    let fence = "";
    let index = 0;
    while (index < lines.length) {
      if (document.footer && (fence || markdownFence("", lines[index]))) {
        const code = [];
        do {
          const line = lines[index++];
          code.push(escapeHTML(line));
          fence = markdownFence(fence, line);
        } while (fence && index < lines.length);
        blocks.push("<p>" + code.join("<br>") + "</p>");
        continue;
      }
      if (!lines[index].trim()) {
        const start = index;
        while (index < lines.length && !lines[index].trim()) index += 1;
        const blankLineCount = index - start;
        const hasPreviousBlock = blocks.length > 0;
        const hasNextBlock = index < lines.length;
        let emptyParagraphCount;
        if (hasPreviousBlock && hasNextBlock) emptyParagraphCount = Math.floor(Math.max(0, blankLineCount - 1) / 2);
        else if (hasPreviousBlock || hasNextBlock) emptyParagraphCount = Math.floor(blankLineCount / 2);
        else emptyParagraphCount = Math.ceil(blankLineCount / 2);
        for (let emptyIndex = 0; emptyIndex < emptyParagraphCount; emptyIndex += 1) blocks.push("<p><br></p>");
        continue;
      }
      const heading = lines[index].match(/^(#{1,3})\s+(.*)$/);
      if (heading) {
        const tag = heading[1].length === 1 ? "h1" : heading[1].length === 2 ? "h2" : "h3";
        blocks.push("<" + tag + ">" + (lineHTML(heading[2]) || "<br>") + "</" + tag + ">"); index += 1; continue;
      }
      const first = parseMarkdownListItem(lines[index]);
      if (first) {
        const tag = first.ordered ? "ol" : "ul";
        const afterBlank = index > 0 && !lines[index - 1].trim();
        const previous = parseMarkdownListItem(lines[index - (afterBlank ? 2 : 1)]);
        // Older web saves can have a structural blank line at a change in depth.
        // Leave longer breaks to the normal block layout.
        const continues = previous && previous.indentation !== first.indentation &&
          previous.ordered === first.ordered && previous.marker === first.marker &&
          previous.delimiter === first.delimiter && previous.checklist === first.checklist;
        const items = [];
        while (index < lines.length) {
          const item = parseMarkdownListItem(lines[index]);
          if (!item || item.ordered !== first.ordered || item.indentation !== first.indentation || item.marker !== first.marker || item.delimiter !== first.delimiter) break;
          const itemIndentation = item.indentation || "";
          const itemIndentLevel = Math.ceil(itemIndentation.length / 2);
          const itemAttributes = ' data-indent="' + escapeHTML(itemIndentation) + '" data-indent-level="' + itemIndentLevel + '"' + (itemIndentLevel ? ' style="margin-left: ' + (itemIndentLevel * 1.35) + 'em"' : "");
          if (item.checklist) items.push("<li" + itemAttributes + '><input type="checkbox" ' + (item.checked ? "checked " : "") + 'contenteditable="false" aria-label="Checklist item"><span>' + (lineHTML(item.content) || "<br>") + "</span></li>");
          else items.push("<li" + (item.ordered ? ' data-number="' + (item.numberSpelling || item.number) + '"' : "") + itemAttributes + ">" + (lineHTML(item.content) || "<br>") + "</li>");
          index += 1;
        }
        const level = Math.ceil(first.indentation.length / 2);
        const attrs = (first.checklist ? ' data-checklist="true"' : "") + (!first.ordered ? ' data-marker="' + escapeHTML(first.marker) + '"' : ' start="' + (first.numberSpelling ? first.numberSpelling.replace(/^0+(?=\d)/, "") : first.number) + '" data-delimiter="' + escapeHTML(first.delimiter) + '"') + (first.indentation ? ' data-indent="' + escapeHTML(first.indentation) + '"' : "") + ' data-indent-level="' + level + '"';
        const continuation = continues ? ' data-list-continuation="' + (afterBlank ? "block" : "line") + '"' : "";
        blocks.push("<" + tag + attrs + continuation + ">" + items.join("") + "</" + tag + ">"); continue;
      }
      if (/^>\s?/.test(lines[index])) {
        const quoted = [];
        while (index < lines.length && /^>\s?/.test(lines[index])) quoted.push(lines[index++].replace(/^>\s?/, ""));
        blocks.push("<blockquote><p>" + (quoted.map(lineHTML).join("<br>") || "<br>") + "</p></blockquote>"); continue;
      }
      const paragraph = [];
      while (index < lines.length && lines[index].trim() && !/^(?:#{1,3}\s+|>\s?)/.test(lines[index]) && !parseMarkdownListItem(lines[index]) && (!document.footer || !markdownFence("", lines[index]))) paragraph.push(lines[index++]);
      blocks.push("<p>" + paragraph.map(lineHTML).join("<br>") + "</p>");
    }
    return blocks.join("");
  }

  function serializeMarkdownList(list) {
    const tagName = String(list.tagName || "").toUpperCase();
    const items = Array.isArray(list.items) ? list.items : [];
    const rawStart = list.start == null || list.start === "" ? 1 : Number(list.start);
    const start = Number.isFinite(rawStart) ? rawStart : 1;
    return items.map(function (item, itemIndex) {
      const indentation = item.indentation != null ? item.indentation : (list.indentation || "");
      const content = String(item.content || "").replace(/\n/g, " ").trim();
      if (item.checkbox) return indentation + (list.marker || "-") + " [" + (item.checked ? "x" : " ") + "]" + (content ? " " + content : "");
      if (tagName === "OL") {
        let number = start + itemIndex;
        if (item.number != null && item.number !== "") {
          number = /^[0-9]+$/.test(String(item.number)) ? item.number : Number(item.number);
        } else if (!Number.isSafeInteger(rawStart) && /^[0-9]+$/.test(String(list.start))) {
          number = BigInt(list.start) + BigInt(itemIndex);
        }
        return indentation + number + (list.delimiter || ".") + (content ? " " + content : "");
      }
      return indentation + (list.marker || "-") + (content ? " " + content : "");
    }).join("\n");
  }

  return Object.freeze({ parseMarkdownListItem, splitMarkdownDocument, markdownHTML, serializeMarkdownList, safeMarkdownHref, richMarkDelimiters, splitRichMarkdown, markdownFence, richPreviewText, RICH_FOOTER, RICH_FONT_FOOTER, AVERIA_FONT_VARIANTS });
});
