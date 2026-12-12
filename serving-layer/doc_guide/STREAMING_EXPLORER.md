# Streaming Explorer — các góc nhìn và cách sử dụng

Cập nhật 29/11/2026 cho dashboard React tại **http://localhost:3000/streaming**.
Streamlit tại cổng 8501 không có các thay đổi giao diện này.

## Bảy góc nhìn

| Góc nhìn | Biểu đồ / tương tác | Phạm vi dữ liệu |
|---|---|---|
| Tổng quan | Chuyển đường/vùng ↔ cột; donut delay; đường OTP; đường hủy/chuyển hướng | Timeline theo scope và bộ lọc; donut của cửa sổ được chọn |
| Thời gian & mùa vụ | Cột chuyến TB/cửa sổ theo giờ UTC; cột số cửa sổ/ngày; heatmap ngày × giờ | Scope và bộ lọc đang chọn; heatmap tối đa 14 ngày gần nhất |
| Hãng bay | Ranking chọn chỉ tiêu; treemap; bubble lưu lượng × tỷ lệ trễ; heatmap hãng × sân bay đi | Cửa sổ đang chọn, cùng source/pipeline; dùng riêng carrier và carrier_origin |
| Sân bay xuất phát | Chọn chiều đi/đến; ranking chọn chỉ tiêu; treemap; bubble | Cửa sổ đang chọn; scope origin hoặc dest riêng |
| Tuyến bay | Bản đồ sân bay 2D/3D; Sankey; heatmap; top tuyến | Cửa sổ đang chọn; chỉ dùng origin_dest |
| Phân phối delay | Cột chồng 100%; đường delay dương TB; đường số chuyến theo mức trễ | Scope và bộ lọc đang chọn qua các cửa sổ |
| Chất lượng dữ liệu | Donut độ phủ mẫu delay; đường độ phủ theo thời gian; trạng thái nguồn và aggregate | Cửa sổ và nguồn đang chọn |

Bản mở rộng có tám mục nghiệp vụ và nhiều góc nhìn nâng cao theo PDF; số panel hiện phụ thuộc mẫu hợp lệ và góc nhìn được chọn. Xem [hướng dẫn cập nhật](STREAMING_CHARTS_THEO_PDF.md).
Không đủ mẫu thì panel hiển thị lời giải thích thay vì tạo số 0.

## Mở và cập nhật bản mới

Nếu các container đã chạy, mở URL trên và nhấn Ctrl+F5. Khi vừa pull code mới, chạy
PowerShell tại root repo (Docker Desktop phải đang chạy):

```powershell
docker compose -f .\serving-layer\compose.yml -f .\serving-layer\compose.web.yml up -d --build --wait api web
if ($LASTEXITCODE -ne 0) { throw 'Build web/API that bai; xem log truoc khi tiep tuc.' }
Start-Process 'http://localhost:3000/streaming'
```

Lệnh dùng đúng Compose project và MongoDB hiện có. Không cần chạy lại M1/M2 hoặc gọi API
chỉ để xem giao diện. Hướng dẫn toàn bộ: [HUONG_DAN_CHAY_REACT_FASTAPI.md](HUONG_DAN_CHAY_REACT_FASTAPI.md).

## Khám phá và chia sẻ góc nhìn

1. Chọn source và pipeline ở bộ lọc trên cùng. AviationStack thật và simulated luôn tách riêng.
2. Chọn khoảng quan sát và scope. KPI, timeline, hồ sơ giờ/ngày và bảng theo scope/bộ lọc này.
3. Theo dõi cửa sổ mới nhất hoặc bỏ theo dõi để xem lại cửa sổ cũ.
4. Chọn tab, loại biểu đồ, chỉ tiêu xếp hạng hoặc chiều sân bay. Các lựa chọn lưu trên URL,
   có thể bookmark hoặc reload. Tham số trình bày `stream_chart`, `stream_metric`,
   `stream_airport` không được chuyển vào bộ lọc API.
5. Các trang hãng/sân bay/tuyến là đối chiếu toàn nguồn trong cửa sổ được chọn.
   Chúng không áp dụng bộ lọc chiều của KPI; chú thích trên trang ghi rõ điều này.
6. Hover để xem giá trị; dùng legend để bật/tắt series và nút +/- để zoom timeline.
   Có bảng số liệu thay thế và nút xuất PNG cho từng biểu đồ. Bảng phía cuối và CSV
   xuất các document theo scope/bộ lọc bảng, không phải bản export của mọi panel đối chiếu.

## Đọc số liệu đúng

- Một chuyến có thể xuất hiện trong nhiều cửa sổ. Không cộng các cửa sổ để gọi là
  “tổng chuyến duy nhất”; không cộng nhiều scope với nhau.
- Hồ sơ theo giờ/ngày tính **số cửa sổ** và **trung bình flights của cửa sổ có quan sát**.
  Cửa sổ thiếu không đi vào mẫu số; không kết luận mùa vụ từ một phiên demo ngắn.
- OTP = on_time / dep_n; tỷ lệ trễ = delayed15 / dep_n; tỷ lệ hủy = cancelled / flights.
  Mẫu số bằng 0 hoặc thiếu trường trả unknown, không thay bằng 0%.
- Ba nhóm cột chồng: on_time; delayed15 − delayed60; delayed60, cùng chia dep_n.
  Hủy và chuyển hướng là các chỉ tiêu độc lập, không phải phần còn lại của ba nhóm này.
- Delay dương TB = sum_dep_delay / dep_n; mẫu số gồm cả delay hợp lệ bằng 0.
- Bubble: x = flights, y = tỷ lệ trễ, kích thước tăng theo dep_n. Treemap dùng flights,
  giữ 12 nhóm lớn nhất và cộng phần còn lại thành một ô có nhãn. Nhóm bubble trùng tọa độ giữ đúng vị trí, dùng nhãn chung và tooltip liệt kê từng nhóm; không thêm độ lệch giả.
- Heatmap tuyến/cặp hãng giữ tối đa 60 nhóm có lưu lượng lớn nhất. Bản đồ/Sankey/top tuyến
  có giới hạn riêng, ghi trong chú thích. Ô thiếu không được biến thành tuyến có 0 chuyến.
- M4 đã bổ sung `departure_distribution`: quartile thực từ delay đã khử trùng, histogram 5 phút và số mẫu đuôi. Box/Violin chỉ hiển thị nhóm ≥20 mẫu; không suy ra quartile từ tổng delay. Dữ liệu Kafka cũ có thể được profiling có nhãn provenance; xem hướng dẫn mở rộng.
- Bản đồ hiển thị kết nối sân bay, không phải tọa độ GPS trực tiếp của máy bay.

## Tự làm mới và dữ liệu thật

UI kiểm tra dữ liệu mỗi 10 giây, hỗ trợ tạm dừng, giữ dữ liệu cũ khi lỗi, tôn trọng reduced
motion. Đây là tốc độ đọc MongoDB, khác tốc độ gọi AviationStack. Khi producer đã dừng,
dashboard ghi rõ trạng thái dừng và giữ cửa sổ quan sát cũ. Mở web không tiêu thụ API quota.
Muốn có điểm thời gian mới phải vận hành M3/M4 với lịch polling phù hợp quota hiện có.

## Những phần code được bổ sung

- `web/src/components/StreamingVisuals.tsx`: các góc nhìn và cấu hình ECharts.
- `web/src/pages.tsx`: tab Streaming, KPI và thông tin nguồn.
- `api/service.py`: bổ sung tỷ lệ theo mẫu số và profile cửa sổ giờ/ngày, chỉ đọc MongoDB.
- `tests/test_web_api.py`: kiểm tra scope, pipeline, mẫu số, khoảng thiếu và revision.
- `web/tests/streaming-explorer.spec.ts`: bảy trang, URL, điều khiển, thiếu mẫu, responsive.

Không thay writer, checkpoint, offset hay nguồn M3/M4 trong lần nâng cấp giao diện này.


Bản mở rộng theo PDF: xem [STREAMING_CHARTS_THEO_PDF.md](STREAMING_CHARTS_THEO_PDF.md) để biết tám góc nhìn, phân phối delay thật, biểu đồ nâng cao và cách bổ sung dữ liệu Kafka cũ.
