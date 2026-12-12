# Bản đồ bang và các biểu đồ theo PDF

Cập nhật: 30/11/2026. Áp dụng cho dashboard React/FastAPI, không phải Streamlit.
Tài liệu thiết kế đối chiếu: `US_Air_Traffic_Dashboard_Visualization.pdf` (11 trang).
Các con số minh họa trong PDF không được dùng làm dữ liệu phục vụ.

## 1. Mở bản đã triển khai

- Phân tích nâng cao: http://localhost:3000/visualizations
- Bản đồ Streaming: http://localhost:3000/streaming?tab=network
- API: http://localhost:8000/docs
- Giao diện Streamlit cũ vẫn ở cổng 8501.

Trong menu trái, chọn **Phân tích nâng cao**. Trang có tám góc nhìn: Địa lý & phân cấp,
Hãng bay, Sân bay, Mạng kết nối, Phân phối delay, ETL & chất lượng,
Lưu trữ & giám sát, Đối chiếu PDF.

Chọn năm trên thanh công cụ. Mặc định là năm đầy đủ gần nhất trong snapshot đang publish
(hiện tại 2025). Năm 2026 mới có tháng 1–3; không so sánh tổng của nó với một năm đủ 12 tháng.
Năm, góc nhìn và các lựa chọn phân tích nằm trên URL để có thể tải lại hoặc chia sẻ.
Các điều khiển trực tiếp bên trong bản đồ chỉ áp dụng trong phiên xem bản đồ.

Nếu cần build code mới, mở PowerShell tại root repo:

```powershell
$AeroProject = 'F:\Project-BigData-Storage-and-Processing'
Set-Location $AeroProject
docker compose -f .\serving-layer\compose.yml -f .\serving-layer\compose.web.yml config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Cau hinh Compose khong hop le.' }
docker compose -f .\serving-layer\compose.yml -f .\serving-layer\compose.web.yml up -d --build --wait --wait-timeout 180 api web
if ($LASTEXITCODE -ne 0) { throw 'Build/start web that bai; xem log.' }
Start-Process 'http://localhost:3000/visualizations'
```

Dùng đúng project `aero-serving` và database đang phục vụ. Nếu máy dùng cổng khác,
đổi URL tương ứng với `M5_WEB_PORT` / `M5_API_PORT`.
Các bước đầy đủ từ MongoDB đến web: [Hướng dẫn React/FastAPI](HUONG_DAN_CHAY_REACT_FASTAPI.md).
Chỉ cập nhật UI không cần gọi AviationStack hoặc chạy lại ETL.

## 2. Sử dụng bản đồ bang

Bản đồ dùng chung trên các trang tuyến, mạng sân bay, Streaming và Phân tích nâng cao.

1. **Màu nền bản đồ → Phân biệt từng bang:** màu nhận diện ổn định cho từng bang,
   đường biên sáng; phóng to để đọc ký hiệu bưu chính.
2. **Lưu lượng theo bang:** thang màu liên tục theo tổng lượt đầu mút của tập tuyến đang
   cấp cho bản đồ. Hover hoặc mở **Bảng lưu lượng theo bang** để đọc số cụ thể.
3. **Nền trung tính:** giảm màu nền khi cần tập trung vào đường bay.
4. **Bang trên bản đồ:** lọc các tuyến có sân bay đi hoặc đến thuộc bang được chọn.
   Có thể click vùng bang hoặc nút trong bảng. Chọn lại **Tất cả các bang** để bỏ lọc.
5. **Lớp dữ liệu địa lý → Hexagon 3D:** gom sân bay vào ô lục giác Mercator,
   trọng số là lượt đi + đến của các tuyến còn hiển thị sau khi lọc.
6. Dùng Phóng to/Thu nhỏ, Đặt lại, **Hoa Kỳ**, 2D/3D; phím mũi tên di chuyển bản đồ.
   Bản đồ tự căn theo kích thước khung, kể cả điện thoại.

Cần phân biệt ba ý nghĩa màu: màu bang nhận diện địa lý; chế độ lưu lượng biểu thị
số lượt đầu mút; màu đường bay biểu thị chỉ tiêu trễ/hủy đang chọn trên trang.
Lọc bang chỉ đổi bản đồ. Trong tab **Mạng kết nối** của Phân tích nâng cao,
chọn sân bay bằng dropdown hoặc click sân bay sẽ cập nhật đồng thời Chord, Network Graph và Sankey.
Đổi năm xóa bộ lọc sân bay để tránh giữ lựa chọn không phù hợp.

### Phạm vi và cách đếm

- Hình học có **50 bang + District of Columbia**, không gồm các vùng lãnh thổ.
- Bản đồ nâng cao dùng tối đa 150 tuyến có nhiều chuyến nhất của năm và bộ lọc sân bay.
  Số liệu theo bang không đại diện toàn bộ chuyến của một bang ngoài tập tuyến này.
- Mỗi chuyến đóng góp một đầu đi và một đầu đến. Tuyến nội bang đóng góp hai lượt vào bang đó.
  Không cộng đầu mút thành số chuyến phân biệt.
- Ô hex có bán kính 85 km trong hệ tọa độ Mercator; đây không phải lưới diện tích đều
  trên mặt đất, cũng không phải số chuyến/km². Chiều cao là thang hiển thị theo căn bậc hai
  của trọng số, không phải độ cao máy bay. Không có dữ liệu GPS trong bản đồ này.
- Trọng số điểm sân bay và ô hex được tính lại từ các tuyến đang hiển thị.
  Bảng theo bang dùng toàn bộ tập tuyến đầu vào của bản đồ, giúp chọn lại bang để so sánh.
- Khi WebGL không dùng được, vẫn có bộ lọc, bảng tuyến của trang và bảng số liệu theo bang.

Nguồn hình học: [Natural Earth — US administrative states](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_1_states_provinces.geojson).
Bản sao cục bộ: `web/public/us-states.geojson`; nguồn, phạm vi và SHA-256 nằm trong
`web/public/us-states.source.json`. Tọa độ/bang sân bay lấy từ reference OurAirports
đã có trong project; không suy ra bang chỉ từ vị trí gần nhất.

## 3. Đối chiếu các loại chart trong PDF

| Loại chart | Vị trí xem | Dữ liệu, cách đọc |
|---|---|---|
| Flight Route / Arc Map | Địa lý; Mạng kết nối; Streaming → Mạng tuyến | Tuyến có hướng + tọa độ sân bay; độ dày theo số chuyến |
| Heatmap | ETL & chất lượng; Streaming | Null theo trường/năm; hoặc hãng × sân bay, tuyến/cửa sổ đúng grain |
| Sankey | Mạng kết nối; ETL & chất lượng | Luồng tuyến; hoặc raw → hợp lệ → clean |
| Treemap | Hãng bay; Lưu trữ; các trang ranking | Diện tích theo chuyến hoặc byte, tùy panel |
| Box Plot | Phân phối delay; trang Phân phối delay cũ | Q1, median, Q3, whiskers từ M2, không dựng từ average |
| Bubble | Sân bay; các trang Hãng/Sân bay/Streaming | Nâng cao: flights × delay TB; size là mẫu delay hợp lệ; màu theo tỷ lệ hủy |
| Network Graph | Mạng kết nối | Bố cục vòng tròn, có hướng; vị trí node không phải địa lý |
| Calendar Heatmap | Địa lý & phân cấp | Cancelled/flights từng ngày của năm đã chọn; ngày thiếu coverage để trống |
| Sunburst | Địa lý & phân cấp | Bang → sân bay xuất phát → hãng, có cây văn bản thay thế |
| Streamgraph / ThemeRiver | Hãng bay | Chuyến theo tháng; 5 hãng lớn + phần còn lại; chỉ tháng có coverage |
| Parallel Coordinates | Sân bay | 20 sân bay; flights, delay TB, tỷ lệ trễ/hủy, độ phủ mẫu |
| Chord Diagram | Mạng kết nối | Lưu lượng trong nhóm 12 sân bay; tập con tối đa 80 tuyến thuộc top 150 |
| Radar | Hãng bay | 3 hãng, 5 KPI tỷ lệ cùng thang 0–100%; không phải xếp hạng an toàn |
| Waterfall | ETL & chất lượng | Raw − thiếu trường bắt buộc − trùng khóa = clean; giữ các bước bằng 0 |
| 3D Hexagon Map | Chọn lớp Hexagon trên bản đồ | Gom điểm sân bay theo lượt đầu mút; không giả vị trí máy bay |
| Gauge | Lưu trữ & giám sát | HDFS used/capacity tại phiên profiling |
| Histogram | Phân phối delay | Tần suất delay từng chuyến, bin 5 phút; có bộ chọn đến/đi và miền hiển thị |
| Violin | Phân phối delay | KDE xấp xỉ từ histogram cho 5 hãng có nhiều mẫu nhất |
| Area / Line / Bar / Stacked | Trang nghiệp vụ, Hãng bay, Streaming | Chuỗi thời gian và so sánh; đơn vị theo từng panel |
| Storage Timeline / Compression | Lưu trữ & giám sát | MongoDB theo lần quan sát; CSV/Parquet logical bytes theo năm |
| Pipeline Graph | Lưu trữ & giám sát | Sơ đồ kiến trúc; không dùng như bằng chứng health toàn pipeline |
| KPI Cards / Event Table | Trang nghiệp vụ, Streaming | KPI và bảng aggregate; không giả bảng flight events riêng lẻ |

Một số ví dụ trong PDF cần dữ liệu khác với contract hiện tại. Bubble đang dùng mẫu delay
làm kích thước thay vì số tuyến; Sankey tuyến dùng Origin → Destination, không dựng thêm
chiều Airline khi bảng đó không có. Graph chưa chạy PageRank/GraphFrames.
Gauge HDFS có dữ liệu thật; CPU/RAM, Kafka events/second và Spark execution time chưa có
telemetry phục vụ. Các thước đo này không được thay bằng số giả.

Sunburst giới hạn 8 bang, 5 sân bay/bang, 4 hãng/sân bay; các nhóm nhỏ còn lại được gộp và
bảo toàn tổng flights. Vì tổng hợp này dùng toàn bộ năm, số tổng có thể khác bản đồ top 150 tuyến.

Histogram mặc định chỉ vẽ miền [-60, 240) phút; chọn **Toàn bộ phân phối** để xem cả đuôi.
Các bin không có mẫu trong miền histogram được giữ bằng 0 để trục luôn cách đều 5 phút.
Delay âm là khởi hành/đến sớm. Violin dùng Gaussian bandwidth 10 phút từ bin 5 phút,
chỉ vẽ [-60, 240], mỗi hãng chuẩn hóa bề rộng riêng. Đây là xấp xỉ mật độ, không phải mẫu
raw, không dùng diện tích/bề rộng để so sánh số chuyến. Tổng mẫu vẫn có phần ngoài miền vẽ.

## 4. Dữ liệu bổ sung phục vụ các chart mới

Các bảng KPI/box hiện có chưa chứa đủ histogram, null theo trường hay byte HDFS.
Job bổ sung **chỉ đọc HDFS** rồi xuất artifact tổng hợp:

```text
/aero/analytics/eda/base/hist → histogram 5 phút theo năm/hãng/loại delay
/aero/processed             → số clean, null theo trường/năm, coverage
/aero/raw/bts               → raw, hợp lệ theo bộ lọc bắt buộc của M2
HDFS file summary/status   → byte CSV/Parquet và dung lượng HDFS
              ↓
batch-layer/spark_jobs/export/visualization_metrics.json
              ↓ bind với snapshot M2 đang publish trong MongoDB
serving-layer/assets/visualization_metrics.json + .source.json
              ↓ build API image
GET /api/v1/visualizations?year=2025
```

Bản hiện tại đã profiling và bind thành công: **29.328.846** bản ghi clean,
**51 tháng** (2022-01 đến 2026-03), **36.729** dòng histogram tổng hợp.
`created_at` ghi thời điểm bắt đầu phiên profiling, không phải trạng thái HDFS live.

Binder kiểm tra version, coverage, tổng clean, số mẫu hist đến/đi từng năm với
`kpi_year_overall`, và bất đẳng thức raw ≥ valid_required ≥ clean.
Artifact chỉ được API sử dụng khi snapshot_id và tổng clean khớp manifest đang publish.
Nếu đổi snapshot mà chưa cập nhật artifact, UI báo chờ dữ liệu bổ sung và để trống các chart
phụ thuộc; các chart từ KPI hiện có vẫn dùng được.

### Tạo lại supplement khi dữ liệu M2 đổi

Bỏ qua nếu đang dùng cùng snapshot và tab Phân phối delay / ETL đã có dữ liệu.
Cần HDFS, DataNode, Spark và các đường dẫn trên sẵn có; nếu thiếu histogram EDA,
xem [Hướng dẫn EDA Lite](../../batch-layer/doc_guide/HUONG_DAN_CHAY_EDA_LITE.md).
Job này đọc dữ liệu lớn nên có thể mất vài phút. Không cần gọi API AviationStack.

PowerShell tại root repo:

```powershell
Set-Location $AeroProject
docker compose -f .\batch-layer\docker-compose.yml up -d spark
if ($LASTEXITCODE -ne 0) { throw 'Khong khoi dong duoc Spark.' }
docker compose -f .\batch-layer\docker-compose.yml exec -T -u root spark `
  /opt/spark/bin/spark-submit --master 'local[2]' --driver-memory 1g `
  /opt/spark_jobs/11_export_visualization_metrics.py
if ($LASTEXITCODE -ne 0) { throw 'Profiling that bai; xem log Spark.' }
```

Chờ log **VIZ_EXPORT_COMPLETE**. Artifact được ghi về folder export nhờ volume của Spark.
Dùng Python môi trường phát triển của API để bind, MongoDB serving phải đang chạy:

```powershell
if (-not (Test-Path .\serving-layer\.venv-web\Scripts\python.exe)) {
  py -3.12 -m venv .\serving-layer\.venv-web
  if ($LASTEXITCODE -ne 0) { throw 'Tao venv that bai.' }
}
.\serving-layer\.venv-web\Scripts\python.exe -m pip install -r .\serving-layer\api\requirements.txt
if ($LASTEXITCODE -ne 0) { throw 'Cai dependencies API that bai.' }
.\serving-layer\.venv-web\Scripts\python.exe -X utf8 .\serving-layer\scripts\bind_visualization_metrics.py
if ($LASTEXITCODE -ne 0) { throw 'Supplement khong khop snapshot; khong tiep tuc build.' }
docker compose -f .\serving-layer\compose.yml -f .\serving-layer\compose.web.yml up -d --build --wait --wait-timeout 180 api web
if ($LASTEXITCODE -ne 0) { throw 'Build web/API that bai.' }
```

Mặc định binder đọc `mongodb://127.0.0.1:27017`, database `aero_m5`.
Nếu database/cổng khác, truyền `--mongo-uri` và `--database` tương ứng;
API cũng phải phục vụ cùng database. Artifact là file tổng hợp, không ghi collection MongoDB.

## 5. Monitoring và Streaming

Tab Lưu trữ & giám sát lấy mẫu MongoDB mỗi 15 giây khi mở tab:

- `ops_per_second` là sai phân tổng MongoDB opcounters theo thời gian, có cả thao tác giám sát.
  Đây không phải Kafka throughput; mẫu đầu chưa có tốc độ.
- Logical data / storage từ `dbStats`, tối đa 120 mẫu giữ trong bộ nhớ API;
  restart API bắt đầu chuỗi mới. Hiện tại chạy một API worker.
- HDFS/CSV/Parquet là ảnh chụp của phiên profiling; UI ghi thời điểm riêng.
- Pipeline Graph mô tả kiến trúc. Request thành công xác nhận được nhánh phục vụ
  MongoDB → API → UI, không xác nhận Kafka hay Spark vẫn đang chạy.

Streaming giữ bảy góc nhìn, 22 panel và bản đồ; xem
[Streaming Explorer](STREAMING_EXPLORER.md). Bản đồ bang và Hexagon dùng chung đã được cập nhật ở đó.
Các chart phân phối raw như Violin/Histogram bổ sung thuộc dữ liệu lịch sử M2.
M4 hiện chỉ lưu aggregate theo cửa sổ, không đủ để dựng phân phối delay từng chuyến hay GPS thật.
UI refresh không làm AviationStack cập nhật thường xuyên hơn. Muốn dữ liệu mới phải có
M3/M4 chạy với quota và tần suất thu thập phù hợp.

## 6. Kiểm tra và đọc bằng chứng

- Trang **Đối chiếu PDF** ghi vị trí và giới hạn của từng chart family.
- Mở bảng thay thế dưới chart để xem số liệu khi không dùng hover.
  Bảng preview dưới chart hiện tối đa 30 dòng; endpoint `/api/v1/visualizations?year=2025`
  trả các mảng tổng hợp đầy đủ trong giới hạn đọc được API công bố.
  Có nút xuất PNG, điều khiển zoom cho các chart hỗ trợ; cây phân cấp dùng bàn phím được.
- Test frontend: `npm run typecheck`, `npm run lint`, `npm test` trong `serving-layer/web`.
  Browser tests cần bản web/API local đang chạy và MongoDB đã có snapshot/aggregate tương ứng.
- Test API: xem hướng dẫn React/FastAPI; integration test dùng database test riêng.
- Đối soát dữ liệu: `scripts/verify_web.py` chỉ đọc serving, không gọi AviationStack.
- Bằng chứng của đợt này: `serving-layer/evidence/pdf_visualizations/` có ảnh desktop/mobile,
  kết quả browser/API, đối soát dữ liệu và `verification.json` sau khi hoàn thành kiểm tra.

Các file triển khai chính: `web/src/VisualizationLab.tsx`,
`web/src/components/AdvancedCharts.tsx`, `hierarchy.ts`, `RouteMap.tsx`, `mapMath.ts`,
`api/visualizations.py`, `api/geography.py`,
`batch-layer/spark_jobs/11_export_visualization_metrics.py`,
`scripts/bind_visualization_metrics.py`.
