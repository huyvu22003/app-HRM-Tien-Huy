# Chấm công selfie — "chụp, lưu, đối chiếu sau" (cập nhật 16/12/2026)

Thay cho cơ chế nhận diện trực tiếp + thử thách chớp mắt/quay đầu (11/12/2026), vốn
nặng và kém tương thích (máy yếu, iPhone cũ, trình duyệt Zalo/Facebook).

## Luồng nhân viên

1. Tài khoản phải gắn nhân viên đang làm việc và hồ sơ có ảnh khuôn mặt chuẩn.
2. **Bắt buộc bật GPS.** Chưa có vị trí thì không chụp được.
3. Camera trước mở **ngay trong app** (không có đường chọn ảnh từ thư viện). Bấm
   "Chụp & chấm công" → xem lại ảnh → "Ghi nhận". Không có thử thách, không tải mô hình AI
   trước khi chụp.
4. Sau khi chụp, máy thử chấm điểm giống ảnh hồ sơ (thư viện Human, chạy nền, tối đa 12 giây
   trên ảnh gốc chưa đóng dấu). Máy không tính được hoặc điểm thấp **vẫn ghi nhận** — chỉ gắn cờ.
5. Ảnh JPEG 0,82 (cạnh dài ≤ 1.280 px) được đóng dấu nơi làm việc + tọa độ + giờ thiết bị.

## Gắn tài khoản với một điện thoại

- App tạo một mã thiết bị ngẫu nhiên (`localStorage: hrm_device_id`) và gửi kèm mỗi lượt chấm.
- Lượt chấm công đầu tiên gắn tài khoản với mã đó (`users.device_id`, `device_label`,
  `device_bound_at`). Các lượt sau từ máy khác bị từ chối (403) **trước khi lưu ảnh**.
- Đổi máy, đổi trình duyệt, xoá dữ liệu trình duyệt, hoặc mở app từ biểu tượng ngoài màn hình
  chính thay vì trình duyệt (iPhone lưu dữ liệu riêng) → mã mới → HR bấm **Gỡ gắn máy** ở màn
  Tài khoản (PC) hoặc tab "TK NV" (HR mobile). Ghi `audit_log: unbind_device`.
- Bản app cũ chưa gửi mã thiết bị bị từ chối với thông báo tải lại trang.

## Máy chủ

- Nhân viên lấy từ phiên đăng nhập; giờ/ngày lấy theo máy chủ (Asia/Ho_Chi_Minh).
- Kiểm tra: GPS hợp lệ, loại vào/ra, mã thiết bị, điểm giống (nếu có) là số trong [0,1],
  chữ ký JPEG/PNG ≤ 5 MB, kho ảnh R2 sẵn sàng.
- Lưu điểm ảnh vào ở `checkins.face_similarity`, ảnh ra ở `face_similarity_out`.
- Cờ (tính khi đọc): `match` (≥ 0,55 — ngưỡng cũ, không hạ), `mismatch` (< 0,55),
  `unchecked` (máy không tính được).
- Mỗi ngày giữ lần vào/ra đầu tiên, chặn ra trước vào, dọn ảnh khi ghi lỗi/trùng.

## HR đối chiếu

- Màn **Chấm công selfie**: cột "Đối chiếu ảnh hồ sơ" hiện cờ vào/ra; nút **Cần xem (n)** lọc
  các lượt có cờ `mismatch`/`unchecked` chưa xác nhận.
- "So với ảnh hồ sơ" mở ảnh hồ sơ – ảnh vào – ảnh ra cạnh nhau. HR (super/hr) bấm
  **Đúng người** / **Không đúng người** (bắt buộc lý do) / Bỏ xác nhận
  (`PUT /api/checkins/:id/review`, ghi `audit_log`).
- Xác nhận chỉ ghi kết quả đối chiếu; **không tự sửa bảng công**. Bảng công vẫn do HR xác nhận.

## Giới hạn cần hiểu đúng

- Không còn kiểm tra người thật: có thể giơ ảnh/màn hình của người khác trước camera. Cần cầm
  đúng điện thoại đã gắn + có GPS; ảnh chụp lại thường bị gắn cờ và HR xem.
- App giả GPS trên Android không phát hiện được từ web.
- Mã thiết bị nằm trong bộ nhớ trình duyệt — đủ để chặn đăng nhập tài khoản người khác trên
  máy mình, không phải định danh phần cứng.
- Chưa có hàng rào địa lý (bán kính quanh xưởng) vì chưa có tọa độ xưởng chuẩn.
