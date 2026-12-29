/**
 * Chấm công selfie: chụp 1 ảnh → BẮT BUỘC khớp ảnh hồ sơ → lưu.
 * - Phải ở trong hàng rào GPS công ty (checkin-location.ts).
 * - Điểm giống ảnh hồ sơ phải đạt ngưỡng chung mới ghi nhận.
 * - Bắt buộc thấy trọn mặt; điểm ảnh thật/khuôn mặt sống chỉ gắn cờ xem lại.
 * - Mỗi tài khoản chỉ chấm công từ MỘT điện thoại đã gắn (deviceId).
 * Lưu ý: điểm do máy người dùng tính và gửi lên; máy chủ không chạy lại mô hình.
 */

import { FACE_LIVE_THRESHOLD, FACE_MATCH_THRESHOLD, FACE_REAL_THRESHOLD, faceCaptureError } from "../../../src/lib/checkin-rules";

export { FACE_LIVE_THRESHOLD, FACE_MATCH_THRESHOLD, FACE_REAL_THRESHOLD };

/** Điểm do máy người dùng gửi: số 0..1, hoặc null/undefined = không đo được. */
export function parseFaceScore(value: unknown): number | null | "invalid" {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) return "invalid";
  return value;
}

/** Mã thiết bị do app tạo ngẫu nhiên và lưu trên máy. */
export function validDeviceId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9-]{16,64}$/.test(value);
}

export type CheckinFlag = "match" | "mismatch" | "unchecked" | "suspect";

/** Cờ đối chiếu cho 1 lượt chụp: không có ảnh → null. */
export function checkinFlag(photoKey: string | null, score: number | null | undefined, real?: number | null, live?: number | null): CheckinFlag | null {
  if (!photoKey) return null;
  if (score == null || !Number.isFinite(score)) return "unchecked";
  if (score < FACE_MATCH_THRESHOLD) return "mismatch";
  if (real != null && Number.isFinite(real) && real < FACE_REAL_THRESHOLD) return "suspect";
  if (live != null && Number.isFinite(live) && live < FACE_LIVE_THRESHOLD) return "suspect";
  return "match";
}

/** Lỗi nếu ảnh chưa đủ điều kiện ghi nhận (thiếu điểm hoặc không khớp ảnh hồ sơ). */
export function requireFaceCapture(score: number | null, fullyVisible: boolean | undefined, unobstructed: boolean | undefined): string | null {
  return faceCaptureError(score, fullyVisible, unobstructed);
}

/** Nhãn ngắn mô tả máy (hiển thị cho HR), cắt gọn, bỏ ký tự lạ. */
export function deviceLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.replace(/[^\p{L}\p{N} .,;:()/_+-]/gu, "").trim().slice(0, 80);
  return clean || null;
}
