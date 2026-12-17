/**
 * Chấm công selfie kiểu "chụp – lưu – đối chiếu sau":
 * - Ảnh + GPS + giờ máy chủ là bằng chứng; KHÔNG chặn chấm công vì điểm khuôn mặt.
 * - Điểm giống ảnh hồ sơ (nếu máy tính được) chỉ để gắn cờ cho HR xem lại.
 * - Mỗi tài khoản chỉ chấm công từ MỘT điện thoại đã gắn (deviceId).
 */

/** Ngưỡng giống ảnh hồ sơ để KHÔNG gắn cờ (giữ nguyên ngưỡng cũ 0.55). */
export const FACE_MATCH_THRESHOLD = 0.55;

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

export type CheckinFlag = "match" | "mismatch" | "unchecked";

/** Cờ đối chiếu cho 1 lượt chụp: không có ảnh → null. */
export function checkinFlag(photoKey: string | null, score: number | null | undefined): CheckinFlag | null {
  if (!photoKey) return null;
  if (score == null || !Number.isFinite(score)) return "unchecked";
  return score >= FACE_MATCH_THRESHOLD ? "match" : "mismatch";
}

/** Nhãn ngắn mô tả máy (hiển thị cho HR), cắt gọn, bỏ ký tự lạ. */
export function deviceLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.replace(/[^\p{L}\p{N} .,;:()/_+-]/gu, "").trim().slice(0, 80);
  return clean || null;
}
