import { MobileActionError } from "./mobile-actions.mjs";
import { contentHash, contentRevision, ensureContentSchema } from "./mobile-content.mjs";

const stop = (message, code = 422) => { throw new MobileActionError(code, message); };
const stale = () => stop("内容或关联项已变动，请刷新核对。没有覆盖新数据。", 409);
const record = v => v !== null && typeof v === "object" && !Array.isArray(v);
const exact = (v, names) => {
  if (!record(v) || Object.keys(v).length !== names.length || !names.every(k => Object.hasOwn(v, k)))
    stop("请核对表单的字段。");
};
const stable = v => Array.isArray(v) ? v.map(stable) : record(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k,stable(v[k])])) : v;
const validKey = v => typeof v === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(v);
const key = v => validKey(v) ? v : stop("编号无效。");
const label = (v, max = 160, required = true) => {
  if (typeof v !== "string" || v.length > max || (required && !v.trim()) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v)) stop("必填项不能为空，文字请控制在 " + max + " 字以内。");
  return v.trim();
};
const oneOf = (v, list) => list.includes(v) ? v : stop("请选择列表内的选项。");
const clip = (v, n = 500) => String(v ?? "").slice(0,n);
const money = v => {
  if (typeof v !== "string" || !/^(0|[1-9]\d{0,8})(\.\d{1,2})?$/.test(v) || Number(v) <= 0)
    stop("金额要大于 0，最多保留两位小数。");
  return Math.round(Number(v)*100);
};
const day = v => {
  if (typeof v !== "string" || !/^(20\d{2}|2100)-\d\d-\d\d$/.test(v) || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0,10) !== v) stop("请输入有效日期，例如 2026-12-26。");
  return v;
};
export function deskDay(value, exclusiveEnd = false) {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const stamp = Date.parse(value);
  if (!Number.isFinite(stamp)) return "";
  const local = stamp + 8 * 3600000;
  const inclusive = exclusiveEnd && local % 86400000 === 0 ? local - 1 : local;
  return new Date(inclusive).toISOString().slice(0,10);
}
const midnight = v => new Date(day(v)+"T00:00:00+08:00").toISOString();
const link = v => {
  if (!v) return "";
  const value = label(v,1200);
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "https:" && !parsed.username && !parsed.password && parsed.hostname) return value;
  } catch { /* Show the same validation error for unsupported URLs. */ }
  stop("链接需为 HTTPS 网址。");
};
const safeLink = v => { try { return link(v); } catch { return ""; } };
const rows = result => {
  if (!result || result.success === false || !Array.isArray(result.results)) throw new Error("Unreadable page");
  return result.results;
};
const pageSize = 15;
const specs = {
  news: ["feed_items","is_ignored=0","is_favorite DESC, COALESCE(published_at,created_at) DESC",["title","summary","source_name"]],
  hidden: ["feed_items","is_ignored=1","updated_at DESC",["title","summary","source_name"]],
  papers: ["research_papers","1","updated_at DESC",["title","authors","note","venue"]],
  jobs: ["job_postings","1","favorite DESC, updated_at DESC",["title","region","note"]],
  summaries: ["generated_summaries","1","period_end DESC,updated_at DESC",["title","content"]],
  relations: ["tasks","1","updated_at DESC",["title","description"]],
  goalTools: ["projects","1","updated_at DESC",["title","description"]],
  ledger: ["finance_transactions","deleted_at IS NULL","occurred_at DESC",["category","type","note"]],
  rules: ["recurring_transactions","1","enabled DESC, next_at ASC",["title","category"]],
  receipts: ["finance_documents","1","created_at DESC",["kind","filename"]],
  inbox: ["inbox_items","1","created_at DESC",["content","status"]],
  stories: ["photo_stories","1","period_end DESC",["title","content"]],
};
export const deskSections = Object.freeze(Object.keys(specs));

function present(section,r) {
  const base = { id:r.id };
  switch(section) {
    case "news": case "hidden":
      return {...base,title:r.title,sub:[r.source_name,r.read_status,r.is_favorite?"已收藏":"",r.official_confirmed?"官方已确认":r.event_status].filter(Boolean).join(" · "),
        body:[r.summary,r.importance,r.unconfirmed].filter(Boolean).join("\n\n"),url:safeLink(r.source_url),favorite:!!r.is_favorite,read:r.read_status==="已读",ignored:!!r.is_ignored};
    case "papers":
      return {...base,title:r.title,sub:[r.venue,r.reading_status].filter(Boolean).join(" · "),
        body:[r.authors,r.research_question,r.innovation,r.method,r.datasets,r.results,r.limitations,r.note].filter(Boolean).join("\n\n"),
        url:safeLink(r.paper_url),note:clip(r.note,1200),state:r.reading_status};
    case "jobs":
      return {...base,title:r.title,sub:[r.region,r.opening_status,r.favorite?"已收藏":""].filter(Boolean).join(" · "),
        body:[r.deadline_at?"截至 "+r.deadline_at:"",r.education,r.majors,r.last_change,r.note].filter(Boolean).join("\n"),
        url:safeLink(r.source_url),note:clip(r.note,1200),favorite:!!r.favorite};
    case "summaries":case "stories":
      return {...base,title:r.title,sub:[r.kind,deskDay(r.period_start)+" 至 "+deskDay(r.period_end,true),r.generated_by==="local"?"本地整理":r.generated_by].filter(Boolean).join(" · "),body:r.content};
    case "relations":
      return {...base,title:r.title,sub:[r.priority,r.status,r.due_at?deskDay(r.due_at):""].filter(Boolean).join(" · "),
        body:r.description,parent:r.parent_id||"",project:r.project_id||""};
    case "goalTools": return {...base,title:r.title,sub:r.status+" · "+r.progress+"%",body:r.description,color:r.color};
    case "ledger": return {...base,title:r.type+" ¥"+Number(r.amount).toFixed(2),sub:r.category+" · "+deskDay(r.occurred_at),body:r.note,
      type:r.type,category:r.category,amount:Number(r.amount).toFixed(2),account:r.account_id||"",linked:!!(r.work_session_id||r.receivable_id||r.split_group_id||r.recurring_transaction_id||r.related_transaction_id)};
    case "rules":return {...base,title:r.title,sub:(r.enabled?"启用":"已暂停")+" · "+r.frequency+" · ¥"+Number(r.amount).toFixed(2),
      body:r.category+" · 下次 "+deskDay(r.next_at),enabled:!!r.enabled};
    case "receipts":return {...base,title:r.filename,sub:r.kind+" · "+Math.ceil(r.size/1024)+" KB",body:deskDay(r.created_at),transaction:r.transaction_id||"",type:r.content_type,size:r.size};
    case "inbox":return {...base,title:clip(r.content,72),sub:r.status+" · "+deskDay(r.created_at),body:r.content};
    default:stop("暂不支持该列表。");
  }
}
const choices = entries => entries.slice(0,200).map(r=>({id:r.id,title:clip(r.title,100)}));
export async function readDesk(DB,input) {
  exact(input,["section","page","q"]);
  const {section,page}=input, q=label(input.q,80,false);
  if (!deskSections.includes(section)||!Number.isInteger(page)||page<0||page>999) stop("列表或页码无效。");
  const [table,where,order,search]=specs[section];
  const filter=q?" AND ("+search.map(name=>"instr(lower(COALESCE("+name+",'')),lower(?))>0").join(" OR ")+")":"";
  const args=q?search.map(()=>q):[];
  const statements=[
    DB.prepare("SELECT * FROM "+table+" WHERE "+where+filter+" ORDER BY "+order+",id DESC LIMIT 16 OFFSET ?").bind(...args,page*pageSize),
    DB.prepare("SELECT COUNT(*) AS n FROM "+table+" WHERE "+where+filter).bind(...args)
  ];
  const options={};
  if(section==="relations") {
    options.projects=statements.length;statements.push(DB.prepare("SELECT id,title FROM projects ORDER BY updated_at DESC,id LIMIT 201"));
    options.parents=statements.length;statements.push(DB.prepare("SELECT id,title FROM tasks WHERE parent_id IS NULL ORDER BY updated_at DESC,id LIMIT 201"));
  }
  if(section==="ledger"||section==="rules"){
    options.accounts=statements.length;statements.push(DB.prepare("SELECT id,name AS title FROM financial_accounts WHERE is_archived=0 ORDER BY name,id LIMIT 201"));
  }
  const result=(await DB.batch(statements)).map(rows),items=[];
  for(const r of result[0].slice(0,pageSize)){
    const item=present(section,r);
    item.title=clip(item.title,240);item.sub=clip(item.sub,500);item.body=clip(item.body,16000);
    item.revision=await contentRevision(r);
    if(item.body.length===16000)item.body+="\n（长文在此处显示前 16000 字）";
    items.push(item);
  }
  const data={section,page,items,total:Number(result[1][0].n),more:result[0].length>pageSize&&page<999,
    truncated:result[0].length>pageSize&&page===999,limitedChoices:false};
  for(const [k,index] of Object.entries(options)){
    data[k]=choices(result[index]);
    if(result[index].length>200)data.limitedChoices=true;
  }
  return data;
}

const actions = Object.freeze({
  "news.add":["title","source","url","summary"],
  "paper.add":["title","authors","url","note"],
  "news.edit":["id","revision","read","favorite","ignored"],
  "paper.edit":["id","revision","state","note"],
  "job.edit":["id","revision","favorite","note"],
  "item.task":["section","id","revision"],
  "task.link":["id","revision","parent","project"],
  "task.child":["id","revision","title","minutes"],
  "goal.color":["id","revision","color"],
  "goal.remove":["id","revision","confirm"],
  "finance.borrow":["type","amount","category","account","date","note"],
  "finance.return":["id","revision","type","amount","account","date","note"],
  "finance.split":["id","revision","parts"],
  "rule.create":["title","type","category","amount","frequency","account","date"],
  "rule.toggle":["id","revision","enabled"],
  "rule.post":["id","revision"],
  "summary.save":["title","kind","start","end","content","provider"],
  "vault.add":["title","content"],
  "vault.edit":["id","revision","title","content"],
  "vault.trash":["id","revision"],
  "vault.restore":["id","revision"]
});

export function advancePeriod(when,frequency){
  const stamp = new Date(Date.parse(when)+28800000);
  if(!Number.isFinite(stamp.getTime()))stop("原日期无法识别。");
  if(frequency==="每天" || frequency==="每周")stamp.setUTCDate(stamp.getUTCDate()+(frequency==="每天"?1:7));
  else {
    const months={"每月":1,"每季":3,"每季度":3,"每年":12};
    if(!Object.hasOwn(months,frequency))stop("无法识别这个周期。");
    const n=stamp.getUTCDate();
    stamp.setUTCDate(1);stamp.setUTCMonth(stamp.getUTCMonth()+months[frequency]);
    const last=new Date(Date.UTC(stamp.getUTCFullYear(),stamp.getUTCMonth()+1,0)).getUTCDate();
    stamp.setUTCDate(Math.min(n,last));
  }
  return new Date(stamp.getTime()-28800000).toISOString();
}

export async function applyDesk(DB,subject,body,now=Date.now()) {
  if(typeof subject!=="string"||!subject.trim()) stop("请先连接工作台。",401);
  exact(body,["requestId","action","payload","intent"]);
  const {requestId,action,payload:p,intent}=body;
  if(typeof requestId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId))stop("提交编号无效。");
  oneOf(intent,["save","status","discard"]);
  if(typeof action!=="string"||!Object.hasOwn(actions,action))stop("不支持此操作。");
  exact(p,actions[action]);
  if("id" in p)key(p.id);
  if("revision" in p&&(typeof p.revision!=="string"||!/^[0-9a-f]{64}$/.test(p.revision)))stop("缺少内容版本。");
  const owner=await contentHash("desk:v1:"+subject),digest=await contentHash(JSON.stringify(stable({action,payload:p})));
  const generated="d-"+owner.slice(0,12)+"-"+requestId;
  const at=new Date(now).toISOString();
  const nonce=crypto.randomUUID(),auth=[owner,requestId,nonce];
  await ensureContentSchema(DB);
  const read=async()=>{
    const r=await DB.prepare("SELECT payload_hash,state,entity_id FROM mobile_content_receipts_v1 WHERE owner_hash=? AND request_id=?").bind(owner,requestId).first();
    if(!r)return null;
    if(r.payload_hash!==digest)stop("这次提交的编号已用于其他内容。",409);
    if(!["applied","cancelled"].includes(r.state))stop("请重新核对回执。",503);
    return {requestId,operation:action,id:r.entity_id,state:r.state};
  };
  const prior=await read();if(prior)return prior;
  if(intent==="status")return {requestId,operation:action,id:p.id||generated,state:"not-confirmed"};
  if(intent==="discard"){
    await DB.prepare("INSERT INTO mobile_content_receipts_v1 VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner_hash,request_id) DO NOTHING").bind(owner,requestId,digest,nonce,"cancelled",p.id||generated,at).run();
    return read();
  }
  const guards=[],params=[],writes=[];
  const gate="EXISTS(SELECT 1 FROM mobile_content_receipts_v1 WHERE owner_hash=? AND request_id=? AND nonce=? AND state='applied')";
  function guard(sql,...args){guards.push("("+sql+")");params.push(...args);}
  const lookup=async (table,id,revision=null)=>{
    const r=await DB.prepare("SELECT * FROM "+table+" WHERE id=?").bind(key(id)).first();
    if(!r||revision&&await contentRevision(r)!==revision)stale();
    const keys=Object.keys(r);
    if(keys.some(k=>!/^[a-z_][a-z0-9_]*$/.test(k)))stop("数据表结构不支持。",409);
    guard("EXISTS (SELECT 1 FROM "+table+" WHERE "+keys.map(k=>'"'+k+'" IS ?').join(" AND ")+")",...keys.map(k=>r[k]));
    return r;
  };
  const target=(table)=>lookup(table,p.id,p.revision);
  const insert=(table,values)=>{
    const keys=Object.keys(values);
    const sql="INSERT INTO "+table+" ("+keys.join(",")+") SELECT "+keys.map(()=>"?").join(",")+" WHERE "+gate;
    writes.push(DB.prepare(sql).bind(...Object.values(values),...auth));
  };
  const update=(table,id,values)=>{
    const sql="UPDATE "+table+" SET "+Object.keys(values).map(k=>k+"=?").join(",")+" WHERE id=? AND "+gate;
    writes.push(DB.prepare(sql).bind(...Object.values(values),id,...auth));
  };
  const validAccount=async value=>{
    const row=await lookup("financial_accounts",value);if(row.is_archived)stop("账户已归档，请选择可用账户。",409);return value;
  };
  const flag=v=>oneOf(v,[true,false])?1:0;
  let entity=p.id||generated;
  switch(action){
    case "news.add":
      insert("feed_items",{id:generated,title:label(p.title),source_name:label(p.source,100,false),source_url:link(label(p.url,1200,false)),summary:label(p.summary,3000,false),published_at:at,updated_at:at});
      break;
    case "paper.add":
      insert("research_papers",{id:generated,title:label(p.title,300),authors:label(p.authors,500,false),paper_url:link(label(p.url,1200,false)),note:label(p.note,1200,false),reading_status:"待读",updated_at:at});
      break;
    case "news.edit":{
      const item=await target("feed_items");
      update("feed_items",p.id,{is_favorite:flag(p.favorite),is_ignored:flag(p.ignored),read_status:oneOf(p.read,[true,false])?"已读":item.read_status==="已读"?"未读":item.read_status,updated_at:at});break;
    }
    case "paper.edit":{
      const item=await target("research_papers");
      if((item.note||"").length>1200)stop("原笔记超过手机编辑长度，请到网页编辑以保留全文。");
      update("research_papers",p.id,{note:label(p.note,1200,false),reading_status:oneOf(p.state,["待读","准备阅读","阅读中","已读","已精读","已复现","暂不阅读",item.reading_status]),updated_at:at});break;
    }
    case "job.edit":{
      const item=await target("job_postings");
      if((item.note||"").length>1200)stop("原备注较长，请到网页编辑。");
      update("job_postings",p.id,{favorite:flag(p.favorite),note:label(p.note,1200,false),updated_at:at});break;
    }
    case "item.task":{
      const section=oneOf(p.section,["news","papers","jobs","inbox"]);
      const r=await target(specs[section][0]);
      const item=present(section,r);
      insert("tasks",{id:generated,title:clip(item.title,160),description:clip([item.url,item.body].filter(Boolean).join("\n"),2500),priority:"P2",status:"收件箱",created_at:at,updated_at:at});
      if(section==="inbox")update("inbox_items",r.id,{status:"已整理"});
      if(section==="news")update("feed_items",r.id,{read_status:"准备阅读",updated_at:at});
      entity=generated;break;
    }
    case "task.link":{
      const r=await target("tasks");
      if(p.project!=="")await lookup("projects",p.project);
      if(p.parent!==""){
        if(p.parent===r.id)stop("不能把自己选作上级任务。");
        const parent=await lookup("tasks",p.parent);
        if(parent.parent_id)stop("请选择顶层任务作为上级。");
        guard("NOT EXISTS(SELECT 1 FROM tasks WHERE parent_id=?)",r.id);
      }
      update("tasks",r.id,{parent_id:p.parent||null,project_id:p.project||null,updated_at:at});break;
    }
    case "task.child":{
      const r=await target("tasks");
      if(r.parent_id)stop("请选择顶层任务来添加子任务。");
      if(!Number.isInteger(p.minutes)||p.minutes<1||p.minutes>1440)stop("预计时长应为 1 到 1440 分钟。");
      insert("tasks",{id:generated,parent_id:r.id,project_id:r.project_id,title:label(p.title),priority:"P2",status:"收件箱",planned_minutes:p.minutes,created_at:at,updated_at:at});entity=generated;break;
    }
    case "goal.color":
      await target("projects");
      if(typeof p.color!=="string"||!/^#[0-9a-fA-F]{6}$/.test(p.color))stop("颜色格式不正确。");
      update("projects",p.id,{color:p.color,updated_at:at});break;
    case "goal.remove":{
      const r=await target("projects");
      if(p.confirm!==r.title)stop("请完整输入目标名称。");
      for(const t of ["tasks","milestones"]){
        if(await DB.prepare("SELECT 1 FROM "+t+" WHERE project_id=? LIMIT 1").bind(r.id).first())stop("此目标仍有关联项。请先处理任务与里程碑，或保留目标。",409);
        guard("NOT EXISTS(SELECT 1 FROM "+t+" WHERE project_id=?)",r.id);
      }
      writes.push(DB.prepare("DELETE FROM projects WHERE id=? AND "+gate).bind(r.id,...auth));break;
    }
    case "finance.borrow":{
      const type=oneOf(p.type,["借入","借出","预付款","应付"]);
      insert("finance_transactions",{id:generated,type,amount:money(p.amount)/100,category:label(p.category,60),account_id:await validAccount(p.account),occurred_at:midnight(p.date),note:label(p.note,1000,false),is_private:1});break;
    }
    case "finance.return":{
      const r=await target("finance_transactions");
      if(r.deleted_at||!["支出","预付款","应付"].includes(r.type)||r.work_session_id||r.receivable_id||r.related_transaction_id)stop("请选择可单独退款或报销的支出。");
      const type=oneOf(p.type,["退款","报销"]),cents=money(p.amount);
      const sum="SELECT COALESCE(SUM(ROUND(amount*100)),0) AS n FROM finance_transactions WHERE related_transaction_id=? AND type IN ('退款','报销') AND deleted_at IS NULL";
      const paid=Number((await DB.prepare(sum).bind(r.id).first()).n);
      if(cents+paid>Math.round(r.amount*100))stop("退款和报销合计不能超过原金额。",409);
      guard("("+sum+")=?",r.id,paid);
      insert("finance_transactions",{id:generated,type,amount:cents/100,category:r.category,account_id:await validAccount(p.account),project:r.project,side_hustle_project_id:r.side_hustle_project_id,related_transaction_id:r.id,occurred_at:midnight(p.date),note:label(p.note,1000,false),is_private:1});entity=generated;break;
    }
    case "finance.split":{
      const r=await target("finance_transactions");
      if(!["收入","支出"].includes(r.type)||r.deleted_at||r.receivable_id||r.work_session_id||r.related_transaction_id||r.split_group_id||r.recurring_transaction_id||r.side_hustle_project_id||r.transfer_account_id)stop("仅支持拆分未关联的收入或支出。");
      if(!Array.isArray(p.parts)||p.parts.length<2||p.parts.length>20)stop("请填写 2 至 20 项。");
      if(r.account_id)await validAccount(r.account_id);
      guard("NOT EXISTS(SELECT 1 FROM finance_transactions WHERE related_transaction_id=?)",p.id);
      guard("NOT EXISTS(SELECT 1 FROM settlements WHERE transaction_id=?)",p.id);
      guard("NOT EXISTS(SELECT 1 FROM finance_documents WHERE transaction_id=?)",p.id);
      let sum=0;
      p.parts.forEach((part,i)=>{
        exact(part,["amount","category"]);const cents=money(part.amount);sum+=cents;
        insert("finance_transactions",{id:generated+"-"+i,type:r.type,amount:cents/100,category:label(part.category,60),account_id:r.account_id,project:r.project,split_group_id:generated,occurred_at:r.occurred_at,note:r.note,is_private:r.is_private});
      });
      if(sum!==Math.round(r.amount*100))stop("拆分金额合计必须等于原金额。");
      update("finance_transactions",r.id,{deleted_at:at,updated_at:at});break;
    }
    case "rule.create":
      insert("recurring_transactions",{id:generated,title:label(p.title),type:oneOf(p.type,["收入","支出"]),amount:money(p.amount)/100,category:label(p.category,60),account_id:await validAccount(p.account),frequency:oneOf(p.frequency,["每天","每周","每月","每年"]),next_at:midnight(p.date),enabled:1});break;
    case "rule.toggle":
      await target("recurring_transactions");update("recurring_transactions",p.id,{enabled:flag(p.enabled)});break;
    case "rule.post":{
      const r=await target("recurring_transactions");
      if(!r.enabled||Date.parse(r.next_at)>now||!Number.isFinite(Date.parse(r.next_at)))stop("这条规则已暂停或还未到期。");
      if(!Number.isFinite(r.amount)||r.amount<=0)stop("周期金额无效。");
      const account=await validAccount(r.account_id);
      guard("NOT EXISTS(SELECT 1 FROM finance_transactions WHERE recurring_transaction_id=? AND occurred_at=? AND deleted_at IS NULL)",r.id,r.next_at);
      insert("finance_transactions",{id:generated,type:oneOf(r.type,["收入","支出"]),amount:r.amount,category:r.category,account_id:account,recurring_transaction_id:r.id,occurred_at:r.next_at,note:r.title,is_private:1});
      update("recurring_transactions",r.id,{next_at:advancePeriod(r.next_at,r.frequency)});entity=generated;break;
    }
    case "summary.save":{
      const start=midnight(p.start),end=new Date(Date.parse(midnight(p.end))+86400000).toISOString();
      if(start>=end)stop("结束日期应不早于开始日期。");
      const kind=oneOf(p.kind,["周回顾","月回顾","季度回顾","年度回顾","自定义回顾"]);
      guard("NOT EXISTS(SELECT 1 FROM generated_summaries WHERE kind=? AND period_start=? AND period_end=?)",kind,start,end);
      insert("generated_summaries",{id:generated,title:label(p.title),kind,period_start:start,period_end:end,content:label(p.content,7500),generated_by:oneOf(p.provider,["local","manual","ai-edited"]),updated_at:at});break;
    }
    case "vault.add":case "vault.edit":case "vault.trash":case "vault.restore":{
      const fresh=action==="vault.add";
      const r=fresh?{id:generated,is_private:1,revision:0,kind:"生活",mood:"平静",energy:3,tags:"[]",person:"",place:"",project:"",record_status:"published",happened_at:at,created_at:at,deleted_at:null}:await target("life_events");
      if(r.is_private!==1||r.record_status!=="published"||(!fresh&&!!r.deleted_at!==(action==="vault.restore")))stale();
      const values={updated_at:at,revision:Number(r.revision)+1};
      if(fresh||action==="vault.edit"){values.title=label(p.title);values.content=label(p.content,6000,false);}
      else values.deleted_at=action==="vault.trash"?at:null;
      const snapshot={...r,...values};
      if(fresh)insert("life_events",snapshot);else update("life_events",r.id,values);
      insert("life_event_versions",{id:"v-"+generated,event_id:r.id,revision:snapshot.revision,snapshot_json:JSON.stringify(snapshot),change_note:"私密空间更新"});break;
    }
    default:stop("无法识别的操作。");
  }
  const claim=DB.prepare("INSERT INTO mobile_content_receipts_v1 SELECT ?,?,?,?,?,?,? WHERE "+(guards.join(" AND ")||"1=1")+" ON CONFLICT(owner_hash,request_id) DO NOTHING").bind(owner,requestId,digest,nonce,"applied",entity,at,...params);
  insert("audit_logs",{id:"desk-"+generated,action,entity_type:"mobile_desk",entity_id:entity,detail_json:'{"source":"android"}'});
  const batch=await DB.batch([claim,...writes]);
  if(batch.some(r=>r.success===false))stop("提交结果待核对。",503);
  const saved=await read();if(!saved)stale();return saved;
}

export async function privatePage(DB,params){
  exact(params,["trash","page"]);
  const {trash,page}=params;
  if(typeof trash!=="boolean"||!Number.isInteger(page)||page<0||page>999)stop("页码无效。");
  const where="is_private=1 AND record_status='published' AND deleted_at IS "+(trash?"NOT NULL":"NULL");
  const [records,total]=(await DB.batch([
    DB.prepare("SELECT * FROM life_events WHERE "+where+" ORDER BY updated_at DESC,id DESC LIMIT 16 OFFSET ?").bind(page*pageSize),
    DB.prepare("SELECT COUNT(*) AS n FROM life_events WHERE "+where)
  ])).map(rows);
  const items=[];
  for(const r of records.slice(0,pageSize))items.push({id:r.id,title:clip(r.title,200),body:clip(r.content,12000),sub:deskDay(r.happened_at),editable:r.title.length<=160&&r.content.length<=6000,revision:await contentRevision(r)});
  return {section:"vault",trash,page,items,total:total[0].n,more:records.length>pageSize&&page<999};
}
