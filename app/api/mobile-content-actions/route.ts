import { getChatGPTUser } from "../../chatgpt-auth";
import { ensureAdvancedSchema } from "../../../lib/advanced-store";
import { ensureFinanceSchema } from "../../../lib/finance-store";
import { getLifeBindings } from "../../../lib/life-store";
import { MobileActionError, readMobileInput } from "../../../lib/mobile-actions.mjs";
import { applyContent } from "../../../lib/mobile-content.mjs";
export const dynamic="force-dynamic";
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"cache-control":"private, no-store","x-content-type-options":"nosniff"}});
async function input(request:Request){
 if((request.headers.get("content-type")||"").split(";")[0].trim()==="application/json")return {command:await readMobileInput(request),photo:null};
 if(!(request.headers.get("content-type")||"").startsWith("multipart/form-data;"))throw new MobileActionError(415,"仅支持JSON或照片表单。");
 const limit=557056;
  const declared=request.headers.get("content-length");
  if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit))throw new MobileActionError(413,"照片表单过大。");
  const reader=request.body?.getReader();
  if(!reader)throw new MobileActionError(422,"缺少照片表单。");
  // Use one bounded buffer, even for a chunked transfer with no declared size.
  // Return the response on overflow. The HTTP runtime owns the unfinished request
  // and may still be flushing a multipart boundary when we release our reader.
  const bytes=new Uint8Array(limit);
  let size=0;
  try {
   for(;;){
    const chunk=await reader.read();
    if(chunk.done)break;
    if(chunk.value.byteLength>limit-size)throw new MobileActionError(413,"照片表单过大。");
    bytes.set(chunk.value,size);
    size+=chunk.value.byteLength;
   }
  } finally {reader.releaseLock();}
  let form:FormData;
  try {
   form=await new Request(request.url,{method:"POST",headers:{"content-type":request.headers.get("content-type")!},body:bytes.subarray(0,size)}).formData();
  } catch {throw new MobileActionError(422,"照片表单不完整，请重新选择照片。");}
  const raw=form.get("command");
  const photo=form.get("photo");
  if(Array.from(form.keys()).length!==2||typeof raw!=="string"||!(photo instanceof File))throw new MobileActionError(422,"照片表单字段无效。");
  if(new TextEncoder().encode(raw).length>30000)throw new MobileActionError(413,"照片说明过长。");
  if(photo.size>524288)throw new MobileActionError(413,"优化后的照片不能超过 512 KB。");
  if(photo.type!=="image/jpeg"||!photo.size)throw new MobileActionError(422,"照片格式无效。");
  let command;
  try {command=JSON.parse(raw);}catch{throw new MobileActionError(422,"照片说明格式无效。");}
  return {command,photo:new Uint8Array(await photo.arrayBuffer())};
}
export async function POST(request:Request){try{
 const user=await getChatGPTUser();if(!user)return json({error:"请重新授权。"},401);
 const url=new URL(request.url);
 if(url.pathname!=="/api/mobile-content-actions"||url.search||url.hash||request.headers.get("origin")!==url.origin||request.headers.get("sec-fetch-site")==="cross-site")return json({error:"只允许同源操作。"},403);
 const {command,photo}=await input(request);
 if(!command||typeof command!=="object"||Array.isArray(command)||Object.keys(command).some(k=>!["requestId","action","payload","expectedAccount"].includes(k)))return json({error:"提交字段无效。"},422);
 if(command.expectedAccount!==user.email)return json({error:"账号已变化，请重新读取。"},409);
 if(photo&&command.action!=="photo.create"&&command.action!=="receipt.create")return json({error:"照片只能用于明确的上传操作。"},422);
 if(command.action==="receipt.create")await ensureFinanceSchema();else await ensureAdvancedSchema();const {DB,MEDIA}=getLifeBindings();
 return json({...await applyContent(DB,MEDIA,user.email,{requestId:command.requestId,action:command.action,payload:command.payload},photo),user:{email:user.email}});
}catch(error){return error instanceof MobileActionError?json({error:error.message},error.status):json({error:"提交结果尚不确定，请核对原编号，不要另建一笔。"},503);}}
