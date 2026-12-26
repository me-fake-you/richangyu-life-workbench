import { MobileActionError } from "./mobile-actions.mjs";
const fail=(message,status=422)=>{throw new MobileActionError(status,message);};
const plain=value=>!!value&&typeof value==="object"&&!Array.isArray(value);
const exact=(value,keys)=>plain(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const id=value=>typeof value==="string"&&/^[A-Za-z0-9_-]{1,100}$/.test(value);
const token=value=>typeof value==="string"&&/^[0-9a-f]{64}$/.test(value);
const canonical=value=>Array.isArray(value)?value.map(canonical):plain(value)?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
const uuid=value=>typeof value==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
const text=(value,max,required=false)=>{if(typeof value!=="string"||value.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)||(required&&!value.trim()))fail("文字为空、过长或含无效字符。");return value;};
const json=value=>{try{return JSON.parse(value);}catch{fail("原数据格式暂不支持手机编辑。");}};
export async function contentHash(value){const bytes=typeof value==="string"?new TextEncoder().encode(value):value;return [...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(b=>b.toString(16).padStart(2,"0")).join("");}
export const contentRevision=row=>contentHash(JSON.stringify(Object.keys(row).sort().map(k=>[k,row[k]])));
const rows=result=>{if(!result||result.success===false||!Array.isArray(result.results))throw new Error("Content read failed");return result.results;};
const dateOnly=value=>typeof value==="string"&&/^(20\d{2}|2100)-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+"T00:00:00Z"))&&new Date(value+"T00:00:00Z").toISOString().slice(0,10)===value;
const stamp=value=>typeof value==="string"&&/^(20\d{2}|2100)-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
export function basicFields(value){
  if(!Array.isArray(value)||value.length<1||value.length>12)fail("基础表格支持1至12个字段。");
  const seen=new Set();
  return value.map(f=>{
    if(!plain(f)||!id(f.id)||["__proto__","prototype","constructor"].includes(f.id)||seen.has(f.id))fail("字段编号重复或无效。");
    seen.add(f.id);text(f.name,60,true);
    if(!["text","number","date","checkbox","select","progress","rating"].includes(f.type))fail("这张表含复杂字段，请在网页版操作。");
    if(f.type==="select"&&(!Array.isArray(f.options)||f.options.length>20||new Set(f.options).size!==f.options.length||f.options.some(v=>typeof v!=="string"||!v||v.length>60)))fail("选项无效。");
    return {id:f.id,name:f.name,type:f.type,...(f.type==="select"?{options:[...f.options]}:{})};
  });
}
export function basicValues(fields,value){
  const defs=basicFields(fields);
  if(!exact(value,defs.map(f=>f.id)))fail("请提供全部字段，不能丢弃原有或未知字段。");
  const result=Object.create(null);
  for(const f of defs){const v=value[f.id];
    if(f.type==="checkbox"){if(typeof v!=="boolean")fail("勾选值无效。");}
    else if(["number","progress","rating"].includes(f.type)){if(typeof v!=="number"||!Number.isFinite(v)||Math.abs(v)>1e12)fail("数字无效。");if(f.type==="progress"&&(!Number.isInteger(v)||v<0||v>100))fail("进度须为0至100。");if(f.type==="rating"&&(!Number.isInteger(v)||v<1||v>5))fail("评分须为1至5。");}
    else {text(v,500);if(f.type==="date"&&v!==""&&!dateOnly(v))fail("日期无效。");if(f.type==="select"&&v!==""&&!f.options.includes(v))fail("选项已变化。");}
    result[f.id]=v;
  }return result;
}
export async function ensureContentSchema(DB){
  await DB.batch([
    DB.prepare("CREATE TABLE IF NOT EXISTS mobile_content_receipts_v1(owner_hash TEXT NOT NULL,request_id TEXT NOT NULL,payload_hash TEXT NOT NULL,nonce TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('applied','cancelled')),entity_id TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(owner_hash,request_id))"),
    DB.prepare("CREATE TABLE IF NOT EXISTS mobile_content_trash_v1(row_id TEXT PRIMARY KEY,owner_hash TEXT NOT NULL,collection_id TEXT NOT NULL,schema_hash TEXT NOT NULL,row_json TEXT NOT NULL,restored_at TEXT,created_at TEXT NOT NULL)"),
  ]);
}
export function contentOptions(params){
  const keys=[...params.keys()],mode=params.get("mode"),page=params.get("page")??"0";
  if(new Set(keys).size!==keys.length||!["photos","tables","rows"].includes(mode)||!/^(0|[1-9]\d{0,2})$/.test(page))fail("读取参数无效。");
  const allowed=mode==="rows"?["mode","table","page","trash"]:mode==="photos"?["mode","page","filter"]:["mode","page"];
  const filter=params.get("filter");
  if(filter!==null&&!["favorite","unfiled"].includes(filter)&&!token(filter))fail("相册筛选条件无效。");
  if(keys.some(k=>!allowed.includes(k))||(mode==="rows"&&(!id(params.get("table"))||!["0","1"].includes(params.get("trash")))))fail("读取参数无效。");
  return {mode,page:Number(page),...(filter?{filter}:{}),...(mode==="rows"?{table:params.get("table"),trash:params.get("trash")==="1"}:{})};
}
const photoSelect="SELECT m.id,m.event_id,m.object_key,m.filename,m.content_type,m.size,m.created_at,e.title,e.content,e.happened_at,e.is_private,e.deleted_at,e.revision AS event_revision,pm.caption,pm.album,pm.is_favorite,pm.updated_at AS metadata_updated,pi.sha256 FROM media m JOIN life_events e ON e.id=m.event_id LEFT JOIN photo_metadata pm ON pm.media_id=m.id LEFT JOIN photo_insights pi ON pi.media_id=m.id";
const visible="e.deleted_at IS NULL AND e.is_private=0 AND e.record_status!='checkin_running' AND m.content_type IN ('image/jpeg','image/png','image/webp')";
export async function readContent(DB,subject,options,now=Date.now()){
  const base={schemaVersion:1,mode:options.mode,page:options.page,readAt:new Date(now).toISOString(),items:[],fields:[],table:null,nextPage:null,truncated:false,actions:true};
  if(options.mode==="photos"){
    const join = " FROM media m JOIN life_events e ON e.id=m.event_id LEFT JOIN photo_metadata pm ON pm.media_id=m.id WHERE "+visible;
    // Never put the user's album name, notes or account in the URL.
    const groups = rows((await DB.batch([DB.prepare(
      "SELECT pm.album AS name,COUNT(*) AS count"+join+
      " AND length(trim(pm.album))>0 GROUP BY pm.album ORDER BY count DESC,pm.album LIMIT 101"
    )]))[0]);
    const albums = await Promise.all(groups.slice(0,100).map(async g=>({
      key:await contentHash(JSON.stringify(["album-v1",subject,g.name])),
      name:String(g.name).slice(0,120),count:Number(g.count)
    })));
    const filter=options.filter||"";
    let match="",bind=[];
    if(filter==="favorite") match=" AND pm.is_favorite=1";
    else if(filter==="unfiled") match=" AND trim(COALESCE(pm.album,''))=''";
    else if(filter){
      const index=albums.findIndex(g=>g.key===filter);
      if(index<0) match=" AND 0=1";
      else {match=" AND pm.album=?";bind=[groups[index].name];}
    }
    const count=DB.prepare("SELECT COUNT(*) AS count"+join+match);
    const response=await DB.batch([
      DB.prepare(photoSelect+" WHERE "+visible+match+" ORDER BY m.created_at DESC,m.id DESC LIMIT 21 OFFSET ?").bind(...bind,options.page*20),
      bind.length?count.bind(...bind):count
    ]);
    const [photos,total]=response.map(rows),items=[];
    for(const p of photos.slice(0,20))items.push({id:p.id,title:String(p.title||p.filename).slice(0,200),caption:String(p.caption??p.content??"").slice(0,1200),album:String(p.album??"").slice(0,120),favorite:!!p.is_favorite,canEdit:(p.caption??p.content??"").length<=1200&&(p.album??"").length<=120,type:p.content_type,size:Number(p.size),sha256:token(p.sha256)?p.sha256:"",revision:await contentRevision(p)});
    return {...base,filter,albums,moreAlbums:groups.length>100,total:Number(total[0]?.count||0),items,nextPage:photos.length>20&&options.page<999?options.page+1:null,truncated:photos.length>20&&options.page===999,notice:"每页20张，仅普通未删除记录的JPEG/PNG/WebP；私密照片不在此处。点击后才读取一张图片，最多8MB，超大或不支持格式仍在网页版查看。"};
  }
  if(options.mode==="tables"){
    const response=await DB.batch([DB.prepare("SELECT * FROM collections ORDER BY created_at DESC,id DESC LIMIT 51 OFFSET ?").bind(options.page*50),DB.prepare("SELECT COUNT(*) AS count FROM collections")]);
    const [tables,total]=response.map(rows),items=[];
    for(const t of tables.slice(0,50)){let editable=true;try{basicFields(json(t.fields));}catch{editable=false;}items.push({id:t.id,title:String(t.name).slice(0,100),description:String(t.description).slice(0,500),revision:await contentRevision(t),editable});}
    return {...base,total:Number(total[0]?.count||0),items,nextPage:tables.length>50&&options.page<999?options.page+1:null,truncated:tables.length>50&&options.page===999,notice:"基础表格可原生新增、改名和编辑行；含公式、关联、附件等复杂字段的表格只读，不会转换或丢弃字段。"};
  }
  const table=await DB.prepare("SELECT * FROM collections WHERE id=?").bind(options.table).first();
  if(!table)fail("表格已不存在。",404);
  let fields=[],editable=true;try{fields=basicFields(json(table.fields));}catch{editable=false;}
  const tableInfo={id:table.id,title:String(table.name).slice(0,100),description:String(table.description).slice(0,500),revision:await contentRevision(table),editable};
  let list,total;
  if(options.trash){const owner=await contentHash(subject);const response=await DB.batch([DB.prepare("SELECT * FROM mobile_content_trash_v1 WHERE owner_hash=? AND collection_id=? AND restored_at IS NULL ORDER BY created_at DESC,row_id LIMIT 51 OFFSET ?").bind(owner,options.table,options.page*50),DB.prepare("SELECT COUNT(*) AS count FROM mobile_content_trash_v1 WHERE owner_hash=? AND collection_id=? AND restored_at IS NULL").bind(owner,options.table)]);[list,total]=response.map(rows);}
  else {const response=await DB.batch([DB.prepare("SELECT * FROM collection_rows WHERE collection_id=? ORDER BY updated_at DESC,id DESC LIMIT 51 OFFSET ?").bind(options.table,options.page*50),DB.prepare("SELECT COUNT(*) AS count FROM collection_rows WHERE collection_id=?").bind(options.table)]);[list,total]=response.map(rows);}
  const items=[];
  for(const stored of list.slice(0,50)){const row=options.trash?json(stored.row_json):stored;let values={},canEdit=editable;try{values=json(row.values_json);basicValues(fields,values);}catch{canEdit=false;}const display=Object.entries(plain(values)?values:{}).slice(0,12).map(([k,v])=>({name:fields.find(f=>f.id===k)?.name||k,value:String(v).slice(0,500)}));items.push({id:row.id,title:display[0]?.value||"空白行",values:canEdit?values:{},display,revision:await contentRevision(stored),editable:canEdit});}
  return {...base,table:tableInfo,fields,total:Number(total[0]?.count||0),items,trash:options.trash,nextPage:list.length>50&&options.page<999?options.page+1:null,truncated:list.length>50&&options.page===999,notice:options.trash?"仅显示当前账号通过本模块删除的行，可手动恢复；不是全站回收站。":"每页50行；编辑核对整行及表格结构，网页有改动时不会覆盖。搜索仅当前页。"};
}
function commandPlan(action,p){
  if(action==="table.create"){if(!exact(p,["name","description","fields"]))fail("新表格字段无效。");return {name:text(p.name,100,true),description:text(p.description,500),fields:basicFields(p.fields)};}
  if(action==="table.update"){if(!exact(p,["id","expectedRevision","name","description"])||!id(p.id)||!token(p.expectedRevision))fail("表格版本无效。");return {...p,name:text(p.name,100,true),description:text(p.description,500)};}
  if(["row.create","row.update","row.delete","row.restore"].includes(action)){
    const keys=action==="row.create"?["tableId","tableRevision","values"]:action==="row.update"?["tableId","tableRevision","id","expectedRevision","values"]:["tableId","tableRevision","id","expectedRevision"];
    if(!exact(p,keys)||!id(p.tableId)||!token(p.tableRevision)||(action!=="row.create"&&(!id(p.id)||!token(p.expectedRevision)))||(["row.create","row.update"].includes(action)&&!plain(p.values)))fail("行内容或版本无效。");if(["row.create","row.update"].includes(action)&&(Object.keys(p.values).length>12||Object.values(p.values).some(v=>!["string","number","boolean"].includes(typeof v))))fail("行值暂不支持嵌套结构。");return p;
  }
  if(action==="photo.edit"){
     if(!exact(p,["id","expectedRevision","album","caption","favorite"])||!id(p.id)||!token(p.expectedRevision)||typeof p.favorite!=="boolean")fail("请核对照片版本。");
     return {...p,album:text(p.album,120),caption:text(p.caption,1200)};
   }
   if(action==="receipt.create"){
     if(!exact(p,["transaction","expectedRevision","sha256"])||!id(p.transaction)||!token(p.expectedRevision)||!token(p.sha256))fail("请核对票据和账目。");
     return p;
   }
   if(action==="photo.create"){if(!exact(p,["title","caption","album","happenedAt","sha256"])||!stamp(p.happenedAt)||!token(p.sha256))fail("照片字段无效。");return {title:text(p.title,200,true),caption:text(p.caption,1200),album:text(p.album,120),happenedAt:p.happenedAt,sha256:p.sha256};}
  fail("不支持这个内容操作。");
}
export function validateJpeg(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<12||bytes.length>524288||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)fail("请选择优化后的JPEG副本（不超过512KB）。");
  let at=2,found=false;
  while(at+4<bytes.length){if(bytes[at]!==255)break;let marker=bytes[at+1];at+=2;while(marker===255&&at<bytes.length)marker=bytes[at++];if(marker===218)break;if(marker===217)break;if([225,237,254].includes(marker))fail("请上传已移除EXIF等原始元数据的优化副本。");const size=(bytes[at]<<8)|bytes[at+1];if(size<2||at+size>bytes.length)fail("JPEG结构无效。");if([192,193,194].includes(marker)){const h=(bytes[at+3]<<8)|bytes[at+4],w=(bytes[at+5]<<8)|bytes[at+6];if(size<8||w<1||h<1||w>1280||h>1280)fail("图片尺寸超出优化副本范围。");found=true;}at+=size;}
  if(!found)fail("无法确认JPEG图片尺寸。");return bytes;
}
/** @param {Uint8Array|null} [photo] Optimized JPEG bytes, only on initial upload or an explicit retry. */
export async function applyContent(DB,MEDIA,subject,input,photo=null,now=Date.now()){
  if(typeof subject!=="string"||!subject||subject.length>500)fail("账号无效。",401);
  if(!exact(input,["requestId","action","payload"])||!uuid(input.requestId))fail("内容提交编号无效。");
  const control=["content.status","content.discard"].includes(input.action);if(control&&!exact(input.payload,["action","payload"]))fail("请提供原提交。");
  const action=control?input.payload.action:input.action,payload=commandPlan(action,control?input.payload.payload:input.payload);
  const owner=await contentHash(subject),digest=await contentHash(JSON.stringify(canonical({action,payload}))),prefix=owner.slice(0,16);
  const target=["table.create","row.create","photo.create","receipt.create"].includes(action)?"content-"+prefix+"-"+input.requestId:payload.id;
  const result=state=>({schemaVersion:1,requestId:input.requestId,operation:action,id:target,state});
  await ensureContentSchema(DB);
  const read=async()=>{const r=await DB.prepare("SELECT payload_hash,state,entity_id FROM mobile_content_receipts_v1 WHERE owner_hash=? AND request_id=?").bind(owner,input.requestId).first();if(r&&r.payload_hash!==digest)fail("同一编号不能用于不同内容。",409);if(r&&(r.entity_id!==target||!["applied","cancelled"].includes(r.state)))fail("回执需人工核对。",503);return r?result(r.state):null;};
  const prior=await read();if(prior)return prior;
  if(input.action==="content.status")return result("not-confirmed");
  const nonce=crypto.randomUUID(),at=new Date(now).toISOString();
  if(input.action==="content.discard"){await DB.prepare("INSERT INTO mobile_content_receipts_v1 VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner_hash,request_id) DO NOTHING").bind(owner,input.requestId,digest,nonce,"cancelled",target,at).run();return read();}
  const guard=[],guardArgs=[],writes=[];const gate="EXISTS(SELECT 1 FROM mobile_content_receipts_v1 WHERE owner_hash=? AND request_id=? AND nonce=? AND state='applied')";
  const auth=[owner,input.requestId,nonce];
  const cas=(table,row)=>{const keys=Object.keys(row).sort();guard.push("EXISTS(SELECT 1 FROM "+table+" WHERE "+keys.map(k=>'"'+k+'" IS ?').join(" AND ")+")");guardArgs.push(...keys.map(k=>row[k]));};
  if(action==="table.create")writes.push(DB.prepare("INSERT INTO collections(id,name,icon,description,fields) SELECT ?,?,'表',?,? WHERE "+gate).bind(target,payload.name,payload.description,JSON.stringify(payload.fields),...auth));
  else if(action==="table.update"){const table=await DB.prepare("SELECT * FROM collections WHERE id=?").bind(payload.id).first();if(!table||await contentRevision(table)!==payload.expectedRevision)fail("表格已变化，未覆盖。",409);cas("collections",table);writes.push(DB.prepare("UPDATE collections SET name=?,description=? WHERE id=? AND "+gate).bind(payload.name,payload.description,payload.id,...auth));}
  else if(action.startsWith("row.")){
    const table=await DB.prepare("SELECT * FROM collections WHERE id=?").bind(payload.tableId).first();if(!table||await contentRevision(table)!==payload.tableRevision)fail("表格或字段结构已变化，请重新读取。",409);cas("collections",table);
    if(action==="row.restore"){const trash=await DB.prepare("SELECT * FROM mobile_content_trash_v1 WHERE row_id=? AND owner_hash=? AND restored_at IS NULL").bind(payload.id,owner).first();if(!trash||await contentRevision(trash)!==payload.expectedRevision||trash.collection_id!==table.id||trash.schema_hash!==await contentHash(table.fields))fail("回收记录或字段已变化。",409);cas("mobile_content_trash_v1",trash);guard.push("NOT EXISTS(SELECT 1 FROM collection_rows WHERE id=?)");guardArgs.push(payload.id);const old=json(trash.row_json);writes.push(DB.prepare("INSERT INTO collection_rows(id,collection_id,values_json,created_at,updated_at) SELECT ?,?,?,?,? WHERE "+gate).bind(old.id,old.collection_id,old.values_json,old.created_at,at,...auth),DB.prepare("UPDATE mobile_content_trash_v1 SET restored_at=? WHERE row_id=? AND "+gate).bind(at,old.id,...auth));}
    else {const fields=basicFields(json(table.fields));let row=null;if(action!=="row.create"){row=await DB.prepare("SELECT * FROM collection_rows WHERE id=? AND collection_id=?").bind(payload.id,table.id).first();if(!row||await contentRevision(row)!==payload.expectedRevision)fail("这一行已变化，未覆盖。",409);basicValues(fields,json(row.values_json));cas("collection_rows",row);}
      if(action==="row.delete"){const oldTrash=await DB.prepare("SELECT * FROM mobile_content_trash_v1 WHERE row_id=?").bind(row.id).first();if(oldTrash&&oldTrash.restored_at===null)fail("原行已有回收记录，请先核对。",409);if(oldTrash)cas("mobile_content_trash_v1",oldTrash);else{guard.push("NOT EXISTS(SELECT 1 FROM mobile_content_trash_v1 WHERE row_id=?)");guardArgs.push(row.id);}writes.push(DB.prepare("INSERT INTO mobile_content_trash_v1(row_id,owner_hash,collection_id,schema_hash,row_json,restored_at,created_at) SELECT ?,?,?,?,?,NULL,? WHERE "+gate+" ON CONFLICT(row_id) DO UPDATE SET owner_hash=excluded.owner_hash,collection_id=excluded.collection_id,schema_hash=excluded.schema_hash,row_json=excluded.row_json,restored_at=NULL,created_at=excluded.created_at").bind(row.id,owner,table.id,await contentHash(table.fields),JSON.stringify(row),at,...auth),DB.prepare("DELETE FROM collection_rows WHERE id=? AND "+gate).bind(row.id,...auth));}
      else {const values=JSON.stringify(basicValues(fields,payload.values));writes.push(action==="row.create"?DB.prepare("INSERT INTO collection_rows(id,collection_id,values_json) SELECT ?,?,? WHERE "+gate).bind(target,table.id,values,...auth):DB.prepare("UPDATE collection_rows SET values_json=?,updated_at=? WHERE id=? AND "+gate).bind(values,at,row.id,...auth));}
    }
  }else if(action==="photo.edit"){
     const snapshot=await DB.prepare(photoSelect+" WHERE "+visible+" AND m.id=?").bind(payload.id).first();
     if(!snapshot||await contentRevision(snapshot)!==payload.expectedRevision)fail("照片已变化，请重新读取。",409);
     const current=await DB.prepare("SELECT * FROM photo_metadata WHERE media_id=?").bind(payload.id).first();
     if(current){
       if(current.caption!==snapshot.caption||current.album!==snapshot.album||current.is_favorite!==snapshot.is_favorite||current.updated_at!==snapshot.metadata_updated)fail("照片说明已经变化。",409);
       cas("photo_metadata",current);
     }else{
       if(snapshot.metadata_updated!=null)fail("照片说明已经变化。",409);
       guard.push("NOT EXISTS(SELECT 1 FROM photo_metadata WHERE media_id=?)");guardArgs.push(payload.id);
     }
     guard.push("EXISTS(SELECT 1 FROM media m JOIN life_events e ON m.event_id=e.id WHERE m.id=? AND e.id=? AND e.revision=? AND "+visible+")");
     guardArgs.push(payload.id,snapshot.event_id,snapshot.event_revision);
     writes.push(DB.prepare("INSERT INTO photo_metadata(media_id,album,caption,is_favorite,updated_at) SELECT ?,?,?,?,? WHERE "+gate+" ON CONFLICT(media_id) DO UPDATE SET album=excluded.album,caption=excluded.caption,is_favorite=excluded.is_favorite,updated_at=excluded.updated_at").bind(payload.id,payload.album,payload.caption,payload.favorite?1:0,at,...auth));
   }else if(action==="receipt.create"){
     const row=await DB.prepare("SELECT * FROM finance_transactions WHERE id=? AND deleted_at IS NULL").bind(payload.transaction).first();
     if(!row||await contentRevision(row)!==payload.expectedRevision)fail("账目已经变化，请核对。",409);
     cas("finance_transactions",row);validateJpeg(photo);
     if(await contentHash(photo)!==payload.sha256)fail("票据校验不一致。");
     const key="mobile-receipts/"+owner+"/"+input.requestId+"/"+payload.sha256+".jpg";
     await MEDIA.put(key,photo,{httpMetadata:{contentType:"image/jpeg"}});
     writes.push(DB.prepare("INSERT INTO finance_documents(id,transaction_id,kind,object_key,filename,content_type,size,created_at) SELECT ?,?,'票据',?,'receipt.jpg','image/jpeg',?,? WHERE "+gate).bind(target,payload.transaction,key,photo.length,at,...auth));
   }else{
     validateJpeg(photo);if(await contentHash(photo)!==payload.sha256)fail("照片校验失败，未保存。");
    const key="mobile-photos/"+owner+"/"+input.requestId+"/"+payload.sha256+".jpg";
    await MEDIA.put(key,photo,{httpMetadata:{contentType:"image/jpeg"}});
    const eventId="event-"+target,mediaId=target;
    writes.push(DB.prepare("INSERT INTO life_events(id,title,content,kind,is_private,happened_at,created_at,updated_at) SELECT ?,?,?,'照片',0,?,?,? WHERE "+gate).bind(eventId,payload.title,payload.caption,payload.happenedAt,at,at,...auth),
      DB.prepare("INSERT INTO media(id,event_id,object_key,filename,content_type,size) SELECT ?,?,?,'photo.jpg','image/jpeg',? WHERE "+gate).bind(mediaId,eventId,key,photo.length,...auth),
      DB.prepare("INSERT INTO photo_metadata(media_id,caption,album,taken_at) SELECT ?,?,?,? WHERE "+gate).bind(mediaId,payload.caption,payload.album,payload.happenedAt,...auth),
      DB.prepare("INSERT INTO photo_insights(media_id,sha256,exif_removed) SELECT ?,?,1 WHERE "+gate).bind(mediaId,payload.sha256,...auth),
      DB.prepare("INSERT INTO life_event_versions(id,event_id,revision,snapshot_json,change_note) SELECT ?,?,1,?,'手机相册新增照片记录' WHERE "+gate).bind("version-"+target,eventId,JSON.stringify({id:eventId,title:payload.title,content:payload.caption,kind:"照片",mood:"平静",energy:3,tags:"[]",person:"",place:"",project:"",is_private:0,record_status:"published",revision:1,happened_at:payload.happenedAt,created_at:at,updated_at:at,deleted_at:null}),...auth));
  }
  const claim=DB.prepare("INSERT INTO mobile_content_receipts_v1 SELECT ?,?,?,?,?,?,? WHERE "+(guard.length?guard.join(" AND "):"1=1")+" ON CONFLICT(owner_hash,request_id) DO NOTHING").bind(owner,input.requestId,digest,nonce,"applied",target,at,...guardArgs);
  writes.push(DB.prepare("INSERT INTO audit_logs(id,action,entity_type,entity_id,detail_json) SELECT ?,?,'mobile_content',?,'{\"source\":\"android-native-content\"}' WHERE "+gate).bind("content-audit-"+prefix+"-"+input.requestId,action,target,...auth));
  await DB.batch([claim,...writes]);const saved=await read();if(!saved)fail("内容或字段已变化，没有覆盖新数据。请核对原提交。",409);return saved;
}
export const IMAGE_CHUNK=196608,IMAGE_LIMIT=8*1024*1024;
export function imageOptions(params){
  const keys=[...params.keys()];if(keys.length!==4||new Set(keys).size!==4||keys.some(k=>!["id","revision","offset","tag"].includes(k)))fail("图片参数无效。");
  const offset=params.get("offset");if(!id(params.get("id"))||!token(params.get("revision"))||!/^(0|[1-9]\d{0,7})$/.test(offset)||Number(offset)>IMAGE_LIMIT||Number(offset)%IMAGE_CHUNK!==0||!(Number(offset)===0&&params.get("tag")==="first")&&!token(params.get("tag")))fail("图片范围无效。");
  return {id:params.get("id"),revision:params.get("revision"),offset:Number(offset),tag:params.get("tag")};
}
export async function readContentImage(DB,MEDIA,options){
  const row=await DB.prepare(photoSelect+" WHERE m.id=? AND "+visible).bind(options.id).first();if(!row||await contentRevision(row)!==options.revision)fail("照片已变化或不可读取。",409);
  const head=await MEDIA.head(row.object_key);if(!head||head.size<1||head.size>IMAGE_LIMIT||head.size!==Number(row.size))fail("图片过大、缺失或大小不一致，请在网页版查看。",422);
  const tag=await contentHash(head.etag+":"+head.size+":"+options.revision);
  if(options.offset>=head.size||(options.offset>0&&options.tag!==tag)||(options.offset===0&&options.tag!=="first"&&options.tag!==tag))fail("图片版本或范围已变化。",409);
  const length=Math.min(IMAGE_CHUNK,head.size-options.offset),object=await MEDIA.get(row.object_key,{range:{offset:options.offset,length},onlyIf:{etagMatches:head.etag}});
  if(!object||!("body" in object))fail("图片版本已变化。",409);
  const bytes=new Uint8Array(await object.arrayBuffer());if(bytes.length!==length)fail("图片分段长度无效。",503);
  let binary="";for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return {schemaVersion:1,id:row.id,revision:options.revision,offset:options.offset,next:options.offset+length,total:head.size,tag,type:row.content_type,sha256:token(row.sha256)?row.sha256:"",data:btoa(binary)};
}
