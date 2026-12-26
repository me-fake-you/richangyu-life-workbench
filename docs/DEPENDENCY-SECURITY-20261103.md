# 构建与依赖安全记录

2026-12-26 更新。当前版本以 package-lock.json 和 Android 构建文件为准。

- Node.js 最低为 22.19.0。持续集成使用 22.22.0，按锁文件运行 npm ci。
- Next 与 eslint-config-next 使用 16.5.3。React、React DOM 与 React Server DOM 使用 19.3.1。
- Vinext 1.4.9、Vite 8.4.6、Wrangler 4.176.1、Cloudflare Vite 插件 1.72.4。保留针对嵌套依赖的局部版本约束。
- Android 使用 ExifInterface 1.4.2，预览签名由原工作流提供，固定证书的发布构建关闭调试。
- 单独运行 npm audit 和 npm audit --omit=dev --audit-level=high。审计结论跟随当时的公告库，仍需持续关注后续公告。
- Android 静态检查保留一条兼容提示。Android 5.1 忽略 usesCleartextTraffic，应用继续限制工作台根地址为 HTTPS。加密草稿和待提交内容需要 Android 6 或更高版本。
