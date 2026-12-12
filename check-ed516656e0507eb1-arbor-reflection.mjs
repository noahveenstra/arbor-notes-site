// Retain the legacy local keys during migration. The account-cache wipe
// covers this prefix. No prompt, title, passage or answer text goes in storage.
const prefix = "arbor.web.arbors-beta.v1.reflections.";
const normalize = value => String(value).normalize("NFKC").toLowerCase().trim().replace(/\s+/gu, " ");

export function fingerprint(value) {
  // A comparison key only. Never use this as a security or encryption boundary.
  let a = 2166136261, b = 5381;
  for (const char of normalize(value)) {
    a = Math.imul(a ^ char.codePointAt(0), 16777619);
    b = Math.imul(b, 33) ^ char.codePointAt(0);
  }
  return (a >>> 0).toString(36) + "." + (b >>> 0).toString(36);
}

function keys(question, meaning) {
  const ids = [fingerprint(question.replace(/[\p{P}\p{Z}]+/gu, " "))];
  // The generator can identify the same intent from different paths or phrasings.
  if (meaning) ids.push(fingerprint(meaning));
  return ids;
}

export function reflectionLinks({ scope, readSource, storage, session }) {
  const name = prefix + encodeURIComponent(scope);
  let links = { answers: [], hidden: [] };
  try {
    const data = JSON.parse(storage?.getItem(name) || "null");
    if (Array.isArray(data?.answers) && Array.isArray(data?.hidden)) {
      links = {
        answers: data.answers.filter(item => typeof item?.id === "string" && Array.isArray(item.path) && Array.isArray(item.keys)),
        hidden: data.hidden.filter(Array.isArray)
      };
    }
  } catch { /* Storage unavailable. Keep this session usable. */ }

  function refresh() {
    if (!session) return;
    const state=session.state();
    links={answers:state.answers,hidden:state.dismissed};
  }
  function save(change) {
    if(session){session.edit(change);return;}
    try { storage?.setItem(name, JSON.stringify(links)); }
    catch { /* A full browser store must never interrupt writing. */ }
  }

  const matches = (question, meaning) => {
    const ids = keys(question, meaning);
    return values => values.some(value => ids.includes(value));
  };

  return {
    link(id, question, path, meaning) {
      refresh();
      if (!id || !path.length || links.answers.some(answer => answer.id === id)) return;
      links.answers.unshift({ id, path: path.map(fingerprint), keys: keys(question, meaning) });
      save({kind:"answer",key:id,value:links.answers[0]});
    },
    answers(path) {
      refresh();
      const location = path.map(fingerprint);
      return links.answers.filter(answer => location.length && location.every((value, i) => value === answer.path[i]))
        .map(answer => readSource(answer.id)).filter(Boolean);
    },
    answered(question, path, meaning) {
      refresh();
      const same = matches(question, meaning);
      return links.answers.some(answer => same(answer.keys) && readSource(answer.id));
    },
    dismissed(question, path, meaning) {
      refresh();
      return links.hidden.some(matches(question, meaning));
    },
    dismiss(question, path, meaning) {
      refresh();
      if (links.hidden.some(matches(question, meaning))) return;
      const value=keys(question,meaning);
      links.hidden.push(value);
      save({kind:"dismissed",key:value[0],value});
    },
    undoDismiss(question, path, meaning) {
      refresh();
      const same = matches(question, meaning);
      const removed=links.hidden.filter(same);
      links.hidden = links.hidden.filter(ids => !same(ids));
      for(const ids of removed) save({kind:"dismissed",key:ids[0],value:null});
    }
  };
}

export function showReflectionContext(question, path) {
  const context = document.createElement("aside");
  context.className = "arbor-reflection-context";
  const caption = document.createElement("span");
  caption.textContent = "Reflecting on";
  context.append(caption, document.createTextNode(question));
  const footer = document.createElement("p");
  footer.className = "arbor-reflection-disclosure";
  footer.textContent = "This note will appear in " + path.join(" › ");
  document.getElementById("note-title").before(context);
  document.getElementById("note-page").append(footer);
  return {
    linked() { footer.textContent = "This note appears in " + path.join(" › "); },
    remove() { context.remove(); footer.remove(); }
  };
}
