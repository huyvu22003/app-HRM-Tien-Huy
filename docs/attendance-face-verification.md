# Chấm công selfie — quy tắc hiện hành 29/12/2026

## Quyết định của Nhân sự

Uy Lam chốt hai điều kiện khuôn mặt: thấy trọn mặt trong khung và khớp ảnh hồ sơ từ **50%**.
Quyết định này thay mức 70% và việc dùng điểm ảnh thật/khuôn mặt sống làm điều kiện chặn trước đó.

- Ngưỡng duy nhất ở `src/lib/checkin-rules.ts`: `FACE_MATCH_THRESHOLD = 0.5`.
- `faceCaptureError(score, fullyVisible)` dùng chung cho giao diện và API chấm thật/chấm thử.
- `real`/`live` vẫn tính và lưu. Thấp hơn 0.6 chỉ gắn cờ `suspect` để HR xem lại,
  không chặn riêng khi đủ hai điều kiện khuôn mặt. Dữ liệu sai định dạng vẫn bị từ chối.
- Không chọn ảnh từ thư viện: nhân viên chụp trực tiếp bằng camera trong app.
- GPS, gắn thiết bị, quyền đăng nhập và yêu cầu ảnh JPEG/PNG hợp lệ giữ nguyên.

## Luồng chụp

1. Tài khoản gắn nhân viên đang làm việc, hồ sơ có ảnh tham chiếu.
2. Camera trước mở trong app; GPS phải hợp lệ với chấm thật.
3. Tải sẵn Human và đặc trưng từ đúng `referencePhotoUrl` do API trả theo nhân viên đăng nhập.
4. Hướng dẫn cầm máy khoảng 40–50 cm, ngang tầm mắt, đủ sáng; không cần mặt lấp đầy khung.
   Đây là hướng dẫn thao tác, không phải phép đo centimet từ camera đơn.
5. Chụp ảnh: phân tích ảnh gốc chưa đóng dấu, không dùng kết quả ảnh trước.
6. Khi trọn mặt và điểm khớp >= 0.5: mở nút Ghi nhận. Khi điểm ảnh thật thấp,
   thông báo vẫn có thể ghi nhận và HR được gắn cờ xem lại.
7. API kiểm tra lại hai điều kiện khuôn mặt trước khi lưu; áp dụng cả vào/ra và chấm thử.
8. Ảnh lưu có dấu nơi làm việc, vị trí và giờ; ngày/giờ chấm công chính thức lấy từ máy chủ.

## Kiểm tra trọn mặt và hình ảnh

- Dùng 468 điểm `meshRaw`. Không dùng `boxRaw` mở rộng của Human làm biên mặt thật.
- Biên mặt nằm trong ảnh, có khoảng trống mép; đủ chi tiết (ít nhất 100px mỗi chiều
  trong ảnh thực sự được phân tích), độ rõ >= 0.85, nhìn gần chính diện (góc <= 20 độ).
- Human trả góc radian nên phải đổi giới hạn độ sang radian.
- Không yêu cầu tỷ lệ rộng/cao mặt cố định trong khung. Preview dùng `object-contain`.
- Ảnh hồ sơ không còn ép xuống 320px. Cạnh dài tối đa 1280px, JPEG 0.9,
  giữ tỷ lệ và không kéo lớn ảnh nhỏ. Ảnh cũ đã nén cần tải lại bản nguồn để có thêm chi tiết.
- Chỉ báo lưu ảnh hồ sơ thành công sau khi R2 hoặc fallback D1 ghi thành công;
  lỗi giữ bản nháp và hiển thị thông báo, không cập nhật cache thành công giả.

## Máy chủ và vị trí

- Nhân viên lấy từ phiên đăng nhập; ngày/giờ theo Asia/Ho_Chi_Minh.
- Tâm công ty, bán kính và sai số tối đa ở `api/wrangler.toml` (`CHECKIN_SITE_*`,
  `CHECKIN_RADIUS_METERS`, `CHECKIN_MAX_ACCURACY_METERS`). Thiếu cấu hình thì từ chối.
- Cả chấm vào và ra đều phải trong phạm vi; vị trí ra lưu riêng.
- Mỗi tài khoản gắn một mã thiết bị. HR có thể gỡ gắn khi nhân viên đổi máy.
- Chấm thử IT lưu trong bảng riêng, không tính công/lương và không dùng hàng rào công ty.

## HR đối chiếu

- Cờ `match`, `suspect`, `mismatch`, `unchecked` trả khi đọc nhật ký.
- `suspect`: điểm khớp đủ nhưng real hoặc live thấp; ảnh vẫn được ghi nhận.
- HR xem ảnh hồ sơ/ảnh vào/ảnh ra, chọn Đúng người hoặc Không đúng người (có lý do).
- Lượt bị xác nhận Không đúng người được loại khỏi công selfie; không tự sửa dữ liệu HR nhập
  hoặc kỳ đã khóa. Quyền xem của nhân viên và quản lý vẫn theo phạm vi hiện có.

## Kiểm thử và giới hạn

- Kiểm thử ranh giới: 0.4999 từ chối, 0.5/0.52/0.54 chấp nhận khi trọn mặt;
  thiếu điểm hoặc thiếu mặt vẫn từ chối; real/live thấp chỉ gắn cờ.
- Kiểm thử cùng quy tắc cho vào, ra và chấm thử; GPS, mã thiết bị, quyền xem không đổi.
- Điểm do điện thoại tính rồi gửi lên; API không chạy lại mô hình. Camera trong app không
  đảm bảo tuyệt đối không có ảnh in/màn hình được đưa trước camera. HR có ảnh để đối chiếu.
- Đo chất lượng ảnh hoặc tái hiện khung mặt từ ảnh màn hình không phải xác minh danh tính,
  cũng không thay thế việc thử trực tiếp trên điện thoại nhân viên.
