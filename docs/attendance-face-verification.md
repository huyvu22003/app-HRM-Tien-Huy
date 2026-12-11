# Chấm công khuôn mặt — cập nhật 11/12/2026

## Phạm vi

Áp dụng cơ chế selfie trực tiếp và thử thách người thật từ tài liệu Huy cung cấp vào app HRM Tiến Huy. Giữ thư viện Human hiện có thay vì nạp thêm MediaPipe; giữ so khớp 1:1 với ảnh hồ sơ (tính năng đã có ở Tiến Huy, khác app tham khảo). Không thu thêm mẫu sinh trắc hoặc thay đổi ảnh hồ sơ nhân viên.

## Luồng chính

1. Tài khoản phải gắn nhân viên đang làm việc và có ảnh hồ sơ rõ, đúng một mặt. Chế độ IT tiếp tục tách ảnh mẫu/lịch sử, không tính công/lương.
2. Mở camera trước trong ứng dụng, lấy GPS đồng thời. Không có đường chọn ảnh thư viện để ghi nhận lượt chấm công.
3. Chọn ngẫu nhiên chớp mắt hoặc quay đầu: mở cả hai mắt → nhắm cả hai mắt → mở cả hai mắt; hoặc nhìn thẳng → quay sang bên → nhìn thẳng lại.
4. Tiến trình chỉ tiến lên ở khung hình có đúng một mặt, khớp ảnh hồ sơ >= 0,55, điểm chống ảnh giả >= 0,6, điểm người thật >= 0,6 (ngưỡng không đổi). Khung không đạt (mất mặt, nhiều mặt, không khớp, mờ do rung máy) bị bỏ qua và luôn báo chưa xác minh; tiến trình chỉ bị xóa khi không có khung đạt nào trong 1,2 giây (GRACE_MS). Chớp mắt được tính khi mắt trái và mắt phải đều được thấy nhắm trong vòng 0,6 giây sau khi thử thách bắt đầu (có thể ở hai khung liền nhau). Điểm chống ảnh giả/người thật xét theo trung vị 5 khung gần nhất (một khung nhiễu không quyết định; ảnh giả có điểm thấp đều vẫn bị chặn). Ở Bước 2, khung thao tác (mắt nhắm/quay đầu) được tính khi vẫn đúng một mặt, khớp tối thiểu 0,35 và cách khung đạt chuẩn gần nhất ≤ 1,2 giây — vì chính lúc nhắm mắt/quay đầu điểm khớp và chống giả tụt; Bước 1, Bước 3 và lúc chụp vẫn phải đạt đủ ngưỡng. Khung video phân tích ở chiều rộng 640 px cho máy yếu; ảnh mẫu và ảnh chụp cuối phân tích ở độ phân giải đầy đủ. Màn hình hiện điểm Khớp/Thật/Sống của khung gần nhất so với ngưỡng để HR/IT chẩn đoán.
5. Thử thách dở quá 20 giây phải làm lại. Kết quả đạt hết hạn sau 5 giây. Camera tiếp tục quét; tab bị ẩn/camera dừng/hình không tiến triển thì hủy kết quả.
6. Xác minh xong, app **tự động chụp** ngay (nút chụp chỉ là đường dự phòng), người dùng chỉ bấm "Ghi nhận" ở màn xác nhận. Ảnh chụp trượt ngưỡng thì tự chụp lại ở khung kế tiếp, tối đa 3 lần rồi mới yêu cầu làm lại thử thách. Khi chụp, yêu cầu khung hình kiểm tra gần nhất không quá 1,5 giây. Chụp ảnh cạnh dài tối đa 1.280 px và kiểm tra lại đúng ảnh canvas trước khi đóng dấu GPS/thời gian. Ảnh phải vẫn đúng một mặt khớp, đủ điểm người thật/chống ảnh giả. Không chạy đồng thời hai tác vụ suy luận trên cùng model. Với ảnh mẫu và ảnh chụp cuối, tắt cache kết quả/skip của detector, embedding, chống giả và người thật ngay trong hàng đợi; khôi phục cấu hình sau đó.
7. Gửi JPEG chất lượng 0,82 cùng tọa độ, độ chính xác GPS và kết quả thử thách. Giữ chính sách hiện có: GPS bắt buộc; không tự đổi sang chấp nhận thiếu GPS. Chưa bổ sung chọn nhiều cơ sở hoặc luật ca từ ứng dụng tham khảo.
8. Backend xác định nhân viên từ phiên đăng nhập; bỏ qua giờ/mã nhân viên tự gửi. Lấy ngày giờ máy chủ theo Asia/Ho_Chi_Minh. Dấu thời gian trên ảnh là giờ thiết bị để minh họa; thời gian chính thức và màn kết quả lấy từ bản ghi máy chủ.
9. Kiểm tra điểm số hữu hạn trong [0,1], loại vào/ra, tọa độ đúng phạm vi, độ chính xác không âm; kiểm tra chữ ký nội dung JPEG/PNG và tối đa 5 MB. Chỉ ghi công khi kho ảnh sẵn sàng.
10. Mỗi ngày giữ lần vào/ra đầu tiên, chặn ra trước vào. Ghi SQL có điều kiện/khóa duy nhất để chống gửi trùng đồng thời; dọn ảnh nếu ghi DB thất bại hoặc một yêu cầu khác đã ghi trước.

## Giới hạn cần hiểu đúng

So khớp danh tính, liveness và kiểm tra lại ảnh chạy trên thiết bị. Backend kiểm tra đầu vào, không chạy lại mô hình khuôn mặt; các điểm số/cờ thử thách vẫn do client báo. Chưa có phiên thử thách một lần được backend xác thực hoặc dịch vụ sinh trắc độc lập. Không được quảng bá đây là chống giả mạo tuyệt đối hoặc backend đã xác minh danh tính khuôn mặt. Muốn mức bảo đảm đó cần thiết kế riêng xác minh ảnh/liveness phía máy chủ, phiên một lần và lưu trữ dữ liệu sinh trắc có kiểm soát.

## Kiểm thử

- FaceSession: chuỗi mở/nhắm/mở, quay đầu, sai thử thách, một mắt còn nhắm, hết hạn, mất/đổi mặt, điểm không hợp lệ.
- API: giờ Việt Nam từ máy chủ, nhân viên từ phiên, ảnh giả, GPS sai, thiếu kho ảnh, chặn gửi trùng/ra trước vào, dọn ảnh khi lỗi hoặc xung đột.
- Hồi quy: chấm thử IT, camera ảnh mẫu, khung hướng dẫn, lịch sử thử, toàn bộ test chính, typecheck, lint các file thay đổi và build production.
- Cần nghiệm thu trên điện thoại thật với camera/GPS: không thay kiểm thử thiết bị bằng kết quả unit test.
