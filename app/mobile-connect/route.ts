import {chatGPTSignInPath, getChatGPTUser} from "../chatgpt-auth";

export const dynamic="force-dynamic";

// WebView only needs a same-origin document for its authenticated fetch bridge.
// No workbench data, service worker, AI client or application bundle is loaded.
export async function GET(request:Request) {
  if(!(await getChatGPTUser())?.email) {
    return new Response(null,{status:302,headers:{location:chatGPTSignInPath("/mobile-connect"),"cache-control":"no-store"}});
  }
  const url=new URL(request.url);
  if(url.search)return new Response(null,{status:400});
  return new Response(
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8">'+
    '<meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>连接日常屿</title><style>body{min-height:72vh;margin:0;display:grid;place-items:center;background:#f6f8f5;color:#1d5043;font:16px/1.7 system-ui}main{max-width:21rem;padding:20px;text-align:center}h1{font-size:22px}p{color:#526b61}</style>'+
    '<main><h1>登录成功</h1><p>正在读取工作台，完成后会自动回到 App。</p></main></html>',
    {headers:{"content-type":"text/html; charset=utf-8","cache-control":"private, no-store",
      "content-security-policy":"default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      "referrer-policy":"no-referrer","x-content-type-options":"nosniff"}}
  );
}
