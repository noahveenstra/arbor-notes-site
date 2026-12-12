import Delta from "../vendor/collaboration/quill-delta.mjs";
import { openSharedNoteReplica } from "../shared-note-engine.mjs";
import { readEditorDocument, paintSharedNoteBody } from "../shared-note-document.mjs";
import { bindSharedNoteEditor } from "../shared-note-editor.mjs";
import { richDocumentToSharedSource } from "../rich-document-shared-source.mjs";
import { decodeDocument } from "../rich-document/writer.mjs";
import { richSourceText } from "../filing-text.mjs";

const zone = { zoneName: "ArborCloudSharing-v1" };
const type = "ArborMetadataState";
const field = "payloadJSON";
const valid = condition => { if (!condition) throw new Error("Shared note unavailable."); };

// Access belongs only inside the user's encrypted replica. Keep it out of
// browser preferences, navigation state, CloudKit and the private source note.
export function roomDirectory(database, uid) {
  valid(database.transport.replicaDatabase === database);
  const name = access => "room-" + access.room;
  async function list() {
    const found = [];
    let cursor;
    for (;;) {
      const { zones: [page] } = await database.fetchRecordZoneChanges(zone, cursor);
      for (const record of page.records) {
        if (record.deleted) continue;
        const entry = JSON.parse(record.fields[field].value);
        valid(record.recordType === type && entry.uid === uid && entry.version === 1 &&
          record.recordName === name(entry.access) && typeof entry.label === "string");
        found.push(entry);
      }
      if (!page.moreComing) return found;
      cursor = page.syncToken;
    }
  }
  async function save({ access, source = "", label = "" }) {
    const id = name(access);
    const {records:[old]} = await database.lookupRecords([id], zone);
    const previous = old.serverErrorCode ? null : JSON.parse(old.fields[field].value);
    if (previous) {
      valid(previous.uid === uid && previous.access.room === access.room && previous.access.id === access.id);
      if (previous.access.epoch > access.epoch) return;
      if (previous.access.epoch === access.epoch) valid(previous.access.key === access.key);
    }
    const payload = JSON.stringify({ version:1, uid, access, source:source || previous?.source || "",
      label:label.slice(0,120) || previous?.label || "" });
    if (!previous) await database.createEncryptedStringRecord(type,id,field,payload,zone);
    else if (old.fields[field].value !== payload) {
      await database.updateEncryptedStringRecord(type,id,field,payload,old.recordChangeTag,zone);
    }
  }
  return { list, save };
}

export async function startingDocument(source, noteID) {
  // Legacy Markdown travels as literal text. Rich notes use the shared
  // projection, with a sentinel to keep untitled first paragraphs intact.
  let title = source.title || "", bodyPlainText = source.body || "";
  let bodyDelta = bodyPlainText ? [{ insert:bodyPlainText }] : [];
  if (source.rich) {
    const doc = decodeDocument(new TextEncoder().encode(source.rich));
    const [lead] = doc.blocks;
    if (lead?.type === "heading" && lead.level === 1 && lead.runs.every(r => !r.marks) &&
        !lead.runs.some(r => /[\r\n]/u.test(r.text))) {
      title = lead.runs.map(r => r.text).join("");
      doc.blocks.shift();
    }
    function verify(block) {
      if (block.language || (block.kind === "ordered" && (block.start ?? 1) !== 1)) {
        throw Object.assign(new Error(), {code:"FORMAT"});
      }
      block.blocks?.forEach(verify);
      block.items?.forEach(verify);
    }
    doc.blocks.forEach(verify);
    const text = richSourceText(doc);
    const projected = richDocumentToSharedSource({ ...doc, blocks:[
      { type:"paragraph", runs:[{text:"Title"}] }, { type:"paragraph", runs:[] }, ...doc.blocks,
    ] });
    if (projected.attachments.length || text.attachments.length) throw Object.assign(new Error(), {code:"FILES"});
    bodyPlainText = text.body;
    bodyDelta = projected.bodyDelta;
    if (projected.bodyPlainText === bodyPlainText + "\n" && bodyDelta.at(-1)?.insert === "\n") bodyDelta.pop();
    const scratch = document.createElement("div");
    paintSharedNoteBody(scratch,bodyDelta);
    const rendered = readEditorDocument(scratch).delta;
    if (rendered.ops.map(op => op.insert).join("") !== bodyPlainText || rendered.diff(new Delta(bodyDelta)).ops.length) {
      throw Object.assign(new Error(), {code:"FORMAT"});
    }
  }
  const replica = await openSharedNoteReplica({noteID,initial:{title,bodyDelta,bodyPlainText}});
  try {
    const snapshot = await replica.snapshot();
    if (snapshot.bodyPlainText !== bodyPlainText || snapshot.title !== title) throw Object.assign(new Error(), {code:"FORMAT"});
    const checkpoint = await replica.exportState();
    if (checkpoint.length > 294000) throw Object.assign(new Error(), {code:"SIZE"});
    return {checkpoint, label:title || bodyPlainText.split("\n",1)[0]};
  } finally { replica.close(); }
}

export async function replayRoom(note, id, signal) {
  let replica;
  try {
    const { head, role, locked } = await note.replay(0, async ({ update, checkpoint }) => {
      signal.throwIfAborted();
      if (!replica) {
        valid(checkpoint);
        replica = await openSharedNoteReplica({noteID:id,checkpoint:update});
      } else await replica.receive(update);
    });
    signal.throwIfAborted();
    valid(replica && ["owner","edit","view"].includes(role));
    const snapshot = await replica.snapshot();
    return { replica, role, head, snapshot, locked };
  } catch (error) {
    replica?.close();
    throw error;
  }
}

export function bindRoom({ note, uid, role, head, locked, replica, snapshot, title, element, cursors, signal, status, people }) {
  const editable = role !== "view" && !locked;
  let live, blocked, retry, pending = 0, state = "connecting";
  const peers = new Map();
  const current = () => !signal.aborted;
  const session = {};
  const updateStatus = () => status({state:blocked || retry ? "storage" : state,pending});
  for (const method of ["edit","updateTitle","undo","redo"]) {
    session[method] = async (...args) => {
      valid(current() && editable && !blocked);
      const result = await replica[method](...args);
      if (!result.didChange) return result;
      try { await live.send(result.update); }
      catch {
        // The worker already applied this update. Retain those exact bytes
        // rather than applying the DOM delta a second time on retry.
        blocked = result.update;
        return { ...result,durable:false };
      }
      return result;
    };
  }
  const editor = bindSharedNoteEditor({element, title, cursors, session, editable,
    onTitle() {}, onLocalChange:updateStatus, onStorageError() { retry = true; updateStatus(); }});
  editor.paint(snapshot);
  const options = {signal};
  if (editable) {
    for (const target of [title, element]) {
      target.addEventListener("input",editor.change,options);
      target.addEventListener("change",editor.change,options);
      target.addEventListener("keydown",event => {
        if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "z") {
          event.preventDefault();
          editor.undoRedo(event.shiftKey ? "redo" : "undo");
        }
      },options);
    }
  }
  async function receive({update}) {
    let selection;
    while (current() && (selection = editor.beforeReceive()) === false) {
      await new Promise(resolve => setTimeout(resolve,20));
    }
    signal.throwIfAborted();
    let next, cursor;
    try {
      const anchor = selection && await replica.anchor(selection);
      if ((await replica.receive(update)).didChange) {
        next = await replica.snapshot();
        cursor = anchor && await replica.resolve(anchor);
      }
    } finally { if (current()) editor.afterReceive(next, cursor); }
  }

  function showPeers() {
    for (const [id,peer] of peers) if (peer.expires < Date.now()) peers.delete(id);
    people([...peers.keys()]);
    editor.showPresence([...peers.values()].filter(p => p.position));
  }
  async function presence({sender,value}) {
    if (!current() || sender === uid) return;
    try {
      const { anchor } = JSON.parse(value);
      const position = anchor ? await replica.resolve(anchor) : null;
      if (!current()) return;
      peers.set(sender,{id:sender, name:"Guest " + sender.slice(-6), position, expires:Date.now()+16000});
      showPeers();
    } catch { /* Invalid or expired cursor information cannot change the note. */ }
  }
  live = note.connect({after:head, role, onUpdate:receive, onPresence:presence,
    checkpoint:() => replica.exportState(),
    onStatus(info) {
      if (!current()) return;
      state = info.state;
      pending = info.pending ?? pending;
      updateStatus();
    }});
  let timer;
  async function announce() {
    if (state !== "live" || !current()) return;
    try {
      const selection = editor.localSelection();
      const anchor = selection && await replica.anchor(selection);
      if (current()) await live.presence(JSON.stringify({anchor}));
    } catch { /* The next heartbeat retries after reconnect. */ }
  }
  document.addEventListener("selectionchange",() => {
    clearTimeout(timer);
    timer = setTimeout(announce,120);
  },options);
  element.addEventListener("scroll",showPeers,options);
  const heartbeat = setInterval(() => { showPeers(); void announce(); },5000);
  signal.addEventListener("abort",() => {
    clearTimeout(timer);
    clearInterval(heartbeat);
    editor.close();
    live.stop();
    replica.close();
  },{once:true});
  return {
    hasPending: () => !!pending || !!blocked || !!retry || !editor.canClose(),
    staged: () => !blocked && !retry && editor.canClose(),
    change:editor.change,
    async retry() {
      if (blocked) { await live.send(blocked); blocked = null; }
      retry = false;
      editor.resumeStorage();
      await live.flush();
      updateStatus();
    },
    async revoke(target) {
      valid(role === "owner" && editor.canClose() && !blocked);
      if (!locked) await live.flush();
      const cursor = live.cursor;
      const checkpoint = await replica.exportState();
      valid(cursor === live.cursor && !pending && editor.canClose());
      const change = await note.prepareRevocation(target,cursor,checkpoint);
      await change.commit();
      return change.access;
    },
  };
}
