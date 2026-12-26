import test from "node:test";
import assert from "node:assert/strict";
import {fixture} from "./helpers/workbench-routes.mjs";

const image=Uint8Array.of(255,216,65,66,67,68,69,70,71,72,255,217);
const doc=tables=>new File([JSON.stringify({
  format:"richangyu-backup",schemaVersion:1,includePrivate:false,createdAt:"2026-04-02T12:00:00Z",tables,files:[],
})],"metadata.json");
const entry=(id,title)=>({id,title,is_private:0,happened_at:"2026-04-02T11:00:00.000Z"});
const bytes=async response=>new Uint8Array(await response.arrayBuffer());
const preview=async(f,file,headers)=>{
  const response=await f.transfer(file,null,headers);
  const result=await response.json();
  assert.equal(response.status,200,result.error);
  return result.preview;
};
function seed(){
  const f=fixture();
  f.DB.sqlite.exec(
    "INSERT INTO life_events(id,title,happened_at,is_private) VALUES ('one','public','2026-04-02',0),('two','private-title','2026-04-02',1);"+
    "INSERT INTO life_event_versions(id,event_id,revision,snapshot_json) VALUES ('prev','one',1,'{\"isPrivate\":true,\"title\":\"sensitive-history\"}');"+
    "INSERT INTO media(id,event_id,object_key,filename,content_type,size) VALUES ('m','one','media/p','p.jpg','image/jpeg',12),('m2','two','media/s','private-file.jpg','image/jpeg',12);"+
    "CREATE TABLE mobile_receipt_v9(id TEXT PRIMARY KEY);INSERT INTO mobile_receipt_v9 VALUES ('not-exported');"
  );
  f.blobs.set("media/p",image.slice());f.blobs.set("media/s",image.slice());
  return f;
}
async function download(f,format){
  const r=await f.backup.GET(f.request("backup?format="+format));
  assert.equal(r.status,200);
  assert.match(r.headers.get("cache-control"),/no-store/);
  return r;
}

test("Export excludes private history, media, device sessions, receipts and vault credentials",async()=>{
  const f=seed();
  await f.vault.ensurePrivateVaultSchema(f.DB);
  const json=await (await download(f,"json")).json();
  assert.doesNotMatch(JSON.stringify(json),/private-file|sensitive-history|private-title|not-exported/);
  assert.equal(json.tables.life_events.length,1);
  for(const table of ["mobile_receipt_v9","private_vault_settings","backup_operations","device_sessions","vault_attempts_v1"])
    assert.equal(Object.hasOwn(json.tables,table),false);
  assert.equal(json.files.length,1);
  for(const h of [{"x-rcy-account":"other"},{"sec-fetch-site":"cross-site"},{origin:"https://other.example"}]){
    assert.equal((await f.backup.GET(f.request("backup?format=json",undefined,h))).status,403);
  }
  assert.equal((await f.backup.GET(f.request("backup?format=tar&includePrivate=true"))).status,403);
  f.account.email="";
  assert.equal((await f.backup.GET(f.request("backup?format=history"))).status,403);
});

test("TAR checks data and all bytes, fails closed for corruption or truncation and merges missing files only",async()=>{
  const f=seed(),raw=await bytes(await download(f,"tar"));
  const index=Buffer.from(raw).indexOf(image);assert.ok(index>512);
  const tar=data=>new File([data],"backup.tar");
  for(const change of [index+4,Buffer.from(raw).indexOf("public")]){
    assert.ok(change>0);
    const bad=raw.slice();bad[change]^=1;
    assert.equal((await f.transfer(tar(bad))).status,422);
  }
  assert.equal((await f.transfer(tar(raw.slice(0,-512)))).status,422);
  const bundle=tar(raw);
  const p=await preview(f,bundle);assert.equal(p.files,1);assert.equal(p.hasAttachments,true);
  const existing=image.slice();existing[3]=9;f.blobs.set("media/p",existing);
  const first=await f.transfer(bundle,p.stamp);
  assert.equal(first.status,200);
  assert.deepEqual(f.blobs.get("media/p"),existing);
  f.blobs.delete("media/p");
  const retry=await f.transfer(bundle,(await preview(f,bundle)).stamp);
  assert.equal(retry.status,200);
  assert.deepEqual(f.blobs.get("media/p"),image);
});

test("Metadata alone cannot create a media row with no bytes",async()=>{
  const f=seed();
  const file=new File([await bytes(await download(f,"json"))],"data.json");
  f.DB.sqlite.exec("DELETE FROM media WHERE id='m'");
  f.blobs.delete("media/p");
  const result=await f.transfer(file,(await preview(f,file)).stamp);
  assert.equal(result.status,200);
  assert.equal((await result.json()).missingFiles,1);
  assert.equal(f.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM media WHERE id='m'").get().n,0);
});

test("Preview is bound to the actor and actual conflict values even at a constant conflict count",async()=>{
  const f=seed();
  const file=doc({life_events:[entry("one","incoming"),entry("fresh","fresh")]});
  const p=await preview(f,file);
  assert.equal(p.conflicts,1);
  f.account.id="second";
  assert.equal((await f.transfer(file,p.stamp,{},"overwrite")).status,409);
  f.account.id="test-owner";
  f.DB.sqlite.exec("UPDATE life_events SET title='latest' WHERE id='one'");
  assert.equal((await f.transfer(file,p.stamp,{},"overwrite")).status,409);
  const result=await f.transfer(file,(await preview(f,file)).stamp,f.mobileHeaders(),"overwrite");
  assert.equal(result.status,200);
  assert.equal(f.DB.sqlite.prepare("SELECT title FROM life_events WHERE id='one'").get().title,"latest");
  assert.equal(f.DB.sqlite.prepare("SELECT title FROM life_events WHERE id='fresh'").get().title,"fresh");
});

test("The database guard aborts an entire restore on edits made between confirmation and commit",async()=>{
  const f=seed(),file=doc({life_events:[entry("fresh","new row"),entry("one","incoming")]});
  const p=await preview(f,file);
  f.DB.beforeBatch=db=>db.exec("UPDATE life_events SET title='written during restore' WHERE id='one'");
  const result=await f.transfer(file,p.stamp,{},"overwrite");
  assert.equal(result.status,409);
  assert.equal(f.DB.sqlite.prepare("SELECT title FROM life_events WHERE id='one'").get().title,"written during restore");
  assert.equal(f.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM life_events WHERE id='fresh'").get().n,0);
});

test("Foreign key errors roll back earlier valid rows and a protected target needs an independent unlock",async()=>{
  const f=seed();
  const file=doc({life_events:[entry("fresh","new row")],life_event_versions:[
    {id:"v1",event_id:"missing",revision:1,snapshot_json:'{"is_private":0}'}
  ]});
  const secured=doc({life_events:[entry("two","must not replace")]});
  const p=await preview(f,secured);
  assert.equal((await f.transfer(secured,p.stamp,{},"overwrite")).status,403);
  assert.equal((await f.transfer(file)).status,403);
  f.DB.sqlite.exec("CREATE TABLE misc_details(id TEXT PRIMARY KEY,parent TEXT NOT NULL REFERENCES life_events(id))");
  const invalid=doc({life_events:[entry("fresh","new row")],misc_details:[{id:"d1",parent:"missing"}]});
  assert.equal((await f.transfer(invalid,(await preview(f,invalid)).stamp)).status,409);
  assert.equal(f.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM life_events WHERE id='fresh'").get().n,0);
});

test("Snapshot creation and recovery require authorized requests and all attachment copies",async()=>{
  const f=seed();
  assert.equal((await f.snapshot.POST(f.request("backup/snapshot",{}, {origin:"https://other.example"}))).status,403);
  const response=await f.snapshot.POST(f.request("backup/snapshot",{}));
  const info=await response.json();assert.equal(response.status,200,info.error);
  const result=await f.snapshot.checkSnapshot(f.MEDIA,info.objectKey);
  const copies=result.manifest.automaticSnapshot.copiedFiles;
  assert.equal(copies.length,2);
  assert.equal((await f.snapshot.PUT(f.request("backup/snapshot",{confirmation:"RESTORE MISSING",objectKey:info.objectKey},{},"PUT"))).status,403);
  f.blobs.get(copies[0].backupObjectKey)[5]^=1;
  await assert.rejects(f.snapshot.checkSnapshot(f.MEDIA,info.objectKey));
  f.blobs.delete(copies[1].backupObjectKey);
  await assert.rejects(f.snapshot.checkSnapshot(f.MEDIA,info.objectKey));
});

test("A complete legacy TAR can be previewed with an explicit warning and no automatic writes",async()=>{
  const f=seed();
  const raw=Buffer.from(await bytes(await download(f,"tar")));
  const length=Number.parseInt(raw.subarray(124,136).toString().replace(/\0.*$/,"").trim(),8);
  const doc=JSON.parse(raw.subarray(512,512+length).toString());
  assert.equal(doc.integrity,"sha256");
  delete doc.integrity;
  const metadata=Buffer.from(JSON.stringify(doc));
  assert.ok(metadata.length<=length);
  raw.fill(32,512,512+length);
  metadata.copy(raw,512);
  const end=raw.indexOf("checksums.json");
  assert.ok(end>512&&end%512===0);
  const older=new File([raw.subarray(0,end),new Uint8Array(1024)],"legacy.tar");
  const p=await preview(f,older);
  assert.equal(p.files,1);assert.match(p.warnings.join(" "),/旧版/);
  assert.equal(f.DB.sqlite.prepare("SELECT count(*) AS n FROM backup_operations WHERE operation_type='restore'").get().n,0);
});

test("The server requires an explicit restore confirmation and ignores unsupported tables",async()=>{
  const f=seed(),file=doc({life_events:[entry("new","first")],future_table:[{id:"x"}]});
  const p=await preview(f,file);
  assert.equal(p.unsupportedRows,1);
  const data=new FormData();
  data.set("backup",file);data.set("action","restore");data.set("previewStamp",p.stamp);
  const res=await f.backup.POST(f.request("backup",data));
  assert.equal(res.status,400);
  assert.equal(f.DB.sqlite.prepare("SELECT count(*) AS n FROM life_events WHERE id='new'").get().n,0);
  data.append("action","preview");
  assert.equal((await f.backup.POST(f.request("backup",data))).status,422);
});

test("Export preflight checks the vault without creating a backup or a history entry",async()=>{
  const f=seed();
  const check=priv=>f.backup.GET(f.request("backup?format=check&includePrivate="+priv));
  const ordinary=await check(false);
  assert.match(ordinary.headers.get("cache-control"),/no-store/);
  assert.deepEqual(await ordinary.json(),{ready:true});
  assert.equal((await check(true)).status,403);
  assert.equal(f.DB.sqlite.prepare("SELECT count(*) n FROM backup_operations").get().n,0);
  f.account.email="";
  assert.equal((await check(false)).status,403);
});
