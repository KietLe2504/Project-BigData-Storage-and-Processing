# Đối chiếu dashboard với testing.txt và hướng dẫn cập nhật

Ngày kiểm tra: 01/12/2026. Nguồn đối chiếu là `testing.txt` trong repo.

## Phạm vi thực tế

File ghi tiêu đề “50 Historical / 32 Streaming”, nhưng nội dung hiện liệt kê **H01–H43 và S01–S23: 66 mục**. Không suy diễn các mục chưa có trong file.

Các dòng dưới chỉ rõ vị trí UI và phạm vi triển khai. Mỗi chart vẫn phụ thuộc dữ liệu của bộ lọc/snapshot/cửa sổ; trạng thái thiếu dữ liệu không được thay bằng số 0. Mục tham chiếu PDF đã bỏ khỏi UI theo yêu cầu; bảng kiểm này được giữ trong tài liệu.

## Cách dùng các tương tác mới

- Trong Historical/Streaming, vào Airlines hoặc Departure Airports/Airports, mở **Compare airlines / Compare departure airports**. Tick một hoặc nhiều mã; bỏ hết hoặc **Reset to all** trả về biểu đồ mặc định. Có ô tìm mã. Chọn ở đây chỉ lọc các chart so sánh đúng dimension, không chia nhỏ các aggregate tổng thể không có dimension đó; KPI cards vẫn giữ phạm vi API hiện tại.
- Các trang Airlines/Airports trong Explore cũng có bộ chọn. Có thể kết hợp với năm/cửa sổ đang xem.
- Nút **Fullscreen map** mở rộng bản đồ đang xem; **Exit fullscreen map** hoặc Escape để thoát. Giữ zoom, lớp bản đồ và thông tin tương tác.
- Donut có nhãn % trên phần hình và % trong legend. Thanh ngang có tối thiểu 34 px cho mỗi category, hiển thị toàn bộ nhãn; chart nhiều category được tăng chiều cao.
- Bubble được cấp khung rộng hơn, điểm được chuẩn hóa kích thước tương đối, có đường trung vị và tooltip; không dịch chuyển tọa độ để tạo tương quan giả. Dùng nút Expand hoặc chọn ít nhóm để nhìn rõ hơn.
- Sidebar đã bỏ PDF Reference, Filters và Data Health. Bộ điều khiển phạm vi dữ liệu của trang vẫn truy cập được bằng nút Filters ở đầu trang; không còn mục Filters trong sidebar.

## Bảng kiểm 66 mục

| ID | Nội dung trong testing.txt | Vị trí / triển khai |
|---|---|---|
| H01 | Tổng số chuyến bay, OTP, tỷ lệ hủy, trễ và chuyển hướng — KPI Cards + Sparklines. | Historical → Overview: KPI cards và sparkline theo thời gian |
| H02 | Biến động lưu lượng và hiệu suất theo tháng — Area Chart / Small Multiples. | Overview: Monthly Traffic; Monthly Operating Performance |
| H03 | So sánh hiệu suất giữa các năm cùng kỳ — Dumbbell Chart / Slope Chart. | Overview → Seasonality & Year-over-Year: so sánh cùng kỳ |
| H04 | Tính mùa vụ trong 12 tháng — Year × Month Heatmap. | Overview → Seasonality & Year-over-Year: Year × Month Heatmap |
| H05 | Lưu lượng, tỷ lệ trễ và hủy theo ngày — Calendar Heatmap. | Overview: Disruption Calendar; Explore → Geography |
| H06 | Lưu lượng và hiệu suất theo 24 giờ khởi hành — Radial Chart / Area Chart. | Time & Seasonality → Hourly: radial delay và lưu lượng giờ |
| H07 | Hiệu suất chuyến bay theo thứ trong tuần — Dot Plot / Lollipop Chart. | Overview → Seasonality & Year-over-Year: Day of Week lollipop |
| H08 | Ảnh hưởng của ngày lễ và các ngày bất thường — Diverging Lollipop Chart / Anomaly Strip. | Overview → Monthly Performance & Unusual Days: anomaly lollipop, nhãn ngày lễ |
| H09 | Thị phần chuyến bay của từng hãng — Treemap. | Airlines: Airline Share treemap |
| H10 | Biến động thứ hạng hãng bay theo thời gian — Bump Chart. | Airlines → Ranking, Scale & Year-over-Year: OTP Ranking bump |
| H11 | So sánh độ tin cậy và hiệu suất đa chiều — Parallel Coordinates. | Airlines: Performance Profile parallel coordinates |
| H12 | Tương quan giữa lưu lượng, delay và cancellation — Bubble Chart. | Airlines → Ranking, Scale & Year-over-Year: Scale & Performance bubble |
| H13 | Phân phối độ trễ của từng hãng — Box Plot. | Airlines: Delay by Airline box plot |
| H14 | Các phân vị độ trễ P90, P95, P99 — Quantile Dot / Range Plot. | Airlines / Delays: Delay Tail Risk P90/P95/P99 |
| H15 | Biến động thị phần hãng bay theo thời gian — ThemeRiver / Stacked Area Chart. | Airlines: Monthly Airline Share ThemeRiver |
| H16 | Thay đổi OTP và tỷ lệ hủy so với cùng kỳ — Diverging Lollipop / Dumbbell Chart. | Airlines → Ranking, Scale & Year-over-Year: OTP/cancellation change lollipop |
| H17 | Phân bố lưu lượng và hiệu suất sân bay theo bang — Choropleth Map + Proportional Symbol Map. | Departure Airports: Air Network; Map layers → Traffic/Delay by state |
| H18 | Tương quan giữa lưu lượng, độ trễ, số tuyến và tỷ lệ hủy của sân bay — Bubble Quadrant Chart. | Departure Airports: Scale & Performance bubble; đường phân chia trung vị |
| H19 | Biến động lưu lượng và hiệu suất sân bay theo tháng — Airport × Month Heatmap. | Departure Airports: Airport Seasonality heatmap |
| H20 | Phân cấp lưu lượng Bang → Sân bay → Hãng bay — Sunburst Chart. | Departure Airports: State · Airport · Airline Sunburst |
| H21 | So sánh lượng chuyến khởi hành và đến tại sân bay — Butterfly Chart. | Departure Airports → Departures / Arrivals & Destinations: butterfly |
| H22 | Thị phần và mức độ tập trung hãng bay tại từng sân bay (HHI) — Treemap / 100% Stacked Bar / Dot Plot. | Departure Airports → Airline Concentration & Airport Directory: HHI và 100% airline share |
| H23 | Thông tin chi tiết sân bay và các sân bay kết nối — Interactive Map + Detail Drawer + Lollipop Chart. | Departure Airports: chọn sân bay trên bản đồ → Selection Details → Connected Airports / Open full profile |
| H24 | Lưu lượng và hiệu suất chuyến bay theo sân bay đến — Dot Plot / Geographic Map. | Departure Airports → Departures / Arrivals & Destinations: Destination Airport Performance |
| H25 | Mạng lưới tuyến bay và lưu lượng giữa các sân bay — Geographic Arc Map. | Routes: Geographic Arc Map |
| H26 | Luồng Sân bay đi → Hãng bay → Sân bay đến — Sankey Diagram. | Routes: Airport · Airline · Destination Sankey; cần supplement route_carrier_counts |
| H27 | Lưu lượng và OTP giữa từng cặp sân bay — Origin–Destination Matrix Heatmap. | Routes: Origin–Destination Matrix; dữ liệu chuyến và OTP có trong bảng/info |
| H28 | Mức độ quan trọng của sân bay theo Degree Centrality và PageRank — Network Graph. | Routes → Network Centrality & Route Delay Baselines: PageRank/degree trên mạng tuyến |
| H29 | Độ trễ tuyến bay so với mức trung bình tại sân bay đi — Diverging Lollipop / Bubble Chart. | Routes → Network Centrality & Route Delay Baselines: delta so với baseline origin |
| H30 | Thị phần và mức độ cạnh tranh của các hãng trên từng tuyến — Treemap. | Routes: chọn tuyến trên bản đồ → Selection Details → Airlines on Route; cần supplement joint airline/route |
| H31 | Phân phối độ trễ khởi hành và độ trễ đến — Histogram / Violin Plot. | Delays & Disruptions / Explore → Delay Distribution: Histogram và Violin xấp xỉ |
| H32 | Biến động phân phối độ trễ theo tháng — Box Plot / Quantile Ribbon Chart. | Delays & Disruptions: Monthly Distribution box plot |
| H33 | Tỷ lệ chuyến đúng giờ, trễ 15–59 phút và trễ từ 60 phút; độ phủ dữ liệu delay — 100% Segmented Bar. | Delays & Disruptions → Sample Coverage & Cancellation Causes: segmented mix và bullet coverage/OTP |
| H34 | Phân bổ số phút trễ theo 5 nhóm nguyên nhân, hãng bay và sân bay — Sankey Diagram / Treemap. | Delays: Causes by Airline Sankey; Departure Airports → Airline Concentration: Delay Causes by Departure Airport |
| H35 | Phân bố nguyên nhân hủy chuyến — Treemap / 100% Stacked Bar. | Delays & Disruptions → Sample Coverage & Cancellation Causes: Cancellation Causes treemap |
| H36 | Khả năng bù trễ, tỷ lệ hủy và tỷ lệ chuyển hướng — Diverging Dot Plot / Dumbbell Chart. | Delays & Disruptions: Delay Recovery; Cancellations & Diversions |
| H37 | Lưu lượng và độ trễ theo Thứ × Giờ hoặc Sân bay × Giờ — 2D Heatmap. | Explore → Flight Analytics: Weekday × Departure Hour heatmap |
| H38 | Tương quan giữa khoảng cách tuyến bay và độ trễ — Hexbin Chart / Scatter Plot. | Explore → Flight Analytics: Distance × Arrival Delay binned scatter |
| H39 | So sánh thời gian khởi hành và đến theo lịch với thực tế — Dumbbell Chart / Distribution Plot. | Explore → Flight Analytics: Scheduled vs Actual Flight Times; dùng offset phút từ lịch |
| H40 | Tần suất hoạt động theo số đăng ký máy bay (Tail Number) — Treemap / Ranked Dot Plot. | Explore → Flight Analytics: Aircraft Activity by Tail Number |
| H41 | Sự lan truyền độ trễ giữa các chuyến liên tiếp của cùng máy bay — Transition Heatmap. | Explore → Flight Analytics: Aircraft Delay Transitions |
| H42 | Thông tin chi tiết từng chuyến theo Flight Number — Interactive Data Table + Mini Timeline. | Explore → Flight Analytics: Flight Explorer, search và Timeline; mẫu tối đa 250 bản ghi/năm |
| H43 | Phân bố hoạt động hàng không theo bang, thành phố và mã định danh sân bay — Choropleth Map + Detail Drawer. | Departure Airports → Airline Concentration & Airport Directory: bảng địa lý và mã; bản đồ bang và Detail Drawer |
| S01 | Tổng chuyến bay quan sát, OTP khởi hành, độ phủ delay, hủy và chuyển hướng — KPI Cards. | Streaming → Overview: KPI Cards |
| S02 | Phân bố mức độ trễ khởi hành — 100% Segmented Bar. | Overview: Departure Delay Mix segmented bar và donut có % |
| S03 | Lưu lượng và hiệu suất theo từng cửa sổ quan sát — Lollipop Timeline / Stepped Dot Plot. | Overview: Observation Pulse; từng cửa sổ có dữ liệu là một điểm |
| S04 | Độ phủ dữ liệu quan sát theo ngày và giờ UTC — Observation Calendar Heatmap. | Overview: Observation Calendar Heatmap |
| S05 | Lưu lượng trung bình, nhỏ nhất và lớn nhất theo cửa sổ quan sát — Min–Max Range Plot + Mean Dot. | Overview → UTC Hours & Observation Seasonality: Min–Max Range + Mean Dot |
| S06 | Phân phối độ trễ khởi hành — Histogram / Violin Plot. | Overview: histogram; Explore → Delay Distribution: Histogram và Violin |
| S07 | Độ phủ dữ liệu delay và tỷ lệ khởi hành đúng giờ — Bullet Chart. | Overview: Delay Coverage & Departure OTP bullet |
| S08 | Nguồn dữ liệu, thời điểm cập nhật và độ mới của dữ liệu — Status Strip. | Status strip + Collection information |
| S09 | Phân bố lưu lượng và mức độ trễ tại các sân bay — Proportional Symbol Map. | Airports: proportional symbol map; Origin/Destination switch |
| S10 | Tỷ trọng chuyến bay quan sát của từng sân bay — Treemap. | Airports: Airport Share treemap |
| S11 | Tương quan giữa lưu lượng, độ trễ và tỷ lệ hủy tại sân bay — Bubble Chart. | Airports: Airport Performance bubble |
| S12 | Phân phối độ trễ khởi hành theo sân bay — Box Plot / Violin Plot. | Airports: Delay by Airport box; các dữ liệu bổ sung cần ≥20 mẫu/nhóm |
| S13 | Phân cấp Bang → Sân bay → Hãng bay — Sunburst Chart. | Airports → Hierarchy & Delay Severity: State · Airport · Airline Sunburst |
| S14 | Phân bố mức độ trễ theo từng sân bay — Airport × Delay Severity Heatmap. | Airports → Hierarchy & Delay Severity: Delay Severity by Airport heatmap |
| S15 | Biến động hoạt động sân bay theo từng cửa sổ quan sát — Sparse Heatmap. | Airports → Hierarchy & Delay Severity: Airport Activity across Windows sparse heatmap |
| S16 | Tỷ trọng chuyến bay quan sát của từng hãng — Treemap. | Airlines: Observed Airline Share treemap |
| S17 | Phân phối độ trễ khởi hành của từng hãng — Box Plot / Violin Plot / Histogram. | Airlines: Delay by Airline box; Explore → Delay Distribution → Compare airlines: histogram/violin |
| S18 | So sánh OTP, độ phủ delay, tỷ lệ trễ nghiêm trọng và tỷ lệ hủy — Parallel Coordinates / Dot Matrix. | Airlines: Performance Profile parallel coordinates |
| S19 | Biến động lưu lượng từng hãng theo cửa sổ quan sát — Grouped Dot Plot / ThemeRiver (khi dữ liệu liên tục). | Airlines: Airlines across Windows grouped dots; không nối qua khoảng trống |
| S20 | Mạng lưới các tuyến bay được quan sát — Geographic Arc Map. | Routes: Geographic Arc Map |
| S21 | Luồng Sân bay đi → Hãng bay → Sân bay đến — Sankey Diagram. | Routes: Airport · Airline · Destination Sankey |
| S22 | Lưu lượng giữa các cặp sân bay và thị phần hãng trên tuyến — OD Matrix Heatmap / Chord Diagram. | Routes: Route Matrix; chọn tuyến trên bản đồ → Airline Share on Observed Route |
| S23 | Tương quan lưu lượng, độ trễ, độ phủ dữ liệu, tỷ lệ hủy và chuyển hướng của tuyến — Bubble Chart / Ranked Dot Plot. | Routes: Route Delay Risk bubble; tooltip có sample/coverage/cancellation/diversion |

## Phạm vi và giới hạn số liệu

- M2 snapshot đã đối chiếu gồm **29.328.846 chuyến sạch**, 51 tháng 2022-01 đến 2026-03. Năm 2026 chỉ có Q1. Không so Q1 với nguyên năm.
- H08: ngày bất thường theo z-score tỷ lệ hủy trong cùng thứ của năm. Nhãn lễ là ngày lịch liên bang thực tế, không phải lịch ngày nghỉ bù; đây là quan hệ quan sát, không phải bằng chứng nguyên nhân.
- H22: HHI = tổng bình phương tỷ trọng chuyến từng hãng tại sân bay × 10.000.
- H28: PageRank có trọng số chuyến, có xử lý dangling nodes, damping 0,85; tính trên mọi tuyến đọc được trong năm tham chiếu. Graph hiển thị một mạng con và ghi rõ phạm vi. Nếu API bị giới hạn đọc, cảnh báo vẫn được giữ.
- H29: lấy mean net arrival delay của tuyến trừ mean net arrival delay của sân bay đi, dùng tổng sum_arr_delay / tổng arr_n.
- H37–H42 được tính từ Parquet sạch bằng Spark, không lấy trung bình của các quantile hay giả lập bản ghi chuyến bay. H38 giữ tối đa 5.000 ô phổ biến nhất/năm, mỗi ô 100 mile × 5 phút; mặc định zoom vùng trung tâm, có thể mở rộng.
- Bộ CSV 38 cột hiện tại không có CRS_ELAPSED_TIME/ACTUAL_ELAPSED_TIME. H39 so sánh lịch với thực tế bằng DEP_DELAY/ARR_DELAY trên trục offset phút. Không dựng ngày đến UTC hay thời lượng bay khi thiếu dữ liệu.
- H41 là ma trận của chặng quan sát liên tiếp cùng tail, sắp theo scheduled departure UTC, có kết nối dest → origin và actual departure tiếp theo trong 24 giờ. Dùng arrival delay của chặng trước và departure delay của chặng sau; không chứng minh quan hệ nhân quả hoặc bao phủ mọi vòng quay máy bay. Chặng thiếu timezone/clock/delay hợp lệ bị loại khỏi phép tính này.
- H42 là tìm kiếm trong **mẫu giới hạn tối đa 250 chuyến gần nhất/năm**, không phải endpoint truy vấn mọi flight number trong gần 30 triệu bản ghi. Mẫu dùng để xem chi tiết và mini timeline; muốn tra cứu toàn bộ cần thêm flight-level serving collection/API riêng.
- H26/H30/S21/S22 chỉ có biểu đồ khi tồn tại đúng aggregate joint carrier/origin/dest; không ghép các bảng marginal để bịa thị phần tuyến.
- Histogram/box/violin streaming cần supplement M4 đủ mẫu; thiếu dữ liệu thì hiện trạng thái rõ ràng. Số chuyến giữa nhiều cửa sổ có thể lặp; UI refresh không tạo thêm request AviationStack.
- Timezone lookup: [OpenFlights airport data](https://openflights.org/data.php), trường IANA timezone, dùng cùng quy tắc múi giờ của Spark/JVM. Bản trích xuất và provenance: `batch-layer/spark_jobs/airport_timezones.csv` và `.source.json`; ghi nhận ODbL/OpenFlights. Không dùng các cột UTC offset/DST cố định để chuyển giờ.

## Chạy lại profiling khi dữ liệu M2 thay đổi

PowerShell, từ thư mục gốc project; HDFS cần đang chạy. Với snapshot hiện tại, artifact đã được xuất và bind trong quá trình triển khai.

```powershell
# Chỉ cần nếu chưa có base artifact phù hợp snapshot:
docker compose -f .\batch-layer\docker-compose.yml run --rm -T --no-deps --entrypoint /opt/spark/bin/spark-submit -u root spark --master "local[2]" --driver-memory 2g /opt/spark_jobs/11_export_visualization_metrics.py
if ($LASTEXITCODE -ne 0) { throw 'Base profiling failed.' }

# Bổ sung các mục H37–H42, không sửa dữ liệu HDFS:
docker compose -f .\batch-layer\docker-compose.yml run --rm -T --no-deps --entrypoint /opt/spark/bin/spark-submit -u root spark --master "local[2]" --driver-memory 2g /opt/spark_jobs/13_export_advanced_flight_metrics.py
if ($LASTEXITCODE -ne 0) { throw 'Advanced profiling failed.' }

# Dùng môi trường Python web đã cài dependencies:
.\serving-layer\.venv-web\Scripts\python.exe .\serving-layer\scripts\bind_visualization_metrics.py --input .\batch-layer\spark_jobs\export\visualization_metrics_advanced.json
if ($LASTEXITCODE -ne 0) { throw 'Artifact does not match the published snapshot.' }

docker compose -f .\serving-layer\compose.yml -f .\serving-layer\compose.web.yml up -d --build --no-deps api web
if ($LASTEXITCODE -ne 0) { throw 'Dashboard build failed.' }
Start-Process 'http://localhost:3000'
```

Nhấn Ctrl+F5 sau cập nhật. Quá trình trên không khởi động lại M3/M4, không gọi AviationStack và không thay đổi ngân sách request đã chọn.

## Kết quả kiểm tra triển khai

- TypeScript, ESLint và production build đạt; API và web đã cập nhật trong Docker tại `http://localhost:3000`.
- **31 kiểm tra API/contract đạt**, dùng database kiểm thử riêng và dọn sau kiểm tra.
- **19 kịch bản trình duyệt được chọn đều đạt**: checkbox bốn ngữ cảnh Historical/Streaming, fullscreen bản đồ và trả focus, chiều cao/nhãn bar chart, chart flight-level, bộ chọn metric, các trang chính và bố cục 375/768/1536 px. Đây là các kiểm tra đã chọn, không phải tuyên bố chạy hết toàn bộ browser suite.
- Kiểm tra lại trực tiếp bundle Docker với API fixture cho bố cục chart nâng cao toàn hàng và bar chart đủ nhãn đều đạt. Fixture chỉ dùng trong test; dashboard vận hành đọc API/MongoDB thật.
- API thật trả HTTP 200 và các bổ sung năm 2025: 168 ô thứ/giờ, 5.000 ô distance/delay, 50 tail, 16 ô chuyển tiếp delay, 250 chuyến mẫu, 352 sân bay có HHI/PageRank và 13.206 hàng joint route/carrier. Tổng PageRank đã kiểm tra bằng 1.
- Kiểm thử không gọi AviationStack. Bằng chứng cục bộ nằm trong `serving-layer/evidence/glass_dashboard/`, gồm ảnh và JSON kết quả; thư mục evidence được giữ ngoài Git.
