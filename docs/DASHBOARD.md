# Dashboard HR / BGĐ

`GET /api/dashboard?period=YYYY-MM` (handler `api/src/handlers/dashboard.ts`) trả số liệu tổng hợp; màn `src/components/screens/dashboard-screen.tsx` vẽ bằng bộ biểu đồ SVG `src/components/dashboard/charts.tsx` (không thư viện ngoài).

## Phạm vi & quyền
- super / hr / director: toàn công ty, có phần **Quỹ lương**.
- lead: chỉ bộ phận mình, **không** có lương.
- staff: không xem (màn hiện lời nhắn).

## Triển khai theo giai đoạn
Mỗi phân hệ có cờ `available`; chưa có số liệu thì hiện ô "chưa áp dụng", có số liệu thì tự lên biểu đồ:

| Phân hệ | Hiện khi |
|---|---|
| Hồ sơ nhân sự | luôn có |
| Chấm công khuôn mặt | bảng `checkins` có lượt chấm |
| Bảng công / vắng mặt | có dòng `attendance` trong 6 kỳ gần nhất |
| Nghỉ phép | có đơn nghỉ |
| Lương | có bảng công (tính bằng `computeSalary` — cùng công thức bảng lương) |
| KPI | có điểm KPI trong 6 kỳ |

## Công thức
- **Nhân sự cuối tháng**: có ngày vào ≤ cuối tháng và (chưa nghỉ hoặc ngày nghỉ > cuối tháng). Nghỉ việc không có ngày nghỉ thì không tính.
- **Tỷ lệ nghỉ việc tháng** = nghỉ việc trong tháng / bình quân (đầu kỳ + cuối kỳ).
- **Tỷ lệ nghỉ việc 12 tháng** = tổng nghỉ 12 tháng / nhân sự bình quân 12 tháng.
- **Tỷ lệ vắng mặt** = (ốm PB + việc riêng VR + không phép KP) / tổng công chuẩn.
- **Quỹ lương** là ước tính: mức lương hiện hành × bảng công từng kỳ; chưa phải số đã chốt chi trả. Kỳ đang xem chưa có bảng công thì lấy kỳ gần nhất đã có.
- Ngày trong hồ sơ nhận cả `YYYY-MM-DD` và `DD/MM/YYYY`.

## Đi trễ
- Giờ vào ca: `WORK_START = "07:30"` trong `src/lib/work-time.ts` — dùng chung cho dashboard (Worker) và nhật ký chấm công. Đổi giờ vào ca: sửa hằng số này.
- Trễ = giờ chấm vào (`checkins.time_in`) sau giờ vào ca. Chấm trong phút 07:30 (đến 07:30:59) vẫn đúng giờ; 07:31 trở đi tính trễ theo phút.
- Chỉ số: số người đi trễ hôm nay (kèm danh sách), số người trễ mỗi ngày trong 14 ngày, tỷ lệ trễ trong tháng = lượt trễ / lượt chấm vào, người trễ nhiều nhất tháng (số lần, tổng phút).
- Chưa tính ca khác / làm bán thời gian: mọi người cùng giờ vào ca 07:30.
