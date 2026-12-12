import { reflectionLinks, showReflectionContext } from "./arbor-reflection.mjs";
import { mountArborView } from "./arbor-view.js";
import { mountExplorer, verifyPassages } from "./arbor-explorer.mjs";

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function action(label, className, activate) {
  const button = element("button", className, label);
  button.type = "button";
  button.addEventListener("click", activate);
  return button;
}

function noteCount(count) {
  return count + (count === 1 ? " note" : " notes");
}

export function mountArborsBeta({ workspace, launch, returnButton, isEnabled, readLibrary, readSource, isActive, selectedNote, openSource, reflectionScope, writeNote, discardUntouched, savedAPI, onVisibility, pushVisit }) {
  const heading = workspace.querySelector("#arbors-beta-title");
  const content = workspace.querySelector(".arbors-beta-content");
  const back = workspace.querySelector(".arbors-beta-back");
  const discover = workspace.querySelector(".arbors-beta-discover");
  const saved = workspace.querySelector(".arbors-beta-saved");
  const discoveryPage = workspace.querySelector(".arbors-beta-page");
  const savedPanel = workspace.querySelector("#arbor-view-panel");
  const savedView = mountArborView({
    panel: savedPanel,
    api: savedAPI,
    explore: topicId => go({view:"collection", topicId}),
    navigate: location => go({ view: "saved", location }),
    openPassage: anchor => go({ view: "source", anchor })
  });
  const visits = new Map();
  let route = null;
  let results = null;
  let worker;
  let refreshTimer;
  let generation = 0;

  function status(text) {
    const message = element("p", "arbors-beta-status", text);
    message.setAttribute("role", "status");
    content.replaceChildren(message);
  }

  function cancelAnalysis() {
    generation += 1;
    window.clearTimeout(refreshTimer);
    worker?.terminate();
    worker = null;
  }

  function closeView(restoreFocus) {
    explorer.close();
    explorer.dispose();
    workspace.hidden = true;
    savedView.close();
    onVisibility(false);
    content.replaceChildren();
    results = null;
    if (restoreFocus && !launch.hidden && !launch.closest("[inert]")) launch.focus({ preventScroll: true });
  }

  let directVisit;
  let links;
  let linksScope;
  // The note may remain open in a tab after the direct-return visit ends.
  // Keep the disclosure and authorship boundary separate from navigation.
  const writingSessions = new Map();
  let displayedContext;

  function reflections() {
    const scope = reflectionScope();
    if (!links || scope !== linksScope) {
      linksScope = scope;
      let storage;
      try { if (scope && scope !== "sample") storage = window.localStorage; } catch {}
      links = reflectionLinks({ scope, readSource, storage });
    }
    return links;
  }

  function explorerActions() {
    return {
      openPassage: (anchor, path) => go({ view: "source", anchor, path }),
      openAnswer: (noteId, path) => go({ view: "source", anchor: { noteId }, path, wholeNote: true }),
      writeReflection: (question, path, meaning, identity) => go({ view: "write", question, path, meaning, identity }),
      answers: path => reflections().answers(path),
      answered: (...args) => reflections().answered(...args),
      dismissed: (...args) => reflections().dismissed(...args),
      dismiss: (...args) => reflections().dismiss(...args),
      undoDismiss: (...args) => reflections().undoDismiss(...args)
    };
  }

  const explorer = mountExplorer({workspace, go, actions: explorerActions(), readSource, scope: reflectionScope});

  function endVisit(discard = false) {
    const previous = directVisit;
    directVisit = null;
    displayedContext?.ui.remove();
    displayedContext = null;
    returnButton.hidden = true;
    returnButton.textContent = "Return to Arbor";
    if (discard && previous?.question && !previous.edited) {
      writingSessions.delete(previous.id);
      discardUntouched(previous.id);
    }
  }

  function syncSourceReturn() {
    const id = selectedNote();
    if (directVisit && (id !== directVisit.id || !isActive(id))) endVisit();
    if (displayedContext && (displayedContext.id !== id || !isActive(id))) {
      displayedContext.ui.remove();
      displayedContext = null;
    }
    if (!displayedContext && writingSessions.has(id) && isActive(id) && workspace.hidden) {
      const session = writingSessions.get(id);
      const ui = showReflectionContext(session.question, session.path);
      if (session.linked) ui.linked();
      displayedContext = {id, ui};
    }
    returnButton.hidden = !directVisit;
  }

  function startVisit(id, path, question, meaning, identity) {
    if (!id || id !== selectedNote() || !isActive(id)) return;
    directVisit = { id, path, question, meaning, identity };
    if (question) {
      if (writingSessions.size >= 32) writingSessions.delete(writingSessions.keys().next().value);
      writingSessions.set(id, directVisit);
    }
    returnButton.textContent = path?.length ? "Back to " + path.at(-1) : "Return to Arbor";
    syncSourceReturn();
  }

  function noteWritten(id) {
    const session = writingSessions.get(id);
    if (!session || session.linked || !isEnabled() || !isActive(id)) return;
    session.edited = true;
    const note = readSource(id);
    if (!note || (!note.body.trim() && (!note.title.trim() || note.title === "Untitled"))) return;
    const { question, path, meaning, identity } = session;
    reflections().link(id, question, identity || path, meaning);
    session.linked = true;
    if (displayedContext?.id === id) displayedContext.ui.linked();
  }

  function show(title, showBack, focus) {
    heading.textContent = title;
    back.hidden = !showBack;
    discoveryPage.hidden = false;
    savedView.close();
    workspace.hidden = false;
    onVisibility(true);
    if (focus) heading.focus({ preventScroll: true });
  }

  function showTopics() {
    const { total, ready, topics } = results;
    const waiting = ready < total;
    if (!topics.length) {
      const message = waiting ? "Waiting for active note text to finish loading."
        : total ? "No recurring topics found yet." : "Add an active note to get started.";
      status(message);
      return;
    }
    status(waiting ? ready + " of " + total + " active notes are ready to check."
      : "Suggested topics from " + noteCount(ready) + ".");
    const list = element("ul", "arbors-beta-list");
    for (const topic of topics) {
      const item = element("li");
      const button = action("", "arbors-beta-topic", () => go({ view: "topic", topicId: topic.id }));
      const preview = topic.passages[0]?.excerpt;
      const label = element("span", "arbor-topic-name", topic.title);
      if (preview) label.append(element("span", "arbor-topic-preview", preview));
      button.setAttribute("aria-label", topic.title + " " + noteCount(topic.noteCount));
      button.append(label, element("small", "", noteCount(topic.noteCount)));
      item.append(button);
      list.append(item);
    }
    if (reflectionScope() === "sample") content.append(element("p","arbors-beta-status","Fictional sample · changes reset on reload"));
    content.append(list);
  }

  async function showTopic(topic, topics, request, focus) {
    if (!topic) {
      status("This topic no longer has enough matching notes.");
      return;
    }
    heading.textContent = topic.title;
    status("Checking the passages…");
    const verified = await verifyPassages(topic.passages, readSource);
    if (request !== generation || !isEnabled()) return;
    if (!verified.length) {
      status("The source passages have changed or are unavailable.");
      return;
    }
    const collection = route.view === "collection";
    const save = async () => {
      const location = await savedView.saveSuggestion(topic.title, verified.map(item => item.anchor));
      if (request === generation && isEnabled()) go({view:"saved", location});
    };
    const manage = surface => go({view:"saved", location:{type:"theme", id:topic.id, surface}});
    explorer.show({
      topic, topics, verified, route, focus,
      save: collection ? null : save,
      manage: collection ? manage : null
    });
  }

  function findTopics(request) {
    const { notes, total } = readLibrary();
    const ready = notes.length;
    if (!ready) return Promise.resolve({ topics: [], ready, total });
    return new Promise((resolve, reject) => {
      const analysis = new Worker("./arbors-beta-worker.mjs", { type: "module", name: "arbor-topics" });
      worker = analysis;
      analysis.addEventListener("message", event => {
        analysis.terminate();
        if (request !== generation) return;
        worker = null;
        resolve({ topics: event.data, ready, total });
      }, { once: true });
      analysis.addEventListener("error", () => {
        analysis.terminate();
        if (request !== generation) return;
        worker = null;
        reject(new Error("Topic analysis could not start"));
      }, { once: true });
      analysis.postMessage(notes);
    });
  }

  async function render(next, focus, direct) {
    explorer.close();
    endVisit(Boolean(next));
    cancelAnalysis();
    const request = generation;
    route = isEnabled() ? next : null;
    if (!route || route.view === "notes") {
      closeView(focus);
      return;
    }
    const savedRoute = route.view === "saved";
    discover.setAttribute("aria-pressed", String(!savedRoute));
    saved.setAttribute("aria-pressed", String(savedRoute));
    if (savedRoute) {
      discoveryPage.hidden = true;
      content.replaceChildren();
      workspace.hidden = false;
      onVisibility(true);
      await savedView.open(route.location, focus);
      return;
    }
    if (route.view === "write") {
      closeView(false);
      const current = () => request === generation && isEnabled();
      const id = await writeNote(current);
      if (!current()) return;
      if (!id) {
        history.back();
        return;
      }
      startVisit(id, next.path, next.question, next.meaning, next.identity);
      // Forward navigation may reopen the note, but never create a second draft.
      route = { view: "source", anchor: { noteId: id }, path: next.path, wholeNote: true };
      visits.set(next.visitId, route);
      return;
    }
    if (route.view === "source") {
      closeView(false);
      const current = () => request === generation && isEnabled() && isActive(next.anchor.noteId);
      const opened = current() && await openSource(next.anchor, current, next.wholeNote);
      if (request !== generation || !isEnabled()) return;
      if (opened && direct) startVisit(next.anchor.noteId, next.path);
      if (!opened) {
        show("Passage unavailable", true, true);
        status("This passage has changed or is no longer in an active note.");
      }
      return;
    }
    if (route.view === "collection") {
      show("Arbors", true, false);
      status("Checking saved passages…");
      const savedTopics = await savedView.explorerTopics();
      if (request !== generation || !isEnabled()) return;
      const selected = savedTopics.find(topic => topic.id === next.topicId);
      // A saved topic keeps its own evidence. Other current subjects are
      // navigation candidates and must not silently change that snapshot.
      if (!results) {
        const found = await findTopics(request);
        if (request !== generation || !isEnabled()) return;
        results = found;
      }
      const titles = new Set(savedTopics.map(topic => topic.title.toLowerCase()));
      const suggestions = results.topics.filter(topic => !titles.has(topic.title.toLowerCase()));
      await showTopic(selected, [...savedTopics, ...suggestions], request, focus);
      return;
    }
    const currentTopic = () => results?.topics.find(topic => topic.id === next.topicId);
    show(currentTopic()?.title || "Arbors", next.view === "topic", focus);
    if (!results) {
      status("Finding topics in your active notes…");
      const found = await findTopics(request);
      if (request !== generation || !isEnabled()) return;
      results = found;
    }
    if (next.view === "topics") showTopics();
    else await showTopic(currentTopic(), results.topics, request, focus);
  }

  function renderRoute(next, focus = true, direct = false) {
    const rendering = render(next, focus, direct);
    const request = generation;
    rendering.catch(() => {
      if (request === generation && !workspace.hidden && isEnabled()) status("Arbors couldn’t finish checking your notes. Close and reopen it to try again.");
    });
  }

  function go(next) {
    const id = crypto.randomUUID();
    if (visits.size >= 32) visits.delete(visits.keys().next().value);
    if (next.view === "write") next.visitId = id;
    else visits.set(id, next);
    // Keep note identities, topic labels and excerpts out of browser history.
    pushVisit(id);
    renderRoute(next, true, true);
  }

  document.addEventListener("arbor:state-sync-updated", () => {
    if (!workspace.hidden && route?.view === "collection" && isEnabled()) renderRoute(route, false);
  });
  back.addEventListener("click", () => go({ view: "topics" }));
  discover.addEventListener("click", () => go({ view: "topics" }));
  saved.addEventListener("click", () => go({ view: "saved", location: { type: "library" } }));
  returnButton.addEventListener("click", () => {
    if (directVisit) history.back();
  });
  window.addEventListener("popstate", event => {
    const next = event.state?.view === "arbors" && visits.get(event.state.arborsBetaVisit);
    if (next || route) renderRoute(next || null);
  });

  return {
    open() { if (isEnabled()) go({ view: "topics" }); },
    syncSourceReturn,
    noteWritten,
    visiting: id => directVisit?.id === id,
    leave() {
      if (!workspace.hidden) go({ view: "notes" });
      else endVisit();
    },
    libraryChanged() {
      for (const id of writingSessions.keys()) if (!isActive(id)) writingSessions.delete(id);
      if (displayedContext && !isActive(displayedContext.id)) syncSourceReturn();
      for (const [id, visit] of visits) {
        if (visit.view === "source" && !isActive(visit.anchor.noteId)) visits.delete(id);
      }
      if (route?.view === "source" && !isActive(route.anchor.noteId)) {
        route = null;
        syncSourceReturn();
        cancelAnalysis();
        closeView(false);
        return;
      }
      results = null;
      if (workspace.hidden || !route || route.view === "source") return;
      if (route.view === "saved") {
        savedView.libraryChanged();
        return;
      }
      cancelAnalysis();
      explorer.close();
      status("Updating topics from active notes…");
      refreshTimer = window.setTimeout(() => renderRoute(route, false), 140);
    },
    reset() {
      cancelAnalysis();
      visits.clear();
      writingSessions.clear();
      endVisit();
      links = linksScope = undefined;
      explorer.reset();
      savedView.reset();
      route = null;
      closeView(false);
      syncSourceReturn();
    }
  };
}
