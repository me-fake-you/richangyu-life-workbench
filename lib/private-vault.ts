const encoder = new TextEncoder();
const COOKIE_NAME = "richangyu_private_vault";

type VaultSettings = {
  credential_hash: string;
  salt: string;
  lock_timeout_minutes: number;
};

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function timingSafeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

async function derivePinHash(pin: string, salt: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: base64ToBytes(salt),
      iterations: 160_000,
    },
    key,
    256,
  );
  return bytesToBase64(new Uint8Array(bits));
}

async function tokenSignature(hash: string, expiresAt: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(hash),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`private-vault:${expiresAt}`),
  );
  return bytesToBase64(new Uint8Array(signature))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export async function ensurePrivateVaultSchema(DB: D1Database) {
  await DB.prepare(
    `CREATE TABLE IF NOT EXISTS private_vault_settings (
       id TEXT PRIMARY KEY NOT NULL DEFAULT 'default',
       credential_hash TEXT NOT NULL,
       salt TEXT NOT NULL,
       lock_timeout_minutes INTEGER NOT NULL DEFAULT 30,
       created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
       updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
     )`,
  ).run();
}

export async function getVaultSettings(DB: D1Database) {
  await ensurePrivateVaultSchema(DB);
  return DB.prepare(
    `SELECT credential_hash, salt, lock_timeout_minutes
     FROM private_vault_settings WHERE id = 'default'`,
  ).first<VaultSettings>();
}

export async function setVaultPin(
  DB: D1Database,
  pin: string,
  lockTimeoutMinutes = 30,
) {
  if (!/^\d{6,12}$/.test(pin)) {
    throw new Error("独立密码需要使用 6—12 位数字。");
  }
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const salt = bytesToBase64(saltBytes);
  const hash = await derivePinHash(pin, salt);
  await DB.prepare(
    `INSERT INTO private_vault_settings
     (id, credential_hash, salt, lock_timeout_minutes)
     VALUES ('default', ?, ?, ?)
     ON CONFLICT(id) DO NOTHING`,
  )
    .bind(
      hash,
      salt,
      Math.max(5, Math.min(1440, Math.round(lockTimeoutMinutes) || 30)),
    )
    .run();
  return { lockTimeoutMinutes };
}

export async function verifyVaultPin(DB: D1Database, pin: string) {
  const settings = await getVaultSettings(DB);
  if (!settings) return null;
  const candidate = await derivePinHash(pin, settings.salt);
  return timingSafeEqual(candidate, settings.credential_hash)
    ? settings
    : null;
}

function cookieValue(request: Request) {
  const cookies = request.headers.get("cookie") || "";
  const match = cookies.match(
    new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`),
  );
  try { return match?.[1] ? decodeURIComponent(match[1]) : ""; }
  catch { return ""; }
}

export async function isPrivateVaultUnlocked(
  request: Request,
  DB: D1Database,
) {
  const subject = request.headers.get("oai-authenticated-user-id") || request.headers.get("oai-authenticated-user-email");
  const value = cookieValue(request);
  if (!subject || !/^\d{13}\.[\w-]{43}$/.test(value)) return false;
  const [expiresAt, signature] = value.split(".");
  if (Number(expiresAt) <= Date.now() || Number(expiresAt) > Date.now() + 86400000) return false;
  const settings = await getVaultSettings(DB);
  if (!settings) return false;
  const expected = await tokenSignature(settings.credential_hash, JSON.stringify(["web", subject, expiresAt]));
  return timingSafeEqual(signature, expected);
}

export async function unlockedCookie(
  settings: VaultSettings,
  subject: string,
  secure = true,
) {
  const seconds = Math.max(
    300,
    Math.min(86_400, Number(settings.lock_timeout_minutes) * 60),
  );
  const expiresAt = String(Date.now() + seconds * 1000);
  if (!subject) throw new Error("未确认当前登录账号。");
  const signature = await tokenSignature(settings.credential_hash, JSON.stringify(["web", subject, expiresAt]));
  return `${COOKIE_NAME}=${encodeURIComponent(
    `${expiresAt}.${signature}`,
  )}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${
    secure ? "; Secure" : ""
  }`;
}

export function lockedCookie(secure = true) {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${
    secure ? "; Secure" : ""
  }`;
}

// Mobile unlocks live in process memory on the device. A browser cookie alone
// cannot unlock the native view, and a mobile grant is never a browser cookie.
export async function issueMobileGrant(settings: VaultSettings, subject: string) {
  const expires = Date.now() + Math.min(300000,Math.max(1,settings.lock_timeout_minutes)*60000);
  const signature = await tokenSignature(settings.credential_hash, JSON.stringify(["mobile",subject,expires]));
  return {grant: String(expires)+"."+signature, expires};
}

export async function acceptsMobileGrant(DB: D1Database, subject: string, value: unknown) {
  if(typeof value!=="string"||!/^\d{13}\.[\w-]{43}$/.test(value))return false;
  const [stamp,mac]=value.split(".");
  const expires=Number(stamp);
  if(expires<=Date.now()||expires>Date.now()+300000)return false;
  const settings=await getVaultSettings(DB);
  if(!settings)return false;
  const expected=await tokenSignature(settings.credential_hash,JSON.stringify(["mobile",subject,expires]));
  return timingSafeEqual(mac,expected);
}

export async function guardedVaultLogin(DB: D1Database, subject: string, pin: string, setup: boolean) {
  if(!/^\d{6,12}$/.test(pin))return {error:"独立密码需要 6 至 12 位数字。",status:422} as const;
  const current=await getVaultSettings(DB);
  if(setup&&current)return {error:"密码已经设置，请使用原密码解锁。",status:409} as const;
  if(!setup&&!current)return {error:"请先设置独立密码。",status:409} as const;
  // A failed attempt counts before verification so simultaneous attempts share a limit.
  const actor=bytesToBase64(new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(subject))));
  await DB.prepare("CREATE TABLE IF NOT EXISTS vault_attempts_v1 (actor TEXT PRIMARY KEY, started INTEGER NOT NULL, uses INTEGER NOT NULL)").run();
  const now=Date.now();
  const claim=await DB.prepare(
    "INSERT INTO vault_attempts_v1(actor,started,uses) VALUES(?,?,1) ON CONFLICT(actor) DO UPDATE SET " +
    "uses=CASE WHEN started<=? THEN 1 ELSE uses+1 END, started=CASE WHEN started<=? THEN excluded.started ELSE started END WHERE started<=? OR uses<5"
  ).bind(actor,now,now-300000,now-300000,now-300000).run();
  if(claim.meta.changes!==1)return {error:"尝试次数过多，请 5 分钟后再试。",status:429} as const;
  if(setup)await setVaultPin(DB,pin,30);
  const verified=await verifyVaultPin(DB,pin);
  if(!verified)return {error:"独立密码不正确。",status:403} as const;
  await DB.prepare("DELETE FROM vault_attempts_v1 WHERE actor=?").bind(actor).run();
  return {verified,status:200} as const;
}
