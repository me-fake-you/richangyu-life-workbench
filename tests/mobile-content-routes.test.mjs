import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import { MobileActionError,readMobileInput } from "../lib/mobile-actions.mjs";
import { contentOptions,imageOptions } from "../lib/mobile-content.mjs";
const require=createRequire(import.meta.url),ts=require("typescript");
const compile=p=>ts.transpileModule(readFileSync(new URL(p,import.meta.url),"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const code={list:compile("../app/api/mobile-content/route.ts"),image:compile("../app/api/mobile-content-image/route.ts"),write:compile("../app/api/mobile-content-actions/route.ts")};
function route(email="fixture@example.com"){
 const calls=[],outputs={};for(const [key,source] of Object.entries(code)){const exports={};
 vm.runInNewContext(source,{exports,Response,Request,URL,Date,File,TextEncoder,Uint8Array,JSON,require(name){
  if(name.includes("chatgpt-auth"))return {getChatGPTUser:async()=>email?{email}:null};
  if(name.includes("finance-store"))return {ensureFinanceSchema:async()=>calls.push("finance")};
  if(name.includes("advanced-store"))return {ensureAdvancedSchema:async()=>calls.push("schema")};
  if(name.includes("life-store"))return {getLifeBindings:()=>({DB:{},MEDIA:{}})};
  if(name.includes("mobile-actions"))return {MobileActionError,readMobileInput};
  if(name.includes("mobile-content"))return {contentOptions,imageOptions,ensureContentSchema:async()=>{},
   readContent:async(...args)=>{calls.push(["read",...args]);return {mode:"photos"};},
   readContentImage:async(...args)=>{calls.push(["image",...args]);return {data:"fixture"};},
   applyContent:async(...args)=>{calls.push(["write",...args]);return {state:"applied"};}};
  throw new Error("Unexpected route dependency");
 }});outputs[key]=exports;}return {...outputs,calls};
}
const body={requestId:"a1111111-1111-4111-8111-111111111111",action:"table.create",expectedAccount:"fixture@example.com",payload:{name:"fixture"}};
const post=(value=body,headers={},path="/api/mobile-content-actions")=>new Request("https://example.com"+path,{method:"POST",headers:{origin:"https://example.com","content-type":"application/json",...headers},body:JSON.stringify(value)});
test("Content and image read routes reject anonymous, cross-site and owner selector requests before DB access",async()=>{
 const anonymous=route("");assert.equal((await anonymous.list.GET(new Request("https://example.com/api/mobile-content?mode=photos&page=0"))).status,401);assert.equal(anonymous.calls.length,0);
 for(const [url,headers,status] of [
  ["https://example.com/api/mobile-content?mode=photos&owner=x",{},422],
  ["https://example.com/api/mobile-content?mode=photos",{"sec-fetch-site":"cross-site"},403],
  ["https://example.com/api/mobile-content?mode=photos",{origin:"https://other.test"},403],
 ]){const r=route();assert.equal((await r.list.GET(new Request(url,{headers}))).status,status);assert.equal(r.calls.length,0);}
 const image=route("");assert.equal((await image.image.GET(new Request("https://example.com/api/mobile-content-image"))).status,401);
});
test("JSON content writes require exact origin, expected account, limited fields and bounded bytes",async()=>{
 assert.equal((await route("").write.POST(post())).status,401);
 for(const [value,headers,path,status] of [
  [body,{origin:"https://other.test"},undefined,403],[body,{"sec-fetch-site":"cross-site"},undefined,403],
  [body,{},"/api/mobile-content-actions?owner=x",403],[{...body,ownerId:"other"},{},undefined,422],
  [{...body,expectedAccount:"other@example.com"},{},undefined,409],[{...body,payload:{note:"x".repeat(33000)}},{},undefined,413],
 ]){const r=route();assert.equal((await r.write.POST(post(value,headers,path))).status,status);assert.equal(r.calls.length,0);}
});
test("Content receipts use the authenticated actor and private noncacheable responses",async()=>{
 const r=route(),response=await r.write.POST(post());assert.equal(response.status,200);
 assert.equal(response.headers.get("cache-control"),"private, no-store");assert.equal(response.headers.get("x-content-type-options"),"nosniff");
 const call=r.calls.find(v=>Array.isArray(v)&&v[0]==="write");assert.equal(call[3],"fixture@example.com");assert.equal("expectedAccount" in call[4],false);
 const list=await r.list.GET(new Request("https://example.com/api/mobile-content?mode=photos&page=0"));assert.equal(list.headers.get("cache-control"),"private, no-store");
});
test("Multipart upload reads only one bounded JPEG and strips expectedAccount before the business operation",async()=>{
 const r=route(),form=new FormData();form.set("command",JSON.stringify({...body,action:"photo.create"}));form.set("photo",new Blob([new Uint8Array([255,216,255,217])],{type:"image/jpeg"}),"photo.jpg");
 const response=await r.write.POST(new Request("https://example.com/api/mobile-content-actions",{method:"POST",headers:{origin:"https://example.com"},body:form}));
 assert.equal(response.status,200);const call=r.calls.find(v=>Array.isArray(v)&&v[0]==="write");assert.equal(call[5].length,4);assert.equal(call[4].action,"photo.create");
 const oversized=new FormData();oversized.set("command",JSON.stringify({...body,action:"photo.create"}));oversized.set("photo",new Blob([new Uint8Array(600000)],{type:"image/jpeg"}),"photo.jpg");
 const limited=route();assert.equal((await limited.write.POST(new Request("https://example.com/api/mobile-content-actions",{method:"POST",headers:{origin:"https://example.com"},body:oversized}))).status,413);
 assert.equal(limited.calls.length,0);
});

 test("Multipart rejects corrupt commands, duplicates, wrong account and oversized files without database access",async()=>{
  for(const [variant,status] of [["json",422],["extra",422],["twice",422],["mime",422],["size",413],["empty",422],["owner",409],["action",422],["length",413]]){
   const r=route(), form=new FormData();
   const command={...body,action:variant==="action"?"table.create":"photo.create"};
   if(variant==="owner")command.expectedAccount="another@example.com";
   form.set("command",variant==="json"?"[":JSON.stringify(command));
   const file=new Blob([new Uint8Array(variant==="size"?524289:variant==="empty"?0:4)],{type:variant==="mime"?"image/png":"image/jpeg"});
   form.set("photo",file,"test.jpg");
   if(variant==="extra")form.set("unexpected","1");
   if(variant==="twice")form.append("photo",file,"two.jpg");
   const headers={origin:"https://example.com"};
   if(variant==="length")headers["content-length"]="99999999";
   const res=await r.write.POST(new Request("https://example.com/api/mobile-content-actions",{method:"POST",headers,body:form}));
   assert.equal(res.status,status,variant);assert.deepEqual(r.calls,[]);
  }
 });

 test("Chunked multipart input with a misleading length stops when the real limit is crossed", async()=>{
  const r=route();let chunks=0;
  const stream=new ReadableStream({pull(c){chunks++;c.enqueue(new Uint8Array(65536));if(chunks>16)c.close();}});
  const req=new Request("https://example.com/api/mobile-content-actions",{method:"POST",duplex:"half",headers:{origin:"https://example.com","content-length":"8","content-type":"multipart/form-data; boundary=q"},body:stream});
  assert.equal((await r.write.POST(req)).status,413);
  assert.ok(chunks<=10);assert.deepEqual(r.calls,[]);assert.equal(req.body.locked,false);
  await req.body.cancel();
 });
