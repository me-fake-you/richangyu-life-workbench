import { getChatGPTUser } from "../../chatgpt-auth";
import { getLifeBindings } from "../../../lib/life-store";
import { ensureIntelligenceSchema } from "../../../lib/intelligence-store";
import { MobileActionError, readMobileInput } from "../../../lib/mobile-actions.mjs";
import { applyDesk, privatePage, readDesk } from "../../../lib/mobile-desk.mjs";
import { getVaultSettings, issueMobileGrant, acceptsMobileGrant, guardedVaultLogin } from "../../../lib/private-vault";
import { buildReview } from "../review/route";
import { generateProviderText } from "../../../lib/ai-provider";

export const dynamic="force-dynamic";
const json=(body:unknown,status=200)=> Response.json(body,{status,headers:{
  "cache-control":"private, no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer",
}});
function only(value:Record<string,unknown>,keys:string[]){
  if(!value || typeof value!=="object" || Array.isArray(value) || Object.keys(value).some(k=>!keys.includes(k)) || keys.some(k=>!Object.hasOwn(value,k)))
    throw new MobileActionError(422,"提交字段无效。");
}
function checkedDate(value:unknown){
  if(typeof value!=="string"||!/^20\d\d-\d\d-\d\d$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)
    throw new MobileActionError(422,"日期格式无效。");
  return value;
}

export async function POST(request:Request) {
  try {
    const user=await getChatGPTUser();
    if(!user?.email)return json({error:"请重新连接工作台。"},401);
    const url=new URL(request.url);
    if(url.pathname!=="/api/mobile-desk"||url.search||url.hash||request.headers.get("origin")!==url.origin||request.headers.get("sec-fetch-site")==="cross-site")
      return json({error:"只允许同源操作。"},403);
    const input=await readMobileInput(request);
    only(input,["expectedAccount","operation","data","grant"]);
    if(input.expectedAccount!==user.email)return json({error:"账号已经切换，请重新连接。"},409);
    if(typeof input.grant!=="string"||input.grant.length>128||!input.data||typeof input.data!=="object"||Array.isArray(input.data))
      return json({error:"请求格式无效。"},422);
    const {operation,data,grant}=input;
    const actor=request.headers.get("oai-authenticated-user-id")||user.email;
    const reply=(value:unknown)=>json({schemaVersion:1,user:{email:user.email},operation,value});
    await ensureIntelligenceSchema();
    const {DB}=getLifeBindings();
    if(operation==="page")return reply(await readDesk(DB,data));
    if(operation==="vault.state"){
      only(data,[]);
      return reply({configured:!!await getVaultSettings(DB)});
    }
    if(operation==="vault.unlock"){
      only(data,["pin","setup"]);
      if(typeof data.setup!=="boolean"||typeof data.pin!=="string")return json({error:"独立密码格式无效。"},422);
      const r=await guardedVaultLogin(DB,actor,data.pin,data.setup);
      if(r.status!==200)return json({error:r.error},r.status);
      return reply(await issueMobileGrant(r.verified,actor));
    }
    if(operation==="vault.page" || (operation==="command" && String(data.action).startsWith("vault."))) {
      if(!await acceptsMobileGrant(DB,actor,grant))return json({error:"私密空间已锁定，请重新解锁。"},423);
      if(operation==="vault.page")return reply(await privatePage(DB,data));
    }
    if(operation==="command")return reply(await applyDesk(DB,actor,data));
    if(operation==="review.preview"){
      only(data,["start","end","ai"]);
      const start=checkedDate(data.start),end=checkedDate(data.end);
      if(start>end||Date.parse(end)-Date.parse(start)>365*86400000||typeof data.ai!=="boolean")return json({error:"请选择最多 366 天的有效范围。"},422);
      const report=await buildReview(DB,{startDate:start,endDate:end,timezoneOffset:-480,includeFinance:false});
      const {eventCount,activeDays,photoCount,scheduleCount,completedSchedules,plannedMinutes,actualMinutes,milestoneCount}=report.overview;
      const stats={eventCount,activeDays,photoCount,scheduleCount,completedSchedules,plannedMinutes,actualMinutes,milestoneCount};
      const series=report.trend.map(({month,events})=>({month,events}));
      const summary=[report.narrative,...series.map(m=>m.month+"  "+m.events+" 条记录")].join("\n");
      if(!data.ai)return reply({stats,series,content:summary,provider:"local"});
      // Only aggregate counts are sent for this optional, user-confirmed request.
      const answer=await generateProviderText({
        signal:AbortSignal.timeout(45000),
        system:"请写中文周期回顾，分为实际进展、时间分配、下一步。只能使用给定的汇总数字，明确不确定性，不编造个人经历。",
        prompt:JSON.stringify({start,end,stats,series})
      }).catch(()=>null);
      if(!answer?.text?.trim())return json({error:"AI 暂不可用。可以选择本地回顾，没有保存内容。"},503);
      return reply({stats,series,content:answer.text.trim().slice(0,5800),provider:"ai-edited"});
    }
    if(operation==="backup.history"){
      only(data,[]);
      const history=await DB.prepare("SELECT operation_type AS kind, scope,status,row_count AS rows,file_count AS files,created_at AS createdAt FROM backup_operations ORDER BY created_at DESC LIMIT 20").all();
      return reply({history:history.results,configured:!!await getVaultSettings(DB)});
    }
    return json({error:"该操作尚未支持。"},422);
  }catch(error){
    if(error instanceof MobileActionError)return json({error:error.message},error.status);
    return json({error:"操作未确认，请检查网络后核对。"},503);
  }
}
