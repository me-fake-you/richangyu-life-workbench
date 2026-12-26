import test from "node:test";
import assert from "node:assert/strict";
import {fixture} from "./helpers/workbench-routes.mjs";

test("Browser cookie and Android grant are time-limited, account-specific and non-interchangeable",async()=>{
  const f=fixture();
  const response=await f.vaultRoute.POST(f.request("private-vault",{action:"setup",pin:"202404"}));
  assert.equal(response.status,200);
  const set=response.headers.get("set-cookie");
  assert.match(set,/HttpOnly; SameSite=Strict/);assert.match(set,/Secure/);
  const cookie=set.split(";")[0];
  const unlocked=(value,headers={})=>f.vault.isPrivateVaultUnlocked(f.request("private-vault",undefined,{cookie:value,...headers}),f.DB);
  assert.equal(await unlocked(cookie),true);
  assert.equal(await unlocked(cookie,{"oai-authenticated-user-id":"second"}),false);
  assert.equal(await unlocked(cookie+".junk"),false);
  assert.equal(await unlocked(cookie.split("=")[0]+"=%"),false);
  const grantResult=await f.call("vault.unlock",{pin:"202404",setup:false});
  assert.equal(grantResult.status,200);
  const {value:{grant,expires}}=await grantResult.json();
  assert.ok(expires<=Date.now()+300000);
  assert.equal((await f.call("vault.page",{page:0,trash:false},grant)).status,200);
  assert.equal((await f.call("vault.page",{page:0,trash:false},grant,{"oai-authenticated-user-id":"other"})).status,423);
  assert.equal((await f.call("vault.page",{page:0,trash:false},"",{cookie})).status,423);
  assert.equal(await unlocked(cookie.split("=")[0]+"="+grant),false);
  const url="backup?format=json&includePrivate=true";
  const get=headers=>f.backup.GET(f.request(url,undefined,headers));
  assert.equal((await get({cookie})).status,200);
  assert.equal((await get({cookie,...f.mobileHeaders()})).status,403);
  const backup=await get({...f.mobileHeaders(),"x-rcy-grant":grant});
  assert.equal(backup.status,200);
  assert.doesNotMatch(JSON.stringify(await backup.json()),/credential_hash|vault_attempts_v1|private_vault_settings/);
  const clock=Date.now;
  try{
    Date.now=()=>expires;
    assert.equal((await f.call("vault.page",{page:0,trash:false},grant)).status,423);
    Date.now=()=>expires+86400000;
    assert.equal(await unlocked(cookie),false);
  }finally{Date.now=clock;}
});
test("Independent PIN rejects replacement, limits simultaneous failures, and allows a retry after the window",async()=>{
  const f=fixture();
  const login=(pin,setup=false)=>f.vault.guardedVaultLogin(f.DB,f.account.id,pin,setup);
  assert.equal((await login("000",true)).status,422);
  assert.equal((await login("102030",true)).status,200);
  assert.equal((await login("991199",true)).status,409);
  const attempts=await Promise.all(Array.from({length:7},()=>login("123123")));
  assert.equal(attempts.filter(a=>a.status===403).length,5);
  assert.equal(attempts.filter(a=>a.status===429).length,2);
  assert.equal((await login("102030")).status,429);
  f.DB.sqlite.exec("UPDATE vault_attempts_v1 SET started=started-300001");
  assert.equal((await login("102030")).status,200);
});
test("No third-party calls for local review. Optional AI receives only a whitelisted numerical summary",async()=>{
  const f=fixture();
  const range={start:"2026-11-01",end:"2026-12-01"};
  const local=await f.call("review.preview",{...range,ai:false});
  assert.equal(local.status,200);
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].range.includeFinance,false);
  assert.equal((await f.call("review.preview",{...range,ai:true})).status,200);
  const sent=f.calls.filter(c=>c.ai);
  assert.equal(sent.length,1);
  const prompt=sent[0].ai.prompt;
  assert.doesNotMatch(prompt,/PRIVATE_TEXT|98765|finance|owner@|title/);
  assert.equal(JSON.parse(prompt).stats.eventCount,3);
  assert.deepEqual(JSON.parse(prompt).series,[{month:"2026-12",events:3}]);
  assert.equal((await f.call("review.preview",{...range,ai:true},"",{origin:"https://other.example"})).status,403);
  assert.equal((await f.call("review.preview",{...range,ai:true},"",{}, {expectedAccount:"other"})).status,409);
  assert.equal(f.calls.filter(c=>c.ai).length,1);
});
test("Mobile home rejects a changed account, bad dates and cross-origin requests, preserving older compatible clients",async()=>{
  const f=fixture(),post=(body,headers)=>f.mobile.POST(f.request("mobile",body,headers));
  const body={action:"schedule.create",title:"阅读",startAt:"2026-11-01T14:00:00+08:00",endAt:"2026-11-01T15:00:00+08:00"};
  assert.equal((await post(body,{origin:"https://other.example"})).status,403);
  assert.equal((await post({...body,expectedAccount:"other@example.com"})).status,409);
  assert.equal((await post({...body,endAt:body.startAt})).status,422);
  assert.equal((await post({action:"event.create",title:"entry",happenedAt:"invalid"})).status,422);
  assert.equal(f.DB.sqlite.prepare("SELECT count(*) n FROM schedule_events").get().n,0);
  assert.equal((await post({...body,expectedAccount:f.account.email})).status,201);
  assert.equal((await post({action:"inbox.create",content:"legacy"})).status,201);
  f.account.email="";
  assert.equal((await post(body)).status,401);
});

test("Invalid mobile requests produce safe errors before writing",async()=>{
  const f=fixture(), post=(b,h)=>f.mobile.POST(f.request("mobile",b,h));
  const valid={action:"inbox.create",content:"text"};
  assert.equal((await post(valid,{"content-type":"text/plain"})).status,415);
  for (const b of [null,[],false,1,{...valid,content:{bad:true}}]) assert.equal((await post(b)).status,400);
  const broken=new Request(f.request("mobile",valid),{body:"{"});
  assert.equal((await f.mobile.POST(broken)).status,400);
  assert.equal((await post({...valid,content:"字".repeat(23000)})).status,413);
  assert.equal(f.DB.sqlite.prepare("SELECT count(*) n FROM inbox_items").get().n,0);
  f.DB.sqlite.exec("DROP TABLE inbox_items");
  const failed=await post(valid);
  assert.equal(failed.status,503);
  assert.doesNotMatch(await failed.text(),/inbox_items|sqlite|D1_ERROR/i);
});
