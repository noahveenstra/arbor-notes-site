import { fingerprint } from "./arbor-reflection.mjs";
import { analyzeArbor, disposeArborInference } from "./arbor-inference.mjs";
import { createPassageAnchor } from "./passage-anchor.js?v=arb-161-verify-1";

const paths = {
  page: "M6 3H14L19 8V20Q19 22 17 22H6Q4 22 4 20V5Q4 3 6 3ZM14 3V8H19M8 12H15M8 16H13",
  link: "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2",
  user: "M8 8a4 4 0 1 0 8 0 4 4 0 1 0-8 0M4 20q0-6 8-6t8 6",
  quote: "M4 13h6v6H4v-6q0-6 6-8M14 13h6v6h-6v-6q0-6 6-8",
  book: "M12 6Q8 3 2 5v14q5-2 10 1 5-3 10-1V5Q16 3 12 6v14",
  more: "M4 12h.4M12 12h.4M20 12h.4",
  panel: "M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6Q3 4 5 4ZM9 4v16",
  right: "M9 5l7 7-7 7",
  back: "M15 5l-7 7 7 7",
  out: "M5 19 19 5M5 5h14v14",
  edit: "M12 5H6Q3 5 3 8v10q0 3 3 3h10q3 0 3-3v-6M10 14l1-4 8-8 3 3-8 8-4 1Z",
  close: "M6 6l12 12M6 18 18 6",
  up: "M5 15l7-7 7 7",
  clock: "M12 3a9 9 0 1 0 .001 0M12 7v5l4 2",
  check: "m4 12 5 5L20 6",
  next: "M4 12h16m-7-7 7 7-7 7",
  down: "M5 9l7 7 7-7",
};
const dateFormat = new Intl.DateTimeFormat(undefined, {dateStyle: "medium"});
const count = n => n + (n === 1 ? " note" : " notes");
const date = value => value && Number.isFinite(+new Date(value)) ? dateFormat.format(new Date(value)) : "";
const passageKey = p => JSON.stringify([p.noteId, p.start, p.end, p.excerpt]);
const voiceGroups = [
  ["first-person", "First-person passages", "user"], ["attributed", "Attributed passages", "quote"],
  ["quoted", "Quotations", "book"], ["reference", "References", "book"], ["unknown", "Other passages", "page"]
];

function node(tag, className, ...children) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  for (const child of children) if (child != null) el.append(child);
  return el;
}

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  if (name === "commonGround") {
    const use = document.createElementNS(svg.namespaceURI, "use");
    use.setAttribute("href", "#arbor-common-ground");
    svg.append(use);
    return svg;
  }
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", paths[name]);
  svg.append(path);
  return svg;
}

function button(label, className, activate, glyph, trailing) {
  const el = node("button", className, glyph ? icon(glyph) : null, label, trailing ? icon(trailing) : null);
  el.type = "button";
  el.addEventListener("click", activate);
  return el;
}

function iconButton(label, glyph, className, activate) {
  const el = button("", className, activate, glyph);
  el.setAttribute("aria-label", label);
  el.title = label;
  return el;
}

// Activation and model output each cross an async boundary. Re-read the
// current note at both points so stale spans cannot become new evidence.
export async function verifyPassages(passages, readSource) {
  const seen = new Set();
  const unique = passages.filter(p => {
    const key = passageKey(p);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const items = await Promise.all(unique.map(async passage => {
    const { noteId, start, end, excerpt } = passage;
    const source = readSource(noteId);
    if (!source || !excerpt || source.body.slice(start, end) !== excerpt) return null;
    const anchor = await createPassageAnchor({noteId, start, end, body: source.body});
    return {source, anchor, passage};
  }));
  return items.filter(item => item && readSource(item.source.noteId)?.body === item.source.body);
}

export function orderedPassages(items) {
  return items.slice().sort((a,b) => (+new Date(a.source.createdAt || 0) || 0) - (+new Date(b.source.createdAt || 0) || 0));
}

function voiceOf(item) {
  const voice = item.passage?.voice;
  return voiceGroups.some(([id]) => id === voice) ? voice : "unknown";
}

export function mountExplorer({workspace, go, actions, readSource, scope}) {
  const root = node("div", "arbor-explorer");
  root.hidden = true;
  workspace.append(root);
  let active;
  const hiddenByScope = new Map();

  function close() {
    active?.abort();
    active = null;
    root.replaceChildren();
    root.hidden = true;
    workspace.classList.remove("is-exploring");
  }

  function reset() {
    close();
    hiddenByScope.clear();
    disposeArborInference();
  }

  function show({topic, topics, verified, route, manage, focus = true}) {
    close();
    const controller = new AbortController();
    const currentScope = scope();
    const key = "arbor.web.arbors-beta.v1.hidden." + encodeURIComponent(currentScope);
    active = controller;
    const current = () => active === controller && currentScope === scope();
    const path = topic.path || [topic.title];
    const identity = topic.identity || [topic.id];
    const session=actions.session?.();
    const displayTitle=t=>session?.state().names[t.id] || t.title;
    const pair = other => fingerprint(JSON.stringify([topic.id, other.id].sort()));
    if (!hiddenByScope.has(key)) {
      let edges = [];
      if (currentScope !== "sample") {
        try { edges = JSON.parse(localStorage.getItem(key) || "[]"); } catch {}
      }
      hiddenByScope.set(key, new Set(Array.isArray(edges) ? edges.filter(v => typeof v === "string") : []));
    }
    const hidden = session ? new Set(session.state().hidden) : hiddenByScope.get(key);
    const allowed = () => topics.filter(t => t.id !== topic.id && !hidden.has(pair(t)));
    const entries = orderedPassages(verified);
    const siblings = topics.filter(t => t.id !== topic.id);
    const ledger = new Map(entries.map(item => [passageKey(item.anchor), item]));
    let model = null;
    let error = "";
    let tab = route.section || "overview";
    let filter = route.filter || "";
    let expanded = false;
    let pending = false;
    let run = 0;
    const nav = node("nav", "ax-trail");
    const body = node("div", "ax-body");
    const side = node("aside", "ax-side");
    const message = node("p", "ax-status");
    message.setAttribute("role", "status");
    side.setAttribute("aria-label", "Related ideas and sources");
    const heading = node("h1", "", displayTitle(topic));
    heading.tabIndex = -1;
    const headingCount = node("span", "");
    const tabs = node("nav", "ax-tabs");
    tabs.setAttribute("aria-label", "Topic views");
    const mobile = iconButton("Open navigation", "panel", "ax-mobile", () => workspace.querySelector(".arbors-beta-menu").click());
    const browse = button("Arbors", "", () => go({view: "topics"}));
    if (currentScope === "sample") browse.title = "Fictional sample · changes reset on reload";
    const details = button("Related ideas", "ax-toggle", () => {
      side.classList.toggle("is-open");
      details.setAttribute("aria-expanded", String(side.classList.contains("is-open")));
      if (side.classList.contains("is-open")) side.querySelector("button")?.focus();
    }, "panel");
    details.setAttribute("aria-expanded", "false");
    nav.append(mobile, browse, icon("right"), node("span", "ax-current", displayTitle(topic)), details);
    const study = node("div", "ax-study", nav, node("div","ax-heading", heading, headingCount), tabs, body, message);
    root.append(node("div", "ax-space", study, side));
    workspace.classList.add("is-exploring");
    root.hidden = false;
    const noteCount = new Set(entries.map(item => item.anchor.noteId)).size;
    const accessibleSummary = node("span","sr-only",count(noteCount)+(noteCount === 1 ? " touches" : " touch")+" on this topic.");
    headingCount.after(accessibleSummary);
    if (manage) nav.insertBefore(button(topic.identity?.[0]==="arbor" ? "Manage Arbor" : "Manage theme", "ax-save", () => manage()), details);

    function closeDrawer() {
      side.classList.remove("is-open");
      details.setAttribute("aria-expanded","false");
    }
    controller.signal.addEventListener("abort", () => root.removeEventListener("keydown", escape));
    function escape(event) {
      if (event.key === "Escape" && side.classList.contains("is-open")) {
        event.stopPropagation();
        closeDrawer();
        details.focus();
      }
    }
    root.addEventListener("keydown", escape);
    function switchTab(id, source = "") {
      tab = route.section = id;
      filter = route.filter = source;
      closeDrawer();
      expanded = false;
      draw();
      root.scrollTop = 0;
      if (source || id === "manage") heading.focus({preventScroll:true});
      else tabs.querySelector('[aria-current="page"]')?.focus({preventScroll:true});
    }
    function row(item) {
      const {source, anchor} = item;
      const title = source.title || "Untitled";
      const open = button("", "ax-passage", () => actions.openPassage(anchor, path));
      open.setAttribute("aria-label", "Open passage in " + title);
      const line = node("span","ax-line",icon("page"),node("strong","",title),
        node("span","ax-date",date(source.createdAt)),icon("out"));
      open.append(line, node("span","ax-words","“" + anchor.excerpt + "”"));
      if (item.passage.attribution) open.append(node("span","ax-byline",item.passage.attribution));
      return open;
    }
    function answerRow(answer) {
      const open = button("", "ax-passage ax-answer", () => actions.openAnswer(answer.noteId, path));
      open.append(node("span","ax-kicker",icon("check"),"Your reflection"),
        node("span","ax-line",node("strong","",answer.title || "Untitled"),node("span","ax-date",date(answer.createdAt)),icon("out")),
        node("span","ax-words",answer.body.trim().split("\n")[0].replace(/^#{1,6}\s+/u,"").slice(0,180)));
      return open;
    }
    function sideRow(label, glyph, number, activate, selected, arrow) {
      const el = button(label,"ax-side-row",activate,glyph);
      el.append(node("span", "ax-number",String(number)));
      if (arrow) el.append(icon("right"));
      if (selected) el.classList.add("is-current");
      return el;
    }
    function openRelated(topicId) {
      const related = siblings.find(item => item.id === topicId);
      if (related) go({view: related.identity?.[0]==="theme" && route.view==="collection" ? "collection" : "topic", topicId});
    }
    function renderSide() {
      side.replaceChildren(iconButton("Close related ideas","close","ax-close", () => { closeDrawer(); details.focus(); }));
      const related = model?.related || [];
      side.append(node("h3","","Related ideas"));
      for (const rel of related.slice(0,6)) {
        side.append(sideRow(displayTitle(rel),"link",count(rel.noteCount),() => openRelated(rel.id),rel === related[0],true));
      }
      if (!related.length) side.append(node("p","ax-empty",pending ? "Checking connections on this device…" : "No other topic has enough support yet."));
      side.append(node("div","ax-rule"),node("h3","","Sources in " + displayTitle(topic)));
      for (const [id,label,glyph] of voiceGroups) {
        const size = entries.filter(item => voiceOf(item) === id).length;
        if (size) side.append(sideRow(label,glyph,size,() => switchTab("all",id),filter===id,false));
      }
      if (siblings.length) side.append(sideRow("Manage connections","more","",() => switchTab("manage"),tab==="manage",false));
    }
    function showQuestion() {
      const {question, meaningKey, evidence} = model;
      if (!question || !meaningKey || !evidence.length || actions.answered(question, path, meaningKey)) return;
      if (actions.dismissed(question, path, meaningKey)) {
        if (route.justDismissed) {
          body.append(node("div", "ax-undo", "Reflection hidden",
            button("Undo", "", () => {
              actions.undoDismiss(question, path, meaningKey);
              route.justDismissed = false;
              drawBody();
              body.querySelector(".ax-write")?.focus();
            })));
        }
        return;
      }
      const sources = evidence.map(p => ledger.get(passageKey(p)));
      const eligible = () => current() && sources.every(item => item && readSource(item.source.noteId)?.body === item.source.body);
      if (!eligible()) return;
      const more = node("div", "ax-why-text", model.reading);
      more.hidden = !expanded;
      more.id = "arbor-reflection-sources";
      const why = button("Why this question?", "ax-why", () => {
        expanded = !expanded;
        why.setAttribute("aria-expanded", String(expanded));
        why.replaceChildren("Why this question?", icon(expanded ? "up" : "down"));
        more.hidden = !expanded;
        if (expanded) more.scrollIntoView({block:"nearest"});
      }, null, expanded ? "up" : "down");
      why.setAttribute("aria-expanded", String(expanded));
      why.setAttribute("aria-controls", more.id);
      for (const item of sources) {
        more.append(button(item.source.title || "Untitled", "ax-support", () => actions.openPassage(item.anchor, path), null, "out"));
      }
      const dismiss = iconButton("Hide reflection", "close", "ax-dismiss", () => {
        actions.dismiss(question, path, meaningKey);
        route.justDismissed = true;
        drawBody();
        body.querySelector(".ax-undo button")?.focus();
      });
      const write = button("Write in a new note","ax-write", () => {
        if (eligible()) actions.writeReflection(question, path, meaningKey, identity);
        else message.textContent = "The sources changed. Reopen this topic to check them.";
      }, "edit");
      const card = node("section","ax-reflection", node("div","ax-kicker",icon("commonGround"),"Reflection",dismiss),
        node("p","ax-question",question), node("div","ax-actions",why,write),more);
      card.setAttribute("aria-label","Reflection");
      body.append(card);
    }

    function drawBody() {
      const answers = [...new Map([...actions.answers(identity), ...actions.answers(path)].map(a=>[a.noteId,a])).values()];
      const answerIds = new Set(answers.map(a => a.noteId));
      const total = new Set([...entries.map(e => e.source.noteId), ...answerIds]).size;
      headingCount.textContent = topic.noteCount > noteCount
        ? noteCount + " of " + count(topic.noteCount) + " shown" + (answers.length ? " · " + answers.length + " linked" : "")
        : count(total);
      body.replaceChildren();
      const tag = (label, detail) => body.append(node("div","ax-intro",node("h2","",label),node("p","",detail)));
      if (tab === "manage") {
        tag("Manage connections","Hidden connections stay out of suggestions on synced devices. Your notes stay unchanged.");
        for (const other of siblings) {
          const id = pair(other);
          const toggle = button(hidden.has(id) ? "Restore" : "Hide", "", () => {
            if (hidden.has(id)) hidden.delete(id); else hidden.add(id);
            if(session)session.edit({kind:"hidden",key:id,value:hidden.has(id)});
            else if (currentScope !== "sample") {
              try { localStorage.setItem(key, JSON.stringify([...hidden])); }
              catch { error = "This change is available only until you leave this session."; }
            }
            analyze();
            toggle.textContent = hidden.has(id) ? "Restore" : "Hide";
          });
          body.append(node("div","ax-manage-row",displayTitle(other),toggle));
        }
        body.append(button("Back to overview","ax-back",() => switchTab("overview"),"back"));
        return;
      }
      if (tab === "history") {
        tag("History","Passages in order of note creation. Dates alone can’t establish a change of mind.");
        const dated = [...entries.filter(e => !answerIds.has(e.source.noteId)), ...answers.map(source => ({source}))];
        for (const item of orderedPassages(dated)) {
          body.append(item.anchor ? row(item) : answerRow(item.source));
        }
        if (manage) body.append(button("Saved overview history","ax-back",() => manage("history"),"clock"));
        return;
      }
      if (tab === "all") {
        if (filter) {
          const title = voiceGroups.find(([id]) => id === filter)?.[1];
          body.append(node("div","ax-actions",node("h2","",title),button("Clear filter","",() => switchTab("all"))));
        }
        if (!filter) for (const a of answers) body.append(answerRow(a));
        for (const entry of entries.slice().reverse()) {
          if ((filter && voiceOf(entry) !== filter) || (!filter && answerIds.has(entry.source.noteId))) continue;
          body.append(row(entry));
        }
        return;
      }

      const relation = model?.related?.[0];
      const supporting = model?.evidence?.map(p => ledger.get(passageKey(p))).filter(Boolean) || [];
      if (relation && supporting.length && model.reading) {
        const insight = node("div","ax-insight",
          button(displayTitle(topic) + " and " + displayTitle(relation).replace(/^[A-Z](?=[a-z])/, letter => letter.toLowerCase()), "ax-link", () => openRelated(relation.id), "link"),
          node("p","",model.reading));
        body.append(insight);
      }
      const unique = new Map();
      for (const item of [...supporting, ...entries]) {
        if (!answerIds.has(item.source.noteId)) unique.set(passageKey(item.anchor), item);
      }
      for (const item of orderedPassages([...unique.values()].slice(0, 3))) body.append(row(item));
      if (entries.length > 3) body.append(button("All " + entries.length + " passages","ax-more",() => switchTab("all"),null,"next"));
      for (const a of answers) body.append(answerRow(a));
      if (model) showQuestion();
    }

    function draw() {
      const focused = document.activeElement;
      const restore = root.contains(focused) && focused.tagName === "BUTTON" ? focused.getAttribute("aria-label") || focused.textContent : "";
      tabs.replaceChildren();
      for (const [id,label] of [["overview","Overview"],["all","All passages"],["history","History"]]) {
        const item = button(label,"",() => switchTab(id));
        if (id === tab) item.setAttribute("aria-current","page");
        tabs.append(item);
      }
      drawBody();
      renderSide();
      message.textContent = error;
      if (restore && !focused.isConnected) {
        const replacement = Array.from(root.querySelectorAll("button")).find(b => (b.getAttribute("aria-label") || b.textContent) === restore);
        if (replacement) replacement.focus({preventScroll:true});
      }
    }

    async function analyze() {
      const seq = ++run;
      pending = allowed().length > 0;
      model = null;
      draw();
      if (!pending) return;
      const candidates = allowed();
      try {
        const eligible = candidate => ({...candidate, passages: candidate.passages.filter(p =>
          readSource(p.noteId)?.body.slice(p.start, p.end) === p.excerpt
        )});
        const focus={...topic, passages: verified.map(item => item.passage)};
        const others=candidates.slice(0,12).map(eligible);
        const compute=()=>analyzeArbor({topic:focus,topics:others,signal:controller.signal});
        const refs=[focus,...others].flatMap(t=>t.passages);
        const valid=()=>current() && run===seq && refs.every(p=>readSource(p.noteId)?.body.slice(p.start,p.end)===p.excerpt);
        const result=session ? await session.analysis(focus,others,compute,valid,
          refs.every(p=>readSource(p.noteId)?.portable)) : await compute();
        if (!current() || run !== seq) return;
        const support = await verifyPassages(result.evidence, readSource);
        const allCurrent = result.related.every(rel => {
          const candidate = candidates.find(t => t.id === rel.id);
          return candidate && eligible(candidate).passages.length === candidate.passages.length;
        });
        if (!current() || run !== seq) return;
        if (allCurrent && support.length === result.evidence.length && entries.every(item => readSource(item.source.noteId)?.body === item.source.body)) {
          for (const item of support) ledger.set(passageKey(item.anchor),item);
          model = result;
          root.dataset.method = result.method;
        }
      } catch (exception) {
        if (exception.name === "AbortError") return;
        error = "Local analysis is unavailable. You can still read the original passages.";
      } finally {
        if (current() && seq === run) {
          pending = false;
          draw();
        }
      }
    }

    root.removeAttribute("data-method");
    analyze();
    root.scrollTop = 0;
    if (focus) heading.focus({preventScroll:true});
  }

  return {show,close,reset,dispose:disposeArborInference};
}
