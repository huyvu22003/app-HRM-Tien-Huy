# Ca làm việc (giai đoạn 2 — 27/12/2026)

HR nhập ca sẵn; nhân viên **không** tự nhập giờ. Mọi phép tính (trễ, công, nhắc chấm công)
theo ca của người đó trong ngày.

## HR / Tổ trưởng làm gì (máy tính → **Xếp ca**)
1. **Danh mục ca** (HR): tạo ca — mã, tên, giờ vào, giờ ra, nghỉ giữa ca (không bắt buộc).
   Giờ ra ≤ giờ vào = **ca qua đêm** (VD 22:00–06:00). Ca **HC Hành chính 07:30–16:30**
   có sẵn, không tắt được. Ca không dùng nữa thì bỏ "Đang dùng" (không xoá để giữ lịch sử).
2. **Ca mặc định** (HR): cột thứ 2 của bảng. Trống = Hành chính. Người làm cố định một ca
   chỉ cần đặt ở đây một lần.
3. **Lịch tuần**: mỗi ô chọn *mặc định* / một ca / **Nghỉ** để đổi riêng ngày đó (đổi ca,
   xoay ca, ngày lễ, làm Chủ nhật). **Chép lịch tuần trước** để lặp lịch xoay ca, rồi **Lưu**.
   - HR: toàn công ty (lọc theo bộ phận). Tổ trưởng: chỉ bộ phận mình. Ban giám đốc: chỉ xem.

## Thứ tự xác định ca của 1 người trong 1 ngày
Lịch tuần (ô đã chọn) → Chủ nhật = nghỉ → ca mặc định → Hành chính.

## Nhân viên thấy gì (điện thoại)
- Màn **Chấm công** hiện ca đang chấm (VD "Ca chiều · 14:00–22:00").
- **Cá nhân → Lịch ca 7 ngày tới**.
- Ngày nghỉ vẫn chấm công được (làm thêm) — tính theo ca Hành chính.

## Quy tắc tính
- Mỗi lượt chấm **lưu lại ca tại lúc chấm** (`checkins.shift_*`). Sửa giờ ca sau này không làm
  thay đổi công của những ngày đã chấm. Lượt chấm trước khi có tính năng này = ca Hành chính.
- **Ca đêm**: lượt thuộc **ngày bắt đầu ca**. Chấm ra sáng hôm sau (đến 6 giờ sau giờ ra ca) đóng
  lượt hôm trước. Chấm vào trễ sau 0h, khi ca đêm hôm trước chưa hết, vẫn tính cho ca hôm trước.
- Công 1 lượt = (giờ làm chuẩn của ca − phút trừ trễ − phút trừ về sớm) / giờ làm chuẩn.
  Trễ/sớm < 15 phút không trừ; từ 15 phút trừ tròn lên nấc 30. Giờ nghỉ giữa ca không tính.
- Dashboard "đi trễ" và nhật ký selfie tính trễ theo giờ vào của ca đã lưu.

## Kỹ thuật
- Migration `041_work_shifts`: bảng `shifts`, `shift_assignments`; cột `employees.default_shift_id`;
  cột `checkins.shift_code/name/start/end/break_start/break_end`.
- API: `GET/POST /api/shifts`, `PUT /api/shifts/:id` (HR); `GET /api/shift-roster` (HR, BGĐ,
  Tổ trưởng bộ phận mình); `PUT /api/shift-roster` (HR, Tổ trưởng bộ phận mình);
  `PUT /api/shift-roster/default` (HR); `GET /api/my-shifts` (mọi người, chỉ của mình).
  Mọi thay đổi ghi `audit_log`.
- Quy tắc: `src/lib/work-time.ts` (dùng chung web + Worker), `api/src/handlers/shifts.ts`.
