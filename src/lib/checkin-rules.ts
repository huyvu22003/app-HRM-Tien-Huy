// Ngưỡng chấm công khuôn mặt DÙNG CHUNG cho giao diện và Worker. Không hạ ngưỡng
// khi chưa có xác nhận của Nhân sự.

/** Điểm giống ảnh hồ sơ tối thiểu để được ghi nhận chấm công. */
export const FACE_MATCH_THRESHOLD = 0.5;
/** Ngưỡng gắn cờ tham khảo để Nhân sự xem lại, không chặn ghi nhận. */
export const FACE_REAL_THRESHOLD = 0.6;
/** Ngưỡng khuôn mặt sống tham khảo, không chặn ghi nhận. */
export const FACE_LIVE_THRESHOLD = 0.6;

/** Lỗi nếu ảnh chưa đủ điều kiện ghi nhận (thiếu điểm hoặc không khớp ảnh hồ sơ). */
export function faceMatchError(score: number | null | undefined): string | null {
  if (score == null || !Number.isFinite(score)) return "Máy chưa đối chiếu được khuôn mặt với ảnh hồ sơ. Vui lòng tải lại trang và chụp lại.";
  if (score < FACE_MATCH_THRESHOLD) return "Khuôn mặt không khớp ảnh hồ sơ. Vui lòng chụp lại rõ mặt.";
  return null;
}

/** Hai điều kiện khuôn mặt do Nhân sự chốt: trọn mặt và khớp hồ sơ từ 50%.
 * Ảnh vẫn phải chụp từ camera trong app; real/live chỉ là tín hiệu đối chiếu thêm. */
export function faceCaptureError(
  score: number | null | undefined,
  fullyVisible: boolean | null | undefined,
  unobstructed: boolean | null | undefined,
): string | null {
  if (typeof fullyVisible !== "boolean") return "Trang chấm công đang dùng bản cũ hoặc thiếu kết quả kiểm tra khuôn mặt. Vui lòng tải bản mới rồi chụp lại; không cần xóa dữ liệu trình duyệt.";
  if (fullyVisible !== true) return "Chưa thấy trọn khuôn mặt. Vui lòng để toàn bộ khuôn mặt trong khung và nhìn thẳng camera.";
  if (unobstructed === false) return "Phát hiện khẩu trang hoặc khuôn mặt bị che. Vui lòng tháo khẩu trang, để rõ mũi và miệng rồi chụp lại.";
  if (unobstructed !== true) return "Ứng dụng chưa kiểm tra khẩu trang. Vui lòng tải lại trang rồi chụp lại.";
  return faceMatchError(score);
}
