// The fictional preview uses the rich writer without touching an Apple
// account or leaving its edits in the browser journal.
export function sampleStore() {
  const drafts = new Map(), documents = new Map();
  let revision = 0;
  function save(row) {
    const saved = { ...row, revision: String(++revision), shared: false };
    documents.set(row.id, saved);
    return saved;
  }
  return {
    journal: {
      get length() { return drafts.size; },
      key: index => [...drafts.keys()][index],
      getItem: key => drafts.get(key) ?? null,
      setItem: (key, value) => drafts.set(key, value),
      removeItem: key => drafts.delete(key)
    },
    async create(id, body, folder, { createdAt = Date.now(), modifiedAt = createdAt } = {}) {
      if (documents.has(id)) throw new Error("This sample note already exists.");
      return { ...save({id, body, folder, created: createdAt, modified: modifiedAt}), createdHere: true };
    },
    async save({id, revision}, body, { modifiedAt }) {
      const existing = documents.get(id);
      if (existing?.revision !== revision) throw new Error("This sample note changed.");
      return save({...existing, body, modified: modifiedAt});
    },
    async setArchived(id, revision, archived, archivedAt, ready, validate) {
      const existing = documents.get(id);
      if (!existing || existing.revision !== revision || !ready() || !await validate() ||
          documents.get(id) !== existing || !ready()) return null;
      return save({...existing, archived, archivedAt});
    },
    async read(id) { return documents.get(id); },
    async changes() { return { entries: [...documents.values()], cursor: String(revision), more: false }; }
  };
}
