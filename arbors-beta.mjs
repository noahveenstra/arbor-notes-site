import { mountArborView } from "./arbor-view.js";
import { createPassageAnchor } from "./passage-anchor.js?v=arb-161-verify-1";

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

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

export function mountArborsBeta({ workspace, launch, returnButton, isEnabled, readLibrary, readSource, isActive, selectedNote, openSource, savedAPI, onVisibility }) {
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
    navigate: location => go({ view: "saved", location }),
    openPassage: (anchor, location) => go({ view: "source", anchor, returnRoute: { view: "saved", location } })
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
    workspace.hidden = true;
    savedView.close();
    onVisibility(false);
    content.replaceChildren();
    results = null;
    if (restoreFocus && !launch.hidden && !launch.closest("[inert]")) launch.focus({ preventScroll: true });
  }

  function syncSourceReturn() {
    returnButton.hidden = route?.view !== "source" || selectedNote() !== route.anchor.noteId || !isActive(route.anchor.noteId);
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
      button.append(element("span", "", topic.title), element("small", "", noteCount(topic.noteCount)));
      item.append(button);
      list.append(item);
    }
    content.append(list);
  }

  async function showTopic(topic, request) {
    if (!topic) {
      status("This topic no longer has enough matching notes.");
      return;
    }
    heading.textContent = topic.title;
    status("Checking the passages…");
    const list = element("ul", "arbors-beta-list");
    const sources = await Promise.all(topic.passages.map(async passage => {
      const source = readSource(passage.noteId);
      if (!source || source.body.slice(passage.start, passage.end) !== passage.excerpt) return null;
      const anchor = await createPassageAnchor({ noteId: source.noteId, body: source.body, start: passage.start, end: passage.end });
      return { source, anchor };
    }));
    if (request !== generation || !isEnabled()) return;
    for (const item of sources) {
      if (!item || !isActive(item.source.noteId)) continue;
      const { source, anchor } = item;
      const card = element("li", "arbors-beta-card");
      const link = action("Open passage", "", () => go({ view: "source", returnRoute: { view: "topic", topicId: topic.id }, anchor }));
      link.setAttribute("aria-label", "Open passage in " + source.title);
      card.append(element("h2", "", source.title));
      if (source.createdAt) card.append(element("p", "arbors-beta-date", dates.format(source.createdAt)));
      card.append(element("blockquote", "", anchor.excerpt), link);
      list.append(card);
    }
    if (list.children.length) {
      status(noteCount(topic.noteCount) + (topic.noteCount === 1 ? " touches" : " touch") + " on this topic.");
      const verified = sources.filter(item => item && isActive(item.anchor.noteId));
      const save = action("Save as Arbor", "arbors-beta-save", async () => {
        save.disabled = true;
        try {
          const destination = await savedView.saveSuggestion(topic.title, verified.map(item => item.anchor));
          if (request === generation && isEnabled()) go({ view: "saved", location: destination });
        } catch (error) {
          if (request === generation && isEnabled()) {
            const message = element("p", "arbors-beta-status", error.message || "Arbor couldn’t save this topic.");
            message.setAttribute("role", "status");
            save.after(message);
            save.disabled = false;
          }
        }
      });
      content.append(save, list);
    } else status("The source passages have changed or are unavailable.");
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

  async function render(next, focus) {
    cancelAnalysis();
    const request = generation;
    route = isEnabled() ? next : null;
    syncSourceReturn();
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
    if (route.view === "source") {
      closeView(false);
      const current = () => request === generation && isEnabled() && isActive(next.anchor.noteId);
      const opened = current() && await openSource(next.anchor, current);
      if (request !== generation || !isEnabled()) return;
      syncSourceReturn();
      if (!opened) {
        show("Passage unavailable", true, true);
        status("This passage has changed or is no longer in an active note.");
      }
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
    else await showTopic(currentTopic(), request);
  }

  function renderRoute(next, focus = true) {
    const rendering = render(next, focus);
    const request = generation;
    rendering.catch(() => {
      if (request === generation && !workspace.hidden && isEnabled()) status("Arbors couldn’t finish checking your notes. Close and reopen it to try again.");
    });
  }

  function go(next) {
    const id = crypto.randomUUID();
    if (visits.size >= 32) visits.delete(visits.keys().next().value);
    visits.set(id, next);
    // Keep note identities, topic labels and excerpts out of browser history.
    history.pushState({ arborsBetaVisit: id }, "");
    renderRoute(next);
  }

  back.addEventListener("click", () => go({ view: "topics" }));
  discover.addEventListener("click", () => go({ view: "topics" }));
  saved.addEventListener("click", () => go({ view: "saved", location: { type: "library" } }));
  returnButton.addEventListener("click", () => {
    if (route?.view === "source") go(route.returnRoute);
  });
  window.addEventListener("popstate", event => {
    const next = !event.state?.arborSearchVisit && visits.get(event.state?.arborsBetaVisit);
    if (next || route) renderRoute(next || null);
  });

  return {
    open() { if (isEnabled()) go({ view: "topics" }); },
    syncSourceReturn,
    leave() { if (!workspace.hidden) go({ view: "notes" }); },
    libraryChanged() {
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
      status("Updating topics from active notes…");
      refreshTimer = window.setTimeout(() => renderRoute(route, false), 140);
    },
    reset() {
      cancelAnalysis();
      visits.clear();
      savedView.reset();
      route = null;
      closeView(false);
      syncSourceReturn();
    }
  };
}
