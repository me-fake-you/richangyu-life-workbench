import { ensureIntelligenceSchema } from "../../../lib/intelligence-store";
import { getLifeBindings } from "../../../lib/life-store";
import { getChatGPTUser } from "../../chatgpt-auth";
import { attachmentLimit, archiveLimit, directTransferLimit, metadataLimit } from "../../../lib/large-backup.mjs";
import { contentHash } from "../../../lib/mobile-content.mjs";
import { acceptsMobileGrant, isPrivateVaultUnlocked } from "../../../lib/private-vault";

type JsonObject = Record<string, unknown>;

type BackupFile = {
  table: string;
  rowId: string;
  objectKey: string;
  path: string;
  filename: string;
  contentType: string;
  size: number;
};

export type BackupBundle = {
  format: "richangyu-backup";
  schemaVersion: 1;
  app: "日常屿·生活工作台";
  createdAt: string;
  includePrivate: boolean;
  integrity?: "sha256";
  tables: Record<string, JsonObject[]>;
  files: BackupFile[];
  counts: {
    tables: number;
    rows: number;
    files: number;
    fileBytes: number;
  };
};

type TableInfo = {
  name: string;
  type: string;
  notnull: number;
  dflt_value: unknown;
  pk: number;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const fileTables = new Set([
  "media",
  "inbox_attachments",
  "meal_media",
  "finance_documents",
  "application_documents",
]);
const internalTable = (name:string) => [
  "private_vault_settings","vault_attempts_v1","backup_operations","device_sessions",
  "notification_deliveries","client_mutations","d1_migrations",
].includes(name) || /^(?:sqlite_|_cf_|mobile_)/.test(name);
const sensitiveTables = new Set([
  "meal_corrections","nutrition_food_memory","photo_stories","generated_summaries",
  "ai_tasks","automation_messages","automation_runs","import_batches","saved_searches",
  "record_drafts",
  "client_mutations",
  "audit_logs",
  "private_vault_settings",
  "financial_accounts",
  "finance_transactions",
  "finance_documents",
  "finance_budgets",
  "savings_goals",
  "recurring_transactions",
  "finance_settings",
  "side_hustle_clients",
  "side_hustle_projects",
  "work_sessions",
  "receivables",
  "settlements",
  "meals",
  "meal_items",
  "meal_media",
  "nutrition_settings",
  "water_logs",
  "job_applications",
  "application_events",
  "application_documents",
]);

function text(value: unknown, max = 5000) {
  return String(value ?? "").trim().slice(0, max);
}

function boolean(value: unknown) {
  return value === true || value === 1 || value === "1" || value === "true";
}

function databaseIso(value: unknown) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const normalized =
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)
      ? `${raw.replace(" ", "T")}Z`
      : raw;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? raw : date.toISOString();
}

function safeIdentifier(value: string) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value)) {
    throw new Error(`不安全的数据表名称：${value}`);
  }
  return `"${value.replaceAll('"', '""')}"`;
}

function bindable(value: unknown) {
  if (value === null || value === undefined) return null;
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return typeof value === "boolean" ? (value ? 1 : 0) : value;
  }
  return JSON.stringify(value);
}

async function listTables(DB: D1Database) {
  const result = await DB.prepare(
    `SELECT name FROM sqlite_master
     WHERE type = 'table'
       AND name NOT LIKE 'sqlite_%'
       AND name NOT LIKE '_cf_%'
       AND name NOT IN ('d1_migrations')
     ORDER BY name`,
  ).all<{ name: string }>();
  return result.results
    .map((row) => row.name)
    .filter((name) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name));
}

async function tableInfo(DB: D1Database, table: string) {
  const result = await DB.prepare(
    `PRAGMA table_info(${safeIdentifier(table)})`,
  ).all<TableInfo>();
  return result.results;
}

function filterPrivateRows(
  tables: Record<string, JsonObject[]>,
  includePrivate: boolean,
) {
  if (includePrivate) return tables;
  const result = { ...tables };
  for (const table of sensitiveTables) {
    if (table in result) result[table] = [];
  }
  result.life_events = (result.life_events ?? []).filter(
    (row) => Number(row.is_private) === 0,
  );
  const eventIds = new Set(result.life_events.map((row) => String(row.id)));
  result.life_event_versions = (result.life_event_versions ?? []).filter(
    (row) => {
      if(!eventIds.has(String(row.event_id)))return false;
      // An event may have been changed from private to public later on.
      try {
        const past = JSON.parse(String(row.snapshot_json));
        return (past.is_private === 0 || past.isPrivate === false) &&
          !past.is_private && !past.isPrivate;
      } catch {return false;}
    },
  );
  result.media = (result.media ?? []).filter((row) =>
    eventIds.has(String(row.event_id)),
  );
  const mediaIds = new Set(result.media.map((row) => String(row.id)));
  result.photo_insights = (result.photo_insights ?? []).filter((row) =>
    mediaIds.has(String(row.media_id)),
  );
  result.photo_metadata = (result.photo_metadata ?? []).filter((row) =>
    mediaIds.has(String(row.media_id)),
  );
  result.life_relations = (result.life_relations ?? []).filter((row) =>
    eventIds.has(String(row.from_event_id)),
  );
  return result;
}

function extension(filename: string) {
  const match = filename.match(/(\.[a-zA-Z0-9]{1,10})$/);
  return match ? match[1].toLowerCase() : "";
}

function attachmentPath(table:string,rowId:string,filename:string) {
  const path="files/"+table+"/"+rowId+extension(filename);
  if(path.length>100)throw new Error("附件编号过长，无法安全写入 TAR 目录。");
  return path;
}

function collectFiles(tables: Record<string, JsonObject[]>) {
  const files: BackupFile[] = [];
  for (const table of fileTables) {
    for (const row of tables[table] ?? []) {
      const objectKey = text(row.object_key, 1000);
      if (!objectKey) continue;
      const rowId = text(row.id, 120);
      const filename = text(row.filename, 300) || `${rowId}.bin`;
      files.push({
        table,
        rowId,
        objectKey,
        path: attachmentPath(table,rowId,filename),
        filename,
        contentType:
          text(row.content_type, 120) || "application/octet-stream",
        size: Math.max(0, Number(row.size) || 0),
      });
    }
  }
  return files;
}

export async function createBackup(
  DB: D1Database,
  includePrivate: boolean,
): Promise<BackupBundle> {
  const tableNames = (await listTables(DB)).filter(name=>!internalTable(name));
  const rawTables: Record<string, JsonObject[]> = {};
  // Capture all related tables in the same database transaction.
  const snapshot = await DB.batch<JsonObject>(tableNames.map(name =>
    DB.prepare(`SELECT * FROM ${safeIdentifier(name)}`)
  ));
  if(snapshot.length!==tableNames.length || snapshot.some(r=>!r.success))throw new Error("数据读取不完整，已停止备份。");
  tableNames.forEach((name,i)=>{rawTables[name]=snapshot[i].results;});
  const tables = filterPrivateRows(rawTables, includePrivate);
  const files = collectFiles(tables);
  const rowCount = Object.values(tables).reduce(
    (sum, rows) => sum + rows.length,
    0,
  );
  return {
    format: "richangyu-backup",
    schemaVersion: 1,
    app: "日常屿·生活工作台",
    createdAt: new Date().toISOString(),
    includePrivate,
    tables,
    files,
    counts: {
      tables: Object.keys(tables).length,
      rows: rowCount,
      files: files.length,
      fileBytes: files.reduce((sum, file) => sum + file.size, 0),
    },
  };
}

function writeAscii(
  target: Uint8Array,
  offset: number,
  length: number,
  value: string,
) {
  const bytes = encoder.encode(value);
  if(bytes.length>length)throw new Error("备份目录字段过长。");
  target.set(bytes, offset);
}

function octal(value: number, length: number) {
  return Math.max(0, Math.floor(value))
    .toString(8)
    .padStart(length - 1, "0")
    .slice(-(length - 1))
    .concat("\0");
}

function tarHeader(name: string, size: number, modifiedAt = Date.now()) {
  const header = new Uint8Array(512);
  writeAscii(header, 0, 100, name);
  writeAscii(header, 100, 8, octal(0o644, 8));
  writeAscii(header, 108, 8, octal(0, 8));
  writeAscii(header, 116, 8, octal(0, 8));
  writeAscii(header, 124, 12, octal(size, 12));
  writeAscii(header, 136, 12, octal(Math.floor(modifiedAt / 1000), 12));
  for (let index = 148; index < 156; index += 1) header[index] = 32;
  header[156] = "0".charCodeAt(0);
  writeAscii(header, 257, 6, "ustar\0");
  writeAscii(header, 263, 2, "00");
  writeAscii(header, 265, 32, "richangyu");
  writeAscii(header, 297, 32, "richangyu");
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  writeAscii(header, 148, 8, `${checksum.toString(8).padStart(6, "0")}\0 `);
  return header;
}

function padding(size: number) {
  const remainder = size % 512;
  return remainder ? new Uint8Array(512 - remainder) : null;
}

// The final checksum entry protects against damage to attachment bytes as
// well as the metadata. Legacy archives without this entry remain readable.
function backupTarStream(bundle: BackupBundle, MEDIA: R2Bucket, complete: () => Promise<void>) {
  const data = encoder.encode(JSON.stringify({...bundle,integrity:"sha256"}, null, 2));
  const checks: Record<string,string> = Object.create(null);
  checks["data.json"]="0".repeat(64);
  for(const file of bundle.files)checks[file.path]="0".repeat(64);
  const entrySize=(n:number)=>512+Math.ceil(n/512)*512;
  const length=entrySize(data.length)+bundle.files.reduce((sum,f)=>sum+entrySize(f.size),0)
    +entrySize(encoder.encode(JSON.stringify(checks)).length)+1024;

  async function* archive(){
    checks["data.json"]=await contentHash(data);
    yield tarHeader("data.json",data.length);
    yield data;
    const pad=padding(data.length);
    if(pad)yield pad;
    for(const file of bundle.files){
      const object=await MEDIA.get(file.objectKey);
      if(!object||object.size!==file.size)throw new Error("附件缺失或大小已变化，备份未完成。");
      yield tarHeader(file.path,file.size);
      const reader=object.body.getReader();
      const Digest=(crypto as Crypto & {DigestStream?:new (alg:string) =>
        WritableStream<Uint8Array> & {digest:Promise<ArrayBuffer>}}).DigestStream;
      const stream=Digest?new Digest("SHA-256"):null;
      const writer=stream?.getWriter();
      const copy=stream?null:new Uint8Array(object.size);
      let seen=0,done=false;
      try{
        while(true){
          const next=await reader.read();
          if(next.done){done=true;break;}
          const chunk:Uint8Array=next.value;
          if(seen+chunk.length>object.size)throw new Error("附件读取异常。");
          if(writer)await writer.write(chunk);
          else copy?.set(chunk,seen);
          seen+=chunk.length;
          if(chunk.length)yield chunk;
        }
        if(seen!==object.size)throw new Error("附件传输不完整。");
        await writer?.close();
        checks[file.path]=stream?Array.from(new Uint8Array(await stream.digest),
          b=>b.toString(16).padStart(2,"0")).join(""):await contentHash(copy!);
      }finally{
        if(!done)await reader.cancel().catch(()=>undefined);
        reader.releaseLock();
        writer?.releaseLock();
      }
      const filePad=padding(file.size);
      if(filePad)yield filePad;
    }
    const manifest=encoder.encode(JSON.stringify(checks));
    yield tarHeader("checksums.json",manifest.length);
    yield manifest;
    const lastPad=padding(manifest.length);
    if(lastPad)yield lastPad;
    yield new Uint8Array(1024);
    await complete();
  }
  const source=archive();
  const body=new ReadableStream<Uint8Array>({
    async pull(controller){
      try{
        const chunk=await source.next();
        if(chunk.done)controller.close();else controller.enqueue(chunk.value);
      }catch(error){controller.error(error);}
    },
    async cancel(){await source.return(undefined);}
  });
  return {body,length};
}

function parseTar(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const entries = new Map<string, Uint8Array>();
  let offset = 0;
  while (offset + 512 <= bytes.length) {
    const header = bytes.slice(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const name = decoder
      .decode(header.slice(0, 100))
      .replace(/\0.*$/, "")
      .trim();
    const sizeText = decoder
      .decode(header.slice(124, 136))
      .replace(/\0.*$/, "")
      .trim();
    if (!/^[0-7]+$/.test(sizeText)||entries.has(name)||name.startsWith("/")||name.includes("..")||(header[156]!==0&&header[156]!==48))throw new Error("文件目录不正确或有重复项。");
    const stored = Number.parseInt(decoder.decode(header.slice(148,156)).replace(/\0.*$/,"").trim(),8);
    const actual = header.reduce((sum,b,i)=>sum+(i>=148&&i<156?32:b),0);
    if (stored!==actual) throw new Error("备份目录校验失败。");
    const size = Number.parseInt(sizeText || "0", 8);
    if (!name || !Number.isFinite(size) || size < 0) {
      throw new Error("备份包结构损坏，无法读取文件目录。");
    }
    const start = offset + 512;
    const end = start + size;
    if (end > bytes.length) {
      throw new Error("备份包不完整，文件内容已被截断。");
    }
    entries.set(name, bytes.subarray(start, end));
    offset = start + Math.ceil(size / 512) * 512;
  }
  if (bytes.length%512!==0 || offset+1024>bytes.length || !bytes.subarray(offset).every(b=>b===0))throw new Error("备份包末尾缺失或不正确。");
  return entries;
}

const strictDecoder=new TextDecoder("utf-8",{fatal:true});

async function readBackupFile(file: File) {
  const buffer=await file.arrayBuffer();
  const bytes=new Uint8Array(buffer);
  const digest=await contentHash(bytes);
  const metadata=file.name.toLowerCase().endsWith(".json");
  const entries=metadata?new Map<string,Uint8Array>():parseTar(buffer);
  const data=metadata?bytes:entries.get("data.json");
  if(!data)throw new Error("备份包缺少 data.json。");
  const bundle=JSON.parse(strictDecoder.decode(data)) as BackupBundle;
  validateBackup(bundle);
  if(!metadata){
    if(bundle.integrity==="sha256"){
      const expected=entries.get("checksums.json");
      if(!expected)throw new Error("缺少完整性校验文件。");
      entries.delete("checksums.json");
      const checks=JSON.parse(strictDecoder.decode(expected));
      if(!checks||typeof checks!=="object"||Array.isArray(checks)||Object.keys(checks).length!==entries.size)
        throw new Error("附件校验清单不完整。");
      for(const [path,content] of entries){
        if(!Object.hasOwn(checks,path)||checks[path]!==await contentHash(content))
          throw new Error("备份内容已损坏，请重新选择完整的文件。");
      }
    }else if(bundle.integrity!==undefined||entries.has("checksums.json")){
      throw new Error("不支持的校验方式。");
    }
    if(entries.size!==bundle.files.length+1||bundle.files.some(f=>entries.get(f.path)?.length!==f.size))
      throw new Error("备份包中的部分附件丢失或损坏。");
  }
  return {bundle,entries,digest};
}

export function validateBackup(bundle: BackupBundle) {
  if (
    bundle?.format !== "richangyu-backup" ||
    bundle.schemaVersion !== 1 ||
    !bundle.tables ||
    typeof bundle.tables !== "object" || Array.isArray(bundle.tables) ||
    typeof bundle.includePrivate!=="boolean" || !Array.isArray(bundle.files) ||
    typeof bundle.createdAt!=="string" || !Number.isFinite(Date.parse(bundle.createdAt))
  ) {
    throw new Error("这不是受支持的日常屿备份包。");
  }
  for(const [table,rows] of Object.entries(bundle.tables)){
    if(!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table) || ["__proto__","constructor","prototype"].includes(table) ||
       !Array.isArray(rows)||rows.some(r=>!r||typeof r!=="object"||Array.isArray(r)))throw new Error("备份数据结构损坏。");
  }
  // Compare attachment metadata with the actual record before writing a byte.
  const expected=collectFiles(bundle.tables);
  if(expected.length!==bundle.files.length)throw new Error("文件清单与记录不匹配。");
  const byPath=new Map(expected.map(x=>[x.path,x]));
  const objectKeys=new Set<string>();
  if(byPath.size!==expected.length)throw new Error("文件路径重复。");
  for(const entry of bundle.files){
    const known=byPath.get(entry?.path);
    if(!known||Object.keys(known).some(k=>known[k as keyof BackupFile]!==entry[k as keyof BackupFile]) ||
       !/^[\w.-]+$/.test(entry.rowId) || entry.rowId.includes("..") || !Number.isSafeInteger(entry.size) || entry.size<0 ||
       !entry.objectKey || entry.objectKey.startsWith("/") || entry.objectKey.startsWith("backups/") || entry.objectKey.includes("..") ||
       objectKeys.has(entry.objectKey) || /[\u0000-\u001f\\]/.test(entry.objectKey+entry.filename+entry.contentType) ||
       !/^[\w.+-]+\/[\w.+-]+$/.test(entry.contentType))
      throw new Error("备份附件与记录不符。");
    objectKeys.add(entry.objectKey);
    byPath.delete(entry.path);
  }
}

async function authorizeBackup(request:Request){
  const user=await getChatGPTUser();
  if(!user?.email)return null;
  const url=new URL(request.url);
  if(request.headers.get("sec-fetch-site")==="cross-site" ||
     (request.headers.has("origin")&&request.headers.get("origin")!==url.origin)||
     (request.method==="POST"&&request.headers.get("origin")!==url.origin))return null;
  const expected=request.headers.get("x-rcy-account");
  if(expected!==null && expected!==encodeURIComponent(user.email))return null;
  return user;
}

async function unlocked(request:Request,DB:D1Database,actor:string) {
  if(request.headers.has("x-rcy-account"))return acceptsMobileGrant(DB,actor,request.headers.get("x-rcy-grant"));
  return isPrivateVaultUnlocked(request, DB);
}

function hasProtectedRows(bundle:BackupBundle){
  if(bundle.includePrivate)return true;
  const visible=filterPrivateRows(bundle.tables,false);
  return Object.entries(bundle.tables).some(([name,records])=>records.length!==(visible[name]?.length??0));
}

type ExistingRows = Map<string, {info:TableInfo[];keys:string[];rows:Map<string,JsonObject>}>;
function rowKey(row:JsonObject,keys:string[]) {
  if(!keys.length||keys.some(k=>!Object.hasOwn(row,k)||row[k]===null||
    !["string","number"].includes(typeof row[k])||!String(row[k]).trim()))
    throw new TypeError("记录缺少有效主键，无法安全合并。");
  return JSON.stringify(keys.map(k=>String(row[k])));
}

async function previewBackup(DB: D1Database, bundle: BackupBundle) {
  const existing:ExistingRows=new Map();
  const comparisons:string[]=[];
  let protectedConflict=false;
  const currentTables = new Set((await listTables(DB)).filter(t=>!internalTable(t)));
  let supportedRows = 0;
  let unsupportedRows = 0;
  let conflicts = 0;
  const tablePreview: Array<{
    table: string;
    rows: number;
    conflicts: number;
    supported: boolean;
  }> = [];
  for (const [table, rows] of Object.entries(bundle.tables)) {
    const supported = currentTables.has(table);
    if (!supported) {
      unsupportedRows += rows.length;
      tablePreview.push({ table, rows: rows.length, conflicts: 0, supported });
      continue;
    }
    supportedRows += rows.length;
    const info = rows.length?await tableInfo(DB, table):[];
    const primaryKeys = info
      .filter((column) => column.pk > 0)
      .sort((left, right) => left.pk - right.pk)
      .map((column) => column.name);
    let tableConflicts = 0;
    if(rows.length){
      const actual = await DB.prepare("SELECT * FROM "+safeIdentifier(table)).all<JsonObject>();
      const before = new Map(actual.results.map(row=>[rowKey(row,primaryKeys),row]));
      const seen=new Set<string>();
      const affected=new Map<string,JsonObject>();
      for(const row of rows){
        const id=rowKey(row,primaryKeys);
        if(seen.has(id))throw new TypeError("同一份备份里出现重复主键，已停止。");
        seen.add(id);
        const previous=before.get(id);
        if(!previous)continue;
        tableConflicts++;
        affected.set(id,previous);
        if(table==="life_events" && Number(previous.is_private)===1)protectedConflict=true;
      }
      existing.set(table,{info,keys:primaryKeys,rows:affected});
      if(affected.size)comparisons.push(await contentHash(JSON.stringify([table,[...affected]])));
    }
    conflicts += tableConflicts;
    tablePreview.push({
      table,
      rows: rows.length,
      conflicts: tableConflicts,
      supported,
    });
  }
  const summary = {
    createdAt: bundle.createdAt,
    includePrivate: bundle.includePrivate,
    supportedTables: tablePreview.filter((item) => item.supported).length,
    unsupportedTables: tablePreview.filter((item) => !item.supported).length,
    supportedRows,
    unsupportedRows,
    conflicts,
    files: bundle.files?.length ?? 0,
    fileBytes: bundle.files?.reduce((sum, file) => sum + file.size, 0) ?? 0,
    tables: tablePreview,
    warnings: [
      bundle.includePrivate ? "备份包包含私密记录。" : "",
      unsupportedRows ? `${unsupportedRows} 行来自当前版本未知的数据表，将被跳过。` : "",
      conflicts ? `${conflicts} 行与现有主键相同，需要选择冲突策略。` : "",
    ].filter(Boolean),
  };
  return {summary,existing,comparisons,protectedConflict};
}

const restoreOrder = [
  "life_events",
  "life_event_versions",
  "record_drafts",
  "client_mutations",
  "audit_logs",
  "projects",
  "automations",
  "automation_runs",
  "automation_messages",
  "notification_deliveries",
  "device_sessions",
  "financial_accounts",
  "side_hustle_clients",
  "side_hustle_projects",
  "collections",
  "inbox_items",
  "schedule_events",
  "tasks",
  "feed_sources",
  "feed_source_health",
  "research_papers",
  "job_organizations",
  "job_postings",
  "job_applications",
  "meals",
  "media",
  "photo_insights",
  "photo_metadata",
  "photo_stories",
  "life_relations",
  "milestones",
  "collection_rows",
  "collection_views",
  "inbox_attachments",
  "schedule_rule_settings",
  "schedule_instances",
  "schedule_exceptions",
  "task_focus_sessions",
  "task_schedule_links",
  "work_sessions",
  "receivables",
  "finance_transactions",
  "settlements",
  "finance_documents",
  "meal_items",
  "meal_corrections",
  "nutrition_food_memory",
  "meal_media",
  "feed_items",
  "paper_signals",
  "job_snapshots",
  "job_changes",
  "application_events",
  "application_documents",
];

function orderedTables(tables: string[]) {
  const rank = new Map(restoreOrder.map((table, index) => [table, index]));
  return [...tables].sort(
    (left, right) =>
      (rank.get(left) ?? 1000) - (rank.get(right) ?? 1000) ||
      left.localeCompare(right),
  );
}

export async function restoreRows(
  DB: D1Database,
  bundle: BackupBundle,
  strategy: "skip" | "overwrite",
  previous?:ExistingRows,
) {
  const existing=previous??(await previewBackup(DB,bundle)).existing;
  const writes:D1PreparedStatement[]=[];
  const guards:D1PreparedStatement[]=[];
  let skipped=0,unsupported=0;
  for(const table of orderedTables(Object.keys(bundle.tables))){
    const rows=bundle.tables[table]??[];
    if(!rows.length)continue;
    const state=existing.get(table);
    if(!state){unsupported+=rows.length;continue;}
    const {info,keys}=state;
    const allowed=new Set(info.map(column=>column.name));
    const name=safeIdentifier(table);
    for(const row of rows){
      const prior=state.rows.get(rowKey(row,keys));
      if(prior&&strategy==="skip"){skipped++;continue;}
      const columns=Object.keys(row).filter(k=>allowed.has(k));
      if(prior){
        // All guards run before all writes in the same D1 batch. A stale
        // comparison aborts the batch, including rows processed earlier.
        const names=Object.keys(prior);
        const test=names.map(k=>safeIdentifier(k)+" IS ?").join(" AND ");
        guards.push(DB.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM "+name+" WHERE "+test+
          ") THEN 1 ELSE json('changed since preview') END AS current_row")
          .bind(...names.map(k=>bindable(prior[k]))));
        const edits=columns.filter(k=>!keys.includes(k));
        if(!edits.length){skipped++;continue;}
        writes.push(DB.prepare("UPDATE "+name+" SET "+edits.map(k=>safeIdentifier(k)+"=?").join(", ")+
          " WHERE "+keys.map(k=>safeIdentifier(k)+" IS ?").join(" AND "))
          .bind(...[...edits,...keys].map(k=>bindable(row[k]))));
      }else{
        // On overwrite a row created after preview must cause rollback, not
        // become a new target. On merge even a simultaneous insert is kept.
        writes.push(DB.prepare("INSERT INTO "+name+" ("+columns.map(safeIdentifier).join(",")+
          ") VALUES ("+columns.map(()=>"?").join(",")+")"+
          (strategy==="skip"?" ON CONFLICT DO NOTHING":""))
          .bind(...columns.map(k=>bindable(row[k]))));
      }
    }
  }
  if(!writes.length)return {restored:0,skipped,unsupported};
  const statements=[DB.prepare("PRAGMA defer_foreign_keys=ON"),...guards,...writes];
  const result=await DB.batch(statements);
  if(result.length!==statements.length||result.some(r=>!r.success))throw new Error("恢复写入结果未确认。");
  const restored=result.slice(1+guards.length).filter(r=>Number(r.meta.changes)>0).length;
  return {restored,skipped:skipped+writes.length-restored,unsupported};
}

type FileChecks = Record<string,string>;
type StagedFiles = Map<string,string>;

function parseManifest(raw:FormDataEntryValue | null,bundle:BackupBundle,metadataDigest:string) {
  if(typeof raw!=="string" || raw.length>2*1024*1024)throw new TypeError();
  const checks = JSON.parse(raw) as FileChecks;
  if (!checks || typeof checks!=="object" || Array.isArray(checks) ||
      checks["data.json"]!==metadataDigest || Object.keys(checks).length!==bundle.files.length+1 ||
      bundle.files.some(f=>f.size>attachmentLimit || !Object.hasOwn(checks,f.path) ||
        typeof checks[f.path]!=="string" || !/^[0-9a-f]{64}$/.test(checks[f.path])) ||
      bundle.files.reduce((total,f)=>total+f.size,0)>archiveLimit) throw new TypeError();
  return checks;
}

function partRequired(file:BackupFile,existing:ExistingRows,strategy:"skip"|"overwrite") {
  const state=existing.get(file.table);
  if(!state)return false;
  const previous=state.rows.get(rowKey({id:file.rowId},state.keys));
  if(!previous || strategy==="overwrite")return true;
  return previous.object_key===file.objectKey && previous.size===file.size && previous.content_type===file.contentType;
}

// A retry can reuse exactly the same bytes, scoped to the actor, preview and
// merge strategy. A client cannot supply an object key for a new database row.
async function transferParts(MEDIA:R2Bucket, bundle:BackupBundle, checks:FileChecks, stamp:string,
  strategy:"skip"|"overwrite", existing:ExistingRows, uploads:Map<number,File>|null) {
  const staged:StagedFiles=new Map();
  const indices=uploads?[...uploads.keys()]:bundle.files.map((_,i)=>i);
  for (const i of indices) {
    const file=bundle.files[i], upload=uploads?.get(i);
    if(!file || (upload && upload.size!==file.size))throw new TypeError();
    if(!partRequired(file,existing,strategy))continue;
    const state=existing.get(file.table)!;
    if (strategy==="skip" && state.rows.has(rowKey({id:file.rowId},state.keys)) &&
        await MEDIA.head(file.objectKey))continue;
    const digest=checks[file.path];
    const binding=await contentHash(JSON.stringify(["restore-v1",stamp,strategy,i,digest]));
    const objectKey="restored-parts/"+binding;
    if (upload) {
      const bytes=await upload.arrayBuffer();
      if(await contentHash(new Uint8Array(bytes))!==digest)throw new TypeError();
      const stored=await MEDIA.put(objectKey,bytes,{
        onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:file.contentType},
        customMetadata:{binding},
      });
      if(stored)continue;
    }
    const head=await MEDIA.head(objectKey);
    if(!head || head.size!==file.size || head.customMetadata?.binding!==binding)throw new TypeError();
    staged.set(file.path,objectKey);
  }
  return staged;
}

// Uploaded bytes are staged under fresh, private object keys. A backup cannot
// point a new row at somebody else's existing object, even with a forged key.
// If the database rejects the batch, staged objects are not referenced.
async function prepareAttachments(
  MEDIA:R2Bucket, bundle:BackupBundle, entries:Map<string,Uint8Array>,
  strategy:"skip"|"overwrite", existing:ExistingRows, staged?:StagedFiles,
){
  let restored=0,skipped=0,missing=0,omitted=0;
  const missingMedia=new Set<string>();
  const files=new Map(bundle.files.map(f=>[f.table+"|"+f.rowId,f]));
  for(const table of fileTables){
    if(!existing.has(table))continue;
    const state=existing.get(table)!;
    const keep:JsonObject[]=[];
    for(const row of bundle.tables[table]){
      const file=files.get(table+"|"+row.id);
      if(!file){
        if(row.object_key!=null && row.object_key!=="")throw new Error("附件路径不完整。");
        keep.push(row);continue;
      }
      const before=state.rows.get(rowKey(row,state.keys));
      const data=entries.get(file.path);
      const prepared=staged?.get(file.path);
      if(before && (strategy==="skip" || (!data && !prepared))){
        // A new file cannot replace an existing attachment on a merge.
        // Only fill missing bytes for the exact same registered attachment.
        if((data||prepared) && before.object_key===file.objectKey && before.size===file.size &&
            before.content_type===file.contentType && !(await MEDIA.head(file.objectKey))){
          const value = data ? data.slice().buffer as ArrayBuffer : (await MEDIA.get(prepared!))?.body;
          if(!value) throw new Error("附件未就绪。");
          const filled=await MEDIA.put(file.objectKey,value,{
            onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:file.contentType}
          });
          if(filled)restored++;else skipped++;
        }else skipped++;
        omitted++;continue;
      }
      if(prepared){
        keep.push({...row,object_key:prepared});
        restored++;continue;
      }
      if(!data){
        if(table==="media")missingMedia.add(file.rowId);
        omitted++;missing++;continue;
      }
      const stagingKey="restored/"+table+"/"+crypto.randomUUID();
      const stored=await MEDIA.put(stagingKey,data.slice().buffer as ArrayBuffer,{
        onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:file.contentType}
      });
      if(!stored)throw new Error("新附件未保存。");
      keep.push({...row,object_key:stagingKey});
      restored++;
    }
    bundle.tables[table]=keep;
  }
  if(missingMedia.size){
    for(const name of ["photo_metadata","photo_insights"]){
      const all=bundle.tables[name]??[];
      const retained=all.filter(r=>!missingMedia.has(String(r.media_id)));
      omitted+=all.length-retained.length;
      bundle.tables[name]=retained;
    }
    for(const story of bundle.tables.photo_stories??[]){
      if(missingMedia.has(String(story.cover_media_id)))story.cover_media_id=null;
    }
  }
  return {restored,skipped,missing,omitted};
}

export async function logOperation(
  DB: D1Database,
  values: {
    operationType: string;
    scope: string;
    filename: string;
    status?: string;
    tableCount: number;
    rowCount: number;
    fileCount: number;
    includePrivate: boolean;
    strategy?: string;
    note?: string;
  },
) {
  await DB.prepare(
    `INSERT INTO backup_operations
     (id, operation_type, scope, filename, status, table_count, row_count,
      file_count, include_private, strategy, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      crypto.randomUUID(),
      values.operationType,
      values.scope,
      values.filename,
      values.status ?? "completed",
      values.tableCount,
      values.rowCount,
      values.fileCount,
      values.includePrivate ? 1 : 0,
      values.strategy ?? "skip",
      values.note ?? "",
    )
    .run();
}

export async function GET(request: Request) {
  try {
    const actor=await authorizeBackup(request);
    if(!actor)return Response.json({error:"请先在当前账号中打开工作台。"},{status:403});
    await ensureIntelligenceSchema();
    const { DB, MEDIA } = getLifeBindings();
    const url = new URL(request.url);
    const format = text(url.searchParams.get("format"), 20) || "history";
    if (format === "history") {
      const result = await DB.prepare(
        "SELECT * FROM backup_operations ORDER BY created_at DESC LIMIT 50",
      ).all<JsonObject>();
      return Response.json({
        operations: result.results.map((row) => ({
          id: row.id,
          operationType: row.operation_type,
          scope: row.scope,
          filename: row.filename,
          status: row.status,
          tableCount: row.table_count,
          rowCount: row.row_count,
          fileCount: row.file_count,
          includePrivate: Boolean(row.include_private),
          strategy: row.strategy,
          note: row.note,
          createdAt: databaseIso(row.created_at),
        })),
      },{headers:{"cache-control":"private, no-store"}});
    }

    const includePrivate = boolean(url.searchParams.get("includePrivate"));
    if (includePrivate && !(await unlocked(request, DB,request.headers.get("oai-authenticated-user-id")||actor.email))) {
      return Response.json(
        { error: "导出私密内容前需要先解锁私密空间。" },
        { status: 403, headers:{"cache-control":"private, no-store"} },
      );
    }
    if (format === "check") {
      return Response.json({ready:true}, {headers:{"cache-control":"private, no-store"}});
    }
    if (format !== "json" && format !== "tar") {
      return Response.json({error:"不支持的备份格式。"},{status:400});
    }
    const bundle = await createBackup(DB, includePrivate);
    const date = new Date().toISOString().slice(0, 10);
    if (format === "json") {
      const filename = `richangyu-metadata-${date}.json`;
      await logOperation(DB, {
        operationType: "export",
        scope: "metadata",
        filename,
        tableCount: bundle.counts.tables,
        rowCount: bundle.counts.rows,
        fileCount: 0,
        includePrivate,
      });
      return new Response(JSON.stringify(bundle, null, 2), {
        headers: {
          "content-type": "application/json; charset=utf-8",
          "content-disposition": `attachment; filename="${filename}"`,
          "cache-control": "private, no-store",
        },
      });
    }
    const filename = `richangyu-full-backup-${date}.tar`;
    const archive=backupTarStream(bundle,MEDIA,()=>logOperation(DB, {
      operationType: "export",
      scope: "full",
      filename,
      tableCount: bundle.counts.tables,
      rowCount: bundle.counts.rows,
      fileCount: bundle.counts.files,
      includePrivate,
    }));
    return new Response(archive.body, {
      headers: {
        "content-type": "application/x-tar",
        "x-rcy-archive-bytes": String(archive.length),
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "private, no-store",
        "x-richangyu-row-count": String(bundle.counts.rows),
        "x-richangyu-file-count": String(bundle.counts.files),
      },
    });
  } catch {
    return Response.json(
      {error:"未能准备备份，请稍后重试。"},
      {status:503,headers:{"cache-control":"private, no-store"}},
    );
  }
}

export async function POST(request: Request) {
  try {
    const actor=await authorizeBackup(request);
    if(!actor)return Response.json({error:"请先在当前账号中打开工作台。"},{status:403});
    await ensureIntelligenceSchema();
    const { DB, MEDIA } = getLifeBindings();
    const mobile=request.headers.has("x-rcy-account");
    const length=Number(request.headers.get("content-length"));
    if(length>directTransferLimit+65536)return Response.json({error:"单次上传内容超过 24 MB，请通过新版网页选择完整 TAR 文件。"},{status:413});
    let form:FormData;
    try {form=await request.formData();}
    catch{return Response.json({error:"未能读取备份文件，请重新选择。"},{status:400});}
    const keys=Array.from(form.keys());
    const action = text(form.get("action"), 30);
    const multipart = !mobile && form.has("manifest");
    const isPart = multipart && action==="stage";
    const allowed=["backup","action","confirmation","previewStamp","strategy"];
    if(multipart)allowed.push("manifest");
    if(new Set(keys).size!==keys.length || keys.some(k=>!allowed.includes(k)&&!(isPart&&/^part-(0|[1-9]\d{0,4})$/.test(k))))
      return Response.json({error:"备份表单有重复或未支持的内容。"},{status:422});
    const file = form.get("backup");
    if (!(file instanceof File) || !file.size) {
      return Response.json({ error: "请选择备份文件。" }, { status: 400 });
    }
    if(file.size>directTransferLimit || (multipart && (file.size>metadataLimit || file.name!=="data.json")))
      return Response.json({error:"备份目录过大，或上传内容超过限制。请保留原始文件。"},{status:413});
    let parsed;
    try {parsed=await readBackupFile(file);}
    catch{return Response.json({error:"文件不完整、内容校验失败或格式不支持。请选择原始的日常屿 JSON 或 TAR 备份，没有写入数据。"},{status:422});}
    const {bundle,entries}=parsed;
    let checks:FileChecks|undefined;
    let digest=parsed.digest;
    if(multipart){
      try {
        checks=parseManifest(form.get("manifest"),bundle,digest);
        digest=await contentHash(JSON.stringify(["multipart-v1",digest,checks]));
      }catch{
        return Response.json({error:"备份目录与校验清单不匹配，请重新选择原始文件。"},{status:422});
      }
    }
    const withFiles=!!checks || entries.size>0;
    if (
      hasProtectedRows(bundle) &&
      !(await unlocked(request, DB,request.headers.get("oai-authenticated-user-id")||actor.email))
    ) {
      return Response.json(
        { error: "恢复含私密内容的备份前需要先解锁私密空间。" },
        { status: 403 },
      );
    }
    const {summary,existing,comparisons,protectedConflict}=await previewBackup(DB,bundle);
    if(!withFiles && bundle.files.length) summary.warnings.push("JSON 只包含附件目录。没有原文件的条目会跳过，请使用 TAR 备份补回。");
    if(withFiles && !bundle.integrity)summary.warnings.push("旧版备份不含逐文件校验信息。请确认来源可信。");
    const preview={...summary,includePrivate:hasProtectedRows(bundle),hasAttachments:withFiles,
      stamp:await contentHash(JSON.stringify([request.headers.get("oai-authenticated-user-id")||actor.email,digest,summary,comparisons]))};
    if (action === "preview") {
      return Response.json({ preview },{headers:{"cache-control":"private, no-store"}});
    }
    if (action !== "restore" && !isPart) {
      return Response.json({ error: "不支持的恢复操作。" }, { status: 400 });
    }
    if (text(form.get("confirmation"), 20) !== "RESTORE") {
      return Response.json(
        { error: "恢复确认缺失，请重新确认操作。" },
        { status: 400 },
      );
    }
    if(form.get("previewStamp")!==preview.stamp)
      return Response.json({error:"备份文件或工作台内容已变化，请重新预览。"},{status:409});
    const strategy =
      !mobile && text(form.get("strategy"), 20) === "overwrite" ? "overwrite" : "skip";
    if(strategy==="overwrite"&&protectedConflict&&!await unlocked(request,DB,request.headers.get("oai-authenticated-user-id")||actor.email))
      return Response.json({error:"覆盖目标中有私密记录，请先解锁私密空间。"},{status:403});
    let staged:StagedFiles|undefined;
    if(checks){
      const uploads=new Map<number,File>();
      if(isPart){
        let total=0;
        for(const key of keys.filter(k=>k.startsWith("part-"))){
          const value=form.get(key);
          if(!(value instanceof File)) throw new TypeError();
          total+=value.size;
          uploads.set(Number(key.slice(5)),value);
        }
        if(!uploads.size || uploads.size>40 || total>attachmentLimit)throw new TypeError();
      }
      try {
        staged=await transferParts(MEDIA,bundle,checks,preview.stamp,strategy,existing,isPart?uploads:null);
      } catch {
        return Response.json({error:"附件尚未传完或校验不通过，未合并记录。请重新选择原始文件。"}, {status:422});
      }
      if(isPart)return Response.json({received:uploads.size},{headers:{"cache-control":"private, no-store"}});
    }
    let fileResult,rowResult;
    try {
      fileResult=await prepareAttachments(MEDIA,bundle,entries,strategy,existing,staged);
      rowResult=await restoreRows(DB,bundle,strategy,existing);
      rowResult.skipped+=fileResult.omitted;
    }catch{
      return Response.json({error:"无法确认整批恢复。请检查附件与数据关联，刷新工作台核对后重新预览。"},{status:409});
    }
    await logOperation(DB, {
      operationType: "restore",
      scope: withFiles ? "full" : "metadata",
      filename: multipart?"richangyu-large-backup.tar":file.name,
      tableCount: preview.supportedTables,
      rowCount: rowResult.restored,
      fileCount: fileResult.restored,
      includePrivate: preview.includePrivate,
      strategy,
      note: `跳过 ${rowResult.skipped} 行、${fileResult.skipped} 个文件；缺失 ${fileResult.missing} 个文件。`,
    });
    return Response.json({
      restored: {
        rows: rowResult.restored,
        files: fileResult.restored,
      },
      skipped: {
        rows: rowResult.skipped,
        files: fileResult.skipped,
      },
      unsupportedRows: rowResult.unsupported,
      missingFiles: fileResult.missing,
    });
  } catch (error) {
    if(error instanceof TypeError)return Response.json({error:"备份记录不完整或有重复项，请检查来源并重新预览。"},{status:422});
    return Response.json({error:"暂时无法完成此操作，请刷新备份历史核对。"},{status:503});
  }
}
