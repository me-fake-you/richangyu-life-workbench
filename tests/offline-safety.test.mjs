import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
const origin = "https://example.com";
function worker() {
  const handlers = {}, buckets = new Map();
  const caches = {
    keys: async () => [...buckets.keys()],
    delete: async name => buckets.delete(name),
    async open(name) {
      if (!buckets.has(name)) buckets.set(name, new Map());
      const bucket = buckets.get(name);
      return {
        put: async (key,value) => bucket.set(key.url || key, value),
        match: async key => bucket.get(key.url || key)?.clone(),
        delete: async key => bucket.delete(key.url || key),
      };
    },
  };
  const self = {
    location: {origin}, clients: {claim:async()=>{}},
    addEventListener: (name,fn)=> {handlers[name]=fn;},
  };
  let online=false;
  runInNewContext(source, {
    self, caches, URL, Response,
    fetch:async () => {
      if (!online) throw new Error("offline");
      return online.clone();
    },
  });
  const navigate=(path, options={})=>{
    let response;
    handlers.fetch({request:{
      url:new URL(path,origin).href, mode:"navigate", method:"GET", headers:new Headers(), ...options,
    }, respondWith:result=>{response=result;}});
    return response;
  };
  return {navigate, caches, set:response=>{online=response;}, activate:()=>new Promise(resolve=>handlers.activate({waitUntil:resolve}))};
}
test("Shell migration preserves device identity, removes outdated shell only and never catches authentication or media",async()=>{
  const {navigate,caches,activate}=worker();
  const key="/__richangyu_device_id__";
  const old=await caches.open("richangyu-safe-shell-v4");
  await old.put(key,new Response("device-a"));
  await old.put("/",new Response("stale"));
  await caches.open("other-app");
  await activate();
  assert.deepEqual(await caches.keys(),["other-app","richangyu-safe-shell-v5"]);
  const active=await caches.open("richangyu-safe-shell-v5");
  assert.equal(await (await active.match(key)).text(),"device-a");
  assert.equal(await active.match("/"),undefined);
  for (const path of ["/mobile-connect","/callback","/signin-with-chatgpt","/api/mobile","/api/media/abc","/?code=secret","/api/backup?format=tar","https://other.example/"]) {
    assert.equal(navigate(path),undefined);
    assert.equal(navigate(path,{mode:"no-cors",destination:"image"}),undefined);
  }
});
test("Offline shell does not retain private HTML or login redirects",async()=>{
  const {navigate,caches,set}=worker();
  const cache=await caches.open("richangyu-safe-shell-v5");
  await cache.put("/offline.html",new Response("offline"));
  const html=(text,policy)=>new Response(text,{headers:{"content-type":"text/html","cache-control":policy}});
  set(html("private","private, no-store"));
  assert.equal(await (await navigate("/")).text(),"private");
  set(false);assert.equal(await (await navigate("/")).text(),"offline");
  set(html("safe","public"));await navigate("/");
  set(false);assert.equal(await (await navigate("/")).text(),"safe");
  set(new Response(null,{status:401}));await navigate("/");
  set(false);assert.equal(await (await navigate("/")).text(),"offline");
});
