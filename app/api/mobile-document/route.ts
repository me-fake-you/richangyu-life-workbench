import {getChatGPTUser} from "../../chatgpt-auth";
import {ensureFinanceSchema} from "../../../lib/finance-store";
import {getLifeBindings} from "../../../lib/life-store";
import {contentRevision} from "../../../lib/mobile-content.mjs";

export const dynamic="force-dynamic";
export async function GET(request:Request) {
  const failure=(status:number)=>Response.json({error:"无法读取该票据，请重新核对。"},{status,headers:{"cache-control":"private, no-store"}});
  try{
    const url=new URL(request.url);
    const actor=await getChatGPTUser();
    if(!actor?.email || request.headers.get("x-rcy-account")!==encodeURIComponent(actor.email) ||
       request.headers.get("sec-fetch-site")==="cross-site" ||
       (request.headers.has("origin")&&request.headers.get("origin")!==url.origin))return failure(403);
    const id=url.searchParams.get("id"),revision=url.searchParams.get("revision");
    if(!id||!/^[A-Za-z0-9_-]{1,100}$/.test(id)||!revision||!/^[0-9a-f]{64}$/.test(revision)||Array.from(url.searchParams.keys()).length!==2)return failure(422);
    await ensureFinanceSchema();
    const {DB,MEDIA}=getLifeBindings();
    const row=await DB.prepare("SELECT * FROM finance_documents WHERE id=?").bind(id).first<{content_type:string;object_key:string;size:number}>();
    if(!row||await contentRevision(row)!==revision)return failure(409);
    if(!["image/jpeg","image/webp","image/png","application/pdf"].includes(row.content_type))return failure(415);
    const obj=await MEDIA.get(row.object_key);
    if(!obj||obj.size!==row.size)return failure(404);
    return new Response(obj.body,{headers:{"content-type":row.content_type,"content-disposition":"attachment","cache-control":"private, no-store","x-content-type-options":"nosniff","content-length":String(obj.size)}});
  }catch{return failure(503);}
}
