import { WEB_VERSION, isVersion, releaseNotes, releaseTitles, sectionNames, validRelease } from "./release-notes.mjs";

export function releaseNotesView(doc) {
  const get = id => doc.getElementById(id);
  const content = get("settings-content"), general = get("settings-page-general"), view = get("settings-page-release-notes");
  const window = doc.querySelector(".settings-window");
  const open = get("release-notes-open"), title = get("release-notes-heading"), body = get("release-notes-body");
  const entries = Array.isArray(releaseNotes) ? releaseNotes.filter(validRelease) : [];
  let running, scroll = 0;
  const make = (tag, text) => {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const dateLabel = date => new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));

  function renderChange(copy) {
    const item = make("li");
    const leadEnd = copy.indexOf(". ");
    if (leadEnd > 0 && leadEnd <= 100) {
      item.append(make("strong", copy.slice(0, leadEnd + 1)), doc.createTextNode(" " + copy.slice(leadEnd + 2)));
    } else item.textContent = copy;
    return item;
  }

  function render() {
    const current = entries.find(row => row.version === running);
    get("release-notes-version").textContent = running
      ? "v" + running + " · " + dateLabel(current?.date || entries[0]?.date || "2026-01-01") + " · Current release"
      : "Version unavailable";
    const list = get("release-notes-history");
    list.replaceChildren();
    for (const row of entries) {
      const release = make("li");
      release.className = "changelog-release";
      release.id = "release-" + row.version.replaceAll(".", "-");

      const meta = make("div");
      meta.className = "changelog-release-meta";
      const version = make("button", row.version);
      version.type = "button";
      version.className = "changelog-release-version";
      version.setAttribute("aria-label", "v" + row.version + " · " + dateLabel(row.date));
      version.setAttribute("aria-current", String(row.version === running));
      version.addEventListener("click", () => {
        const reduceMotion = doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
        release.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      });
      const date = make("time", dateLabel(row.date));
      date.dateTime = row.date;
      meta.append(version, date);
      const article = make("article");
      article.className = "changelog-release-copy";
      const editorial = releaseTitles[row.version] || {};
      article.append(make("h2", editorial.title || "Arbor " + row.version));
      if (editorial.summary) article.append(make("p", editorial.summary));
      for (const key of sectionNames) {
        if (!row[key]?.length) continue;
        const section = make("section");
        section.className = "changelog-category";
        section.append(make("h3", key));
        const changes = make("ul");
        changes.append(...row[key].map(renderChange));
        section.append(changes);
        article.append(section);
      }
      if (row.action === "flagship-migration") {
        const action = make("button", "Open migration setup");
        action.type = "button";
        action.className = "changelog-action";
        action.addEventListener("click", () => {
          const EventConstructor = doc.defaultView?.CustomEvent;
          if (EventConstructor) doc.dispatchEvent(new EventConstructor("arbor:open-flagship-migration"));
        });
        article.append(action);
      }
      if (!article.querySelector(".changelog-category")) article.append(make("p", "No user-facing changes in this release."));
      release.append(meta, article);
      list.append(release);
    }
  }

  function runningBuild(version, digest) {
    running = isVersion(version) ? version : null;
    get("pwa-settings-version").textContent = running ? "v" + running : "Version unavailable";
    const build = digest ? "Web build " + digest.slice(0, 8) : "Web build unavailable";
    get("pwa-settings-build").textContent = build;
    get("pwa-settings-version").title = build;
    open.textContent = running ? "Read v" + running : "Read Notes";
    open.setAttribute("aria-label", running ? open.textContent + " Release Notes" : "Read Notes for this release");
    if (!view.hidden) render();
  }

  open.addEventListener("click", () => {
    scroll = content.scrollTop;
    general.hidden = true;
    view.hidden = false;
    window.classList.add("is-release-notes");
    render();
    content.scrollTop = 0;
    title.focus({ preventScroll: true });
  });
  get("release-notes-back").addEventListener("click", () => {
    view.hidden = true;
    general.hidden = false;
    window.classList.remove("is-release-notes");
    content.scrollTop = scroll;
    open.focus({ preventScroll: true });
  });
  get("release-notes-close").addEventListener("click", () => get("settings-close").click());

  // The first loaded shell identifies its own version even before a worker controls the page.
  runningBuild(WEB_VERSION, null);
  return runningBuild;
}
