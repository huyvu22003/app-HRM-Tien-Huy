/**
 * Web Push không dùng thư viện ngoài (chạy được trên Cloudflare Workers):
 * - Mã hoá nội dung theo RFC 8291 (aes128gcm, RFC 8188).
 * - Xác thực máy chủ bằng VAPID (RFC 8292, JWT ES256).
 *
 * Khoá VAPID: secret `VAPID_PRIVATE_JWK` (JWK P-256 có d, x, y) — được tạo trong
 * GitHub Actions và đặt bằng `wrangler secret put`, không nằm trong repo.
 */

export interface PushSubscriptionKeys {
  endpoint: string;
  p256dh: string; // base64url, điểm P-256 không nén (65 byte)
  auth: string; // base64url, 16 byte
}

export interface VapidKeys {
  privateKey: CryptoKey;
  publicKeyRaw: Uint8Array; // 65 byte
}

const enc = new TextEncoder();

export function b64urlEncode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(value: string): Uint8Array {
  const b64 = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}

/** HKDF một khối (đầu ra ≤ 32 byte) như RFC 8291 mô tả. */
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const prk = await hmac(salt, ikm);
  return (await hmac(prk, concat(info, new Uint8Array([1])))).slice(0, length);
}

function publicJwkFromRaw(raw: Uint8Array): JsonWebKey {
  return { kty: "EC", crv: "P-256", x: b64urlEncode(raw.slice(1, 33)), y: b64urlEncode(raw.slice(33, 65)), ext: true };
}

/** Đọc khoá VAPID từ JWK (chuỗi JSON). Sai định dạng → null. */
export async function loadVapidKeys(jwkJson: string | undefined): Promise<VapidKeys | null> {
  if (!jwkJson) return null;
  try {
    const jwk = JSON.parse(jwkJson) as JsonWebKey;
    if (jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.d || !jwk.x || !jwk.y) return null;
    const privateKey = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d: jwk.d, x: jwk.x, y: jwk.y }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const publicKeyRaw = concat(new Uint8Array([4]), b64urlDecode(jwk.x), b64urlDecode(jwk.y));
    return { privateKey, publicKeyRaw };
  } catch {
    return null;
  }
}

/** Header Authorization VAPID cho một endpoint (aud = origin của dịch vụ push). */
export async function vapidAuthorization(endpoint: string, keys: VapidKeys, subject: string, now = Date.now()): Promise<string> {
  const header = b64urlEncode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64urlEncode(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })));
  const unsigned = `${header}.${claims}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, enc.encode(unsigned)));
  return `vapid t=${unsigned}.${b64urlEncode(sig)}, k=${b64urlEncode(keys.publicKeyRaw)}`;
}

/**
 * Mã hoá nội dung cho một thiết bị (RFC 8291). `fixed` chỉ dùng trong test để tái lập
 * ví dụ của RFC (salt + cặp khoá máy chủ cố định).
 */
export async function encryptPayload(
  sub: Pick<PushSubscriptionKeys, "p256dh" | "auth">,
  payload: Uint8Array,
  fixed?: { salt: Uint8Array; asPrivateJwk: JsonWebKey },
): Promise<Uint8Array> {
  const uaPublic = b64urlDecode(sub.p256dh);
  const authSecret = b64urlDecode(sub.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4 || authSecret.length < 16) throw new Error("invalid subscription keys");

  let asPrivate: CryptoKey;
  let asPublic: Uint8Array;
  if (fixed) {
    asPrivate = await crypto.subtle.importKey("jwk", fixed.asPrivateJwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
    asPublic = concat(new Uint8Array([4]), b64urlDecode(fixed.asPrivateJwk.x!), b64urlDecode(fixed.asPrivateJwk.y!));
  } else {
    const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
    asPrivate = pair.privateKey;
    asPublic = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  }
  const uaKey = await crypto.subtle.importKey("jwk", publicJwkFromRaw(uaPublic), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits(ecdhParams(uaKey), asPrivate, 256));

  const keyInfo = concat(enc.encode("WebPush: info\0"), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);

  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, concat(payload, new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 0x10, 0]); // 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

/** Tham số ECDH chuẩn WebCrypto (`public`); kiểu workers-types đặt tên `$public` nên cần ép kiểu. */
function ecdhParams(publicKey: CryptoKey): Parameters<SubtleCrypto["deriveBits"]>[0] {
  return { name: "ECDH", public: publicKey } as unknown as Parameters<SubtleCrypto["deriveBits"]>[0];
}

export interface PushMessage {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

/** Gửi 1 thông báo. Trả mã HTTP của dịch vụ push (404/410 = đăng ký đã hết hạn). */
export async function sendPush(sub: PushSubscriptionKeys, message: PushMessage, keys: VapidKeys, subject: string, ttlSeconds = 3600): Promise<number> {
  const body = await encryptPayload(sub, enc.encode(JSON.stringify(message)));
  const res = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapidAuthorization(sub.endpoint, keys, subject),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(ttlSeconds),
      Urgency: "high",
    },
    body,
  });
  return res.status;
}
