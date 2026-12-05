# Hướng dẫn chấm thử khuôn mặt cho tài khoản IT của Huy

Chế độ thử này chỉ dành cho tài khoản IT đã được Huy yêu cầu. Không mở cho các tài khoản IT khác, HR hoặc nhân viên bằng cách gửi thêm tùy chọn từ điện thoại.

## Vào chức năng

- Điện thoại: đăng nhập HRM bằng tài khoản IT của Huy → chọn **Chấm công**. Phải thấy dòng **CHẾ ĐỘ THỬ RIÊNG CHO IT**.
- Máy tính: vào **Chấm công selfie** → **Mở chấm thử / Lịch sử thử**. Có thể dùng camera máy tính nếu trình duyệt cho phép.
- Nếu đang giữ tab cũ, tải lại trang sau khi bản cập nhật hoàn thành.

## Thử lần đầu

1. Chọn **Ảnh mẫu → Chụp ảnh mẫu bằng camera**, cho phép camera, nhìn chính diện rồi bấm **Chụp ảnh mẫu**. Kiểm tra ảnh, có thể **Chụp lại ảnh mẫu**, rồi bấm **Lưu ảnh mẫu thử**. Vẫn có thể chọn một ảnh có sẵn nếu muốn.
2. Chọn **Chấm thử**, cho phép camera và vị trí khi trình duyệt hỏi.
3. Làm theo chữ ngay trên camera: nhìn thẳng và mở mắt → nhắm mắt một nhịp rồi mở ra. Khi thấy **Đã xác minh**, bấm chụp trong 5 giây, kiểm tra ảnh rồi bấm ghi nhận. Không cần chớp liên tục. Nếu chờ lâu, kiểm tra ánh sáng, giữ điện thoại ngang tầm mắt hoặc bấm **Xác minh lại**. Nếu ảnh mẫu bị báo chưa rõ, chụp lại ảnh mẫu ở chỗ đủ sáng.
4. Khi thấy **Chấm thử thành công**, chọn **Lịch sử thử** để xem giờ, tỷ lệ khớp và mở ảnh vừa chụp.
5. Có thể quay lại **Chấm thử** để thử chấm ra. Mỗi ngày lưu một lượt vào và một lượt ra; gửi trùng không ghi đè lượt đã có.

## Xóa sau khi thử

Chọn **Lịch sử thử → Xóa toàn bộ dữ liệu thử → Xác nhận**. Thao tác này xóa lịch sử vào/ra thử và các ảnh thử, gồm ảnh mẫu thử của chính tài khoản IT này. Không xóa ảnh hồ sơ nhân viên, công, lương hoặc dữ liệu của người khác. Hệ thống vẫn giữ nhật ký quản trị về thao tác xóa. Sau khi xóa có thể thêm ảnh mẫu và thử lại.

## Phạm vi dữ liệu

- Nhật ký thử lưu ở hai bảng riêng `selfie_test_checkins` và `selfie_test_profiles`, không có đường ghi vào `checkins`, `attendance` hoặc bảng lương.
- Không tính lượt thử vào số người có mặt hay danh sách chấm công chính thức. Xem lại lượt thử trong tab **Lịch sử thử** chứ không ở bảng chấm công thật.
- Giờ/ngày thử lấy từ máy chủ theo giờ Việt Nam. Ảnh thử lưu ở vùng khóa riêng của tài khoản; người khác không được xem chỉ vì biết đường dẫn.
- Chỉ sử dụng camera/GPS khi mở chức năng. Nhận diện thực tế và độ ổn định trên từng điện thoại vẫn cần kiểm tra trực tiếp; không coi các kiểm tra tự động là kết quả thử bằng camera thật.

## Ghi chú bản sửa xác minh ngày 05/12/2026

- Chớp mắt chỉ có hiệu lực trong lượt đối chiếu liên tục; mất mặt hoặc không khớp thì phải làm lại. Kết quả thành công hết hạn sau 5 giây.
- Giữ nguyên ngưỡng đối chiếu và kiểm tra người thật; không bỏ qua kiểm tra để cho qua nhanh hơn. Phát hiện nhiều khuôn mặt không được xác nhận.
- Thời gian nghỉ giữa hai lần xử lý giảm từ 450ms xuống 120ms; chưa phải cam kết về thời gian nhận diện trên điện thoại thật.
- Không sửa đường ghi công, cách tính công/lương hoặc quyền mở tính năng.
- Trước khi bàn giao: thử 10 lượt tại chỗ sáng và 10 lượt tại chỗ thường dùng, ghi lại số lần thành công và thời gian chờ. Thử rời camera, quay lại, người khác vào khung và hai người cùng đứng trong khung; không được dùng lại xác minh cũ. Thử với ảnh chụp lại để đánh giá giới hạn, chưa coi việc chớp mắt là bảo đảm chống giả mạo.
