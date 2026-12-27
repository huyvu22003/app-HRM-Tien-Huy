# Nhắc chấm công qua thông báo đẩy (giai đoạn 2 — theo ca, 27/12/2026)

## Nhân viên bật nhắc
- Cá nhân → **Nhắc chấm công** → **Bật nhắc** → cho phép thông báo. "Gửi thử" để kiểm tra.
- Android: Chrome/Edge. Không dùng được trong trình duyệt của Zalo/Facebook.
- iPhone (iOS 16.4+): Safari → Chia sẻ → **Thêm vào MH chính** → mở app từ biểu tượng mới → bật nhắc.
  App mở từ biểu tượng có bộ nhớ riêng nên lần chấm công đầu có thể báo "điện thoại khác"
  → HR bấm **Gỡ gắn máy** một lần.
- Bấm vào thông báo → mở thẳng màn chấm công (`/?open=checkin`).

## Lịch nhắc (giờ Việt Nam, theo CA của từng người — xem `docs/work-shifts.md`)
| Loại | Khung giờ | Điều kiện |
|---|---|---|
| `in_before` | 20 phút trước giờ vào ca → giờ vào | chưa chấm vào |
| `in_late` | giờ vào +15 → +90 phút | vẫn chưa chấm vào |
| `out` | giờ ra +15 → +150 phút | đã chấm vào, chưa chấm ra |

Ví dụ ca Hành chính 07:30–16:30: 07:10, 07:45, 16:45. Ca đêm 22:00–06:00: 21:40, 22:15,
06:15 sáng hôm sau (vẫn tính cho ca ngày hôm trước).

- Không nhắc ngày nghỉ: ô **Nghỉ** trong lịch ca, Chủ nhật khi chưa xếp ca, ngày có đơn nghỉ
  **đã duyệt**, tài khoản khoá, nhân viên không còn "Đang làm việc". Chưa có lịch ngày lễ
  (HR đặt ô **Nghỉ** cho ngày lễ trong lịch ca).
- Mỗi loại tối đa 1 lần/người/ca (`push_reminder_log`, khoá theo ngày bắt đầu ca, ghi trước khi gửi;
  lượt cron trùng không gửi lặp).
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
