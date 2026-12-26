import { getChatGPTUser } from "../../chatgpt-auth";
import { ensureAdvancedSchema } from "../../../lib/advanced-store";
import { getLifeBindings } from "../../../lib/life-store";
import {
  getVaultSettings,
  isPrivateVaultUnlocked,
  lockedCookie,
  guardedVaultLogin,
  unlockedCookie,

} from "../../../lib/private-vault";

async function currentUser(request:Request) {
   const origin=request.headers.get("origin");
   if(request.headers.get("sec-fetch-site")==="cross-site"||((origin!==null||request.method!=="GET")&&origin!==new URL(request.url).origin))return null;
   return getChatGPTUser();
 }

 function pin(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export async function GET(request: Request) {
  try {
    const user=await currentUser(request);
    if(!user)return Response.json({error:"请重新登录。"},{status:403});
    await ensureAdvancedSchema();
    const { DB } = getLifeBindings();
    const settings = await getVaultSettings(DB);
    return Response.json({
      configured: Boolean(settings),
      unlocked: settings
        ? await isPrivateVaultUnlocked(request, DB)
        : false,
      lockTimeoutMinutes: settings?.lock_timeout_minutes ?? 30,
    },{headers:{"cache-control":"private, no-store"}});
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "读取私密空间失败。" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const user=await currentUser(request);
    if(!user)return Response.json({error:"请重新登录。"},{status:403});
    await ensureAdvancedSchema();
    const { DB } = getLifeBindings();
    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body.action ?? "unlock");
    if(action!=="unlock"&&action!=="setup")return Response.json({error:"操作无效。"},{status:422});
     const result=await guardedVaultLogin(DB,request.headers.get("oai-authenticated-user-id")||user.email,pin(body.pin),action==="setup");
     if(result.status!==200)return Response.json({error:result.error},{status:result.status});
     const {verified}=result;
     return new Response(
      JSON.stringify({ configured: true, unlocked: true }),
      {
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control":"private, no-store",
          "set-cookie": await unlockedCookie(
            verified,
            request.headers.get("oai-authenticated-user-id") || user.email,
            new URL(request.url).protocol === "https:",
          ),
        },
      },
    );
  } catch {
    return Response.json(
      { error: "私密空间暂时无法解锁，请检查连接后重试。" },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  if(!await currentUser(request))return Response.json({error:"请重新登录。"},{status:403});
  const reset = new URL(request.url).searchParams.get("reset") === "true";
  if (reset) {
    await ensureAdvancedSchema();
    const { DB } = getLifeBindings();
    if (!(await isPrivateVaultUnlocked(request, DB))) {
      return Response.json(
        { error: "重置独立密码前需要先解锁私密空间。" },
        { status: 403 },
      );
    }
    await DB.prepare(
      "DELETE FROM private_vault_settings WHERE id = 'default'",
    ).run();
  }
  return new Response(null, {
    status: 204,
    headers: {
      "set-cookie": lockedCookie(
        new URL(request.url).protocol === "https:",
      ),
    },
  });
}
