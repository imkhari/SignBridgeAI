# Một lượt tiếp nhận với SignBridge AI

1. Mở kiosk và bàn tiếp nhận ở hai tab. Ở kiosk, chọn **Bị đau bụng**. Bộ dịch chạy trên khung xương của mẫu SENT102. Đợi kết quả “Tôi bị đau bụng.” và kiểm tra câu trước khi xác nhận.
2. Xác nhận câu, chuyển sang bàn tiếp nhận và mở ca vừa tạo. Gửi câu **Bạn đau ở đâu?**. Kiểm tra hai gloss **ĐAU, ĐÂU** và phát chuỗi khung xương ở kiosk. Hai đoạn chuyển động lấy từ mẫu VSL-GH có chú thích.
3. Trả lời bằng sơ đồ cơ thể hoặc văn bản. Tại bàn tiếp nhận, bật thẻ QR và gọi lượt. Mở thẻ chờ để xem trạng thái và phòng được gọi. Khi demo trên điện thoại, hai thiết bị cần truy cập được máy chạy ứng dụng qua cùng mạng.
4. Để trình diễn giới hạn, mở `/api/sample-keypoints/SENT105_S06_R01_F` trên backend. Trường tham chiếu ghi “Tôi bị sốt.” nhưng model dịch “Tôi bị ho.”. Dùng ví dụ này để giải thích vì sao kiosk có nút sửa và yêu cầu người bệnh xác nhận.
5. Với webcam, thử che tay hoặc để khung trống, sau đó dùng bảng hỗ trợ giao tiếp khi hệ thống yêu cầu thử lại. Ghi nhận riêng kết quả của video người ký thực tế.

[Clip minh họa](SENT102-khung-xuong.mp4) phát lại tọa độ công khai ở 30 fps. Để chạy lại suy luận trên mẫu này, chọn mẫu trong kiosk. Chức năng tải video dùng cho cảnh quay người thực.

## Ba câu demo và công cụ kiểm tra

Bật thử nghiệm bằng **Ctrl + Alt + T** hoặc bấm logo **SignBridge AI 5 lần**, rồi mở **Công cụ trình diễn**, chọn **Mẫu dữ liệu có sẵn**, chọn một trong ba câu rồi bấm **Chạy model trên mẫu**. Màn hình hiển thị riêng câu/gloss tham chiếu và kết quả suy luận. Mỗi lần chọn câu khác, kết quả cũ được xóa để tránh nhầm.

Để thử với người ký, chọn **Camera trực tiếp**, mở **Xem hướng dẫn động tác trước khi quay**, rồi xem clip có nhãn gloss và phóng to bàn tay. Ba clip hướng dẫn trong giao diện được mã hóa H.264 để phát trên trình duyệt.

- “Tôi bị đau bụng.” dùng chuỗi mẫu TÔI → BỤNG-ĐAU.
- “Tôi bị chóng mặt.” dùng chuỗi mẫu TÔI → CHÓNG-MẶT.
- “Tôi muốn đăng ký khám sức khỏe.” dùng chuỗi mẫu TÔI → ĐĂNG-KÝ → KHÁM → SỨC-KHỎE → MUỐN.

Đặt camera sao cho thấy từ đầu đến dưới bụng. Đưa ít nhất một tay vào khung để kiểm tra tín hiệu mặt, vai và bàn tay. Bạn có thể chủ động bấm **Chuẩn bị ghi — đếm ngược 3 giây**. Giữ tư thế trong lúc đếm rồi ký một câu. Khi ký xong, nghỉ tay khoảng 1,2 giây trong khung. Nếu chuỗi gloss đủ điều kiện và không đổi qua 3 cập nhật, camera tự dừng, khóa đoạn và kiểm tra lại để tạo câu. Có thể bấm **Dừng & Tạo Câu** chủ động. Nếu mất dấu tay, hệ thống chờ bắt lại thay vì tự chốt. Hết giới hạn bảo vệ 15 giây, gloss vẫn được giữ để đối chiếu nhưng câu không tự được xác nhận. Nếu preview mất dấu, cảnh báo vẫn được hiển thị và đếm ngược tiếp tục; bạn có thể hủy để chỉnh tư thế. Bản dịch chưa đạt sẽ ở lại khung camera, kèm nguyên nhân. Bảng chạm được mở khi người dùng chọn.

Nếu muốn lưu bằng chứng thử nghiệm, bật chế độ thử nghiệm (Ctrl + Alt + T hoặc bấm logo 5 lần), mở **Công cụ trình diễn**, chọn **Camera trực tiếp** và đánh dấu đồng ý lưu **lượt thử tiếp theo**, nhập mã người ký như P01 và chọn tập **Hiệu chỉnh** hoặc **Đánh giá** trước khi quay. Đồng ý lưu tự bỏ chọn sau khi gửi lượt đó. ID lưu xuất hiện trên màn hình. Dữ liệu nằm tại .recordings/<ID>/ trên máy chủ đang chạy backend, gồm video.*, landmarks.npy, result.json. Mặc định tính năng lưu tắt. Các file này đã được loại khỏi Git.

Tổng hợp tất cả lượt đánh giá, bao gồm lượt bị từ chối:

    .venv/bin/python evaluation/evaluate_trials.py --split evaluation

Các lượt dùng chỉnh ngưỡng chọn tập Hiệu chỉnh. Không đổi cùng một video sang tập Đánh giá để tính lại điểm. Công cụ kiểm tra mã băm để phát hiện cùng video xuất hiện ở cả hai tập.

## Theo dõi gloss từng bước trong một câu

Chọn Camera trực tiếp, bấm đếm ngược rồi thực hiện cả câu. Màn hình sẽ thêm các gloss ngay trong lúc ghi. Bạn có thể thấy TÔI trước, sau đó là BỤNG-ĐAU. Nhãn “tạm” cho biết dự đoán còn có thể đổi khi nhận thêm chuyển động. Khi ký xong, bấm Dừng & Tạo Câu. Câu tiếng Việt được tạo sau bước giải mã gloss cuối cùng; không được lấy từ câu dự kiến trong ô chọn.

Với checkpoint hiện tại, đoạn chưa đầy đủ có thể bị nhận nhầm rồi được sửa ở các khung sau. Trong thử nghiệm trên mẫu landmark đau bụng, TÔI xuất hiện ở 12 khung đầu, CẢM-THẤY có lúc xuất hiện tạm ở khung 40, và BỤNG-ĐAU được nhận từ khung 60. Vì vậy cần quan sát nhãn “tạm” và kiểm tra kết quả cuối. Ví dụ này là replay dữ liệu có sẵn, chưa đo được độ chính xác webcam trực tiếp.
