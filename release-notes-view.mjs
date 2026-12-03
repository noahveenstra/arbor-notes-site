import { WEB_VERSION, isVersion, releaseNotes, sectionNames, validRelease } from "./release-notes.mjs";

export function releaseNotesView(doc) {
  const get = id => doc.getElementById(id);
  const content = get("settings-content"), general = get("settings-page-general"), view = get("settings-page-release-notes");
  const open = get("release-notes-open"), title = get("release-notes-heading"), body = get("release-notes-body");
  const entries = Array.isArray(releaseNotes) ? releaseNotes.filter(validRelease) : [];
  let running, selected, scroll = 0;
  const make = (tag, text) => {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  };
  const dateLabel = date => new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));

  function render() {
    const entry = entries.find(row => row.version === selected);
    get("release-notes-version").textContent = (selected ? "v" + selected : "Version unavailable") +
      (entry ? " · " + dateLabel(entry.date) : "") + (selected && selected === running ? " · Running version" : "");
    body.replaceChildren();
    if (!entry) body.append(make("p", "Release notes are unavailable for this version."));
    else {
      for (const key of sectionNames) {
        if (!entry[key]?.length) continue;
        const list = doc.createElement("ul");
        list.append(...entry[key].map(line => make("li", line)));
        body.append(make("h2", key), list);
      }
      if (!body.childElementCount) body.append(make("p", "No user-facing changes in this release."));
    }
    const list = get("release-notes-history");
    list.replaceChildren();
    // The running version is always available from General.
    const available = entries.filter(row => running && row.version.localeCompare(running, "en", { numeric: true }) < 0);
    get("release-notes-history-group").hidden = !available.length;
    for (const row of available) {
      const button = make("button", "v" + row.version + " · " + dateLabel(row.date));
      button.type = "button";
      button.setAttribute("aria-current", String(row.version === selected));
      button.addEventListener("click", () => { selected = row.version; render(); content.scrollTop = 0; title.focus(); });
      const item = doc.createElement("li");
      item.append(button);
      list.append(item);
    }
  }
  function runningBuild(version, digest) {
    const following = selected === running;
    running = isVersion(version) ? version : null;
    get("pwa-settings-version").textContent = running ? "v" + running : "Version unavailable";
    const build = digest ? "Web build " + digest.slice(0, 8) : "Web build unavailable";
    get("pwa-settings-build").textContent = build;
    get("pwa-settings-version").title = build;
    open.textContent = running ? "Read v" + running : "Read Notes";
    open.setAttribute("aria-label", running ? open.textContent + " Release Notes" : "Read Notes for this release");
    if (!view.hidden) { if (following) selected = running; render(); }
  }
  open.addEventListener("click", () => {
    selected = running;
    scroll = content.scrollTop;
    general.hidden = true;
    view.hidden = false;
    render();
    content.scrollTop = 0;
    title.focus({ preventScroll: true });
  });
  get("release-notes-back").addEventListener("click", () => {
    view.hidden = true;
    general.hidden = false;
    content.scrollTop = scroll;
    open.focus({ preventScroll: true });
  });
  // On a first visit the loaded bundle identifies itself before a worker controls the page.
  runningBuild(WEB_VERSION, null);
  return runningBuild;
}
