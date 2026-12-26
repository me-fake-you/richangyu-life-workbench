import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { spawnSync } from "node:child_process";
import process from "node:process";

const textExtensions = new Set([
  ".java", ".kt", ".gradle", ".kts", ".xml", ".properties", ".ps1", ".sh",
  ".css",
  ".html",
  ".js",
  ".json",
  ".md",
  ".mjs",
  ".sql",
  ".svg",
  ".ts",
  ".tsx",
  ".txt",
  ".yml",
  ".yaml",
]);

// A source zip may be unpacked inside another, unrelated Git checkout.
// Only ask Git for its file list when this project has its own metadata.
async function sourceFiles() {
  if (existsSync(".git")) {
    const git = process.env.GIT_BINARY || (process.platform === "win32" ? "git.exe" : "git");
    const tracked = spawnSync(git, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      cwd:process.cwd(),encoding:"buffer",
    });
    if (tracked.status !== 0) throw new Error(tracked.stderr?.toString("utf8") || "无法读取 Git 文件列表。");
    return tracked.stdout.toString("utf8").split("\0").filter(Boolean);
  }
  const ignored = new Set([".git", "node_modules", ".next", ".vinext", "dist", "out", "outputs",
    "work", ".wrangler", ".gradle", ".idea", ".cxx", "coverage", ".sites-runtime", ".yarn"]);
  const files=[];
  async function walk(parent) {
    for (const entry of await readdir(parent||".",{withFileTypes:true})) {
      const path=join(parent,entry.name).replaceAll("\\","/");
      if (entry.isDirectory() && !ignored.has(entry.name) && !/^android\/(?:app\/)?build$/.test(path)) {
        await walk(path);
      } else if(entry.isFile() && path!==".openai/hosting.json" && entry.name!=="next-env.d.ts" && entry.name!=="local.properties") {
        files.push(path);
      }
    }
  }
  await walk("");
  return files;
}

const filenames=(await sourceFiles()).filter(file=>textExtensions.has(extname(file).toLowerCase()));
if (!filenames.length || !filenames.includes("package.json")) throw new Error("未找到项目源码，无法检查编码。");
let verified=0;
const decoder = new TextDecoder("utf-8", { fatal: true });
const mojibake =
  /(?:\uFFFD|鈥[溾€]|锛[屽哄]|銆[併]|鏃ュ父|鐢熸椿|瀹夎|绉佸瘑|鍚屾)/u;
const failures = [];

for (const filename of filenames) {
  try {
    const bytes = await readFile(filename);
    const content = decoder.decode(bytes);
    verified++;
    if (filename !== "scripts/check-encoding.mjs" && mojibake.test(content)) {
      failures.push(`${filename}：疑似 UTF-8 二次解码乱码`);
    }
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      continue;
    }
    failures.push(`${filename}：${error instanceof Error ? error.message : "不是有效 UTF-8"}`);
  }
}

if (failures.length) {
  throw new Error(`编码检查失败：\n${failures.map((item) => `- ${item}`).join("\n")}`);
}

if (!verified) throw new Error("未能验证任何源码文件。");
console.log(`编码检查通过：${verified} 个文本文件均为有效 UTF-8。`);
