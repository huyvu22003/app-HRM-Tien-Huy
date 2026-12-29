## Cách cầm máy 40–50 cm — 29/12/2026

- Hướng dẫn camera: giữ máy khoảng 40–50 cm, ngang tầm mắt, đủ sáng; không cần mặt lấp đầy khung.
- Khoảng cách là hướng dẫn thao tác, không giả định đo được centimet bằng camera đơn.
- Kiểm tra trọn mặt không dùng ngưỡng tỷ lệ chiều rộng/cao cố định nữa. Dùng biên mesh,
  đủ chi tiết (ít nhất 100px mỗi chiều trong ảnh thực sự được phân tích), độ rõ và góc chính diện.
- Camera preview dùng object-contain để hiển thị toàn ảnh thay vì cắt ảnh bằng object-cover.
- Không đổi điểm khớp 70%, real/live 60%, GPS hay kiểm tra chụp trực tiếp; vẫn đối chiếu ảnh hồ sơ.
- Test thêm chân dung/ngang/tablet có khoảng trống quanh mặt; ảnh thiếu chi tiết, cắt mặt,
  nghiêng quá mức hoặc không đạt các điều kiện nhận diện vẫn bị chặn.

## Chất lượng ảnh hồ sơ — 29/12/2026

- Ảnh hồ sơ trước đây được thu nhỏ cạnh dài còn 320px nhưng cũng dùng làm ảnh đối chiếu.
  Với ảnh mẫu người dùng cung cấp, phép đo biên mesh cho vùng mặt chỉ còn khoảng 63×77px;
  bản nguồn 960×1280 giữ khoảng 254×309px. Phép đo này không phải kiểm tra danh tính.
- Luồng tải ảnh hồ sơ nay giữ cạnh dài tối đa 1280px, không kéo lớn ảnh vốn nhỏ;
  JPEG chất lượng 0.9, giữ tỷ lệ gốc. Ảnh đã bị nén cần tải lại từ bản gốc.
- Chỉ báo lưu thành công và cập nhật cache sau khi upload R2 hoặc fallback D1 thành công.
  Lưu lỗi giữ bản nháp và hiển thị thông báo; không tạo trạng thái lưu thành công giả.
- Không tự đổi ảnh hồ sơ đã có, không đổi ngưỡng khớp/chống chụp lại.

## Sửa lỗi kiểm tra khung mặt — 29/12/2026

- `boxRaw` của Human là khung vuông đã mở rộng để chạy mô hình, không phải biên mặt thật.
  Kiểm tra trọn mặt dùng 468 điểm `meshRaw`, vẫn giữ giới hạn mép, kích thước và độ rõ.
- Góc mặt của Human tính theo radian; giới hạn nhìn chính diện là 20° (đổi sang radian).
- Thông báo phân biệt sát mép / quá xa / quá gần / thiếu sáng / góc mặt.
- Kết quả giống ảnh hồ sơ hiển thị độc lập với điều kiện trọn mặt và chống ảnh chụp lại.
  Nút ghi nhận vẫn cần cả ba điều kiện đạt; không hạ ngưỡng 70%, real/live 60%.
- Tái hiện trên ảnh màn hình đã gửi xác nhận được lỗi khung mặt. Không dùng ảnh màn hình
  để kết luận đúng người hoặc ảnh chụp trực tiếp. Cần ảnh hồ sơ và lượt chụp camera thực tế
  để xác minh điểm giống thấp hoặc việc bị từ chối do chống ảnh chụp lại.

# Chấm công selfie — chụp 1 ảnh, bắt buộc khớp ảnh hồ sơ, trong hàng rào GPS (cập nhật 19/12/2026)

Thay cho bản "chụp, lưu, đối chiếu sau" (16/12/2026). Bản đó luôn ghi nhận kể cả khi máy
không so được khuôn mặt, và thường không so được vì mô hình AI chỉ bắt đầu tải *sau* khi
chụp (hết 12 giây là bỏ). Kết quả: gần như mọi lượt đều "Máy chưa đối chiếu" và không có gì
chặn chụp hộ.

## Quy tắc dùng chung (một nguồn duy nhất)

| Nội dung | File | Dùng bởi |
|---|---|---|
| Ngưỡng khớp 0,70 · ngưỡng "ảnh thật" 0,6 · thông báo lỗi khớp mặt | `src/lib/checkin-rules.ts` | màn chấm công, máy chủ chấm thật, chấm thử IT |
| Giờ làm theo ca (mặc định Hành chính 7:30–16:30, nghỉ trưa 12:00–13:00; ca HR tạo, kể cả ca đêm), trễ/sớm < 15 phút không trừ, từ 15 phút trừ nấc 30 | `src/lib/work-time.ts` + `docs/work-shifts.md` | tính công, dashboard, nhật ký, màn chấm công, lịch nhắc |

Màn chấm công hiện giờ vào theo cùng quy tắc với bảng công: "Đúng giờ", "Trễ N phút · chưa trừ
công" (dưới 15 phút) hoặc "Trễ N phút · trừ M phút công". Chấm thử IT áp đúng quy tắc chấm thật
(bắt buộc khớp ảnh mẫu), chỉ khác là không tính công và không cần hàng rào GPS.

## Luồng nhân viên

1. Tài khoản phải gắn nhân viên đang làm việc và hồ sơ có ảnh khuôn mặt chuẩn.
2. **Bắt buộc bật GPS và đứng trong hàng rào công ty** (xem dưới). Ngoài vùng hoặc GPS kém
   chính xác thì không chụp được.
3. Ngay khi mở màn chấm công, app **tải sẵn** bộ nhận diện (Human) và ảnh hồ sơ. Nút chụp chỉ
   bật khi bộ nhận diện đã sẵn sàng; lỗi tải có nút "Thử lại".
4. Camera trước mở ngay trong app (không chọn ảnh từ thư viện). Chụp 1 ảnh → máy so với ảnh
   hồ sơ trên ảnh gốc (chưa đóng dấu), tối đa 30 giây.
5. **Chỉ ghi nhận khi khớp** (điểm giống ≥ 0,70 — ngưỡng cũ, không hạ). Không thấy mặt,
   không khớp hoặc lỗi → hiện lý do, nút "Ghi nhận" bị khoá, phải chụp lại.
6. Ảnh JPEG 0,82 (cạnh dài ≤ 1.280 px) được đóng dấu nơi làm việc + tọa độ + giờ thiết bị.

## Hàng rào GPS

- Cấu hình ở `api/wrangler.toml` `[vars]`: `CHECKIN_SITE_LAT`, `CHECKIN_SITE_LNG`,
  `CHECKIN_RADIUS_METERS` (hiện 100 m), `CHECKIN_MAX_ACCURACY_METERS` (hiện 50 m),
  `CHECKIN_SITE_NAME`. Thiếu cấu hình → máy chủ từ chối chấm công (503).
- Máy chủ tự tính khoảng cách (`checkin-location.ts`); client chỉ hiển thị trước.
- Lượt ra ca lưu tọa độ riêng (`lat_out`, `lng_out`, `accuracy_out`, `workplace_out`).

## Gắn tài khoản với một điện thoại

- App tạo một mã thiết bị ngẫu nhiên (`localStorage: hrm_device_id`) và gửi kèm mỗi lượt chấm.
- Lượt chấm công đầu tiên gắn tài khoản với mã đó (`users.device_id`, `device_label`,
  `device_bound_at`). Các lượt sau từ máy khác bị từ chối (403) **trước khi lưu ảnh**.
- Đổi máy/trình duyệt/xoá dữ liệu trình duyệt → HR bấm **Gỡ gắn máy** ở màn Tài khoản (PC)
  hoặc tab "TK NV" (HR mobile). Ghi `audit_log: unbind_device`.

## Máy chủ

- Nhân viên lấy từ phiên đăng nhập; giờ/ngày theo máy chủ (Asia/Ho_Chi_Minh).
- Thứ tự kiểm tra (đều **trước khi lưu ảnh**): GPS + hàng rào → mã thiết bị → điểm khuôn mặt hợp lệ →
  **điểm giống bắt buộc ≥ 0,70** (thiếu hoặc thấp → 403) → ảnh JPEG/PNG ≤ 5 MB → máy đã gắn.
- Lưu: ảnh vào `face_similarity`, `face_real`, `face_live`; ảnh ra `face_similarity_out`,
  `face_real_out`, `face_live_out` (migration `039_checkin_out_antispoof`).
- Cờ (tính khi đọc): `match`; `suspect` (khớp nhưng điểm "ảnh thật" < 0,6 — nghi chụp lại ảnh/
  màn hình); `mismatch`/`unchecked` chỉ còn ở dữ liệu cũ trước bản này.

## HR đối chiếu và công

- Màn **Chấm công selfie**: nút **Cần xem (n)** lọc các lượt có cờ `suspect` (và dữ liệu cũ
  `mismatch`/`unchecked`) chưa xác nhận. "So với ảnh hồ sơ" mở ảnh hồ sơ – ảnh vào – ảnh ra.
- HR bấm **Đúng người** / **Không đúng người** (bắt buộc lý do) / Bỏ xác nhận
  (`PUT /api/checkins/:id/review`, ghi `audit_log`).
- Lượt bị **Không đúng người** bị loại khỏi số ngày công selfie của tháng (đồng bộ lại ngay).
  Chỉ áp với bảng công nguồn selfie (`source = 'checkin'`) và chưa khoá; dữ liệu HR nhập tay
  không bị đụng.

## Giới hạn cần hiểu đúng

- Điểm khuôn mặt do **điện thoại tính rồi gửi lên**; máy chủ không chạy lại mô hình. Người rành
  kỹ thuật có thể sửa request. Ảnh luôn được lưu để HR đối chiếu lại.
- Máy quá yếu/trình duyệt không chạy được bộ nhận diện sẽ **không chấm công được** — HR nhập
  công tay cho trường hợp này.
- Giơ ảnh/màn hình người khác: thường bị điểm "ảnh thật" thấp → cờ `suspect` để HR xem, nhưng
  không chắc chắn 100%.
- App giả GPS trên Android không phát hiện được từ web.
- Mã thiết bị nằm trong bộ nhớ trình duyệt — chặn đăng nhập tài khoản người khác trên máy mình,
  không phải định danh phần cứng.
