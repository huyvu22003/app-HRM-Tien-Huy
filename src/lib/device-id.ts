/**
 * Mã thiết bị chấm công: chuỗi ngẫu nhiên tạo một lần và lưu trên điện thoại.
 * Máy chủ gắn tài khoản với mã này ở lượt chấm công đầu tiên; xoá dữ liệu
 * trình duyệt / đổi trình duyệt / đổi máy → mã mới → cần HR "Gỡ gắn máy".
 */
const KEY = "hrm_device_id";

function randomId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function getDeviceId(storage: Pick<Storage, "getItem" | "setItem"> | null = safeStorage()): string {
  try {
    const existing = storage?.getItem(KEY);
    if (existing && /^[A-Za-z0-9-]{16,64}$/.test(existing)) return existing;
    const id = randomId();
    storage?.setItem(KEY, id);
    return id;
  } catch {
    return randomId();
  }
}

function safeStorage(): Storage | null {
  try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; }
}

/** Nhãn dễ đọc cho HR: "iPhone · Safari", "Android · Zalo"… */
export function describeDevice(ua: string = typeof navigator !== "undefined" ? navigator.userAgent : ""): string {
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? (ua.match(/Android[^;)]*;\s*([^;)]+?)(?:\s+Build|\))/)?.[1]?.trim() || "Android") : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : "Thiết bị";
  const browser = /Zalo/i.test(ua) ? "Zalo" : /FBAN|FBAV/.test(ua) ? "Facebook" : /EdgA?\//.test(ua) ? "Edge" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Trình duyệt";
  return `${os} · ${browser}`;
}
