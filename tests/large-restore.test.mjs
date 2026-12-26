import test from "node:test";
import assert from "node:assert/strict";
import {fixture} from "./helpers/workbench-routes.mjs";
import {inspectArchive,archiveParts,directTransferLimit} from "../lib/large-backup.mjs";

async function archiveSource(size) {
  const f=fixture();
  f.DB.sqlite.exec("INSERT INTO life_events(id,title,happened_at,is_private) VALUES('a','archive','2026-01-01',0)");
  for(let i=0;i<3;i++){
    const buf=new Uint8Array(size).fill(i+4);
    f.blobs.set("media/"+i,buf);
    f.DB.sqlite.prepare("INSERT INTO media(id,event_id,object_key,filename,content_type,size) VALUES (?,?,?,?,?,?)")
      .run("a"+i,"a","media/"+i,i+".jpg","image/jpeg",size);
  }
  const response=await f.backup.GET(f.request("backup?format=tar"));
  assert.equal(response.status,200);
  return new File([await response.blob()],"large.tar");
}
const post=(target,archive,action,stamp,parts=[],strategy="skip",headers={})=>{
  const form=new FormData();
  form.set("action",action);form.set("backup",archive.metadata);
  form.set("manifest",archive.manifest);
  if(stamp) {
    form.set("previewStamp",stamp);form.set("strategy",strategy);form.set("confirmation","RESTORE");
  }
  for (const {index,blob} of parts)form.set("part-"+index,blob,"attachment");
  return target.backup.POST(target.request("backup",form,headers));
};
test("A 27 MiB TAR restores across requests, with no live rows from interrupted or mismatched uploads",async()=>{
  const file=await archiveSource(9*1024*1024);
  assert.ok(file.size>directTransferLimit);
  let percent=0;
  const archive=await inspectArchive(file,p=>{assert.ok(p>=percent);percent=p;});
  assert.equal(percent,100);
  const f=fixture(), parts=[...archiveParts(archive)];
  assert.equal(parts.length,3);
  const preview=await post(f,archive,"preview");
  const {preview:plan}=await preview.json();
  assert.equal(plan.files,3);assert.equal(plan.hasAttachments,true);
  const {stamp}=plan;
  const count=()=>f.DB.sqlite.prepare("SELECT COUNT(*) n FROM media").get().n;
  assert.equal(f.blobs.size,0);
  assert.equal((await post(f,archive,"stage",null,parts[0])).status,400);
  assert.equal((await post(f,archive,"stage",stamp,parts[0],"skip",f.mobileHeaders())).status,422);
  f.account.id="another";
  assert.equal((await post(f,archive,"stage",stamp,parts[0])).status,409);
  f.account.id="test-owner";
  assert.equal(f.blobs.size,0);
  for(let i=0;i<2;i++)assert.equal((await post(f,archive,"stage",stamp,parts[0])).status,200);
  assert.equal(f.blobs.size,1);
  assert.equal((await post(f,archive,"restore",stamp)).status,422);
  assert.equal((await post(f,archive,"stage",stamp,[{index:1,blob:parts[2][0].blob}])).status,422);
  assert.equal(count(),0);
  for(let i=1;i<3;i++)assert.equal((await post(f,archive,"stage",stamp,parts[i])).status,200);
  assert.equal(count(),0);
  assert.equal((await post(f,archive,"restore",stamp,[],"overwrite")).status,422);
  const reply=await post(f,archive,"restore",stamp);
  const result=await reply.json();
  assert.equal(reply.status,200,result.error);
  assert.equal(result.restored.files,3);assert.equal(count(),3);
  const rows=f.DB.sqlite.prepare("SELECT object_key FROM media ORDER BY id").all();
  for(const [i,row] of rows.entries()){
    assert.match(row.object_key,/^restored-parts\/[0-9a-f]{64}$/);
    assert.equal(f.blobs.get(row.object_key)[0],i+4);
  }
  assert.equal((await post(f,archive,"restore",stamp)).status,409);
  const second=(await (await post(f,archive,"preview")).json()).preview;
  assert.equal((await post(f,archive,"restore",second.stamp)).status,200);
  assert.equal(f.blobs.size,3);
});
test("Client checks the original TAR, server checks manifest and never trusts a claimed file path",async()=>{
  const file=await archiveSource(80);
  const local=await inspectArchive(file);
  const bytes=Buffer.from(await file.arrayBuffer());
  const position=bytes.indexOf(Buffer.alloc(80,4));
  assert.ok(position>0);
  bytes[position]^=1;
  await assert.rejects(inspectArchive(new File([bytes],"bad.tar")));
  await assert.rejects(inspectArchive(new File([file.slice(0,-512)],"bad.tar")));
  const target=fixture();
  for(const manifest of ["{}","null",local.manifest.replace("data.json","other.json")]){
    assert.equal((await post(target,{...local,manifest},"preview")).status,422);
  }
  const {stamp}=(await (await post(target,local,"preview")).json()).preview;
  assert.equal((await post(target,local,"stage",stamp,[...archiveParts(local)][0])).status,200);
  const key=[...target.blobs.keys()][1];target.blobs.delete(key);
  assert.equal((await post(target,local,"restore",stamp)).status,422);
  assert.equal(target.DB.sqlite.prepare("SELECT COUNT(*) n FROM life_events").get().n,0);
});
