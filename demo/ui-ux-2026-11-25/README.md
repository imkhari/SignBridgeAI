# Cải thiện UI/UX SignBridge AI — 25/11/2026

Đã triển khai trên ứng dụng React hiện tại và giữ dịch vụ cục bộ chạy tại `/kiosk`, `/reception` (cổng 5173; backend 8000). Không triển khai hosting, không thêm dependency, không đưa dữ liệu giả vào hàng đợi thật.

## Thay đổi và bằng chứng theo yêu cầu

| Phần | Kết quả | Bằng chứng |
| --- | --- | --- |
| 1. Bệnh nhân / trình diễn | Camera là mặc định. Công cụ chọn nguồn, câu đối chiếu, lưu thử, dữ liệu tham chiếu và kiểm thử nằm trong Công cụ trình diễn đóng sẵn. Điểm và thông tin camera nằm trong phần mở rộng. Đổi nguồn và lượt mới tắt đồng ý lưu. | `kiosk-workspace.tsx`, test workspace; 6 ảnh kiosk và `responsive-checks.json` xác nhận toolsClosed=true. |
| 2. Trạng thái | Dùng trạng thái của camera và hook hiện có. Hiển thị chuẩn bị, đang nhận, đang kiểm tra, chờ xác nhận, lỗi. Bỏ thẻ chờ lặp. Không có nút gửi trong lúc ghi/kiểm tra. | Test workspace, recognition-panel và camera-stage. |
| 3. Bố cục | Nút bật camera trong khung trống, dễ thấy trên màn hình hẹp. Gloss và câu tạm ở dưới camera. Cột xác nhận bám theo cuộn ở desktop. Không thêm thanh cố định che nội dung; giữ nguyên aspect-video và xử lý tọa độ. | 12 trường hợp responsive không tràn ngang; nút bắt đầu trong vùng nhìn thấy ở 6 trường hợp kiosk. |
| 4. Gloss / câu | Nhãn “tạm” có chữ và viền nét đứt. Câu tạm có nhãn và thông báo chưa gửi. Câu cuối chờ người dùng xác nhận. Lịch sử nằm trong details với chiều cao cuộn giới hạn. | `gloss-strip.tsx`, test gloss-strip, workspace; ảnh provisional-mobile (fixture tách riêng), sample-final. |
| 5. Tự chốt | Không đổi thời gian/điều kiện chốt. Hướng dẫn nghỉ tay trong khung; mất tay không phải kết thúc. Đã sửa dòng 9 giây cũ trong overlay; cảnh báo mất tay nằm ngoài thông tin kỹ thuật. | Hash hook/backend không đổi, so sánh phần xử lý camera trước return giống nhau; test camera và backend. |
| 6. Bảng chạm | Ban đầu chưa chọn vùng, triệu chứng, mức độ, thời gian. Chỉ ghép lựa chọn có thật; số ngày chỉ dùng khi đã chọn cả số lẫn đơn vị. Có “Chưa rõ” và xóa/làm lại. Vùng cơ thể không tự thêm tính chất đau/sưng/nhìn mờ. Các triệu chứng thay thế được tách thành từng nút. | 4 test bảng chạm; thao tác trực tiếp chọn bụng và làm lại; ảnh fallback-mobile-empty. |
| 7. Ngôn ngữ | Dùng “Chọn bằng cách chạm”, “Vị trí đau”, “Triệu chứng khác”, “Gọi nhân viên hỗ trợ”, “Camera ký hiệu”. Bỏ tên chứng nhận “An toàn y khoa” khỏi xác nhận. | Các component kiosk; ảnh sau sửa. |
| 8. Tiếp cận | Nút chạm cao tối thiểu 44px, focus-visible, aria-pressed cho lựa chọn, tên nút icon, trap Tab/Escape trong hộp sửa, hộp thoại cuộn được ở màn nhỏ, MotionConfig reducedMotion=user và CSS giảm chuyển động. Gloss cập nhật không nằm trong live-region đọc liên tục. Video hướng dẫn giữ controls, không tự phát. | Test dialog, bảng chạm; kiểm tra hộp sửa và hướng dẫn trên trình duyệt. |
| 9. Tiếp nhận | Lỗi kết nối khác hàng đợi trống, thống kê chưa cập nhật hiển thị dấu gạch. Phân biệt nội dung đã xác nhận và gợi ý suy ra. Chọn phiếu trên điện thoại đưa focus đến chi tiết; có nút quay về danh sách. | Test queue; 6 ảnh reception; fixture riêng xác nhận focus đổi đúng, không tạo ca/nhắn/gọi thật. |

## File chính

Trong `frontend/src/components/kiosk/`: `kiosk-workspace.tsx`, `camera-stage.tsx`, `gloss-strip.tsx`, `recognition-panel.tsx`, `confirmation-banner.tsx`, `fallback-assistant-panel.tsx`, `interactive-body-map.tsx`.

Trong `frontend/src/components/reception/`: `reception-dashboard.tsx`, `queue-panel.tsx`, `clinical-detail-panel.tsx`.

Dùng lại hộp sửa có sẵn. Cập nhật `components/ui/button.tsx`, `components/ui/dialog.tsx`, `app/app-header.tsx`, `App.tsx`, `index.css` cho kích thước chạm, focus, màn hình hẹp và giảm chuyển động.

Test bổ sung: bảng chạm, workspace, queue, dialog; mở rộng test gloss-strip và camera-stage. Không sửa hook nhận diện hoặc API.

## Kiểm thử

- `npm test`: 39 test frontend, 8 file, tất cả qua.
- `npm run build`: qua. Vite còn cảnh báo bundle trên 500 KB; không ảnh hưởng việc chạy.
- `npm run lint`: mã thoát 0, không có lỗi; còn cảnh báo React effect/dependency/fast refresh. Xem `lint.txt`.
- `.venv/bin/python -m unittest discover -s backend/tests -q`: 33 test backend qua.
- Trình duyệt: kiosk và reception, 1440×900, 1280×720, 390×844, sáng/tối. `responsive-checks.json` chứa kích thước và scrollWidth thực đọc từ DOM: 12/12 không tràn ngang.
- Chạy mẫu SENT102 bằng backend thật qua giao diện: TÔI → BỤNG-ĐAU → “Tôi bị đau bụng.”. Có các nút xác nhận, sửa, quay lại và nối thêm ý. Đã mở hộp sửa và quay lại; không bấm gửi ca.
- Test bảo đảm lỗi cập nhật câu không làm mất nội dung người dùng vừa nhập.
- Tệp fixture chỉ dùng để chụp trạng thái câu tạm và hồ sơ giả lập đã xóa khỏi mã nguồn sau kiểm tra. Fixture dùng QueryClient tách riêng và không ghi dữ liệu vào backend.

## Phạm vi giữ nguyên

`invariants.json` lưu SHA-256 trước/sau của `backend/main.py`, `backend/live_gloss.py`, `backend/live_endpoint.py`, `frontend/src/hooks/use-live-gloss.ts`. Chúng không đổi. Phần capture/tracker trong camera-stage trước JSX return cũng giống trước sửa. Không sửa checkpoint, từ điển, CTC decoder, ngưỡng, công thức điểm, API hay tỉ lệ khung camera. Chỉ thêm điều kiện hiển thị/gửi ở frontend để câu tạm không được xác nhận; cập nhật lựa chọn chạm và cách trình bày.

## Ảnh đối chiếu

- Trước: `before-kiosk.jpg`, `before-reception.jpg` được giữ từ lần đánh giá giao diện ngay trước triển khai; kích thước khác với ma trận ảnh sau.
- Sau: `kiosk-*-light.jpg`, `kiosk-*-dark.jpg`, `reception-*-light.jpg`, `reception-*-dark.jpg`.
- Trạng thái: `sample-final-desktop-light.jpg`, `sample-final-mobile-light.jpg`, `edit-dialog-*.jpg`, `fallback-mobile-empty.jpg`.
- `provisional-mobile.jpg`, `reception-selected-mobile-fixture.jpg` là UI giả lập có nhãn kiểm thử, không phải kết quả nhận diện webcam hay bệnh nhân thật.

![Kiosk mới](kiosk-desktop-light.jpg)

![Kết quả mẫu với backend thật](sample-final-desktop-light.jpg)

## Giới hạn xác minh

Không bật camera/microphone và không lưu video người dùng trong lần này. Vòng đời camera, mất tay, tự chốt và khóa đoạn được kiểm tra bằng test media giả lập và regression backend; chưa đánh giá lại chất lượng webcam thật. Không đo lại độ chính xác model. Không gửi tin nhắn, gọi lượt, tạo hồ sơ hoặc thay đổi dữ liệu bệnh nhân thật khi thử UI. Luồng QR và giao tiếp hai chiều được giữ nguyên, không thao tác nghiệp vụ thật để kiểm tra.
