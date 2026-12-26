import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { database,count } from "./helpers/mobile-db.mjs";
import { applyContent,readContent,contentRevision,contentHash,ensureContentSchema,contentOptions,imageOptions,readContentImage,IMAGE_CHUNK,basicFields,basicValues,validateJpeg } from "../lib/mobile-content.mjs";
const require=createRequire(import.meta.url),sharp=require("sharp"),NOW=Date.parse("2026-11-03T08:00:00Z"),USER="fixture@example.com";
const jpeg=new Uint8Array(await sharp({create:{width:2,height:2,channels:3,background:"#ffffff"}}).jpeg().toBuffer());
async function fixture(){
 const db=database();
 db.sqlite.exec("CREATE TABLE collections(id TEXT PRIMARY KEY,name TEXT NOT NULL,icon TEXT NOT NULL DEFAULT '表',description TEXT NOT NULL DEFAULT '',fields TEXT NOT NULL DEFAULT '[]',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
 db.sqlite.exec("CREATE TABLE collection_rows(id TEXT PRIMARY KEY,collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,values_json TEXT NOT NULL DEFAULT '{}',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
 db.sqlite.exec("CREATE TABLE media(id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES life_events(id),object_key TEXT UNIQUE,filename TEXT,content_type TEXT,size INTEGER,created_at TEXT DEFAULT CURRENT_TIMESTAMP)");
 db.sqlite.exec("CREATE TABLE photo_metadata(media_id TEXT PRIMARY KEY REFERENCES media(id),caption TEXT DEFAULT '',album TEXT DEFAULT '',taken_at TEXT,is_favorite INTEGER DEFAULT 0,updated_at TEXT DEFAULT CURRENT_TIMESTAMP)");
 db.sqlite.exec("CREATE TABLE photo_insights(media_id TEXT PRIMARY KEY REFERENCES media(id),sha256 TEXT,exif_removed INTEGER DEFAULT 0)");
 await ensureContentSchema(db);
 const objects=new Map();const bucket={objects,beforePut:null,async put(key,bytes){if(this.beforePut){const hook=this.beforePut;this.beforePut=null;await hook();}objects.set(key,new Uint8Array(bytes));},
 async head(key){const b=objects.get(key);return b?{size:b.length,etag:await contentHash(b)}:null;},
 async get(key,options){const b=objects.get(key);if(!b)return null;const etag=await contentHash(b);if(options?.onlyIf?.etagMatches!==etag)return {};const part=b.slice(options.range.offset,options.range.offset+options.range.length);return {body:part,arrayBuffer:async()=>part.buffer.slice(part.byteOffset,part.byteOffset+part.byteLength)};}};
 return {db,bucket};
}
const defs=[{id:"title",name:"名称",type:"text"},{id:"done",name:"完成",type:"checkbox"},{id:"n",name:"数字",type:"number"},{id:"date",name:"日期",type:"date"}];
const values={title:"fixture row",done:false,n:2,date:"2026-11-03"};
const command=(action,payload,requestId=crypto.randomUUID())=>({requestId,action,payload});
const tableCreate=()=>command("table.create",{name:"fixture table",description:"fixture",fields:defs});
const control=(input,action)=>command(action,{action:input.action,payload:input.payload},input.requestId);
const apply=(db,bucket,input,photo=null,user=USER)=>applyContent(db,bucket,user,input,photo,NOW);
const read=(db,mode,extra={})=>readContent(db,USER,{mode,page:0,...extra},NOW);
async function photoCommand(){return command("photo.create",{title:"fixture photo",caption:"fixture caption",album:"fixture album",happenedAt:"2026-11-03T08:00:00.000Z",sha256:await contentHash(jpeg)});}
async function rowCommand(db,action,tableId,row=null,data=values){const table=db.sqlite.prepare("SELECT * FROM collections WHERE id=?").get(tableId);return command(action,{tableId,tableRevision:await contentRevision(table),...(row?{id:row.id,expectedRevision:await contentRevision(row)}:{}),...(["row.create","row.update"].includes(action)?{values:data}:{})});}
test("Content selectors reject extra owners, duplicates, huge pages and unsafe media offsets",()=>{
 assert.deepEqual(contentOptions(new URLSearchParams("mode=photos&page=0")),{mode:"photos",page:0});
 for(const query of ["mode=photos&ownerId=x","mode=photos&mode=tables","mode=rows&table=x&page=0&trash=2","mode=tables&page=1000"])assert.throws(()=>contentOptions(new URLSearchParams(query)));
 assert.equal(imageOptions(new URLSearchParams("id=x&revision="+"a".repeat(64)+"&offset=0&tag=first")).offset,0);
 for(const q of ["id=x&revision="+"a".repeat(64)+"&offset=1&tag=first","id=x&revision="+"a".repeat(64)+"&offset=0&tag=first&owner=x"])assert.throws(()=>imageOptions(new URLSearchParams(q)));
});
test("Basic table validation preserves field types and rejects unknown or nested cells",()=>{
 assert.equal(basicFields(defs).length,4);assert.equal(basicValues(defs,values).n,2);
 for(const fields of [[{id:"__proto__",name:"bad",type:"text"}],[{id:"x",name:"formula",type:"formula"}],[defs[0],defs[0]]])assert.throws(()=>basicFields(fields));
 for(const v of [{...values,n:"2"},{...values,date:"2026-02-30"},{...values,done:"false"},{...values,other:"lost"}])assert.throws(()=>basicValues(defs,v));
});
test("Table and row create/edit are native-compatible and receipt replays never duplicate",async()=>{
 const {db,bucket}=await fixture(),input=tableCreate(),t=await apply(db,bucket,input);
 assert.deepEqual(await apply(db,bucket,input),t);assert.equal(count(db,"collections"),1);
 const add=await rowCommand(db,"row.create",t.id),saved=await apply(db,bucket,add);await apply(db,bucket,add);
 const old=db.sqlite.prepare("SELECT * FROM collection_rows").get();assert.equal(old.id,saved.id);
 await apply(db,bucket,await rowCommand(db,"row.update",t.id,old,{...values,title:"changed"}));
 assert.equal(JSON.parse(db.sqlite.prepare("SELECT values_json FROM collection_rows").get().values_json).title,"changed");assert.equal(count(db,"collection_rows"),1);
});
test("Table metadata edits preserve field definitions, and revisions catch same-timestamp updates",async()=>{
 const {db,bucket}=await fixture(),t=await apply(db,bucket,tableCreate()),row=db.sqlite.prepare("SELECT * FROM collections").get();
 const input=command("table.update",{id:t.id,expectedRevision:await contentRevision(row),name:"new name",description:"new description"});
 await apply(db,bucket,input);assert.equal(db.sqlite.prepare("SELECT fields FROM collections").get().fields,JSON.stringify(defs));
 await assert.rejects(()=>apply(db,bucket,{...input,requestId:crypto.randomUUID()}),e=>e.status===409);
});
test("A field schema race after read blocks the atomic row claim without a phantom receipt",async()=>{
 const {db,bucket}=await fixture(),t=await apply(db,bucket,tableCreate()),add=await rowCommand(db,"row.create",t.id);
 db.beforeBatch=sqlite=>{sqlite.prepare("UPDATE collections SET description='web' WHERE id=?").run(t.id);};
 // Schema initialization itself uses a batch; place the race on the second batch (the business claim).
 const original=db.beforeBatch;db.beforeBatch=()=>{db.beforeBatch=original;};
 await assert.rejects(()=>apply(db,bucket,add),e=>e.status===409);assert.equal(count(db,"collection_rows"),0);
});
test("Deleted rows enter an actor-scoped recovery store and restore without overwriting a new row",async()=>{
 const {db,bucket}=await fixture(),t=await apply(db,bucket,tableCreate());await apply(db,bucket,await rowCommand(db,"row.create",t.id));
 const row=db.sqlite.prepare("SELECT * FROM collection_rows").get(),remove=await rowCommand(db,"row.delete",t.id,row);await apply(db,bucket,remove);
 assert.equal(count(db,"collection_rows"),0);const trash=await read(db,"rows",{table:t.id,trash:true});assert.equal(trash.items.length,1);
 const table=db.sqlite.prepare("SELECT * FROM collections").get(),restore=command("row.restore",{tableId:t.id,tableRevision:await contentRevision(table),id:row.id,expectedRevision:trash.items[0].revision});
 await apply(db,bucket,restore);await apply(db,bucket,restore);assert.equal(count(db,"collection_rows"),1);
 assert.equal((await read(db,"rows",{table:t.id,trash:true})).items.length,0);
});
test("Restore stops when table fields changed or another row occupies the original identifier",async()=>{
 const {db,bucket}=await fixture(),t=await apply(db,bucket,tableCreate());await apply(db,bucket,await rowCommand(db,"row.create",t.id));
 const row=db.sqlite.prepare("SELECT * FROM collection_rows").get();await apply(db,bucket,await rowCommand(db,"row.delete",t.id,row));
 const trash=(await read(db,"rows",{table:t.id,trash:true})).items[0],table=db.sqlite.prepare("SELECT * FROM collections").get();
 db.sqlite.prepare("INSERT INTO collection_rows(id,collection_id,values_json) VALUES(?,?,?)").run(row.id,t.id,JSON.stringify(values));
 const restore=command("row.restore",{tableId:t.id,tableRevision:await contentRevision(table),id:row.id,expectedRevision:trash.revision});
 await assert.rejects(()=>apply(db,bucket,restore),e=>e.status===409);
 db.sqlite.prepare("DELETE FROM collection_rows WHERE id=?").run(row.id);db.sqlite.prepare("UPDATE collections SET fields=? WHERE id=?").run(JSON.stringify([{id:"different",name:"different",type:"text"}]),t.id);
 const changed=db.sqlite.prepare("SELECT * FROM collections").get();
 await assert.rejects(async()=>apply(db,bucket,{...restore,requestId:crypto.randomUUID(),payload:{...restore.payload,tableRevision:await contentRevision(changed)}}),e=>e.status===409);
});
test("Read-only complex tables never get silently downgraded, and pagination is bounded",async()=>{
 const {db}=await fixture();
 for(let i=0;i<55;i++)db.sqlite.prepare("INSERT INTO collections(id,name,fields) VALUES(?,?,?)").run("table"+i,"fixture",JSON.stringify([{id:"f",name:"formula",type:"formula"}]));
 const first=await read(db,"tables"),second=await readContent(db,USER,{mode:"tables",page:1},NOW);
 assert.equal(first.items.length,50);assert.equal(first.nextPage,1);assert.equal(second.items.length,5);assert.equal(first.items[0].editable,false);assert.equal(count(db,"audit_logs"),0);
});
test("Status remains unconfirmed until a receipt, and discarding reserves the original request",async()=>{
 const {db,bucket}=await fixture(),input=tableCreate();
 assert.equal((await apply(db,bucket,control(input,"content.status"))).state,"not-confirmed");
 assert.equal((await apply(db,bucket,control(input,"content.discard"))).state,"cancelled");
 assert.equal((await apply(db,bucket,input)).state,"cancelled");assert.equal(count(db,"collections"),0);
});
test("Receipts reject changed payload reuse and isolate authenticated actors",async()=>{
 const {db,bucket}=await fixture(),input=tableCreate();const a=await apply(db,bucket,input);
 await assert.rejects(()=>apply(db,bucket,{...input,payload:{...input.payload,name:"different"}}),e=>e.status===409);
 const b=await apply(db,bucket,input,null,"another-fixture@example.com");assert.notEqual(a.id,b.id);assert.equal(count(db,"collections"),2);
});
test("Real JPEG fixture passes dimensions; EXIF markers, oversized and malformed photos are rejected",()=>{
 assert.equal(validateJpeg(jpeg),jpeg);
 assert.throws(()=>validateJpeg(new Uint8Array(524289)));
 const exif=new Uint8Array(jpeg.length+4);exif.set(jpeg.subarray(0,2));exif.set([255,225,0,2],2);exif.set(jpeg.subarray(2),6);assert.throws(()=>validateJpeg(exif));
 assert.throws(()=>validateJpeg(new Uint8Array([255,216,0,0,0,0,0,0,0,0,255,217])));
});
test("Photo upload records one event and media with the same SHA, not an AI call or private-vault record",async()=>{
 const {db,bucket}=await fixture(),input=await photoCommand(),a=await apply(db,bucket,input,jpeg);
 await apply(db,bucket,input,jpeg);assert.equal(count(db,"media"),1);assert.equal(count(db,"life_events"),1);assert.equal(bucket.objects.size,1);
 const event=db.sqlite.prepare("SELECT * FROM life_events").get();assert.equal(event.is_private,0);assert.equal(event.kind,"照片");
 const list=await read(db,"photos");assert.equal(list.items[0].id,a.id);assert.equal(list.items[0].sha256,input.payload.sha256);assert.equal("object_key" in list.items[0],false);
});
test("Cancelled photo upload can leave an unreferenced object but never creates a hidden duplicate event",async()=>{
 const {db,bucket}=await fixture(),input=await photoCommand();
 bucket.beforePut=async()=>apply(db,bucket,control(input,"content.discard"));
 assert.equal((await apply(db,bucket,input,jpeg)).state,"cancelled");assert.equal(count(db,"media"),0);assert.equal(count(db,"life_events"),0);assert.equal(bucket.objects.size,1);
});
test("Photo downstream failures roll back metadata and receipts; retry the same object is safe",async()=>{
 const {db,bucket}=await fixture(),input=await photoCommand();
 db.sqlite.exec("CREATE TRIGGER fail_content BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
 await assert.rejects(()=>apply(db,bucket,input,jpeg));assert.equal(count(db,"media"),0);assert.equal(count(db,"life_events"),0);
 db.sqlite.exec("DROP TRIGGER fail_content");assert.equal((await apply(db,bucket,input,jpeg)).state,"applied");assert.equal(count(db,"media"),1);assert.equal(bucket.objects.size,1);
});
test("Private/deleted photos are excluded from native lists and media reads",async()=>{
 const {db,bucket}=await fixture(),input=await photoCommand();await apply(db,bucket,input,jpeg);
 const item=(await read(db,"photos")).items[0];db.sqlite.exec("UPDATE life_events SET is_private=1");
 assert.equal((await read(db,"photos")).items.length,0);
 await assert.rejects(()=>readContentImage(db,bucket,{id:item.id,revision:item.revision,offset:0,tag:"first"}),e=>e.status===409);
});
test("Bounded image transfer pins account-checked media revision and object version on every chunk",async()=>{
 const {db,bucket}=await fixture();await apply(db,bucket,await photoCommand(),jpeg);
 let item=(await read(db,"photos")).items[0],media=db.sqlite.prepare("SELECT * FROM media").get();
 const bytes=new Uint8Array(IMAGE_CHUNK+11);bytes.set(jpeg);bucket.objects.set(media.object_key,bytes);
 db.sqlite.prepare("UPDATE media SET size=? WHERE id=?").run(bytes.length,item.id);db.sqlite.exec("UPDATE photo_insights SET sha256=NULL");
 item=(await read(db,"photos")).items[0];
 const a=await readContentImage(db,bucket,{id:item.id,revision:item.revision,offset:0,tag:"first"});
 assert.equal(atob(a.data).length,IMAGE_CHUNK);
 const b=await readContentImage(db,bucket,{id:item.id,revision:item.revision,offset:a.next,tag:a.tag});assert.equal(atob(b.data).length,11);
 bytes[0]=1;bucket.objects.set(media.object_key,bytes);
 await assert.rejects(()=>readContentImage(db,bucket,{id:item.id,revision:item.revision,offset:a.next,tag:a.tag}),e=>e.status===409);
});
test("Oversized or failed reads are errors, never valid empty snapshots",async()=>{
 await assert.rejects(()=>readContent({batch:async()=>[{success:false}]},USER,{mode:"photos",page:0}));
});

test("Album filters apply before pagination, preserve private boundaries and keep names out of URLs",async()=>{
 const {db,bucket}=await fixture();
 for(let i=0;i<25;i++){
   const input=await photoCommand();
   input.payload.album=i===0?"private":i===1?"":i===2?"O'Neil":"鹊桥";
   input.payload.title=String(i);
   const {id}=await apply(db,bucket,input,jpeg);
   if(i===0)db.sqlite.prepare("UPDATE life_events SET is_private=1 WHERE id=(SELECT event_id FROM media WHERE id=?)").run(id);
   if(i<3)db.sqlite.prepare("UPDATE photo_metadata SET is_favorite=1 WHERE media_id=?").run(id);
 }
 const all=await read(db,"photos");
 assert.equal(all.total,24);assert.equal(all.nextPage,1);
 assert.deepEqual(all.albums.map(a=>a.count),[22,1]);
 assert.doesNotMatch(JSON.stringify(all.albums),/private/);
 const filter=all.albums[0].key;assert.match(filter,/^[a-f0-9]{64}$/);
 assert.equal((await read(db,"photos",{filter})).items.length,20);
 assert.equal((await read(db,"photos",{filter,page:1})).items.length,2);
 assert.equal((await read(db,"photos",{filter:"favorite"})).total,2);
 assert.equal((await read(db,"photos",{filter:"unfiled"})).total,1);
 assert.equal((await read(db,"photos",{filter:all.albums[1].key})).items[0].title,"2");
 assert.equal((await readContent(db,"other@example.com",{mode:"photos",page:0,filter},NOW)).total,0);
 for(const q of ["mode=photos&filter=","mode=tables&filter=favorite","mode=photos&filter=name","mode=photos&filter=favorite&filter=unfiled"])
   assert.throws(()=>contentOptions(new URLSearchParams(q)));
 assert.deepEqual(contentOptions(new URLSearchParams("mode=photos&page=0&filter="+filter)),{mode:"photos",page:0,filter});
});
