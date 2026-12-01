# AERO Command Center v2 — Giao diện, dữ liệu và kiểm tra

Đặc tả: [AERO Dashboard Visualization UI/UX Command Center v2](../../AERO_Dashboard_Visualization_UI_UX_Command_Center_v2%20%281%29.pdf), revision 02 ngày 30/11/2026. Bản React/FastAPI được chỉnh theo các trang 14–21 của PDF. Số liệu minh họa trong PDF không được đưa vào dashboard.

## Mở phiên bản mới

Tại root project trong PowerShell, mở Docker Desktop rồi chạy:

```powershell
docker compose -f .\serving-layer\compose.yml -f .\serving-layer\compose.web.yml up -d --build mongo api web
if ($LASTEXITCODE -ne 0) { throw 'Khong khoi dong duoc API/web; doc log Docker.' }
docker compose -f .\serving-layer\compose.yml -f .\serving-layer\compose.web.yml ps
Start-Process 'http://localhost:3000/overview'
```

Giữ nguyên `M5_DATABASE`, port và cấu hình Compose đang dùng nếu đã tùy chỉnh. Không dùng `down -v`. Frontend mới cần API mới vì có thêm các trường profile; rebuild cả `api` và `web`. Thao tác mở dashboard hoặc rebuild không gọi AviationStack.

MongoDB phải có snapshot M2 đã publish để xem Historical. Streaming độc lập, cần Producer/M4 đang ghi vào cùng database như hướng dẫn background streaming. UI đọc dữ liệu mỗi 10 giây khi đang mở, không thay đổi chu kỳ nguồn 43.200 giây hay giới hạn 60 request/tháng đã cấu hình trước đó.

## Bố cục và cách sử dụng

- Header 52px chỉ chuyển hai nhánh **Historical / Streaming**. Sidebar rộng 196px, thu gọn 56px; trên mobile là drawer.
- Sáu thẻ KPI dùng số thật và sparkline từ các điểm thời gian có sẵn. Chưa đủ hai điểm thì ghi rõ; không tạo đường ngẫu nhiên hoặc mũi tên tăng giả.
- Màn hình ≥1440px: hero 9/12 + insight rail 3/12, dưới là ba panel. 1024–1439px: rail xuống dưới hero; tablet hai cột, mobile một cột.
- Panel radius 6px, dark navy, cyan cho count, xanh ngọc đúng giờ, vàng delay ≥15, hồng delay ≥60, tím hủy, indigo chuyển hướng. Legend nhóm riêng.
- **Bộ lọc** mở các bộ điều khiển của đúng grain. Tham số nằm trên URL. Historical giữ phạm vi năm khi chuyển trang; các chiều không tương thích không được mang sang trang khác. Sidebar Streaming giữ source/pipeline/window/range khi chuyển nhóm.
- **Explore** mở các chart chi tiết đã có; **Đối chiếu PDF** tra đủ 82 mã H01–H50/S01–S32, tìm theo tên và phân biệt A/B/C.
- Click ranking, treemap hãng hoặc sân bay/tuyến trên map để mở drawer. Streaming có nút **Lọc KPI theo lựa chọn**; selection chip cho bỏ lọc. Escape đóng drawer/modal; nút đóng và điều khiển hỗ trợ bàn phím.
- Mỗi chart có mở rộng, PNG, thông tin phương pháp và bảng thay thế. Action hiện khi hover/focus và luôn hiện trên mobile. Bảng lớn phía cuối giữ tìm kiếm, sort, pagination và CSV theo query.
- **Tạm dừng UI** chỉ dừng polling giao diện. Không dừng Producer. Trạng thái nguồn, window UTC, thời điểm ingest và thời điểm đọc UI được tách riêng.

## Các trang chính

| Nhánh | Trang | Hero và panel chính |
| --- | --- | --- |
| Historical | Overview | 6 KPI, arc map, nguyên nhân trễ, severity, monthly trend, lịch ngày thực, histogram; mở rộng seasonality/dow/cùng kỳ/hour profile. |
| Historical | Airlines | Treemap, ranking, quantile tail, ThemeRiver, box Tukey, parallel; Explore bump/bubble/YoY cùng kỳ. |
| Historical | Airports | Symbol map theo KPI origin, bảng xếp hạng, bubble, heatmap tháng, sunburst; Explore cân bằng đi/đến và KPI nhóm dest. |
| Historical | Routes | Directed arc map, top routes, severity, OD matrix, Sankey ba tầng khi có supplement, network con. |
| Historical | Delays | Histogram, tail quantiles, box tháng/hãng, air gain; Explore violin xấp xỉ và cause→carrier. |
| Historical | Data Health | Cleaning waterfall, snapshot/HDFS, missingness, coverage và CSV/Parquet. MongoDB monitoring trong Explore. |
| Streaming | Overview | 6 KPI, observed route map, severity/coverage, sparse dots, histogram, observation calendar. |
| Streaming | Airports | Origin/Destination; symbol map đúng scope, top airports, treemap, bubble, min/max box, hierarchy/severity trong Explore. |
| Streaming | Airlines | Treemap, ranking/coverage, box R-7, parallel, grouped sparse dots theo carrier/window. |
| Streaming | Routes | Arc map, top routes/coverage, OD matrix, Sankey carrier_origin_dest và bubble delay. |
| Streaming | Stream Health | Budget dự án, next-poll, completeness, trạng thái nguồn, chất lượng đọc, bảng aggregate revision. |

## Quy tắc dữ liệu quan trọng

Historical KPI và bảng chính theo filter. Map/chart tham chiếu cần một năm riêng, mặc định năm đầy đủ mới nhất; luôn hiển thị nhãn năm và phạm vi. Filter phụ của KPI không được giả vờ đồng bộ với tham chiếu. Phân phối theo artifact/snapshot và var/population; quartile không được lấy trung bình để gộp. Histogram artifact là population all, nên ở late view giữ trống histogram thay vì suy mẫu late từ bin.

Streaming map/ranking là tham chiếu toàn cửa sổ. KPI/timeline/bảng theo scope và bộ lọc chiều đang chọn. Airport symbol dùng `flights` của aggregate sân bay, không thay bằng tổng movement từ Top routes. Tọa độ thiếu được báo cáo, record vẫn giữ trong ranking/bảng. Destination view vẫn biểu diễn **departure delay của chuyến**.

State choropleth delay tính `sum(delayed15)/sum(valid sample)` từ aggregate airport; không trung bình rates, không suy từ số tuyến. Có chế độ màu nhận diện bang và volume theo endpoint riêng. Tuyến nội bang có hai endpoint khi đếm movement.

Streaming không nối sparse snapshots thành đường liên tục, không coi gap là 0. OTP departure = on_time/dep_n; coverage = dep_n/flights. Hủy/chuyển hướng độc lập với nhóm delay. Box Streaming dùng R-7 và râu min/max, n≥20; BTS dùng nearest-rank/Tukey và reliable n≥30.

Không tạo flight-level table, GPS, thời tiết, capacity, safety score, Kafka throughput/CPU/consumer lag khi chưa có nguồn thật. B và C trong PDF là lộ trình mở rộng, không phải yêu cầu tạo số liệu minh họa. Các biến thể chart trong cùng mã có thể nằm trong Explore.

## Thay đổi contract chỉ đọc

`GET /api/v1/visualizations` hỗ trợ thêm `var=arr|dep`, `population=all|late`; dùng cùng active snapshot. Profile bổ sung monthly tổng, monthly hãng toàn snapshot cho YoY, monthly sân bay, box tháng, hourly marginal, arrivals từ tuyến, route_carriers đúng published version, tọa độ KPI origin, coverage artifact khi khớp snapshot.

`GET /api/v1/streaming/windows` bổ sung origin/dest distribution độc lập, hierarchy đích, state trong airport rankings và origin/dest symbol points. Bổ sung không đổi 8 KPI hay contract ghi M4/M5. API rollup giữ các sufficient statistics `cause_*`, `cancel_a/b/c/d`; chỉ cộng khi mọi record thành phần có trường đó.

## Kiểm thử và giới hạn xác minh

Docker Desktop đang tắt trong phiên triển khai này. Đã kiểm tra giao diện bằng **M2 export local thật** và **M4 simulated fixture tách biệt**; không ghi fixture vào MongoDB phục vụ, không gọi AviationStack. Đây chưa phải nghiệm thu số liệu MongoDB runtime sau rebuild.

Tạo fixture test tại root (cần Python môi trường API và bản export local được chỉ định trong script):

```powershell
.\serving-layer\.venv-web\Scripts\python.exe -X utf8 .\serving-layer\tests\build_command_fixture.py
```

Ở `serving-layer/web`, kiểm tra production bundle. Script test tự mở preview ở port 3100 và đóng khi xong; không chiếm port web 3000:

```powershell
npm run typecheck
npm run lint
npm run build
npm run test:command-center
```

Unit tests từ root; `--basetemp` tránh thư mục Windows Temp bị chặn quyền (chọn đường dẫn mới nếu đã có dữ liệu cần giữ):

```powershell
.\serving-layer\.venv-web\Scripts\python.exe -X utf8 -m pytest .\serving-layer\tests\test_command_center.py .\serving-layer\tests\test_stream_distribution.py .\serving-layer\tests\test_contracts_metrics.py -q --basetemp=.\serving-layer\logs\pytest-command-center-check
```

Kết quả phiên triển khai: TypeScript/lint/build đạt; 21 unit test đạt, 2 MongoDB test skip; 20 ca UI tổng thể đạt và 6 ca bổ sung/ảnh hưởng đạt (22 ca khác nhau). Report: `serving-layer/evidence/command_center/verification.json`.

Ảnh và fixture kiểm thử: `serving-layer/evidence/command_center/` (ngoài Git). E2E kiểm tra 11 trang chính, hai nhánh, Origin/Destination, query state, modal/Escape, bảng thay thế, pause/error recovery và responsive. Unit tests kiểm tra weighted rates, cause rollup, snapshot/grain, missing coordinates, distribution completeness và destination hierarchy.

Sau bật Docker, kiểm tra metadata đúng snapshot, tất cả chart có source/grain/sample hợp lệ, thử cả cửa sổ mới/cũ và case thiếu supplement. Nếu dùng API container cũ, các panel supplement mới sẽ chưa có dữ liệu; rebuild API trước.

## Danh mục 82 mã trong PDF

A = có input/view để kiểm tra độ phủ; B = cần aggregate/API bổ sung; C = cần mở rộng nguồn/sink/telemetry. Đây là phân loại khả thi trong PDF, không phải dấu xác nhận mọi biến thể đã đủ dữ liệu runtime.

| Mã | Câu hỏi | Mức PDF | Nhóm giao diện |
| --- | --- | --- | --- |
| H01 | Quy mô & hiệu suất | A | Overview / Explore |
| H02 | Biến động theo tháng | A | Overview / Explore |
| H03 | Năm nào tốt hơn? | A | Overview / Explore |
| H04 | Mùa vụ 12 tháng | A | Overview / Explore |
| H05 | Ngày bất thường | A | Overview / Explore |
| H06 | Giờ khởi hành | A | Overview / Explore |
| H07 | Thứ trong tuần | A | Overview / Explore |
| H08 | Dịp lễ & anomaly | B | Overview · extension |
| H09 | Tỷ trọng lưu lượng | A | Airlines / Explore |
| H10 | Xếp hạng thay đổi | A | Airlines / Explore |
| H11 | Độ tin cậy nhiều chiều | A | Airlines / Explore |
| H12 | Quy mô vs hiệu suất | A | Airlines / Explore |
| H13 | Phân phối delay theo hãng | A | Airlines / Explore |
| H14 | Delay tail risk | A | Airlines / Explore |
| H15 | Thị phần theo thời gian | A | Airlines / Explore |
| H16 | Thay đổi cùng kỳ | A | Airlines / Explore |
| H17 | Mạng sân bay theo bang | A | Airports / Explore |
| H18 | Sân bay hiệu suất thấp | A | Airports / Explore |
| H19 | Mùa vụ tại sân bay | A | Airports / Explore |
| H20 | Lưu lượng phân cấp | A | Airports / Explore |
| H21 | Đi và đến cân bằng? | A | Airports / Explore |
| H22 | Hãng chiếm ưu thế | B | Airports · extension |
| H23 | Hồ sơ sân bay | A | Airports / Explore |
| H24 | Sân bay đến | A | Airports / Explore |
| H25 | Mạng tuyến chính | A | Routes / Explore |
| H26 | Luồng sân bay–hãng–đích | A | Routes / Explore |
| H27 | Cặp tuyến nhiều chuyến | A | Routes / Explore |
| H28 | Hub quan trọng | B | Routes · extension |
| H29 | Tuyến trễ hơn baseline | B | Routes · extension |
| H30 | Tuyến & hãng cạnh tranh | A | Routes / Explore |
| H31 | Hình dạng delay | A | Delays / Explore |
| H32 | Phân phối theo tháng | A | Delays / Explore |
| H33 | Mức độ trễ & mẫu thiếu | A | Delays / Explore |
| H34 | Nguyên nhân trễ | A | Delays / Explore |
| H35 | Nguyên nhân hủy | B | Delays · extension |
| H36 | Bù trễ & disruption | A | Delays / Explore |
| H37 | Thứ × giờ / sân bay × giờ | B | Delays · extension |
| H38 | Khoảng cách tuyến | B | Delays · extension |
| H39 | Lịch vs thực tế | B | Delays · extension |
| H40 | Số đăng ký máy bay | B | Delays · extension |
| H41 | Delay propagation | B | Delays · extension |
| H42 | Flight number detail | B | Delays · extension |
| H43 | Chi tiết địa danh | B | Delays · extension |
| H44 | Quá trình cleaning | A | Data Health / Explore |
| H45 | Độ thiếu dữ liệu | A | Data Health / Explore |
| H46 | Độ phủ dữ liệu | A | Data Health / Explore |
| H47 | CSV và Parquet | A | Data Health / Explore |
| H48 | Dung lượng HDFS | A | Data Health / Explore |
| H49 | Publish & MongoDB | A | Data Health / Explore |
| H50 | Benchmark & lỗi riêng | C | Data Health · extension |
| S01 | Quy mô mẫu quan sát | A | Overview / Explore |
| S02 | Delay mức độ | A | Overview / Explore |
| S03 | Lượng quan sát theo window | A | Overview / Explore |
| S04 | Độ phủ ngày/giờ UTC | A | Overview / Explore |
| S05 | Biến thiên mẫu theo UTC | A | Overview / Explore |
| S06 | Hình dạng delay khởi hành | A | Overview / Explore |
| S07 | Coverage và OTP | A | Overview / Explore |
| S08 | Freshness & nguồn | A | Overview / Explore |
| S09 | Lưu lượng sân bay | A | Airports / Explore |
| S10 | Tỷ trọng airport | A | Airports / Explore |
| S11 | Airport performance | A | Airports / Explore |
| S12 | Phân bố delay airport | A | Airports / Explore |
| S13 | Hãng tại sân bay | A | Airports / Explore |
| S14 | Mức độ delay từng airport | A | Airports / Explore |
| S15 | Airport × window | B | Airports · extension |
| S16 | Tỷ trọng hãng | A | Airlines / Explore |
| S17 | Phân phối hãng | A | Airlines / Explore |
| S18 | So sánh hiệu suất hãng | A | Airlines / Explore |
| S19 | Lưu lượng hãng theo window | A | Airlines / Explore |
| S20 | Tuyến quan sát | A | Routes / Explore |
| S21 | Hãng nối tuyến | A | Routes / Explore |
| S22 | OD matrix & route share | A | Routes / Explore |
| S23 | Tuyến có rủi ro delay | A | Routes / Explore |
| S24 | Ngân sách API | A | Stream Health / Explore |
| S25 | Trạng thái Producer | A | Stream Health / Explore |
| S26 | Chất lượng KPI | A | Stream Health / Explore |
| S27 | Poll record flow | B | Stream Health · extension |
| S28 | M4 query state | B | Stream Health · extension |
| S29 | Window revisions | A | Stream Health / Explore |
| S30 | Flight detail & status | C | Stream Health · extension |
| S31 | Delay đến / state transition | C | Stream Health · extension |
| S32 | Telemetry thực tế | C | Stream Health · extension |
