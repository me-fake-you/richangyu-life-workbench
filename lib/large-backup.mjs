// Large imports use local Blob slices. Only the directory is sent before confirmation.
const MiB = 1024 * 1024;
export const directTransferLimit = 24 * MiB;
export const archiveLimit = 500 * MiB;
export const metadataLimit = 8 * MiB;
export const attachmentLimit = 16 * MiB;
const decoder = new TextDecoder("utf-8", {fatal:true});
async function hash(blob) {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join("");
}
function invalid(){
  throw new Error("备份目录、文件或校验信息不完整。请选择原始 TAR 文件。");
}
function headerField(bytes,start,width) {
  const part=bytes.subarray(start,start+width);
  const end=part.indexOf(0);
  return decoder.decode(end<0?part:part.subarray(0,end)).trim();
}
async function readJson(blob) {
  if(!blob || !blob.size || blob.size>metadataLimit)invalid();
  try {return JSON.parse(decoder.decode(await blob.arrayBuffer()));} catch {invalid();}
}
/** @param {File} file @param {((percent:number)=>void)=} progress */
 export async function inspectArchive(file, progress) {
  if(file.size>archiveLimit) throw new Error("网页单次恢复上限为 500 MB，请保留原始备份。");
  if(!file.size || file.size%512 || !file.name.toLowerCase().endsWith(".tar")) invalid();
  const entries=new Map();
  let offset=0;
  while(offset+512<=file.size) {
    const header=new Uint8Array(await file.slice(offset,offset+512).arrayBuffer());
    if(header.every(b=>b===0))break;
    const path=headerField(header,0,100);
    const sizeText=headerField(header,124,12);
    const expected=headerField(header,148,8);
    const checksum=header.reduce((sum,byte,i)=>sum+(i>=148 && i<156 ? 32 : byte),0);
    if(!path || entries.has(path) || path.includes("..") || path.startsWith("/") ||
       !/^[0-7]+$/.test(sizeText) || !/^[0-7]+$/.test(expected) ||
       checksum!==parseInt(expected,8) || ![0,48].includes(header[156]) || entries.size>20000)invalid();
    const size=parseInt(sizeText,8);
    if(size>attachmentLimit)throw new Error("单个附件超过 16 MB，请保留完整的原始备份。");
    const start=offset+512;
    if(start+size>file.size)invalid();
    entries.set(path,file.slice(start,start+size));
    offset=start+Math.ceil(size/512)*512;
  }
  if(offset+1024>file.size)invalid();
  for(let i=offset;i<file.size;i+=MiB) {
    const padding=new Uint8Array(await file.slice(i,i+MiB).arrayBuffer());
    if(padding.some(b=>b!==0))invalid();
  }
  const data=entries.get("data.json");
  const bundle=await readJson(data);
  if(!bundle || bundle.format!=="richangyu-backup" || !Array.isArray(bundle.files))invalid();
  const checks=Object.create(null);
  const hasManifest=bundle.integrity==="sha256";
  if(!hasManifest && (bundle.integrity!==undefined || entries.has("checksums.json")))invalid();
  const expected=hasManifest?await readJson(entries.get("checksums.json")):null;
  if(hasManifest && (!expected || Array.isArray(expected) || typeof expected!=="object" ||
      Object.keys(expected).length!==bundle.files.length+1))invalid();
  entries.delete("checksums.json");
  if(entries.size!==bundle.files.length+1)invalid();
  const files=[];
  let verified=0;
  for (const info of [{path:"data.json",size:data.size}, ...bundle.files]) {
    const blob=entries.get(info?.path);
    if(!blob || blob.size!==info.size)invalid();
    const actual=await hash(blob);
    if(hasManifest && (!Object.hasOwn(expected,info.path) || expected[info.path]!==actual))invalid();
    checks[info.path]=actual;
    entries.delete(info.path);
    if(info.path!=="data.json")files.push(blob);
    verified+=blob.size;
    progress?.(Math.min(99,Math.round(verified*100/file.size)));
  }
  if(entries.size)invalid();
  progress?.(100);
  return {metadata:new File([data],"data.json",{type:"application/json"}),manifest:JSON.stringify(checks),files};
}

export function* archiveParts(archive) {
  let group=[],bytes=0;
  const limit=Math.min(attachmentLimit,directTransferLimit-archive.metadata.size-archive.manifest.length-65536);
  for (const [index,blob] of archive.files.entries()) {
    if(blob.size>limit)throw new Error("附件和目录合计过大，请保留原始 TAR 文件。");
    if(group.length && (bytes+blob.size>limit || group.length>=40)){
      yield group;group=[];bytes=0;
    }
    group.push({index,blob});bytes+=blob.size;
  }
  if(group.length)yield group;
}
