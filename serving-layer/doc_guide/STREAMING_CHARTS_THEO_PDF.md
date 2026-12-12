# Streaming: các góc nhìn nghiệp vụ và biểu đồ theo PDF

Trang: http://localhost:3000/streaming. Chọn **Streaming** ở thanh bên; tám mục bên trong giữ chung nguồn, pipeline, khoảng quan sát và cửa sổ KPI. Nhấn Ctrl+F5 sau khi nâng cấp image web.

## 1. Các góc nhìn

| Mục | Biểu đồ | Quần thể |
|---|---|---|
| Tổng quan | Line/Area hoặc Bar, Donut mức trễ, OTP, hủy/chuyển hướng | KPI và chuỗi cửa sổ theo bộ lọc hiện tại |
| Thời gian & mùa vụ | Bar theo giờ/ngày, Heatmap ngày × giờ, Calendar Heatmap | Cửa sổ quan sát, không phải thống kê mùa vụ toàn thị trường |
| Hãng bay | Ranking, Treemap, Bubble, Heatmap hãng × sân bay, ThemeRiver | Cấp tổng hợp hãng và carrier_origin tham chiếu trong cửa sổ; ThemeRiver dùng chuỗi scope carrier |
| Sân bay xuất phát | Ranking, Treemap, Bubble; có thể đổi sang sân bay đến | Scope origin hoặc dest trong cửa sổ |
| Tuyến bay | Bản đồ bang/Arc/Hexagon 3D, Sankey, Heatmap, Ranking | Scope origin_dest trong cửa sổ |
| Phân phối delay | Histogram, Box Plot, Violin, Stacked 100%, Line delay/count | Histogram theo bộ lọc KPI; Box/Violin chọn bộ lọc hiện tại hoặc so sánh hãng |
| Phân tích nâng cao | Sunburst, Radar, Parallel Coordinates, Chord, Network Graph, Waterfall, Gauge, Sankey chất lượng, sơ đồ pipeline, bảng đối chiếu PDF | Có ghi rõ scope tham chiếu hoặc scope KPI ở từng biểu đồ |
| Chất lượng dữ liệu | Donut/Line độ phủ delay, trạng thái M3, lịch lấy API, ngân sách | Trạng thái nguồn và mẫu delay thực |

`US_Air_Traffic_Dashboard_Visualization.pdf` là đề xuất thiết kế, có số liệu minh họa. Dashboard không dùng số minh họa đó làm dữ liệu thật.

## 2. Quy tắc đọc biểu đồ

- Một chuyến (`flight_key`) chỉ đếm một lần trong **một source/window/group**: quan sát mới nhất theo `(event_time,event_id)` quyết định trạng thái và delay.
- Chuyến có thể lặp ở nhiều cửa sổ. Không cộng các scope hoặc các cửa sổ thành số chuyến vật lý duy nhất.
- Ba nhóm không chồng lấn: `<15`, `15–59`, `≥60` phút. `delayed60` vốn là tập con của `delayed15`.
- Missing delay không phải 0, không phải đúng giờ và cũng không tự động là hủy.
- KPI delay cần scheduled departure hợp lệ và delay hữu hạn. Delay dương TB = tổng `max(delay,0)` chia `dep_n`.
- Calendar/Heatmap mô tả lịch quan sát API. Nguồn hiện tại chỉ một trang JFK, giới hạn 25 record/lần; không đại diện tất cả Mỹ hay đủ để kết luận mùa vụ dài hạn.
- ThemeRiver chỉ dùng đoạn cửa sổ có dữ liệu hãng liên tiếp dài nhất; ghi rõ thời gian. Không nối qua khoảng trống giữa hai lần polling 12 giờ/lần.
- Bản đồ hiển thị kết nối sân bay. Màu phân biệt bang hoặc lưu lượng đầu mút; Hexagon gom tọa độ sân bay. Không phải GPS máy bay đang bay.
- Biểu đồ có chú thích, xuất PNG, bảng dữ liệu thay thế (preview tối đa 30 dòng). Các tùy chọn biểu đồ giữ trong URL; không gửi thành bộ lọc lạ xuống API.

## 3. Histogram, Box Plot và Violin lấy dữ liệu ở đâu?

M4 tính thêm trường tùy chọn `departure_distribution` từ cùng danh sách quan sát đã khử trùng dùng tính KPI, sau bước aggregate Spark. Trường này lưu **cùng document MongoDB** với KPI; không tạo pipeline hay checkpoint mới.

- Quartile Q1/median/Q3: nội suy tuyến tính R-7 từ toàn bộ departure delay hợp lệ.
- Box Plot: min, Q1, median, Q3, max; râu là min/max, **không** phải râu Tukey 1,5 IQR. Hiện tối đa 8 nhóm có ít nhất 20 mẫu hợp lệ/nhóm.
- Histogram: bin 5 phút, khoảng `[−60,240)`. Mẫu dưới −60 và từ 240 phút được đếm riêng, không biến mất khỏi `n` và quartile.
- Violin: xấp xỉ KDE từ tâm bin, Gaussian bandwidth 10 phút, miền hiển thị −60…240; chiều rộng chuẩn hóa riêng từng nhóm, tối đa 5 nhóm, ít nhất 20 mẫu/nhóm. Không dùng hình dáng Violin để suy ra quartile chính xác.
- Nhóm Box/Violin mặc định theo bộ lọc KPI hiện tại. Chọn **So sánh hãng bay trong cửa sổ** để dùng scope carrier toàn nguồn/pipeline trong cửa sổ đó.
- API kiểm tra số đếm bin + đuôi = `n` = `dep_n`. Supplement sai không làm mất KPI hợp lệ. Nếu chỉ một phần nhóm có supplement, Histogram tổng không được vẽ như dữ liệu đầy đủ.
- Khi phân phối đổi nhưng tám KPI không đổi, sink vẫn cập nhật revision. Replay cùng KPI/phân phối không tạo document trùng.

Dữ liệu cũ chưa có supplement vẫn đọc được. Nếu không đủ mẫu cho Box/Violin, giao diện giải thích yêu cầu và giữ các biểu đồ nhóm đếm thực; không giả thêm chuyến.

## 4. Nâng cấp trên Windows PowerShell

Tại root project, giữ Docker Desktop chạy. Các lệnh sau không gọi AviationStack và không xóa volume/checkpoint:

```powershell
$AeroProject = 'F:\Project-BigData-Storage-and-Processing'
Set-Location $AeroProject
$AeroDocker = 'docker'
& $AeroDocker compose -f .\streaming-layer\compose.yml -f .\streaming-layer\compose.background.yml build m4-worker
if ($LASTEXITCODE -ne 0) { throw 'Build M4 that bai.' }
& $AeroDocker compose -f .\streaming-layer\compose.yml -f .\streaming-layer\compose.background.yml up -d --no-deps m4-worker
if ($LASTEXITCODE -ne 0) { throw 'Khoi dong M4 that bai.' }
& $AeroDocker compose -f .\serving-layer\compose.yml -f .\serving-layer\compose.web.yml up -d --build --wait --wait-timeout 180 api web
if ($LASTEXITCODE -ne 0) { throw 'Cap nhat API/web that bai.' }
Start-Process 'http://localhost:3000/streaming'
```

Worker dùng lại checkpoint/plan Spark hiện tại. Producer giữ ngân sách **60 request/tháng UTC**, chu kỳ **43.200 giây**. Không chạy thêm producer API để làm đầy biểu đồ; reload UI chỉ đọc FastAPI/MongoDB.

## 5. Bổ sung thống kê cho cửa sổ cũ từ Kafka còn lưu

Không bắt buộc: M4 mới sẽ bổ sung khi xử lý quan sát mới. Để hiện phân phối cho dữ liệu đã có, chạy job static dưới đây trong container worker (không chạy thêm query streaming):

```powershell
# Bước đọc thử, không ghi MongoDB:
docker exec -u root aero-m4-worker /opt/spark/bin/spark-submit `
  --master 'local[2]' --driver-memory 1g `
  --conf spark.jars.ivy=/opt/spark/ivy `
  --packages org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.3 `
  /app/12_backfill_stream_distributions.py
if ($LASTEXITCODE -ne 0) { throw 'Doc du lieu Kafka de profile that bai.' }

# Gắn supplement cho các cửa sổ khớp hoàn toàn KPI hiện hữu:
docker exec -u root aero-m4-worker /opt/spark/bin/spark-submit `
  --master 'local[2]' --driver-memory 1g `
  --conf spark.jars.ivy=/opt/spark/ivy `
  --packages org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.3 `
  /app/12_backfill_stream_distributions.py --apply
if ($LASTEXITCODE -ne 0) { throw 'Bo sung phan phoi delay that bai.' }
```

Job đọc Kafka retained từ earliest đến latest cố định khi bắt đầu, không gọi API, không commit consumer group hay đổi checkpoint. Giới hạn mặc định 200.000 event; vượt giới hạn thì dừng thay vì dùng mẫu thiếu. Chỉ cập nhật trường supplement khi KPI khử trùng tính lại **khớp toàn bộ business payload** với document hiện hữu và document chưa có supplement. CAS kiểm tra `_id`, revision, business hash để tránh gắn thống kê vào bản khác đang được M4 sửa. Không thêm cửa sổ, không đổi KPI/revision/`ingested_at`; có `distribution_profiled_at` riêng.

Provenance: M4 trực tiếp ghi `m4_window_state`; job bổ sung ghi `retained_kafka_kpi_reconciled`. KPI khớp không chứng minh tập observation giống nguyên trạng state Spark cũ khi có late event; UI ghi rõ phân phối là bản profiling Kafka.

Nếu Kafka đã hết retention hoặc kết quả khác do watermark/late data, job bỏ qua cửa sổ đó. Không dùng `not_matching` làm lý do reset checkpoint. Output cuối: `STREAM_DISTRIBUTION_PROFILE {...}` với `matched`, `attached`, `already_present`, `not_matching`, `concurrent_skips`, `aviationstack_requests:0`.

## 6. Các chart vận hành chưa thể suy ra từ KPI chuyến bay

CPU/RAM, Kafka throughput và compression raw→clean của nhánh streaming cần exporter và số byte riêng; dashboard không giả các số đo này. **Phân tích nâng cao → Đối chiếu PDF** ghi rõ vị trí/điều kiện từng họ biểu đồ. Trang `/visualizations?view=system` vẫn cung cấp số byte batch/HDFS và Mongo monitoring thực với phạm vi riêng.

Trong Streaming, Gauge dùng độ phủ delay và request budget thực; Waterfall đối chiếu `flights − thiếu delay = dep_n`, không gọi thiếu delay là record bị loại khỏi ETL. Sơ đồ pipeline là sơ đồ kiến trúc; thanh trạng thái M3 mới cho biết phiên đang chờ lịch, dừng hay gặp lỗi.
