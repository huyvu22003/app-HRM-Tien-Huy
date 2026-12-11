# Xem lại chấm công theo ngày

## Nhật ký nhân viên

1. Mở **Chấm công selfie**.
2. Bấm ô **Ngày** ở phía trên danh sách. Toàn bộ ô ngày đều bấm được.
3. Chọn tháng, năm và bấm ngày cần xem. Danh sách tự tải lại theo ngày vừa chọn.
4. Bấm **Hôm nay** trong lịch để trở về ngày hiện tại (theo giờ Việt Nam).

## Lịch sử chấm thử riêng của Huy

1. Bấm **Mở chấm thử / Lịch sử thử** → **Lịch sử thử**.
2. Bấm **Chọn ngày chấm thử**, chọn ngày muốn xem.
3. Bấm **Tất cả ngày** để bỏ lọc, xem danh sách tối đa 100 ngày gần nhất; ngày cũ hơn vẫn xem được bằng cách chọn đúng ngày.

Lượt chấm thử không nằm trong nhật ký nhân viên. Việc đổi ngày chỉ xem dữ liệu, không sửa giờ chấm, bảng công hay tiền lương.

## Tháng/Năm phía trên app

Đây là chọn kỳ báo cáo theo **tháng**, không phải ngày chấm công. Chọn tháng và năm bằng hai danh sách riêng. Muốn xem ngày chấm công cụ thể, dùng ô **Ngày** tại Nhật ký chấm công selfie.

## Kỹ thuật

Lịch ngày hiển thị trực tiếp trong app, không dùng input trong suốt hoặc phụ thuộc `showPicker()`. Lịch nổi trên các hộp thoại, có ngày tối thiểu, phím Escape và đóng khi bấm bên ngoài. API lịch sử thử nhận `date=YYYY-MM-DD`, giữ kiểm tra chủ tài khoản và chỉ đọc đúng ngày; truy vấn ngày không bị giới hạn bởi 100 bản ghi gần nhất.
