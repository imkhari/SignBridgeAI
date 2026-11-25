# Kiểm tra bản demo SignBridge AI

Ngày kiểm tra 21/11/2026. Project tại Signly_V2. Phạm vi demo gồm đau bụng, chóng mặt và đăng ký khám sức khỏe.

## Lỗi đã xác định và phần đã sửa

- Frontend trước đây tự mở bảng chạm khi nhận diện thất bại, che khung kết quả. Hiện giữ thông báo tại camera và cho người dùng chọn bảng chạm.
- Backend trước đây có thể tự tách một lượt quay thành nhiều câu và ghép các dự đoán. Hiện mỗi lượt được giải mã một câu.
- Ảnh webcam trước đây bị cắt giữa thành hình vuông và thêm nội suy tay/EMA. Hiện dùng toàn khung resize 360 × 360 như extractor tham chiếu, chuẩn hóa thời gian về 30 fps khi cần.
- Mẫu có sẵn và camera được tách thành hai lựa chọn. Câu/gloss tham chiếu được hiển thị riêng. Câu dự kiến phục vụ lưu thử nghiệm không được truyền vào hàm suy luận.
- Có bước kiểm tra mặt, vai, bàn tay, đếm ngược ba giây, cảnh báo mất dấu mà vẫn cho phép ghi, giới hạn một lượt chín giây và thông báo quyền camera.
- Video hướng dẫn cũ dùng codec không phát được trong trình duyệt. Ba clip trong giao diện đã được chuyển sang H.264.
- Việc lưu video là lựa chọn cho từng lượt, mặc định tắt. Lưu bằng thư mục tạm rồi đổi tên để tránh để lại bộ dữ liệu dở dang. Lưu thất bại không thay thế kết quả model.
- Lưu ID gloss theo từng khung trước hiệu chỉnh, ID sau bộ lọc, ID token dịch và xác suất token trong thông tin chẩn đoán của lượt thử.

## Bằng chứng định lượng

[Kiểm tra pipeline](../evaluation/pipeline_audit.json) xác minh đúng checkpoint SHA-256 12641204dd3ad99d4a874e2aadf770e23e5ace919401e39edb81a66798657774, đầu vào 822 chiều, 442 token dịch, 374 ID gloss, thứ tự landmark pose/face khớp extractor VSL-GH. Runtime tái hiện đúng cả 300 đầu ra greedy đã lưu. File dataset.py công khai dùng chỉ số vai 11/12, khác runtime phục hồi 9/10. Giữ 9/10 vì phép replay xác minh hành vi checkpoint.

[So sánh bộ giải mã](../evaluation/gloss_decoder_comparison.json) dùng cùng logits, cùng tham số blank penalty 6 và tối thiểu 5 khung. Chỉ thay việc nối hai đoạn cùng nhãn bị ngắt tối đa hai khung blank.

| Tập | Số clip có chú thích | Lỗi gloss cũ | Lỗi gloss mới |
| --- | ---: | ---: | ---: |
| Validation S05 | 299 | 12,81% | 12,64% |
| Test S06 | 300 | 13,88% | 13,54% |

Không xóa mọi từ lặp. Các lần lặp cách nhau khoảng blank dài vẫn được giữ.

[Replay ba câu demo](../evaluation/demo_landmark_replay.json) chạy qua hàm nhận diện hiện tại trên 14 clip landmark công khai mỗi câu, gồm nhiều người ký và lần lặp trong dữ liệu. Cả ba câu đều đạt 14/14 bản dịch đúng và không có lượt bị từ chối trong bộ này. Đây là dữ liệu đã có trong corpus, gồm cả train/validation/test. Kết quả không chứng minh khả năng webcam mới.

[Trạng thái webcam](../evaluation/webcam_status.json) hiện ghi 0 lượt người dùng đồng ý lưu để đánh giá. Chưa có phép đo độ chính xác webcam cho ba câu.

## Kiểm thử

    .venv/bin/python -m pip install -r backend/requirements-dev.txt
    .venv/bin/python -m unittest discover -s backend/tests -v
    cd frontend
    npm test
    npm run build
    npm run lint

Backend có 17 regression test cho một lượt một câu, dữ liệu sai kích thước/NaN, video quá dài, thiếu tay, mất vai, mất mặt, đứng yên, cắt khoảng chờ, không xóa lặp có nghĩa, đồng ý lưu, lỗi ghi đĩa và ngăn trộn clip giữa tập hiệu chỉnh/đánh giá. Frontend có 8 test với media giả lập cho đếm ngược đủ ba giây, tiếp tục ghi khi preview mất dấu, hủy đếm, tự kết thúc sau chín giây, không gửi bản ghi khi unmount và thử lại sau khi từ chối quyền camera. Các test media giả lập không đo chất lượng theo dõi tay trên thiết bị thật.

API với MediaPipe thực đã được thử trên video trống cục bộ, cùng luồng tiếp nhận, hỏi lại, bật QR và gọi lượt. Thử browser xác nhận nguồn mẫu, câu tham chiếu riêng và phát được video hướng dẫn. Lint hiện còn cảnh báo React ở mã có sẵn và thao tác đồng bộ trạng thái effect, không có lỗi chặn build.

## Phần cần clip webcam và kế hoạch tinh chỉnh

Bắt đầu bằng 10 lượt đánh giá cho mỗi câu trên mỗi người ký, ghi đủ cả lượt bị từ chối. Thực hiện lượt hiệu chỉnh trong phiên khác, trước khi đánh giá, và khóa preprocessing/decoder sau phiên hiệu chỉnh. Mốc demo gợi ý là ít nhất 8/10 lượt dịch đúng mỗi câu cho người trình diễn, đồng thời thử nghỉ tay và vài câu ngoài phạm vi để đo dự đoán sai. Đây là mốc vận hành đề xuất, không phải cam kết model hiện tại.

Với mỗi ca sai, xem video, mức hiện diện tay/mặt/vai, tọa độ và kết quả thô. Nếu tín hiệu đầu vào mất hoặc sai, sửa bước thu hình rồi đánh giá lại với các clip chưa dùng chỉnh. Nếu tín hiệu rõ và người thông thạo VSL xác nhận câu ký đúng nhưng model vẫn sai, thu thêm các lượt có đồng ý, chia riêng theo người/phiên quay, rồi thử fine-tune trên bản checkpoint mới có phiên bản. So sánh với checkpoint gốc trên cùng tập đánh giá giữ riêng và các ca nghỉ tay/ngoài phạm vi. Chỉ thay model demo sau khi kết quả cho thấy cải thiện. Chưa tiến hành huấn luyện hoặc đổi checkpoint trong lần sửa này.


## Sửa phần theo dõi tay trực tiếp

Phát hiện phần preview từng ép video xuống 360 × 360 trước khi gửi vào Holistic. Đã đổi preview sang video gốc để giữ chi tiết khi Holistic cắt vùng bàn tay, giới hạn tối đa 20 lượt xử lý mỗi giây và bỏ các lần xử lý trùng thời điểm video. Thêm kiểm tra đủ 21 điểm thay vì coi mảng rỗng là bàn tay được phát hiện. Hai regression test xác minh dùng đúng video gốc, không xử lý khung trùng và không báo có tay cho mảng điểm rỗng. Thay đổi chỉ áp dụng cho theo dõi trực tiếp. Chưa đo mức giảm mất dấu trên camera của người dùng.

Theo yêu cầu người dùng, trạng thái đủ điểm preview là hướng dẫn, không còn là điều kiện khóa nút ghi. Mất dấu trong preview không hủy đếm ngược. Backend tiếp tục kiểm tra dữ liệu thực của video trước khi dịch.

## Luồng nhận gloss liên tục và tạo câu sau cùng

Camera chính và camera trong phiên đối thoại hiện gửi tọa độ theo từng tiền tố qua API gloss-prefix trong lúc MediaRecorder đang ghi. Không gửi tọa độ trước khi người dùng bắt đầu. Có giới hạn một yêu cầu đang chờ, hủy yêu cầu khi dừng và bỏ kết quả thuộc phiên cũ. Backend chỉ gọi encoder và đầu CTC ở các lần cập nhật này. Chuỗi hiển thị có phần đồng thuận giữa hai lượt dự đoán liên tiếp và phần mang nhãn “tạm”, có thể đổi.

Khi dừng, API recognize nhận video và cùng chuỗi tọa độ/timestamp. Với chế độ này, backend giải mã CTC lần cuối rồi chuyển gloss sang tiếng Việt bằng mẫu khớp hoàn toàn, không mơ hồ. Không gọi bộ giải mã video-to-text để thay thế câu. Danh mục 357 mẫu gloss/366 câu được suy từ chú thích VSL-GH công khai và có nguồn/sha trong AI/data/gloss_translation_pairs.json. Chuỗi không có cách chuyển chắc chắn sẽ giữ gloss và yêu cầu kiểm tra, không tự sinh nội dung.

Đã qua 22 test backend và 13 test frontend. Các test mới xác minh gloss xuất hiện trước khi hoàn tất, chưa có tiếng Việt ở cập nhật tạm, không gọi greedy_decode ở luồng camera mới, bỏ phản hồi cũ, không xếp hàng nhiều yêu cầu, ánh xạ 411 tọa độ và đính kèm dữ liệu đúng khi dừng. Kiểm thử trên mẫu landmark đau bụng cho TÔI ở tiền tố 12 khung, TÔI/BỤNG-ĐAU từ 60 khung và “Tôi bị đau bụng.” khi final. Ở tiền tố 40 khung đã từng tạm nhận CẢM-THẤY rồi được sửa khi có thêm ngữ cảnh.

Đây là prefix inference trên Transformer có ngữ cảnh hai chiều. Nhãn ổn định trong giao diện chỉ là đồng thuận tạm, không bảo đảm sẽ không bị sửa ở bước kết thúc. Độ chính xác webcam và độ trễ thực tế chưa được đo trên video người ký mới. Tải video từ file và chạy mẫu có sẵn vẫn là luồng video-to-text độc lập, phân biệt với camera trực tiếp.

Camera UX and upload regression, 2026-11-21:
- Predicted glosses appear directly below the camera. Revised hypotheses remain in a separate visible history, including after final processing failure; history is review evidence and never sentence-generation input.
- Preparation lasts 3 seconds; capture automatically stops at 9 seconds, with a visible remaining-time counter. Manual early stop remains available.
- Camera prefers 1920×1080 (device/browser may provide less); actual delivered resolution is shown. Observed hand bounding-box width below 60 source pixels for all detected hands triggers a proximity hint. This heuristic does not block recording or fabricate missing landmarks.
- Reproduced HTTP 400 for a 180-frame float-coordinate multipart text field exceeding 1024 KB. Changed the browser to upload coordinate JSON as a file part, with a bounded 5 MB read on the backend; the same-size request now returns HTTP 200 through the Vite proxy. This transport check uses synthetic coordinates, not an accuracy measurement.
- Automated coverage: 16 frontend tests, 23 backend tests; production frontend build passes. Camera-at-distance recognition accuracy still needs real webcam testing.


Automatic endpoint update, 2026-11-21 (supersedes fixed nine-second capture):
- Start still uses a 3-second preparation countdown. Capture ends early only when a unique exact gloss reference exists, each decoded label has median lexical runner-up logit margin >=0.5, a 1.2-second tracked rest is observed, and the full hypothesis agrees across at least 3 responses spanning >=0.8 seconds. These thresholds are initial demo heuristics, not calibrated probabilities.
- Rest uses original observed XY coordinates in shoulder-width units: maximum per-point range <=0.12; no observation gaps >0.2 seconds; face/shoulders and recently observed signing hands must remain present. A closed fist is not rejected based on hand shape. Tracking loss is never an endpoint.
- Client also rejects late endpoint replies if newly observed frames contain movement, hand loss, or a stale camera. It freezes the exact input prefix that generated the accepted response. Later frames are ignored. Final inference must reproduce the locked gloss list; otherwise no translation is accepted.
- Camera safety limit is 15 seconds; live API permits 450 input/resampled frames. Timeout retains decoded glosses but does not confirm a sentence. Manual stop remains available.
- 21 frontend tests and 32 backend tests pass; production build passes. Through the running Vite proxy, real model inference on public SENT102 coordinates with a synthetic held final pose returns endpoint_ready=true and no partial translation; final locked-input inference returns TÔI → BỤNG-ĐAU and “Tôi bị đau bụng.” (HTTP 200 for both stages). This replay is not a real-webcam accuracy measurement.
- No change to the underlying hand detector was made by this update; fast-motion/fist tracking recovery still requires evaluation with actual camera recordings.


## UI/UX ngày 25/11/2026

Đã tách công cụ trình diễn, sửa bảng chạm không có lựa chọn mặc định, phân biệt câu tạm/câu chờ xác nhận, cải thiện responsive và bàn tiếp nhận. [Báo cáo và ảnh đối chiếu](ui-ux-2026-11-25/README.md) ghi 39 test frontend, 33 test backend và ma trận trình duyệt 12 trường hợp. Không thay model, API, giải mã gloss hoặc ngưỡng tự chốt. Chưa kiểm chứng lại webcam thật.


### Bản tối giản theo phản hồi tiếp theo

Màn bệnh nhân đã chuyển sang camera lớn một cột, nút ghi ngay dưới khung, gloss xanh và câu dự đoán dạng thẻ nổi. Chế độ thử nghiệm được ẩn sau Ctrl + Alt + T hoặc bấm logo 5 lần. [Báo cáo mới](ui-minimal-2026-11-25/README.md) thay phần mô tả bố cục chia cột trong báo cáo trước. 43 test frontend qua; không thay model/API/streaming.
