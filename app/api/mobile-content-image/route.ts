import { getChatGPTUser } from "../../chatgpt-auth";
import { ensureAdvancedSchema } from "../../../lib/advanced-store";
import { getLifeBindings } from "../../../lib/life-store";
import { MobileActionError } from "../../../lib/mobile-actions.mjs";
import { imageOptions, readContentImage } from "../../../lib/mobile-content.mjs";
export const dynamic="force-dynamic";
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"cache-control":"private, no-store","x-content-type-options":"nosniff"}});
export async function GET(request:Request){try{
 const user=await getChatGPTUser();if(!user)return json({error:"请重新授权。"},401);
 const url=new URL(request.url);
 if(url.pathname!=="/api/mobile-content-image"||request.headers.get("sec-fetch-site")==="cross-site"||(request.headers.has("origin")&&request.headers.get("origin")!==url.origin))return json({error:"只允许同源读取。"},403);
 const options=imageOptions(url.searchParams);await ensureAdvancedSchema();const {DB,MEDIA}=getLifeBindings();
 return json({...await readContentImage(DB,MEDIA,options),user:{email:user.email}});
}catch(error){return error instanceof MobileActionError?json({error:error.message},error.status):json({error:"照片读取中断，未显示不完整图片。"},503);}}
