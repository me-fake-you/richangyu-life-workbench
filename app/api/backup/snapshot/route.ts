
import {getChatGPTUser} from "../../../chatgpt-auth";
import {isPrivateVaultUnlocked} from "../../../../lib/private-vault";
import {contentHash} from "../../../../lib/mobile-content.mjs";
import {restoreRows, validateBackup, type BackupBundle} from "../route";

import {
  createBackup,
  logOperation,
} from "../route";
import { ensureIntelligenceSchema } from "../../../../lib/intelligence-store";
import { getLifeBindings } from "../../../../lib/life-store";

export async function POST(request: Request) {
  if (request.headers.get("x-rcy-scheduled-snapshot") !== "1" && !await allowed(request))
    return answer({error:"请在工作台内创建快照。"},403);
  return createAutomaticSnapshot();
}

export async function createAutomaticSnapshot() {
  try {
    await ensureIntelligenceSchema();
    const { DB, MEDIA } = getLifeBindings();
    const today = new Date().toISOString().slice(0, 10);
    const existing = await DB.prepare(
      `SELECT id, filename, created_at FROM backup_operations
       WHERE operation_type = 'automatic'
         AND substr(created_at, 1, 10) = ?
         AND status = 'completed'
       ORDER BY created_at DESC LIMIT 1`,
    )
      .bind(today)
      .first<{ id: string; filename: string; created_at: string }>();
    if (existing) {
      return Response.json({
        skipped: true,
        reason: "today_already_backed_up",
        objectKey: existing.filename,
        createdAt: existing.created_at,
      });
    }
    const bundle = await createBackup(DB, true);
    validateBackup(bundle);
    const snapshotId = crypto.randomUUID();
    const prefix = `backups/automatic/${today}/${snapshotId}`;
    const copiedFiles: Array<{
      originalObjectKey: string;
      backupObjectKey: string;
      filename: string;
      size: number;
      sha256: string;
    }> = [];
    for (let offset = 0; offset < bundle.files.length; offset += 2) {
      const group = bundle.files.slice(offset, offset + 2);
      await Promise.all(
        group.map(async (file) => {
          const source = await MEDIA.get(file.objectKey);
          if (!source || source.size!==file.size)throw new Error("附件缺失或发生变化，请检查后重试。");
          const bytes=await new Response(source.body).arrayBuffer();
          const sha256=await contentHash(new Uint8Array(bytes));
          const backupObjectKey = `${prefix}/files/${file.table}/${file.rowId}`;
          const copied=await MEDIA.put(backupObjectKey, bytes, {
            onlyIf:{etagDoesNotMatch:"*"},
            httpMetadata: { contentType: file.contentType },
            customMetadata: {
              originalObjectKey: file.objectKey,
              originalName: file.filename,
            },
          });
          if(!copied)throw new Error("没有确认附件副本。");
          copiedFiles.push({
            sha256,
            originalObjectKey: file.objectKey,
            backupObjectKey,
            filename: file.filename,
            size: file.size,
          });
        }),
      );
    }
    const manifestKey = `${prefix}/manifest.json`;
    const manifest = {
      ...bundle,
      automaticSnapshot: {
        id: snapshotId,
        createdAt: new Date().toISOString(),
        manifestKey,
        copiedFiles,
        verified:true,
      },
    };
    const stored=await MEDIA.put(
      manifestKey,
      new TextEncoder().encode(JSON.stringify(manifest)).buffer,
      {
        httpMetadata: { contentType: "application/json" },
        customMetadata: { backupType: "automatic-full" },
      },
    );
    if(!stored)throw new Error("清单保存失败，请重试。");
    await logOperation(DB, {
      operationType: "automatic",
      scope: "full",
      filename: manifestKey,
      tableCount: bundle.counts.tables,
      rowCount: bundle.counts.rows,
      fileCount: copiedFiles.length,
      includePrivate: true,
      note: "由后台自动化生成的私有 R2 全量快照",
    });
    return Response.json({
      skipped: false,
      objectKey: manifestKey,
      tableCount: bundle.counts.tables,
      rowCount: bundle.counts.rows,
      fileCount: copiedFiles.length,
    });
  } catch {
    return Response.json(
      { error: "快照未完成，请检查数据与附件后重试。" },
      { status: 500 },
    );
  }
}

type Copy = {
  originalObjectKey:string;
  backupObjectKey:string;
  filename:string;
  size:number;
  sha256?:string;
};
type Manifest = BackupBundle & {
  automaticSnapshot:{manifestKey:string;copiedFiles:Copy[];verified?:boolean};
};

const answer=(data:unknown,status=200)=>Response.json(data,{status,headers:{"cache-control":"private, no-store"}});
async function allowed(request:Request){
  const origin=request.headers.get("origin");
  return request.headers.get("sec-fetch-site")!=="cross-site" &&
    (request.method==="GET" && !origin || origin===new URL(request.url).origin) &&
    !!(await getChatGPTUser())?.email;
}

export async function GET(request:Request){
  if(!await allowed(request))return answer({error:"请先登录工作台。"},403);
  try{
    await ensureIntelligenceSchema();
    const {DB}=getLifeBindings();
    const list=await DB.prepare("SELECT id,filename AS objectKey,status,table_count AS tableCount,row_count AS rowCount,"+
      "file_count AS fileCount,include_private AS includePrivate,created_at AS createdAt FROM backup_operations "+
      "WHERE operation_type='automatic' AND status='completed' ORDER BY created_at DESC LIMIT 30").all();
    return answer({snapshots:list.results.map(row=>({...row,includePrivate:!!row.includePrivate}))});
  }catch{return answer({error:"暂时无法读取快照列表。"},503);}
}

export async function checkSnapshot(MEDIA:R2Bucket,objectKey:string){
  if(!/^backups\/automatic\/\d{4}-\d\d-\d\d\/[\da-f-]{36}\/manifest\.json$/.test(objectKey))
    throw new Error("无效的快照编号。");
  const obj=await MEDIA.get(objectKey);
  if(!obj)throw new Error("快照清单不可用。");
  const text=await new Response(obj.body).text();
  const manifest=JSON.parse(text) as Manifest;
  validateBackup(manifest);
  const meta=manifest.automaticSnapshot;
  if(meta?.manifestKey!==objectKey||!Array.isArray(meta.copiedFiles))throw new Error("快照目录不正确。");
  if(meta.copiedFiles.length!==manifest.files.length || manifest.counts?.files!==manifest.files.length)
    throw new Error("快照中的部分附件缺失，请重新创建一份快照。");
  const copies=new Map(meta.copiedFiles.map(c=>[c.originalObjectKey,c]));
  const prefix=objectKey.slice(0,-"manifest.json".length);
  let verified=0;
  for(const file of manifest.files){
    const c=copies.get(file.objectKey);
    if(!c||file.size!==c.size||c.backupObjectKey!==prefix+"files/"+file.table+"/"+file.rowId)
      throw new Error("快照附件目录不匹配。");
    const copy=await MEDIA.get(c.backupObjectKey);
    if(!copy||copy.size!==c.size)throw new Error("快照附件缺失或被截断。");
    if(c.sha256){
      if(await contentHash(new Uint8Array(await new Response(copy.body).arrayBuffer()))!==c.sha256)
        throw new Error("快照附件内容校验失败。");
      verified++;
    }else{
      await copy.body.cancel();
      if(meta.verified)throw new Error("快照缺少校验信息。");
    }
  }
  return {manifest,checksum:await contentHash(text),verified};
}

export async function PUT(request:Request){
  if(!await allowed(request))return answer({error:"请在工作台内进行恢复。"},403);
  await ensureIntelligenceSchema();
  const {DB,MEDIA}=getLifeBindings();
  if(!await isPrivateVaultUnlocked(request,DB))return answer({error:"此快照包含敏感数据，请先解锁私密空间。"},403);
  const input=await request.json().catch(()=>null) as {objectKey?:string; confirmation?:string}|null;
  if(input?.confirmation!=="RESTORE MISSING"||typeof input.objectKey!=="string")
    return answer({error:"请确认后再补回缺失项。"},422);
  const key=input.objectKey;
  const registered=await DB.prepare("SELECT id FROM backup_operations WHERE operation_type='automatic' AND filename=? AND status='completed' LIMIT 1").bind(key).first();
  if(!registered)return answer({error:"未找到已完成的快照。"},404);
  let verified;
  try{verified=await checkSnapshot(MEDIA,key);}
  catch{return answer({error:"快照校验未通过，尚未写入，请重新选择。"},422);}
  const {manifest}=verified;
  try{
    let files=0;
    const byKey=new Map(manifest.files.map(f=>[f.objectKey,f]));
    for(const c of manifest.automaticSnapshot.copiedFiles){
      if(await MEDIA.head(c.originalObjectKey))continue;
      const copy=await MEDIA.get(c.backupObjectKey);
      const file=byKey.get(c.originalObjectKey);
      if(!file||!copy||copy.size!==file.size)throw new Error("附件已变化。");
      const stored=await MEDIA.put(c.originalObjectKey,copy.body,{
        onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:file.contentType}
      });
      if(stored)files++;
    }
    const rows=await restoreRows(DB, manifest, "skip");
    await logOperation(DB,{operationType:"snapshot-restore",scope:"missing-only",filename:key,
      tableCount:manifest.counts.tables,rowCount:rows.restored,fileCount:files,includePrivate:manifest.includePrivate,strategy:"skip"});
    return answer({restored:{rows:rows.restored,files},skipped:{rows:rows.skipped,files:manifest.files.length-files},
      unsupportedRows:rows.unsupported,missingFiles:0});
  }catch{return answer({error:"没有确认整批恢复，请先核对工作台。重试只会补回缺少的内容。"},409);}
}
