# Hướng dẫn chấm thử khuôn mặt cho tài khoản IT của Huy

Chế độ thử này chỉ dành cho tài khoản IT đã được Huy yêu cầu. Không mở cho các tài khoản IT khác, HR hoặc nhân viên bằng cách gửi thêm tùy chọn từ điện thoại.

## Vào chức năng

- Điện thoại: đăng nhập HRM bằng tài khoản IT của Huy → chọn **Chấm công**. Phải thấy dòng **CHẾ ĐỘ THỬ RIÊNG CHO IT**.
- Máy tính: vào **Chấm công selfie** → **Mở chấm thử / Lịch sử thử**. Có thể dùng camera máy tính nếu trình duyệt cho phép.
- Nếu đang giữ tab cũ, tải lại trang sau khi bản cập nhật hoàn thành.

## Thử lần đầu

1. Chọn **Ảnh mẫu → Chụp ảnh mẫu bằng camera**, cho phép camera, nhìn chính diện rồi bấm **Chụp ảnh mẫu**. Kiểm tra ảnh, có thể **Chụp lại ảnh mẫu**, rồi bấm **Lưu ảnh mẫu thử**. Vẫn có thể chọn một ảnh có sẵn nếu muốn.
2. Chọn **Chấm thử**, cho phép camera và vị trí khi trình duyệt hỏi.
3. Nhìn thẳng camera và chớp mắt; chờ ứng dụng xác nhận khuôn mặt. Chụp và kiểm tra ảnh, sau đó bấm ghi nhận.
4. Khi thấy **Chấm thử thành công**, chọn **Lịch sử thử** để xem giờ, tỷ lệ khớp và mở ảnh vừa chụp.
5. Có thể quay lại **Chấm thử** để thử chấm ra. Mỗi ngày lưu một lượt vào và một lượt ra; gửi trùng không ghi đè lượt đã có.

## Xóa sau khi thử

Chọn **Lịch sử thử → Xóa toàn bộ dữ liệu thử → Xác nhận**. Thao tác này xóa lịch sử vào/ra thử và các ảnh thử, gồm ảnh mẫu thử của chính tài khoản IT này. Không xóa ảnh hồ sơ nhân viên, công, lương hoặc dữ liệu của người khác. Hệ thống vẫn giữ nhật ký quản trị về thao tác xóa. Sau khi xóa có thể thêm ảnh mẫu và thử lại.

## Phạm vi dữ liệu

- Nhật ký thử lưu ở hai bảng riêng `selfie_test_checkins` và `selfie_test_profiles`, không có đường ghi vào `checkins`, `attendance` hoặc bảng lương.
- Không tính lượt thử vào số người có mặt hay danh sách chấm công chính thức. Xem lại lượt thử trong tab **Lịch sử thử** chứ không ở bảng chấm công thật.
- Giờ/ngày thử lấy từ máy chủ theo giờ Việt Nam. Ảnh thử lưu ở vùng khóa riêng của tài khoản; người khác không được xem chỉ vì biết đường dẫn.
- Chỉ sử dụng camera/GPS khi mở chức năng. Nhận diện thực tế và độ ổn định trên từng điện thoại vẫn cần kiểm tra trực tiếp; không coi các kiểm tra tự động là kết quả thử bằng camera thật.
