import "./vendor/collaboration/yjs-native-bundle.js";

const engine = globalThis.ArborYjs;
if (engine?.getVersion() !== "13.6.33") throw new Error("Incompatible collaboration engine.");

const parse = JSON.parse;
const encode = JSON.stringify;
const methods = {
  open({ noteID, initial, checkpoint, replay }) {
    const value = new Uint32Array(1);
    do { crypto.getRandomValues(value); } while (value[0] === 0);
    return parse(engine.create(noteID, value[0], encode(initial), checkpoint || "", encode(replay || [])));
  },
  snapshot: () => parse(engine.snapshot()),
  exportState: () => engine.exportState(),
  updateSince: ({ vector }) => engine.updateSince(vector),
  receive: ({ update }) => parse(engine.applyRemote(update)),
  edit: ({ delta, before, after }) => parse(engine.applyLocal(encode(delta), encode(before ?? null), encode(after ?? null))),
  updateTitle: ({ title, selection }) => parse(engine.updateTitle(title, encode(selection ?? null), "null")),
  anchor: ({ selection }) => parse(engine.makeRelativeSelection(encode(selection))),
  resolve: ({ selection }) => parse(engine.resolveRelativeSelection(encode(selection))),
  undo: ({ selection }) => parse(engine.undo(encode(selection ?? null))),
  redo: ({ selection }) => parse(engine.redo(encode(selection ?? null))),
};

globalThis.addEventListener("message", ({ data }) => {
  const { id, method, input } = data;
  try {
    if (!Object.hasOwn(methods, method)) throw new Error("Unknown collaboration operation.");
    globalThis.postMessage({ id, result: methods[method](input) });
  } catch {
    globalThis.postMessage({ id, failed: true });
  }
});
