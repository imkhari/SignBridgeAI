# SignBridge AI · AI4Life

Kiosk và bàn tiếp nhận hỗ trợ giao tiếp hai chiều bằng ngôn ngữ ký hiệu Việt Nam (VSL). Bản demo chạy model PyTorch trên máy và hiển thị bản dịch để người bệnh kiểm tra trước khi gửi.

## Chạy tại máy

Dùng Python 3.12 và Node 22.12 trở lên. Từ thư mục dự án, chạy trong hai terminal.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
./backend/run.sh
```

```sh
cd frontend
npm ci
npm run dev
```

Mở [kiosk](http://localhost:5173/kiosk) và [bàn tiếp nhận](http://localhost:5173/reception). [Trạng thái API](http://localhost:8000/health) hiển thị trạng thái bộ dịch, checkpoint, số mẫu và trạng thái từ điển CTC. Hàng đợi được lưu trong bộ nhớ đến khi tắt backend. Kịch bản dưới đây dùng được khi không có khóa Gemini.

## Thành phần phục hồi

- Checkpoint của dự án nằm tại `VSL_Checkpoints_v2/checkpoint_best.pt` (epoch 72, SHA-256 `12641204dd3ad99d4a874e2aadf770e23e5ace919401e39edb81a66798657774`). Model nhận 411 tọa độ và 411 thành phần vận tốc mỗi khung. Bộ giải mã greedy dùng 442 token tiếng Việt.
- Kiến trúc và thứ tự token dịch được khôi phục từ bản Signly cũ trên máy có cùng mã băm checkpoint. Cấu hình trong `AI/source/config/config_phase2.yaml` mô tả suy luận. Transformer nạp trọng số với `strict=True`.
- Mã kiến trúc, lớp Vocab, metadata và 11 mẫu khung xương bắt nguồn từ [VSL-GH, commit 6c351e63](https://github.com/nguyentheanh822/Vietnamese-Sign-Language-Translation/tree/6c351e63c0b2cf1b5e2e8056bb3bf2d6f31dc90a). Xem [giấy phép nguồn](AI/source/models/LICENSE). Dữ liệu số đã được đối chiếu với Git blob của commit này. `AI/data/dataset.json` giữ chú thích cho 11 clip, trong đó có 10 câu khác nhau. `evaluation/splits.csv` ghi 4.200 ID theo trường split trong metadata công khai. Đây là bằng chứng về cách chia bộ dữ liệu công khai, chưa xác minh được danh sách thực tế đã dùng trong lần train.
- Bộ nhận diện gloss CTC dùng [bảng 374 ID](AI/data/gloss_vocab.txt), mỗi dòng ứng với một ID bắt đầu từ 0. ID 0–4 là token điều khiển. 230 ký hiệu kế thừa thứ tự từ điển VSL-GH, 139 mục còn lại theo thứ tự Unicode của các nhãn bổ sung trong chú thích theo khung hình. ID 263 là tiêu đề cột `Gloss` lẫn trong dữ liệu gốc, được giữ vị trí và loại khỏi kết quả. Tổng cộng có 368 ký hiệu có nghĩa. Backend chỉ bật ánh xạ cho đúng cặp mã băm checkpoint và từ điển.
- API trả gloss suy luận ở `recognition.gloss_sequence` khi xem mẫu, tách biệt với `ground_truth_glosses` của người chú thích. Điểm tin cậy hiển thị thuộc câu dịch tiếng Việt. Chưa có feature bank OOD gốc hay phép đo độ chính xác trên webcam người ký mới.
- Xem [kịch bản trình diễn](demo/SCENARIO.md). Tập dữ liệu mẫu dùng tọa độ đã trích xuất. Khả năng nhận diện trên webcam của người ký mới cần được đo riêng.

## Đối chiếu kết quả đã lưu

```sh
python3 evaluation/evaluate.py
python3 evaluation/evaluate.py VSL_Checkpoints_v2/test_beam4_predictions.json
```

Lệnh chấm lại văn bản của 300 dự đoán đã lưu. Với greedy, BLEU-4 toàn tập đạt 89,64 và WER trung bình theo câu là 10,70%. WER gộp theo số từ là 9,27%. Khớp nguyên chuỗi khi tính dấu câu là 256/300 (85,33%); bỏ token dấu câu là 257/300 (85,67%). Khi trình bày kết quả, ghi rõ quy ước tính điểm.

Trên máy Apple Silicon đã kiểm thử, gói MediaPipe 0.10.21 được phân phối dưới tên wheel universal2 nhưng metadata bên trong ghi x86_64. Vì vậy `pip check` cảnh báo nền tảng. Backend đã khởi tạo MediaPipe bằng Metal và trả `hands_not_detected` khi nhận video trống qua API trên chính máy này.


## Kiểm tra riêng bộ giải mã gloss

Dùng thư mục `data` của VSL-GH tại commit ghi ở trên, gồm toàn bộ landmark. Hai lệnh sau lần lượt dựng lại từ điển và chạy checkpoint trên các clip có chú thích:

```sh
.venv/bin/python evaluation/rebuild_gloss_vocab.py /path/to/VSL-GH/data
.venv/bin/python evaluation/evaluate_gloss.py /path/to/VSL-GH/data
```

Thứ tự lớp được tái dựng từ dữ liệu công khai. Trên tập train S01–S04, mỗi ký hiệu trong 368 ký hiệu đều có ít nhất một đoạn mà lớp dự kiến đứng đầu trong các lớp ký hiệu ở ít nhất một khung hình. Số đoạn khớp theo từng nhãn nằm trong [báo cáo kiểm tra](evaluation/gloss_report.json). Đây là phép đối chiếu ánh xạ, không phải tỷ lệ nhận diện mỗi ký hiệu trên người mới.

Với checkpoint hiện tại, greedy CTC thông thường trả toàn blank trên 300 clip test. Bộ giải mã hiệu chỉnh điểm blank và yêu cầu một nhãn tồn tại liên tiếp đủ lâu. Hai tham số (6 đơn vị logit, 5 khung) được chọn theo số lỗi gloss thấp nhất trên 299 clip validation S05 có chú thích. Khi dùng nguyên các tham số đó trên 300 clip test S06, kết quả khớp nguyên chuỗi ở 207/300 clip (69,00%). Tỷ lệ lỗi gloss là 161 phép chèn, xóa hoặc thay thế trên 1.189 gloss tham chiếu (13,54%). Số liệu này đo đầu CTC trên landmark có sẵn, độc lập với cách chấm bản dịch tiếng Việt.


### Điều chỉnh luồng quay trực tiếp

Mỗi lượt ghi hình được giải mã một câu. Camera tự chốt khi chuỗi gloss có cách diễn giải duy nhất, đủ bằng chứng phân biệt, không đổi qua ít nhất 3 cập nhật trong tối thiểu 0,8 giây, và có khoảng nghỉ 1,2 giây với tay được theo dõi liên tục. Mất tay không được tính là nghỉ. Đoạn tọa độ được khóa tại cập nhật đủ điều kiện, rồi backend kiểm tra lại chuỗi trước khi tạo câu. Giới hạn bảo vệ camera là 15 giây / 450 khung chuẩn hóa; chạm giới hạn giữ gloss để kiểm tra và không xác nhận câu. Nút Dừng & Tạo Câu vẫn cho phép dừng chủ động. Nút Quay thêm ý giữ vai trò nối các lượt người dùng chọn rõ ràng. Luồng tải video thông thường vẫn giới hạn 300 khung. Các đoạn mất tay chiếm hơn nửa video hoặc mặt/vai mất trong hơn 20% video được yêu cầu quay lại trước khi chạy model. Đây là ngưỡng kiểm tra chất lượng đầu vào, chưa được hiệu chuẩn trên các webcam.

Extractor sử dụng toàn khung resize 360 × 360 như nguồn VSL-GH. MediaPipe xem trước dùng video gốc để giữ chi tiết vùng bàn tay, model complexity 1, tối đa 20 lượt theo dõi mỗi giây và bỏ khung trùng. Backend vẫn trích xuất ở 360 × 360. Loại bỏ nội suy tay và EMA bổ sung của backend để giữ cấu trúc đặc trưng gần dữ liệu train. Bộ giải mã gloss chỉ nối hai đoạn cùng nhãn bị ngắt bởi tối đa hai khung blank. Lỗi 13,54% là phép chấm CTC trên dữ liệu có sẵn. Độ chính xác của video quay trực tiếp cần đo riêng.

## Demo và thu thập lượt thử

Kiosk hiện có hai nguồn **Camera trực tiếp** và **Mẫu dữ liệu có sẵn** cho ba câu demo. Hướng dẫn động tác phát ngay trong trang. Camera có kiểm tra tư thế, đếm ngược ba giây, cho phép chủ động ghi khi preview mất dấu và thông báo nguyên nhân khi chưa nhận diện được.

Để lưu một lượt thử trên máy chạy backend, đánh dấu đồng ý lưu lượt tiếp theo và nhập mã người ký. Mặc định không lưu. Câu dự kiến được ghi riêng để đối chiếu, không dùng thay thế đầu ra model. Xem [hướng dẫn demo](demo/SCENARIO.md) và [báo cáo kiểm tra, giới hạn và kế hoạch tinh chỉnh](demo/VERIFICATION.md).

Chấm các lượt webcam đã lưu, bao gồm lượt bị từ chối:

    .venv/bin/python evaluation/evaluate_trials.py --split evaluation

Các phép kiểm tra trên bộ VSL-GH công khai có thể chạy lại với đường dẫn bộ dữ liệu tương ứng:

    .venv/bin/python evaluation/audit_pipeline.py /path/to/VSL-GH
    .venv/bin/python evaluation/compare_gloss_decoders.py /path/to/VSL-GH/data --output /tmp/gloss-comparison.json
    .venv/bin/python evaluation/replay_demo.py /path/to/VSL-GH/data

Chưa có lượt webcam người ký thật được đồng ý lưu để đánh giá. Các số liệu replay landmark hiện có không chứng minh độ chính xác webcam.

## Nhận gloss ngay trong lúc ký

Camera trực tiếp hiện gửi tọa độ quan sát được tới API gloss-prefix theo nhịp tối đa khoảng 400 ms một lượt, có giới hạn một yêu cầu đang xử lý. Chuỗi CTC được cập nhật trước khi người dùng kết thúc câu. Gloss xuất hiện lần đầu có nhãn “tạm”; phần tiền tố khớp ở hai lượt cập nhật liên tiếp được hiển thị ổn định hơn. Model hiện tại dùng ngữ cảnh hai chiều nên các dự đoán vẫn có thể thay đổi trước khi kết thúc, kể cả phần đã có đồng thuận.

Bấm **Dừng & Tạo Câu** để giải mã chuỗi gloss cuối cùng. Câu tiếng Việt được tra theo mẫu gloss khớp hoàn toàn và không mơ hồ trong AI/data/gloss_translation_pairs.json, được suy ra từ chú thích VSL-GH. Luồng camera này không gọi bộ dịch video sang câu độc lập. Chuỗi không khớp mẫu được giữ để kiểm tra, chưa tự sinh câu. Tập hiện tại có 357 mẫu chuỗi gloss và 366 câu tham chiếu; một số mẫu có nhiều câu nên không được tự chọn bản dịch.

Tải video từ file và chạy mẫu có sẵn vẫn có chức năng suy luận video-to-text riêng. Phiên camera sau khi có phiếu tiếp nhận cũng dùng cập nhật gloss trực tiếp. Lượt thử được đồng ý lưu giữ tọa độ quan sát, timestamp từng khung, ID CTC thô và ID sau giải mã. Các gói cập nhật tạm không được lưu khi người dùng chưa đồng ý lưu lượt thử.

Đây là giải mã các tiền tố video đang tăng dần trên checkpoint đã phục hồi, chưa phải model causal được huấn luyện riêng cho streaming. Chức năng hiển thị tức thời và độ chính xác nhận gloss cần được đánh giá riêng.
