import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import {database} from "./mobile-db.mjs";
import * as largeBackup from "../../lib/large-backup.mjs";
import * as mobileActions from "../../lib/mobile-actions.mjs";
import * as mobileContent from "../../lib/mobile-content.mjs";
import * as mobileDesk from "../../lib/mobile-desk.mjs";

const base="https://workbench.example";
const compiled=new Map();
function source(rel){return readFileSync(new URL("../../"+rel,import.meta.url),"utf8");}
function load(rel,dependencies){
  if(!compiled.has(rel))compiled.set(rel,ts.transpileModule(source(rel),{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},
  }).outputText);
  const exports={};
  vm.runInNewContext(compiled.get(rel),{
    exports,Request,Response,URL,URLSearchParams,TextEncoder,TextDecoder,Headers,ReadableStream,File,Blob,
    FormData,JSON,Date,Uint8Array,ArrayBuffer,crypto,atob,btoa,AbortSignal,structuredClone,
    require(name){
      for(const [key,value] of Object.entries(dependencies))if(name.endsWith(key))return value;
      throw new Error("Missing route fixture for "+name);
    }
  },{filename:rel});
  return exports;
}
export function fixture(){
  const DB=database(false);
  for(const mod of ["life","advanced","finance","intelligence"]){
    const text=source("lib/"+mod+"-store.ts");
    for(const [sql] of text.matchAll(/CREATE TABLE IF NOT EXISTS [a-z_]+ \([\s\S]*?\n\s*\)\s*(?=\x60)/g))DB.sqlite.exec(sql);
  }
  const blobs=new Map(),meta=new Map();
  const MEDIA={
    async put(key,body,options={}){
      if(options.onlyIf?.etagDoesNotMatch==="*" && blobs.has(key))return null;
      const bytes=new Uint8Array(await new Response(body).arrayBuffer());
      blobs.set(key,bytes);meta.set(key,options.customMetadata);
      return {key,size:bytes.length};
    },
    async head(key){return blobs.has(key)?{size:blobs.get(key).length,customMetadata:meta.get(key)}:null;},
    async get(key){
      const bytes=blobs.get(key);
      return bytes?{key,size:bytes.length,body:new Response(bytes.slice()).body}:null;
    },
  };
  const account={email:"owner@example.com",id:"test-owner"};
  const calls=[];
  const vault=load("lib/private-vault.ts",{});
  const deps={
    "chatgpt-auth":{getChatGPTUser:async()=>account.email?{email:account.email}:null},
    "life-store":{getLifeBindings:()=>({DB,MEDIA})},
    "advanced-store":{ensureAdvancedSchema:async()=>{}},
    "intelligence-store":{ensureIntelligenceSchema:async()=>{}},
    "event-history":{addAuditLog:async()=>{},addLifeEventVersion:async()=>{},readLifeEvent:async()=>null},
    "large-backup.mjs":largeBackup,
    "mobile-actions.mjs":mobileActions,"mobile-content.mjs":mobileContent,"mobile-desk.mjs":mobileDesk,
    "private-vault":vault,
    "review/route":{buildReview:async(db,range)=>{
      calls.push({range});
      return {overview:{eventCount:3,activeDays:1,photoCount:1,scheduleCount:4,completedSchedules:2,
        plannedMinutes:30,actualMinutes:27,milestoneCount:0,finance:98765},
        trend:[{month:"2026-12",events:3,title:"PRIVATE_TEXT"}],narrative:"PRIVATE_TEXT"};
    }},
    "ai-provider":{generateProviderText:async(options)=>{calls.push({ai:options});return {text:"整理汇总"};}},
  };
  const route=key=>load("app/api/"+key+"/route.ts",deps);
  const backup=route("backup");
  deps["../route"]=backup;
  const request=(path,body,headers={},method=body===undefined?"GET":"POST")=>{
    const json=body!==undefined && !(body instanceof FormData);
    return new Request(base+"/api/"+path,{method,headers:{
      origin:base,"oai-authenticated-user-id":account.id,"oai-authenticated-user-email":account.email,
      ...(json?{"content-type":"application/json"}:{}),...headers,
    },body:json?JSON.stringify(body):body});
  };
  const desk=route("mobile-desk");
  const call=(operation,data={},grant="",headers={},overrides={})=>desk.POST(request("mobile-desk",{
    operation,expectedAccount:account.email,data,grant,...overrides
  },headers));
  const transfer=(file,previewStamp,headers={},strategy="skip")=>{
    const form=new FormData();
    form.set("action",previewStamp?"restore":"preview");form.set("backup",file);
    if(previewStamp){
      form.set("confirmation","RESTORE");form.set("previewStamp",previewStamp);form.set("strategy",strategy);
    }
    return backup.POST(request("backup",form,headers));
  };
  const mobileHeaders=()=>({"x-rcy-account":encodeURIComponent(account.email)});
  return {DB,MEDIA,blobs,account,calls,vault,backup,call,request,transfer,mobileHeaders,
    snapshot:route("backup/snapshot"),vaultRoute:route("private-vault"),mobile:route("mobile")};
}
