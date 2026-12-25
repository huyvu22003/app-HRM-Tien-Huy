# Nhắc chấm công qua thông báo đẩy (giai đoạn 1 — 24/12/2026)

## Nhân viên bật nhắc
- Cá nhân → **Nhắc chấm công** → **Bật nhắc** → cho phép thông báo. "Gửi thử" để kiểm tra.
- Android: Chrome/Edge. Không dùng được trong trình duyệt của Zalo/Facebook.
- iPhone (iOS 16.4+): Safari → Chia sẻ → **Thêm vào MH chính** → mở app từ biểu tượng mới → bật nhắc.
  App mở từ biểu tượng có bộ nhớ riêng nên lần chấm công đầu có thể báo "điện thoại khác"
  → HR bấm **Gỡ gắn máy** một lần.
- Bấm vào thông báo → mở thẳng màn chấm công (`/?open=checkin`).

## Lịch nhắc (giờ Việt Nam, Thứ 2 – Thứ 7; khung giờ tính từ giờ ca trong `src/lib/work-time.ts`)
| Loại | Khung giờ | Điều kiện |
|---|---|---|
| `in_before` | 07:10–07:30 | chưa chấm vào |
| `in_late` | 07:45–09:00 | vẫn chưa chấm vào |
| `out` | 16:45–19:00 | đã chấm vào, chưa chấm ra |

- Không nhắc Chủ nhật, ngày có đơn nghỉ **đã duyệt** (kể cả nghỉ nửa ngày), tài khoản khoá,
  nhân viên không còn "Đang làm việc". Chưa có lịch ngày lễ.
- Mỗi loại tối đa 1 lần/người/ngày (`push_reminder_log`, ghi trước khi gửi).
- Cron Worker `*/5 * * * *`; mỗi lượt tối đa 30 người, phần còn lại sang lượt 5 phút sau.

## Kỹ thuật
- `api/src/handlers/web-push.ts`: mã hoá RFC 8291 + VAPID RFC 8292 bằng WebCrypto (không thư viện),
  test khớp ví dụ RFC 8291 từng byte.
- Khoá VAPID: secret `VAPID_PRIVATE_JWK`, do workflow **Deploy Worker API** tự tạo **một lần** khi
  Worker chưa có (sinh trong CI, chuyển qua stdin, không in log, không vào repo). Đổi khoá → mọi máy
  phải bật nhắc lại.
- API: `GET /api/push/public-key`, `POST /api/push/subscribe | unsubscribe | test` (mọi vai trò,
  chỉ thao tác máy của chính mình). Chỉ nhận endpoint HTTPS của dịch vụ push Google/Apple/Mozilla/Microsoft.
- Bảng: `push_subscriptions`, `push_reminder_log` (migration `040_push_reminders`).
- Đăng ký hết hạn (404/410) tự xoá.

## Giai đoạn 2 (chưa làm)
Ca mẫu, ca mặc định, lịch xoay ca do HR nhập; nhắc và tính đi trễ theo ca riêng (cả ca đêm).
