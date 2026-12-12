import {readPrivateLibrary} from "./source.mjs";

// Aggregate locally, never serialize counts or CloudKit identifiers to telemetry.
// Count attachment originals separately from parts, note bodies and history.
export function inventory() {
  const counts={active:0,archived:0,folders:0,originals:0,tombstones:0,other:0};
  const decoder=new TextDecoder("utf-8",{fatal:true});
  return {
    counts,
    add(item) {
      if(item.kind!=="record") return;
      const {record:{recordType,fields}}=JSON.parse(decoder.decode(item.bytes));
      const value=k=>fields[k]?.value;
      switch(recordType) {
        case "ArborNote":
        case "CD_CapturedNote":
          if(value("bodyStorageRaw")==="deleted" || value("permanentlyDeletedAt")!=null) counts.tombstones++;
          else if(value("archivedAt")!=null || value("CD_archivedAt")!=null || /^Archive\//i.test(value("relativePath")||"")) counts.archived++;
          else counts.active++;
          break;
        case "ArborFolder":
        case "CD_NoteFolder": counts.folders++; break;
        case "ArborAttachmentAssetV1": counts.originals++; break;
        default: counts.other++;
      }
    }
  };
}

// Read-only pass through the exact same coverage and digest checks as transfer.
// Does not need a Cloudflare login and does not create a destination version.
export async function inspectSource({client,ownerRecordName,current,signal,onProgress,fetchAsset}) {
  const report=inventory();
  let sharedZones=0,bytes=0,items=0,history;
  for await(const item of readPrivateLibrary({client,ownerRecordName,current,signal,fetchAsset,
    onHistory:value=>{ if(value.rechecked || value.retired) history=value; },
    onScope:scope=>{sharedZones=scope.sharedZones;}})){
    report.add(item);
    bytes+=item.bytes.length;
    items++;
    onProgress?.({items,bytes});
  }
  return {counts:report.counts,bytes,items,sharedZones,...(history && {history})};
}

export function describeInventory({active,archived,folders,originals,tombstones,other}){
  const count=(n,unit)=>n.toLocaleString()+" "+unit+(n===1?"":"s");
  return [count(active,"active note"),count(archived,"archived note"),count(folders,"folder"),
    count(originals,"original file"),count(tombstones,"deletion marker"),count(other,"other record")].join(" · ");
}
