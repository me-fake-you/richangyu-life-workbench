"use client";

import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronRight,
  DatabaseBackup,
  Download,
  FileArchive,
  FileJson,
  History,
  LoaderCircle,
  RotateCcw,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { useEffect, useState } from "react";
import { archiveLimit, archiveParts, directTransferLimit, inspectArchive } from "../lib/large-backup.mjs";

type LocalArchive = Awaited<ReturnType<typeof inspectArchive>>;

function appendBackup(form:FormData, file:File, archive:LocalArchive | null) {
  form.set("backup",archive?.metadata ?? file);
  if (archive) form.set("manifest", archive.manifest);
}

async function checkReply(response: Response) {
  if (response.status===413)throw new Error("文件超过单次上传上限，请保留原件，使用新版网页选择完整的 TAR 备份。");
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("未收到工作台的确认，请检查网络和登录状态，刷新备份历史核对结果。");
  }
}

type BackupPreview = {
  stamp: string;
  hasAttachments: boolean;
  createdAt: string;
  includePrivate: boolean;
  supportedTables: number;
  unsupportedTables: number;
  supportedRows: number;
  unsupportedRows: number;
  conflicts: number;
  files: number;
  fileBytes: number;
  warnings: string[];
  tables: Array<{
    table: string;
    rows: number;
    conflicts: number;
    supported: boolean;
  }>;
};

type BackupOperation = {
  id: string;
  operationType: string;
  scope: string;
  filename: string;
  status: string;
  tableCount: number;
  rowCount: number;
  fileCount: number;
  includePrivate: boolean;
  strategy: string;
  note: string;
  createdAt: string;
};

function fileSize(bytes: number) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024)),
  );
  return `${(bytes / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
}

function dateText(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "时间未知"
    : date.toLocaleString("zh-CN", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

export function DataPortabilityCenter({
  onNotice,
  onOpenLegacyImport,
  onRestored,
}: {
  onNotice: (notice: string) => void;
  onOpenLegacyImport: () => void;
  onRestored: () => Promise<void>;
}) {
  const [includePrivate, setIncludePrivate] = useState(false);
  const [backupFile, setBackupFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [strategy, setStrategy] = useState<"skip" | "overwrite">("skip");
  const [busy, setBusy] = useState("");
  const [archive, setArchive] = useState<LocalArchive | null>(null);
  const [progress, setProgress] = useState("");
  const [operations, setOperations] = useState<BackupOperation[]>([]);

  async function loadHistory() {
    const response = await fetch("/api/backup?format=history", {
      cache: "no-store",
    });
    const result = (await response.json()) as {
      operations?: BackupOperation[];
      error?: string;
    };
    if (!response.ok) throw new Error(result.error || "读取备份历史失败。");
    setOperations(result.operations ?? []);
  }

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/backup?format=history", { cache: "no-store" })
      .then(async (response) => {
        const result = (await response.json()) as {
          operations?: BackupOperation[];
          error?: string;
        };
        if (!response.ok) {
          throw new Error(result.error || "读取备份历史失败。");
        }
        if (!cancelled) setOperations(result.operations ?? []);
      })
      .catch((error) => {
        if (!cancelled) {
          onNotice(error instanceof Error ? error.message : "读取备份历史失败。");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [onNotice]);

  async function download(format: "json" | "tar") {
    if (busy) return;
    if (
      includePrivate &&
      !window.confirm(
        "这个备份会包含私密空间和敏感财务记录。请只保存到你信任的设备，确定继续吗？",
      )
    ) {
      return;
    }
    setBusy(format);
    try {
      const response = await fetch(`/api/backup?format=check&includePrivate=${includePrivate}`, {
        cache: "no-store", redirect: "error",
      });
      const result = await response.json() as {ready?:boolean; error?:string};
      if (!response.ok || result.ready !== true) {
        onNotice(result.error || "请先检查登录和私密空间的解锁状态。");
        return;
      }
      const anchor = document.createElement("a");
      anchor.href = `/api/backup?format=${format}&includePrivate=${includePrivate}`;
      anchor.download = "";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      onNotice("已请求下载。请在浏览器中确认 " + format.toUpperCase() + " 文件下载完成，再关闭页面。");
      window.setTimeout(() => void loadHistory().catch(() => undefined), 1800);
    } catch {
      onNotice("未能验证下载权限，请检查网络和登录状态后重试。");
    } finally {
      setProgress("");
      setBusy("");
    }
  }

  async function inspect(file: File) {
    if(busy)return;
    setStrategy("skip");
    setBackupFile(file);
    setPreview(null);
    setArchive(null);
    setBusy("preview");
    try {
      if (!file.size || file.size>archiveLimit) throw new Error("请选择不超过 500 MB 的有效备份文件。");
      if (file.size>directTransferLimit && !file.name.toLowerCase().endsWith(".tar")) {
        throw new Error("超过 24 MB 的文件请使用完整 TAR 备份，保留原始 JSON 文件。");
      }
      const local = file.size>directTransferLimit
        ? await inspectArchive(file, (percent:number) => setProgress("正在本机校验附件 "+percent+"%"))
        : null;
      if (local) {
        // Validate transfer limits before asking for confirmation.
        Array.from(archiveParts(local));
      }
      setProgress("正在核对当前记录和备份目录…");
      const form = new FormData();
      form.set("action", "preview");
      appendBackup(form,file,local);
      const response = await fetch("/api/backup", { method:"POST", body:form, redirect:"error" });
      await checkReply(response);
      const result = (await response.json()) as {
        preview?: BackupPreview;
        error?: string;
      };
      if (!response.ok || !result.preview) {
        throw new Error(result.error || "备份预检失败。");
      }
      setArchive(local);
      setPreview(result.preview);
      onNotice("备份预检完成，尚未写入任何数据。");
    } catch (error) {
      setBackupFile(null);
      onNotice(error instanceof Error ? error.message : "备份预检失败。");
    } finally {
      setProgress("");
      setBusy("");
    }
  }

  async function restore() {
    if (!backupFile || !preview || busy) return;
    const message =
      strategy === "overwrite"
        ? `将恢复 ${preview.supportedRows} 行数据，并用备份覆盖相同主键的现有记录。此操作会改变已有数据，确定继续吗？`
        : `将合并 ${preview.supportedRows} 行数据，${preview.conflicts} 行冲突记录会保留现有版本。确定继续吗？`;
    if (!window.confirm(message)) return;
    setBusy("restore");
    try {
      const form = new FormData();
      form.set("action", "restore");
      form.set("previewStamp", preview.stamp);
      appendBackup(form,backupFile,archive);
      form.set("strategy", strategy);
      form.set("confirmation", "RESTORE");
      if (archive) {
        let completed=0;
        for (const group of archiveParts(archive)) {
          setProgress("正在核对并上传附件 "+completed+" / "+archive.files.length+"，请保持页面打开。");
          const part=new FormData();
          for (const [key,value] of form)part.append(key,value);
          part.set("action","stage");
          for (const {index,blob} of group)part.set("part-"+index,blob,"attachment");
          const reply=await fetch("/api/backup",{method:"POST",body:part,redirect:"error"});
          await checkReply(reply);
          const result=await reply.json() as {received?:number;error?:string};
          if(!reply.ok || result.received!==group.length){
            if(reply.status===409)setPreview(null);
            throw new Error(result.error||"附件未传完，未合并记录。");
          }
          completed+=group.length;
        }
      }
      setProgress("正在核对并合并记录，请勿重复提交。");
      const response = await fetch("/api/backup", { method:"POST", body:form, redirect:"error" });
      await checkReply(response);
      const result = (await response.json()) as {
        restored?: { rows: number; files: number };
        skipped?: { rows: number; files: number };
        missingFiles?: number;
        unsupportedRows?: number;
        error?: string;
      };
      if (!response.ok || !result.restored) {
        if(response.status===409)setPreview(null);
        throw new Error(result.error || "未确认恢复结果，请先刷新备份历史。");
      }
      const refreshed = await Promise.allSettled([loadHistory(), onRestored()]);
      setBackupFile(null);
      setArchive(null);
      setPreview(null);
      onNotice(
        `已写入 ${result.restored.rows} 行、${result.restored.files} 个文件，保留或跳过 ${result.skipped?.rows ?? 0} 行。`+
          (result.missingFiles?"仍有 "+result.missingFiles+" 个附件需要原始 TAR 备份。":"")+
          (result.unsupportedRows?"另有 "+result.unsupportedRows+" 行来自不支持的版本。":"")+
          (refreshed.some(r=>r.status==="rejected")?"页面未完全刷新，请刷新后核对。":""),
      );
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "恢复备份失败。");
    } finally {
      setProgress("");
      setBusy("");
    }
  }

  return (
    <section className="portability-center">
      <div className="portability-heading">
        <div>
          <span className="heading-icon green">
            <DatabaseBackup size={18} />
          </span>
          <div>
            <h3>数据备份与恢复</h3>
            <p>默认仅导出普通记录。备份文件未加密，请保存在你信任的设备上。</p>
          </div>
        </div>
        <label className="private-backup-toggle">
          <input
            type="checkbox"
            checked={includePrivate}
            disabled={!!busy}
            onChange={(event) => setIncludePrivate(event.target.checked)}
          />
          <span>
            <ShieldCheck size={15} />
            包含私密与敏感数据
          </span>
        </label>
      </div>

      <div className="backup-choice-grid">
        <button disabled={!!busy} onClick={() => void download("json")}>
          <span className="backup-choice-icon purple">
            <FileJson size={23} />
          </span>
          <span>
            <strong>元数据备份</strong>
            <small>JSON 格式，包含数据和附件清单，不含附件原件</small>
          </span>
          {busy === "json" ? <LoaderCircle className="spin" size={17} /> : <Download size={17} />}
        </button>
        <button disabled={!!busy} onClick={() => void download("tar")}>
          <span className="backup-choice-icon green">
            <FileArchive size={23} />
          </span>
          <span>
            <strong>完整可移植备份</strong>
            <small>TAR 格式，包含选定范围的数据和附件，恢复时逐个校验</small>
          </span>
          {busy === "tar" ? <LoaderCircle className="spin" size={17} /> : <Archive size={17} />}
        </button>
      </div>

      <div className="restore-area">
        <div className="restore-heading">
          <div>
            <RotateCcw size={18} />
            <span>
              <strong>恢复或迁移</strong>
              <small>支持 JSON（24 MB 内）或完整 TAR（500 MB 内），大文件会分批传输</small>
            </span>
          </div>
          <button onClick={onOpenLegacyImport}>
            导入 CSV / Markdown / 日历 <ChevronRight size={14} />
          </button>
        </div>
        <label className={`backup-drop ${busy === "preview" ? "busy" : ""}`}>
          {busy === "preview" ? (
            <LoaderCircle className="spin" size={26} />
          ) : (
            <Upload size={26} />
          )}
          <span>
            <strong>{backupFile?.name || "选择备份包进行预检"}</strong>
            <small>
              {backupFile
                ? `${fileSize(backupFile.size)} · 预检不会修改当前数据`
                : "选择 .json 或 .tar 文件"}
            </small>
          </span>
          <input
            type="file"
            disabled={!!busy}
            accept=".json,.tar,application/json,application/x-tar"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void inspect(file);
              event.target.value = "";
            }}
          />
        </label>

        {progress && <p role="status" aria-live="polite">{progress}</p>}
        {preview && (
          <div className="restore-preview">
            <header>
              <span>
                <CheckCircle2 size={17} /> 预检通过
              </span>
              <small>备份创建于 {dateText(preview.createdAt)}</small>
            </header>
            <div className="restore-preview-stats">
              <span>
                <strong>{preview.supportedTables}</strong> 张数据表
              </span>
              <span>
                <strong>{preview.supportedRows}</strong> 行数据
              </span>
              <span>
                <strong>{preview.files}</strong> 个附件
              </span>
              <span>
                <strong>{fileSize(preview.fileBytes)}</strong> 文件体积
              </span>
              <span>
                <strong>{preview.conflicts}</strong> 行冲突
              </span>
            </div>
            {archive && <p>大文件已在本机校验。确认后才会分批上传附件，全部核对通过后合并记录。传输中断时可能保留未关联的附件副本。</p>}
            {preview.warnings.length > 0 && (
              <div className="restore-warnings">
                <AlertTriangle size={16} />
                <span>{preview.warnings.join(" ")}</span>
              </div>
            )}
            <div className="restore-strategy">
              <label>
                <input
                  type="radio"
                  disabled={!!busy}
                  checked={strategy === "skip"}
                  onChange={() => setStrategy("skip")}
                />
                <span>
                  <strong>安全合并（推荐）</strong>
                  <small>相同主键保留当前版本，只加入缺失数据</small>
                </span>
              </label>
              <label>
                <input
                  type="radio"
                  disabled={!!busy}
                  checked={strategy === "overwrite"}
                  onChange={() => setStrategy("overwrite")}
                />
                <span>
                  <strong>以备份覆盖冲突</strong>
                  <small>用于回滚到备份内容，现有同主键数据会改变</small>
                </span>
              </label>
            </div>
            <button
              className="restore-confirm"
              onClick={() => void restore()}
              disabled={!!busy}
            >
              {busy === "restore" ? (
                <LoaderCircle className="spin" size={16} />
              ) : (
                <RotateCcw size={16} />
              )}
              {busy === "restore" ? "正在恢复…" : strategy === "skip" ? "确认合并缺失数据" : "确认覆盖冲突数据"}
            </button>
          </div>
        )}
      </div>

      <div className="backup-history">
        <header>
          <span>
            <History size={16} /> 最近操作
          </span>
          <small>记录备份与恢复结果，不保存密钥</small>
        </header>
        {operations.length ? (
          operations.slice(0, 6).map((operation) => (
            <article key={operation.id}>
              <span
                className={`backup-history-mark ${operation.operationType}`}
              >
                {operation.operationType === "restore" ? (
                  <RotateCcw size={14} />
                ) : (
                  <Download size={14} />
                )}
              </span>
              <span>
                <strong>
                  {operation.operationType === "restore" ? "恢复" : "备份"} ·{" "}
                  {operation.scope === "full" ? "完整包" : "元数据"}
                </strong>
                <small>
                  {operation.rowCount} 行 · {operation.fileCount} 个文件 ·{" "}
                  {dateText(operation.createdAt)}
                </small>
              </span>
              {operation.status !== "completed" ? <em>未完成</em> : operation.includePrivate && <em>含私密</em>}
            </article>
          ))
        ) : (
          <p className="backup-history-empty">
            完成第一次正式备份后，操作记录会显示在这里。
          </p>
        )}
      </div>
    </section>
  );
}
