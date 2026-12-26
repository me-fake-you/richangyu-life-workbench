// Only raster images render in the workbench. Documents open through the
// system download flow so that untrusted files never execute on this origin.
const renderable = new Set(["image/jpeg","image/png","image/webp","image/gif","image/avif"]);
export function attachmentHeaders(filename: string | null, mime: string | null) {
  const type = mime?.toLowerCase().trim() || "application/octet-stream";
  const inline = renderable.has(type);
  const contentType = inline || type === "application/pdf" ? type : "application/octet-stream";
  const safeName = (filename || "file").replace(/[\\/\r\n]/g,"_").toWellFormed();
  const encoded = encodeURIComponent(safeName).replace(/['()*]/g,c=>"%"+c.charCodeAt(0).toString(16).toUpperCase());
  return new Headers({
    "content-type": contentType,
    "content-disposition": (inline ? "inline" : "attachment")+"; filename*=UTF-8''"+encoded,
    "cache-control":"private, no-store",
    "x-content-type-options":"nosniff",
    "referrer-policy":"no-referrer",
    "content-security-policy":"default-src 'none'; sandbox",
    "cross-origin-resource-policy":"same-origin",
  });
}
