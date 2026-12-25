// Ngưỡng chấm công khuôn mặt DÙNG CHUNG cho giao diện và Worker. Không hạ ngưỡng
// khi chưa có xác nhận của Nhân sự.

/** Điểm giống ảnh hồ sơ tối thiểu để được ghi nhận chấm công. */
export const FACE_MATCH_THRESHOLD = 0.55;
/** Điểm "ảnh thật" (chống ảnh chụp lại) dưới mức này → gắn cờ "Nghi ảnh chụp lại" cho HR. */
export const FACE_REAL_THRESHOLD = 0.6;

/** Lỗi nếu ảnh chưa đủ điều kiện ghi nhận (thiếu điểm hoặc không khớp ảnh hồ sơ). */
export function faceMatchError(score: number | null | undefined): string | null {
  if (score == null || !Number.isFinite(score)) return "Máy chưa đối chiếu được khuôn mặt với ảnh hồ sơ. Vui lòng tải lại trang và chụp lại.";
  if (score < FACE_MATCH_THRESHOLD) return "Khuôn mặt không khớp ảnh hồ sơ. Vui lòng chụp lại rõ mặt.";
  return null;
}
