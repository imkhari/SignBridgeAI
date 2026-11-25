# Màn bệnh nhân tối giản — 25/11/2026

Bản này thay bố cục chia cột trước đó: camera là vùng chính toàn chiều ngang (tối đa 1152px), chiều cao thích ứng màn hình, video/canvas giữ object-contain. Nút bật/ghi đặt ngay dưới camera, rồi đến gloss màu xanh. Bỏ các thẻ chờ/kết quả và cấu hình khỏi màn bệnh nhân thường.

## Cách bật thử nghiệm

- Nhấn Ctrl + Alt + T, hoặc bấm chữ SignBridge AI trên header 5 lần liên tiếp (mỗi lần cách nhau dưới 2 giây).
- Chế độ thử nghiệm không bật sẵn, không lưu vào localStorage. Có nút Ẩn thử nghiệm để quay về camera. Không cho đổi chế độ khi đang ghi/xử lý.
- Công cụ chọn mẫu/câu đối chiếu, tải video, lưu thử có đồng ý và chi tiết xử lý vẫn giữ trong chế độ thử nghiệm.

## Câu dự đoán

- Trong lúc ghi, câu tạm xuất hiện trong thẻ nổi ở góc dưới, không có backdrop, không lấy focus, không có nút gửi. Có thể đóng. Mỗi lượt ghi mới cho phép hiện lại.
- Khi đã kiểm tra cuối và có câu hợp lệ, mở hộp xác nhận gọn với câu, nút gửi, sửa, quay lại và ký thêm ý.
- Có thể đóng và mở lại qua Xem câu vừa nhận. Câu tạm không được gửi như câu cuối. Dialog đang đóng được inert để không còn tương tác trong hiệu ứng thoát.
- Chọn bằng cách chạm và hướng dẫn cũng chỉ mở khi người dùng chọn, không chiếm mặt bằng camera.

## Kiểm tra

- 43 test frontend qua; build thành công; lint mã thoát 0, còn cảnh báo React và Vite bundle >500KB.
- Browser kiểm tra 1440×900, 1280×720, 390×844: không tràn ngang; không có tools trong DOM mặc định; nút bắt đầu cách đáy preview 16px. Xem checks.json.
- Đã bấm logo 5 lần để xác nhận lối ẩn hoạt động; chạy mẫu SENT102 qua backend thật và thấy pop-up “Tôi bị đau bụng.”, gloss xanh TÔI/BỤNG-ĐAU. Không gửi ca.
- Bộ nhận diện/backend và hook streaming không thay đổi (SHA-256 vẫn khớp bản trước). CameraStage chỉ đổi props bố cục và JSX; không đổi MediaPipe, xử lý khung hay quy tắc tự chốt.
- Không bật camera/microphone thật trong QA. Vòng đời ghi và vị trí nút khi camera bật được kiểm tra bằng media giả lập trong test.

## File chính

`kiosk-workspace.tsx`, `camera-stage.tsx`, `gloss-strip.tsx`, `sentence-toast.tsx`, `confirmation-banner.tsx`, `app-header.tsx`, `App.tsx`, `dialog.tsx`. Test cập nhật trong camera-stage/workspace và bổ sung sentence-toast.

![Màn bệnh nhân desktop](desktop.jpg)

![Pop-up xác nhận mẫu thật](result-popup.jpg)
