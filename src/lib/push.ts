"use client";

import { fetchPushPublicKey, removePushSubscription, savePushSubscription } from "./api";
import { describeDevice } from "./device-id";

/** Trạng thái nhắc chấm công trên máy đang dùng. */
export type PushState =
  | "unsupported" // trình duyệt không hỗ trợ (Zalo/Facebook, máy cũ…)
  | "ios-install" // iPhone/iPad: phải "Thêm vào Màn hình chính" rồi mở từ biểu tượng
  | "server-off" // máy chủ chưa có khoá thông báo
  | "denied" // người dùng đã chặn thông báo
  | "off"
  | "on";

export interface PushEnv {
  userAgent: string;
  standalone: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
}

export function readPushEnv(): PushEnv {
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    userAgent: nav.userAgent,
    standalone: Boolean(nav.standalone) || window.matchMedia?.("(display-mode: standalone)").matches === true,
    hasServiceWorker: "serviceWorker" in nav,
    hasPushManager: "PushManager" in window,
    hasNotification: "Notification" in window,
  };
}

export function isIos(ua: string): boolean {
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile/i.test(ua));
}

/** Máy này có thể bật nhắc không (chưa xét quyền/đăng ký). */
export function capability(env: PushEnv): "ok" | "ios-install" | "unsupported" {
  if (isIos(env.userAgent) && !env.standalone) return "ios-install";
  if (!env.hasServiceWorker || !env.hasPushManager || !env.hasNotification) return "unsupported";
  return "ok";
}

function keyToBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = base64url.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((base64url.length + 3) % 4);
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  return existing ?? navigator.serviceWorker.register("/sw.js", { scope: "/" });
}

export async function getPushState(): Promise<PushState> {
  const cap = capability(readPushEnv());
  if (cap !== "ok") return cap;
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

/** Bật nhắc: xin quyền, đăng ký với dịch vụ push, lưu lên máy chủ. */
export async function enablePush(): Promise<PushState> {
  const cap = capability(readPushEnv());
  if (cap !== "ok") return cap;
  const server = await fetchPushPublicKey();
  if (!server.enabled || !server.publicKey) return "server-off";
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const reg = await registration();
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  const key = keyToBytes(server.publicKey);
  // Đăng ký cũ ký bằng khoá khác (máy chủ đổi khoá) → huỷ rồi đăng ký lại.
  const oldKey = sub?.options.applicationServerKey;
  if (sub && oldKey && new Uint8Array(oldKey).join() !== key.join()) { await sub.unsubscribe(); sub = null; }
  try {
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  } catch {
    throw new Error("Điện thoại chưa đăng ký được nhận thông báo. Kiểm tra mạng, quyền thông báo của trình duyệt rồi thử lại.");
  }
  await savePushSubscription(sub.toJSON(), describeDevice());
  return "on";
}

export async function disablePush(): Promise<PushState> {
  const reg = await navigator.serviceWorker?.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await removePushSubscription(sub.endpoint).catch(() => undefined);
    await sub.unsubscribe();
  }
  return "off";
}

/** Đăng nhập lại / mở app: nếu máy đã bật nhắc thì gửi lại đăng ký (gắn đúng tài khoản đang dùng). */
export async function refreshPushSubscription(): Promise<void> {
  if (capability(readPushEnv()) !== "ok" || Notification.permission !== "granted") return;
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (sub) await savePushSubscription(sub.toJSON(), describeDevice());
}
