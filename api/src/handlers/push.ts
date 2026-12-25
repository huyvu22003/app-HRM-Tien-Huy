import type { Env } from "../middleware/auth";
import { json, error, readJson } from "../utils";
import { b64urlDecode, b64urlEncode, loadVapidKeys, sendPush, type PushMessage, type PushSubscriptionKeys } from "./web-push";

/** Định danh máy chủ gửi push (VAPID `sub`): URL app, không dùng email cá nhân. */
export function vapidSubject(env: Env): string {
  return env.VAPID_SUBJECT || "https://app-hrm-tien-huy.pages.dev";
}

/** Chỉ chấp nhận endpoint HTTPS của dịch vụ push trình duyệt (chặn gửi request tới địa chỉ tuỳ ý). */
const PUSH_HOSTS = [/\.googleapis\.com$/, /\.push\.apple\.com$/, /\.mozilla\.com$/, /\.mozaws\.net$/, /\.notify\.windows\.com$/];

export function validSubscription(v: unknown): PushSubscriptionKeys | null {
  if (!v || typeof v !== "object") return null;
  const o = v as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof o.endpoint !== "string" || o.endpoint.length > 1000) return null;
  let url: URL;
  try { url = new URL(o.endpoint); } catch { return null; }
  if (url.protocol !== "https:" || !PUSH_HOSTS.some((re) => re.test(url.hostname))) return null;
  const p256dh = o.keys?.p256dh, auth = o.keys?.auth;
  if (typeof p256dh !== "string" || typeof auth !== "string") return null;
  try {
    const pub = b64urlDecode(p256dh), sec = b64urlDecode(auth);
    if (pub.length !== 65 || pub[0] !== 4 || sec.length < 16 || sec.length > 32) return null;
  } catch { return null; }
  return { endpoint: o.endpoint, p256dh, auth };
}

/** GET /api/push/public-key — khoá công khai VAPID cho trình duyệt đăng ký. */
export async function getPushPublicKey(env: Env): Promise<Response> {
  const keys = await loadVapidKeys(env.VAPID_PRIVATE_JWK);
  if (!keys) return json({ enabled: false, publicKey: null });
  return json({ enabled: true, publicKey: b64urlEncode(keys.publicKeyRaw) });
}

/** POST /api/push/subscribe — lưu (hoặc chuyển chủ) đăng ký nhận thông báo của máy này. */
export async function subscribePush(request: Request, env: Env, userId: number): Promise<Response> {
  const body = await readJson<{ subscription?: unknown; userAgent?: unknown }>(request);
  const sub = validSubscription(body.subscription);
  if (!sub) return error("Đăng ký nhận thông báo không hợp lệ", 400);
  const ua = typeof body.userAgent === "string" ? body.userAgent.slice(0, 120) : null;
  // Một máy chỉ thuộc một tài khoản: đăng nhập tài khoản khác thì chuyển chủ.
  await env.DB.prepare(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh,
       auth = excluded.auth, user_agent = excluded.user_agent, fail_count = 0`,
  ).bind(userId, sub.endpoint, sub.p256dh, sub.auth, ua).run();
  return json({ success: true }, 201);
}

/** POST /api/push/unsubscribe — tắt nhắc trên máy này. */
export async function unsubscribePush(request: Request, env: Env, userId: number): Promise<Response> {
  const body = await readJson<{ endpoint?: unknown }>(request);
  if (typeof body.endpoint !== "string") return error("Thiếu endpoint", 400);
  await env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?").bind(body.endpoint, userId).run();
  return json({ success: true });
}

interface StoredSubscription { id: number; endpoint: string; p256dh: string; auth: string }

/**
 * Gửi tới các máy đã đăng ký; xoá đăng ký hết hạn (404/410), đếm lỗi các trường hợp khác.
 * Trả số máy gửi thành công.
 */
export async function deliver(env: Env, subs: StoredSubscription[], message: PushMessage): Promise<number> {
  const keys = await loadVapidKeys(env.VAPID_PRIVATE_JWK);
  if (!keys || subs.length === 0) return 0;
  const subject = vapidSubject(env);
  const results = await Promise.all(subs.map(async (s) => {
    try { return { s, status: await sendPush(s, message, keys, subject) }; } catch { return { s, status: 0 }; }
  }));
  const gone = results.filter((r) => r.status === 404 || r.status === 410).map((r) => r.s.id);
  const failed = results.filter((r) => r.status !== 404 && r.status !== 410 && (r.status < 200 || r.status >= 300)).map((r) => r.s.id);
  const ok = results.filter((r) => r.status >= 200 && r.status < 300).map((r) => r.s.id);
  const stmts = [];
  if (gone.length) stmts.push(env.DB.prepare(`DELETE FROM push_subscriptions WHERE id IN (${gone.map(() => "?").join(",")})`).bind(...gone));
  if (failed.length) stmts.push(env.DB.prepare(`UPDATE push_subscriptions SET fail_count = fail_count + 1 WHERE id IN (${failed.map(() => "?").join(",")})`).bind(...failed));
  if (ok.length) stmts.push(env.DB.prepare(`UPDATE push_subscriptions SET fail_count = 0, last_success_at = datetime('now') WHERE id IN (${ok.map(() => "?").join(",")})`).bind(...ok));
  if (stmts.length) await env.DB.batch(stmts);
  return ok.length;
}

/** POST /api/push/test — gửi thử tới các máy của chính tài khoản này. */
export async function testPush(env: Env, userId: number): Promise<Response> {
  if (!(await loadVapidKeys(env.VAPID_PRIVATE_JWK))) return error("Máy chủ chưa bật thông báo đẩy", 503);
  const { results } = await env.DB.prepare("SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?").bind(userId).all<StoredSubscription>();
  if (!results.length) return error("Máy này chưa bật nhắc chấm công", 404);
  const sent = await deliver(env, results, { title: "HRM Tiến Huy", body: "Thông báo thử: điện thoại của bạn đã nhận được nhắc chấm công.", url: "/", tag: "push-test" });
  if (!sent) return error("Không gửi được thông báo. Hãy tắt rồi bật lại nhắc chấm công.", 502);
  return json({ success: true, sent });
}
