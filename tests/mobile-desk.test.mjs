import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {database,count} from "./helpers/mobile-db.mjs";
import {deskDay,advancePeriod,applyDesk,readDesk,privatePage,deskSections} from "../lib/mobile-desk.mjs";
import {contentRevision,ensureContentSchema} from "../lib/mobile-content.mjs";

const who="test-desk@example.com", now=Date.parse("2026-12-26T12:00:00Z");
function fixture(){
  const db=database(false);
  for(const mod of ["life","advanced","finance","intelligence"]){
    const text=readFileSync(new URL("../lib/"+mod+"-store.ts",import.meta.url),"utf8");
    for(const [sql] of text.matchAll(/CREATE TABLE IF NOT EXISTS [a-z_]+ \([\s\S]*?\n\s*\)\s*(?=\x60)/g))db.sqlite.exec(sql);
  }
  db.sqlite.exec("INSERT INTO financial_accounts(id,name) VALUES('cash','现金'),('wallet','钱包'); INSERT INTO projects(id,title) VALUES('p','读完书');INSERT INTO tasks(id,title) VALUES('a','查资料'),('b','写草稿');");
  return db;
}
function command(action,payload){return {action,payload,intent:"save",requestId:crypto.randomUUID()};}
const save=(db,c)=>applyDesk(db,who,c,now);
const page=(db,section,q="",p=0)=>readDesk(db,{section,page:p,q});
const version=async(db,table,id)=>({id,revision:await contentRevision(db.sqlite.prepare("SELECT * FROM "+table+" WHERE id=?").get(id))});
const rejects=(promise,status=422)=>assert.rejects(promise,e=>e.status===status);
const addNews=()=>command("news.add",{title:"气象观测",url:"https://example.com/weather",source:"观测站",summary:"云层"});
test("every Android desk page reads the production table definitions, even when empty",async()=>{
 const db=fixture();for(const section of deskSections){const p=await page(db,section);assert.ok(Array.isArray(p.items));assert.equal(p.section,section);}
 await rejects(page(db,"__proto__"));await rejects(page(db,"news","",1000));
 await rejects(readDesk(db,{section:"news",page:0,q:"",owner:"x"}));
});
test("news creation, saved state and conversion to a task are idempotent and searchable",async()=>{
 const db=fixture(), c=addNews(), r=await save(db,c);assert.deepEqual(await save(db,c),r);
 assert.equal(count(db,"feed_items"),1);assert.equal((await page(db,"news","观测站")).total,1);
 const row=(await page(db,"news")).items[0];
 const edit=command("news.edit",{id:row.id,revision:row.revision,read:true,favorite:true,ignored:false});
 await save(db,edit);const news=(await page(db,"news")).items[0];assert.ok(news.read&&news.favorite);
 const convert=command("item.task",{section:"news",id:news.id,revision:news.revision});
 await save(db,convert);await save(db,convert);assert.equal(count(db,"tasks"),3);
 await rejects(save(db,{...c,payload:{...c.payload,title:"被替换"}}),409);
 await rejects(save(db,command("news.add",{...c.payload,url:"data:text/plain,wrong"})));
});
test("discard is durable, scoped, and never undoes a confirmed write",async()=>{
 const db=fixture(), c=addNews();assert.equal((await save(db,{...c,intent:"status"})).state,"not-confirmed");
 assert.equal((await save(db,{...c,intent:"discard"})).state,"cancelled");assert.equal((await save(db,c)).state,"cancelled");
 assert.equal(count(db,"feed_items"),0);assert.equal((await applyDesk(db,"another",{...c,intent:"status"},now)).state,"not-confirmed");
 const done=addNews();await save(db,done);assert.equal((await save(db,{...done,intent:"discard"})).state,"applied");
});
test("paper notes, hiring notes, and the inbox use distinct data stores",async()=>{
 const db=fixture();const paper=await save(db,command("paper.add",{title:"城市降水",authors:"林",url:"",note:"待读"}));
 await save(db,command("paper.edit",{...await version(db,"research_papers",paper.id),state:"已读",note:"关注图二"}));
 assert.equal((await page(db,"papers","图二")).items[0].state,"已读");
 db.sqlite.exec("INSERT INTO job_organizations(id,name) VALUES('unit','研究所'); INSERT INTO job_postings(id,title,organization_id) VALUES('job','助理','unit'); INSERT INTO inbox_items(id,content) VALUES('i','寄材料')");
 await save(db,command("job.edit",{...await version(db,"job_postings","job"),favorite:true,note:"周五前"}));
 assert.equal((await page(db,"jobs")).items[0].favorite,true);
 await save(db,command("item.task",{section:"inbox",...await version(db,"inbox_items","i")}));assert.equal(count(db,"tasks"),3);
});
test("task organization blocks self links, cycles, and deleting referenced goals",async()=>{
 const db=fixture();let a=await version(db,"tasks","a");
 await rejects(save(db,command("task.link",{...a,parent:"a",project:"p"})));
 await save(db,command("task.link",{...a,parent:"",project:"p"}));a=await version(db,"tasks","a");
 await save(db,command("task.child",{...a,title:"找目录",minutes:25}));
 const child=(await page(db,"relations","找目录")).items[0];assert.equal(child.parent,"a");assert.equal(child.project,"p");
 await rejects(save(db,command("task.link",{...a,parent:child.id,project:"p"})));
 await rejects(save(db,command("goal.remove",{...await version(db,"projects","p"),confirm:"读完书"})),409);
 await save(db,command("goal.color",{...await version(db,"projects","p"),color:"#307865"}));
 assert.equal((await page(db,"goalTools")).items[0].color,"#307865");
});
test("simultaneous same-second web changes prevent native overwrites and a false receipt",async()=>{
 const db=fixture();await ensureContentSchema(db);const c=command("task.link",{...await version(db,"tasks","a"),parent:"",project:"p"});
 const batch=db.batch.bind(db);db.batch=async stmts=>{if(stmts.some(s=>s.sql.includes("UPDATE tasks SET")))db.sqlite.exec("UPDATE tasks SET title='网页新内容' WHERE id='a'");return batch(stmts);};
 await rejects(save(db,c),409);assert.equal(count(db,"mobile_content_receipts_v1"),0);
 assert.equal((await page(db,"relations","网页新内容")).items[0].project,"");
});
function cost(db){db.sqlite.exec("INSERT INTO finance_transactions(id,amount,type,account_id,category,occurred_at) VALUES('bill',100,'支出','cash','交通','2026-12-21T05:00:00.000Z')");}
test("combined refunds and reimbursements are capped, committed only once and use integral cents",async()=>{
 const db=fixture();cost(db);
 const data={...await version(db,"finance_transactions","bill"),type:"退款",amount:"60.01",account:"wallet",date:"2026-12-26",note:""};
 const c=command("finance.return",data);await save(db,c);await save(db,c);
 await rejects(save(db,command("finance.return",{...data,type:"报销",amount:"40"})),409);
 await save(db,command("finance.return",{...data,type:"报销",amount:"39.99"}));
 assert.equal(count(db,"finance_transactions"),3);
 await rejects(save(db,command("finance.borrow",{type:"借入",amount:"0.001",account:"cash",date:"2026-12-26",category:"借款",note:""})));
});
test("split preserves total, rejects linked records and rolls back an interrupted write",async()=>{
 const db=fixture();cost(db);const data={...await version(db,"finance_transactions","bill"),parts:[{category:"地铁",amount:"20.05"},{category:"公交",amount:"79.95"}]};
 await rejects(save(db,command("finance.split",{...data,parts:[data.parts[0],data.parts[0]]})));
 const c=command("finance.split",data);
 db.sqlite.exec("CREATE TRIGGER fail_bills BEFORE INSERT ON finance_transactions WHEN NEW.category='公交' BEGIN SELECT RAISE(ABORT,'fixture');END");
 await assert.rejects(save(db,c));assert.equal(count(db,"finance_transactions"),1);assert.equal(count(db,"mobile_content_receipts_v1"),0);
 db.sqlite.exec("DROP TRIGGER fail_bills");await save(db,c);await save(db,c);
 const rows=await page(db,"ledger");assert.equal(rows.total,2);assert.equal(rows.items.reduce((sum,i)=>sum+Number(i.amount),0),100);
 await rejects(save(db,command("finance.split",{...data,...await version(db,"finance_transactions",rows.items[0].id)})));
});
test("recurrence uses Beijing month boundaries, respects pause and never double posts",async()=>{
 const db=fixture();assert.equal(advancePeriod("2024-01-30T16:00:00.000Z","每月"),"2024-02-28T16:00:00.000Z");
 const c=command("rule.create",{title:"地铁月卡",type:"支出",amount:"99",category:"通勤",account:"cash",frequency:"每月",date:"2026-12-26"});
 const r=await save(db,c);const data=await version(db,"recurring_transactions",r.id);
 const post=command("rule.post",data);await save(db,post);await save(db,post);
 assert.equal(count(db,"finance_transactions"),1);
 await rejects(save(db,command("rule.post",data)),409);
 await rejects(save(db,command("rule.post",await version(db,"recurring_transactions",r.id))));
 await save(db,command("rule.toggle",{...await version(db,"recurring_transactions",r.id),enabled:false}));
 assert.equal((await page(db,"rules")).items[0].enabled,false);
});
test("review history preserves a prior entry on a duplicate period",async()=>{
 const db=fixture(), data={kind:"周回顾",title:"十二月",start:"2026-12-20",end:"2026-12-26",provider:"manual",content:"记录"};
 await save(db,command("summary.save",data));await rejects(save(db,command("summary.save",{...data,content:"变更"})),409);
 assert.equal((await page(db,"summaries")).items[0].body,"记录");
});
test("vault edits retain history, support trash and recovery and never cross to ordinary records",async()=>{
 const db=fixture(),v=await save(db,command("vault.add",{title:"独立记录",content:"需要单独解锁"}));
 const val=()=>version(db,"life_events",v.id);
 await save(db,command("vault.edit",{...await val(),title:"更新标题",content:"只在私密空间"}));
 await save(db,command("vault.trash",await val()));
 assert.equal((await privatePage(db,{trash:false,page:0})).total,0);
 assert.equal((await privatePage(db,{trash:true,page:0})).total,1);
 await save(db,command("vault.restore",await val()));assert.equal(count(db,"life_event_versions"),4);
 assert.equal(db.sqlite.prepare("SELECT count(*) n FROM life_events WHERE is_private=0").get().n,0);
 db.sqlite.exec("INSERT INTO life_events(id,happened_at) VALUES('ordinary','2026-01-01')");
 await rejects(save(db,command("vault.trash",await version(db,"life_events","ordinary"))),409);
});

test("Mobile records, due dates and exclusive review boundaries use the Beijing calendar",()=>{
  assert.equal(deskDay("2026-12-26T15:59:59.999Z"),"2026-12-26");
  assert.equal(deskDay("2026-12-26T16:00:00.000Z"),"2026-12-27");
  assert.equal(deskDay("2026-12-26T16:00:00.000Z",true),"2026-12-26");
  assert.equal(deskDay("2026-12-31T16:00:00Z"),"2027-01-01");
  assert.equal(deskDay("2026-12-27"),"2026-12-27");
  assert.equal(deskDay(null),"");
  assert.equal(deskDay("bad-date"),"");
});
