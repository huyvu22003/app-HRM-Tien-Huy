// Ngưỡng chấm công khuôn mặt DÙNG CHUNG cho giao diện và Worker. Không hạ ngưỡng
// khi chưa có xác nhận của Nhân sự.

/** Điểm giống ảnh hồ sơ tối thiểu để được ghi nhận chấm công. */
export const FACE_MATCH_THRESHOLD = 0.7;
/** Điểm "ảnh thật" (chống ảnh chụp lại) tối thiểu. */
export const FACE_REAL_THRESHOLD = 0.6;
/** Điểm khuôn mặt sống/chụp trực tiếp tối thiểu. */
export const FACE_LIVE_THRESHOLD = 0.6;

/** Lỗi nếu ảnh chưa đủ điều kiện ghi nhận (thiếu điểm hoặc không khớp ảnh hồ sơ). */
export function faceMatchError(score: number | null | undefined): string | null {
  if (score == null || !Number.isFinite(score)) return "Máy chưa đối chiếu được khuôn mặt với ảnh hồ sơ. Vui lòng tải lại trang và chụp lại.";
  if (score < FACE_MATCH_THRESHOLD) return "Khuôn mặt không khớp ảnh hồ sơ. Vui lòng chụp lại rõ mặt.";
  return null;
}

/** Lỗi nếu ảnh không phải ảnh trực tiếp, không trọn mặt hoặc không khớp ảnh hồ sơ. */
export function faceCaptureError(
  score: number | null | undefined,
  real: number | null | undefined,
  live: number | null | undefined,
  fullyVisible: boolean | null | undefined,
): string | null {
  if (fullyVisible !== true) return "Chưa thấy trọn khuôn mặt. Vui lòng để toàn bộ khuôn mặt trong khung và nhìn thẳng camera.";
  const matchError = faceMatchError(score);
  if (matchError) return matchError;
  if (real == null || !Number.isFinite(real) || live == null || !Number.isFinite(live)) {
    return "Máy chưa xác nhận được ảnh chụp trực tiếp. Vui lòng chụp lại bằng camera trước.";
  }
  if (real < FACE_REAL_THRESHOLD || live < FACE_LIVE_THRESHOLD) {
    return "Ảnh chưa đạt kiểm tra chụp trực tiếp. Không dùng ảnh in, ảnh trên màn hình hoặc ảnh chụp lại.";
  }
  return null;
}
