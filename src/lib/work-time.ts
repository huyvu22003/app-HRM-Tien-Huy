// Giờ làm việc dùng CHUNG cho Worker (dashboard) và giao diện (nhật ký chấm công).
// Đổi giờ vào ca: sửa WORK_START ở đây.

/** Giờ vào ca chuẩn. */
export const WORK_START = "07:30";

/**
 * Số phút đi trễ so với giờ vào ca. Chấm trong phút vào ca (07:30:59) vẫn là
 * đúng giờ; từ 07:31:00 tính trễ 1 phút. Giờ không đọc được → 0.
 */
export function lateMinutes(timeIn: string | null | undefined, workStart = WORK_START): number {
  const m = /^(\d{1,2}):(\d{2})/.exec((timeIn ?? "").trim());
  const w = /^(\d{1,2}):(\d{2})/.exec(workStart);
  if (!m || !w) return 0;
  const diff = Number(m[1]) * 60 + Number(m[2]) - (Number(w[1]) * 60 + Number(w[2]));
  return diff > 0 ? diff : 0;
}
