# AERO — Từ điển dữ liệu lịch sử và Streaming

Ngày đối chiếu code: **30/11/2026**. Tài liệu chia thành đúng hai phần: **(1) BTS lịch sử — M1/M2/M5** và **(2) Streaming — M3/M4/M5**.

**Tra nhanh:** [Lịch sử](#du-lieu-lich-su) · [38 cột BTS](#csv-bts) · [Schema đủ 20 bảng M2](#schema-m2) · [Streaming](#du-lieu-streaming) · [Kafka event](#kafka-event) · [MongoDB Streaming](#mongo-stream) · [Phân phối delay](#delay-distribution) · [Trạng thái thu thập](#trang-thai).

**Cách đọc:** mỗi bảng được mô tả theo khóa nhóm, một dòng biểu diễn gì, nơi lưu và toàn bộ trường. Những bảng chung chỉ tiêu tham chiếu khối định nghĩa đầy đủ để tránh lặp công thức. Trường chỉ được API tính khi truy vấn được phân biệt với trường lưu trong CSV/Parquet/MongoDB.

- `integer`/`long`: số nguyên Spark 32/64 bit; `double`: số thực; `string`: chuỗi; `boolean`: đúng/sai. CSV không có schema vật lý; kiểu CSV bên dưới là kiểu nghiệp vụ. Kiểu KPI/Box lấy từ manifest export.
- Tỷ lệ lưu **0–1**: `0.8` hiển thị 80%. Delay tính bằng **phút**, có thể âm nếu sớm. Dung lượng dùng byte, khoảng chờ dùng giây.
- `null`/ô trống là thiếu hoặc không áp dụng, **khác 0**. `.` trong chiều Streaming là placeholder của chiều không thuộc scope.
- **Snapshot** là phiên bản kết quả lịch sử. **Scope/grain** là cấp nhóm. **Window** là khoảng `[start, end)`, gồm đầu và không gồm cuối.
- Không cộng các bảng/scope chồng lấn; cộng số đếm và tổng rồi tính lại tỷ lệ. Không cộng hoặc lấy trung bình đơn giản các median/phần trăm để thay cho tính lại trên quần thể.

**Căn cứ:** code hiện tại, header đồng nhất của cả 51 CSV local, manifest `batch-layer/spark_jobs/export/m2_to_m5/20261129T042908880501Z/manifest.json`, các file reference/artifact trong repo. Docker/MongoDB đang tắt lúc biên soạn: không khẳng định đã đọc lại schema vật lý mọi partition Parquet hay kiểm kê collection đang chạy. Các bảng tùy chọn được mô tả theo code tạo chúng.

Nguồn nghĩa trường BTS: [Reporting Carrier On-Time Performance](https://www.transtats.bts.gov/Fields.asp?gnoyr_VQ=FGJ). Công thức tự tính của project theo code, không mặc định là chuẩn thống kê của BTS.

<a id="du-lieu-lich-su"></a>

## PHẦN 1 — DỮ LIỆU CHUYẾN BAY LỊCH SỬ

### 1.1. Luồng và phạm vi

```text
BTS ZIP → 51 CSV → HDFS /aero/raw/bts
        → Parquet /aero/processed/year=YYYY/month=MM
        → prepare() → 5 KPI base + 1 histogram base
        → 13 KPI + 7 Box Plot → export/manifest → MongoDB snapshot → API/UI
```

Phạm vi: **01/2022–03/2026, 51 tháng**; năm 2026 chỉ có quý I trong tập này. Gốc analytics: `/aero/analytics/eda`. Ngoài 20 bảng lõi còn có supplement tuyến–hãng, reference sân bay/hãng, artifact visualization và metadata quản lý snapshot.

<a id="csv-bts"></a>

### 1.2. CSV BTS chuẩn hóa — đủ 38 trường

Một dòng là một record chuyến bay báo cáo trước loại trùng ETL. File: `On_Time_Reporting_YYYY_M.csv`. Tên cột là tên **sau đổi alias** trong [batch_data_bureau.ipynb](../../batch_data_bureau.ipynb), không phải toàn bộ cột ZIP BTS gốc.

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `FL_DATE` | Ngày YYYY-MM-DD | Ngày bay theo báo cáo; không phải timestamp UTC. |
| `YEAR` | Số nguyên | Năm báo cáo. |
| `QUARTER` | Số nguyên 1–4 | Quý. |
| `MONTH` | Số nguyên 1–12 | Tháng. |
| `DAY_OF_MONTH` | Số nguyên 1–31 | Ngày trong tháng. |
| `DAY_OF_WEEK` | Số nguyên 1–7 | 1 = thứ Hai, 7 = Chủ nhật. |
| `OP_CARRIER` | Chuỗi | Mã IATA reporting airline, alias của IATA_CODE_Reporting_Airline. Mã có thể được tái sử dụng theo thời gian. |
| `TAIL_NUM` | Chuỗi / null | Số đăng ký máy bay, không phải số hiệu chuyến. |
| `OP_CARRIER_FL_NUM` | Mã/số hiệu | Flight number reporting airline; là định danh, dù Spark có thể infer thành số. |
| `ORIGIN_AIRPORT_ID` | Mã số DOT | ID sân bay đi; khác mã IATA và hữu ích khi mã sân bay đổi. |
| `DEST_AIRPORT_ID` | Mã số DOT | ID sân bay đến. |
| `CRS_DEP_TIME` | HHMM địa phương | Giờ khởi hành lịch: 730 = 07:30, không phải 730 phút; có quy ước 2400. |
| `DEP_TIME` | HHMM địa phương / null | Giờ khởi hành thực. Không chứa đủ ngày/múi giờ để coi là UTC. |
| `DEP_DELAY` | Số thực / null, phút | Trễ khởi hành; âm = sớm. Không tự điền 0 khi thiếu. |
| `CRS_ARR_TIME` | HHMM địa phương | Giờ đến lịch tại sân bay đến. |
| `ARR_TIME` | HHMM địa phương / null | Giờ đến thực, có thể khác ngày khởi hành. |
| `ARR_DELAY` | Số thực / null, phút | Trễ đến; âm = đến sớm. Cơ sở chính OTP lịch sử sau lọc operated. |
| `CANCELLED` | Cờ số 0/1 | 1 = hủy, 0 = không hủy; kiểu vật lý có thể double nếu có null. |
| `DIVERTED` | Cờ số 0/1 | 1 = chuyển hướng, không đồng nghĩa hủy. |
| `DISTANCE` | Số, miles | Khoảng cách sân bay do BTS báo cáo; dặm, không phải km hay quỹ đạo GPS. |
| `ORIGIN` | Chuỗi mã | Sân bay đi; khác ID số DOT. |
| `ORIGIN_CITY_NAME` | Chuỗi | Thành phố sân bay đi. |
| `ORIGIN_STATE_ABR` | Chuỗi | Viết tắt bang/vùng lãnh thổ đi. |
| `ORIGIN_STATE_FIPS` | Mã FIPS | Mã bang/vùng lãnh thổ đi; không phải đại lượng tính trung bình. |
| `ORIGIN_STATE_NM` | Chuỗi | Tên đầy đủ bang/vùng lãnh thổ đi. |
| `DEST` | Chuỗi mã | Sân bay đến; (ORIGIN, DEST) là tuyến có hướng. |
| `DEST_CITY_NAME` | Chuỗi | Thành phố sân bay đến. |
| `DEST_STATE_ABR` | Chuỗi | Viết tắt bang/vùng lãnh thổ đến. |
| `DEST_STATE_FIPS` | Mã FIPS | Mã bang/vùng lãnh thổ đến. |
| `DEST_STATE_NM` | Chuỗi | Tên đầy đủ bang/vùng lãnh thổ đến. |
| `OP_UNIQUE_CARRIER` | Chuỗi | Unique reporting airline của BTS; có phân biệt lịch sử. prepare() ưu tiên trường này làm carrier, không ép thành IATA. |
| `OP_CARRIER_AIRLINE_ID` | Mã số DOT | DOT ID reporting airline theo chứng chỉ; khác mã IATA. |
| `CARRIER_DELAY` | Số thực / null, phút | Phút trễ quy cho hãng. |
| `WEATHER_DELAY` | Số thực / null, phút | Phút trễ do thời tiết. |
| `NAS_DELAY` | Số thực / null, phút | Phút trễ do National Airspace System. |
| `SECURITY_DELAY` | Số thực / null, phút | Phút trễ do an ninh. |
| `LATE_AIRCRAFT_DELAY` | Số thực / null, phút | Phút trễ do máy bay từ chuyến trước đến muộn. |
| `CANCELLATION_CODE` | Chuỗi / null | A = hãng, B = thời tiết, C = NAS, D = an ninh. Thiếu không phải nguyên nhân bằng 0. |

Các trường DEP_DEL15, ARR_DEL15, AIR_TIME, TAXI_OUT, ACTUAL_ELAPSED_TIME không nằm trong 38 cột hiện tại. Chỉ báo ≥15 phút của KPI được code tính từ delay, không coi là cột raw đã tải.

#### 1.2.a. Manifest tải BTS — metadata M1

`batch-layer/BTS_ZIP/manifest.json` là báo cáo downloader, khác manifest export M2 ở 1.10. Đủ các trường của bản notebook hiện tại:

| Trường | Kiểu | Giải thích |
| --- | --- | --- |
| `source` | string | Nguồn tải, BTS TranStats. |
| `period` | string | Khoảng tháng được yêu cầu, ví dụ 2022-01 to 2026-03. |
| `expected_months` | integer | Số tháng dự kiến tải. |
| `selected_fields` | array<string> | Danh sách 38 tên cột sau chuẩn hóa. |
| `results` | object | Ánh xạ YYYY-MM sang trạng thái SUCCESS, SKIPPED, NOT_AVAILABLE hoặc FAILED; không phải số chuyến của tháng. |
| `generated_at_utc` | ISO UTC string | Thời điểm tạo báo cáo tải. |

### 1.3. Parquet clean và trường phân vùng

[06_batch_process_all.py](../spark_jobs/06_batch_process_all.py) giữ các cột nguồn, lọc FL_DATE/ORIGIN/DEST không null, trim hai mã sân bay và bỏ mã rỗng, rồi loại trùng trong từng tháng. Kiểm tra FL_DATE không null **chưa phải** kiểm tra mọi chuỗi ngày parse hợp lệ.

Khóa loại trùng: FL_DATE + cột hãng ưu tiên OP_UNIQUE_CARRIER/OP_CARRIER/UNIQUE_CARRIER + số hiệu ưu tiên OP_CARRIER_FL_NUM/OP_FL_NUM/FL_NUM + ORIGIN + DEST. Với CSV hiện tại dùng OP_UNIQUE_CARRIER và OP_CARRIER_FL_NUM.

Trường partition khi đọc cả cây: `year` (integer, năm trong year=YYYY) và `month` (integer, tháng trong month=MM). Cần đối chiếu FL_DATE. `YEAR/MONTH` nguồn và `year/month` partition khác nguồn gốc; Spark thường không phân biệt hoa/thường nên không mặc định có 40 cột độc lập. ETL inferSchema từng tháng: kiểu vật lý thực tế cần đọc schema phiên bản Parquet; bảng 1.2 không chứng minh kiểu đồng nhất cả 51 tháng.

### 1.4. DataFrame prepare() — đủ 25 trường trung gian

Trong [eda_lite.ipynb](../spark_jobs/eda_lite.ipynb), không phải collection riêng. Parse fl_date và loại dòng ngày không parse được; tính lại năm/tháng/ngày từ ngày bay.

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `fl_date` | date | Ngày parse từ FL_DATE. |
| `carrier` | string | Ưu tiên OP_UNIQUE_CARRIER rồi các tên ứng viên trong COLS. |
| `origin` | string | Sân bay đi. |
| `dest` | string | Sân bay đến. |
| `tail` | string / null | Tail number. |
| `crs_dep_time` | integer / null | Giờ lịch HHMM. |
| `dep_delay` | double / null | Delay khởi hành nguồn, giữ âm/null. |
| `arr_delay` | double / null | Delay đến nguồn, giữ âm/null. |
| `cancelled` | integer | Cast; null được code điền 0. Đây là quy tắc xử lý, không chứng minh nguồn xác nhận không hủy. |
| `diverted` | integer | Cast; null được code điền 0. |
| `cancel_code` | string / null | Mã lý do hủy. |
| `d_carrier` | double, phút | Phút nguyên nhân hãng; null điền 0 để cộng KPI, không coi mọi null gốc là một phép đo 0. |
| `d_weather` | double, phút | Phút nguyên nhân thời tiết; null điền 0 để cộng KPI, không coi mọi null gốc là một phép đo 0. |
| `d_nas` | double, phút | Phút nguyên nhân NAS; null điền 0 để cộng KPI, không coi mọi null gốc là một phép đo 0. |
| `d_security` | double, phút | Phút nguyên nhân an ninh; null điền 0 để cộng KPI, không coi mọi null gốc là một phép đo 0. |
| `d_late_aircraft` | double, phút | Phút nguyên nhân máy bay đến muộn; null điền 0 để cộng KPI, không coi mọi null gốc là một phép đo 0. |
| `year` | integer | Năm fl_date. |
| `month` | integer | Tháng fl_date. |
| `day` | integer | Ngày fl_date. |
| `dep_hour` | integer / null | floor(crs_dep_time/100) % 24. 2400 nhóm vào giờ 0; không tạo timestamp ngày kế tiếp. |
| `dep_min` | integer / null | crs_dep_time % 100; thành phần phút. |
| `operated` | integer 0/1 | 1 khi cancelled=0 và diverted=0. |
| `arr_delay_ok` | double / null | Giữ arr_delay khi operated=1; hủy/chuyển hướng → null. |
| `dep_delay_ok` | double / null | Giữ dep_delay khi cancelled=0; chuyến chuyển hướng vẫn có thể có mẫu khởi hành hợp lệ. |
| `air_gain` | double / null, phút | dep_delay_ok − arr_delay_ok khi cả hai có mẫu. Dương = bù được trễ; không phải thời gian bay. |

### 1.5. Sáu bảng cơ sở HDFS

Gốc `/aero/analytics/eda/base`. **A** là toàn bộ 24 cột cộng được định nghĩa ở 1.6.a. Base chưa có tỷ lệ/điểm và chưa có n_days.

| Bảng | Khóa nhóm | Trường còn lại | Một dòng |
| --- | --- | --- | --- |
| `day_carrier` | year, month, day, carrier | A | Hãng/ngày |
| `day_origin` | year, month, day, origin | A | Sân bay đi/ngày |
| `month_carrier_origin` | year, month, carrier, origin | A | Hãng tại sân bay đi/tháng |
| `month_route` | year, month, origin, dest | A | Tuyến có hướng/tháng |
| `prof_hour` | year, month, dep_hour | A | Giờ khởi hành lịch/tháng |
| `hist` | year, month, day, carrier, var, v | n | Tần suất một giá trị delay của hãng/ngày |

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `var` | string arr/dep | Histogram arr dùng arr_delay_ok, dep dùng dep_delay_ok. |
| `v` | integer, phút | round(delay_ok) về phút nguyên; chưa phải bin 5 phút. |
| `n` | long | Số mẫu có đúng mức v trong nhóm. Schema hist gồm 7 trường: year, month, day, carrier, var, v, n. |

### 1.6. Tất cả 47 cột chỉ tiêu dùng chung của 13 bảng KPI

Gọi **K** = 24 cột A ở 1.6.a + 23 cột ở 1.6.b. Mỗi bảng KPI ở 1.7 có **toàn bộ K**, không chỉ các cột UI đang hiển thị.

#### 1.6.a. Khối A — 24 số đếm và tổng cộng được

Quần thể đến: arr_delay_ok. Quần thể khởi hành: dep_delay_ok. LATE_MIN hiện tại = 15.

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `flights` | long | Số dòng chuyến sau ETL/prepare trong nhóm, gồm hủy/chuyển hướng. |
| `cancelled` | long | Tổng cờ hủy. |
| `diverted` | long | Tổng cờ chuyển hướng. |
| `arr_n` | long | Số arr_delay_ok không null; không đồng nghĩa mọi chuyến không hủy. |
| `on_time` | long | Số arr_delay_ok < 15; gồm đến sớm và trễ dưới 15 phút. |
| `delayed15` | long | Số arr_delay_ok >= 15. |
| `delayed60` | long | Số arr_delay_ok >= 60; tập con delayed15. |
| `sum_arr_delay` | double | Tổng phút arr_delay_ok có dấu; có thể âm hoặc null khi không có mẫu. |
| `sum_arr_delay_pos` | double | Tổng phần dương arr_delay_ok; các trường hợp khác góp 0. |
| `sum_arr_delay_late` | double | Tổng delay đến của mẫu arr_delay_ok >= 15. |
| `dep_n` | long | Số dep_delay_ok không null. |
| `dep_delayed15` | long | Số dep_delay_ok >= 15. |
| `sum_dep_delay_pos` | double | Tổng phút phần dương dep_delay_ok. |
| `gain_n` | long | Số air_gain không null. |
| `sum_air_gain` | double | Tổng phút air_gain có dấu; có thể null khi không có mẫu. |
| `cause_carrier` | double | Tổng phút d_carrier, nguyên nhân hãng. |
| `cause_weather` | double | Tổng phút d_weather, nguyên nhân thời tiết. |
| `cause_nas` | double | Tổng phút d_nas, nguyên nhân NAS. |
| `cause_security` | double | Tổng phút d_security, nguyên nhân an ninh. |
| `cause_late_aircraft` | double | Tổng phút d_late_aircraft, nguyên nhân máy bay đến muộn. |
| `cancel_a` | long | Số dòng cancel_code=A, nguyên nhân hãng. Biểu thức code đếm theo mã, không thêm điều kiện cancelled. |
| `cancel_b` | long | Số dòng cancel_code=B, nguyên nhân thời tiết. Biểu thức code đếm theo mã, không thêm điều kiện cancelled. |
| `cancel_c` | long | Số dòng cancel_code=C, nguyên nhân NAS. Biểu thức code đếm theo mã, không thêm điều kiện cancelled. |
| `cancel_d` | long | Số dòng cancel_code=D, nguyên nhân an ninh. Biểu thức code đếm theo mã, không thêm điều kiện cancelled. |

#### 1.6.b. 23 tỷ lệ, trung bình, tỷ trọng và điểm

Đều double; tỷ lệ 0–1, trung bình tính phút, cause_total tính phút, reliability_score tính điểm 0–100. Phép chia M2 trả null khi mẫu số không >0.

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `cancel_rate` | double | cancelled/flights — hủy trên mọi chuyến. |
| `divert_rate` | double | diverted/flights — chuyển hướng trên mọi chuyến. |
| `otp_operated` | double | on_time/arr_n — đến trễ <15 phút trên mẫu có delay đến hợp lệ. |
| `otp_scheduled` | double | on_time/flights — cùng tử số OTP nhưng mẫu số gồm cả hủy/chuyển hướng/thiếu delay. |
| `delay15_rate` | double | delayed15/arr_n — tỷ lệ trễ ĐẾN ≥15 phút. |
| `severe60_rate` | double | delayed60/arr_n — trễ ĐẾN ≥60 phút. |
| `avg_arr_delay_net` | double | sum_arr_delay/arr_n — trung bình đến có dấu, có thể âm. |
| `avg_arr_delay_pos` | double | sum_arr_delay_pos/arr_n — phần trễ dương bình quân trên mọi mẫu đến hợp lệ, không chỉ chuyến trễ. |
| `avg_delay_when_late` | double | sum_arr_delay_late/delayed15 — trung bình riêng nhóm trễ đến ≥15 phút. |
| `dep_delay15_rate` | double | dep_delayed15/dep_n — tỷ lệ trễ khởi hành ≥15 phút. |
| `avg_dep_delay_pos` | double | sum_dep_delay_pos/dep_n — phần dương bình quân trên mọi mẫu khởi hành hợp lệ. |
| `avg_air_gain` | double | sum_air_gain/gain_n — phút bù/đánh mất TB giữa khởi hành và đến. |
| `cancel_share_carrier` | double | cancel_a/cancelled — tỷ trọng mã hủy A trong chuyến hủy. |
| `cancel_share_weather` | double | cancel_b/cancelled — tỷ trọng mã hủy B trong chuyến hủy. |
| `cancel_share_nas` | double | cancel_c/cancelled — tỷ trọng mã hủy C trong chuyến hủy. |
| `cancel_share_security` | double | cancel_d/cancelled — tỷ trọng mã hủy D trong chuyến hủy. |
| `cause_total` | double | Tổng 5 cause_*; là phút nguyên nhân, không phải số chuyến hay mọi phút ARR_DELAY. |
| `cause_carrier_share` | double | cause_carrier/cause_total khi tổng phút nguyên nhân >0. |
| `cause_weather_share` | double | cause_weather/cause_total khi tổng phút nguyên nhân >0. |
| `cause_nas_share` | double | cause_nas/cause_total khi tổng phút nguyên nhân >0. |
| `cause_security_share` | double | cause_security/cause_total khi tổng phút nguyên nhân >0. |
| `cause_late_aircraft_share` | double | cause_late_aircraft/cause_total khi tổng phút nguyên nhân >0. |
| `reliability_score` | double | clamp(100×(1 − .50×delay15_rate − .20×severe60_rate − .25×cancel_rate − .05×divert_rate),0,100). Code thay tỷ lệ null bằng 0 khi tính điểm: phải xem cỡ mẫu. Điểm nhóm tự định nghĩa, không phải đánh giá an toàn/chuẩn ngành. |

#### 1.6.c. Các cột chiều và độ phủ ngày

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `year` | integer | Năm suy từ ngày bay. |
| `month` | integer 1–12 | Tháng; month_of_year gộp cùng tháng qua các năm. |
| `day` | integer 1–31 | Ngày; calendar_day gộp cùng tháng/ngày qua năm. |
| `carrier` | string | Mã hãng được prepare chọn, ưu tiên unique reporting carrier BTS. |
| `origin` | string | Mã sân bay đi. |
| `dest` | string | Mã sân bay đến; cặp origin/dest có hướng. |
| `dep_hour` | integer 0–23 | Giờ lịch địa phương chuẩn hóa, không phải giờ UTC chung toàn quốc. |
| `n_days` | long, tùy bảng | Số ngày có dữ liệu từ các ngày distinct; không mặc định đủ ngày của năm. Chỉ có ở bảng được đánh dấu bên dưới. |

### 1.7. Toàn bộ 13 bảng KPI

**Schema mỗi bảng = khóa + toàn bộ K (47 cột) + n_days nếu Có.** Tên HDFS `/aero/analytics/eda/kpi/<tên sau kpi_>`. Số cột là schema M2 trước khi M5 thêm `_id`, `snapshot_id`.

| Bảng / collection | Khóa nhóm | n_days | Số cột M2 | Một dòng |
| --- | --- | --- | --- | --- |
| `kpi_day_overall` | `year, month, day` | Có | 51 | Mỗi ngày thực tế |
| `kpi_calendar_day_overall` | `month, day` | Có | 50 | Cùng tháng/ngày qua năm |
| `kpi_month_overall` | `year, month` | Có | 50 | Mỗi tháng thực tế |
| `kpi_month_of_year_overall` | `month` | Có | 49 | Cùng tháng qua năm, mùa vụ |
| `kpi_year_overall` | `year` | Có | 49 | Mỗi năm; 2026 chưa đủ năm |
| `kpi_month_carrier` | `year, month, carrier` | Có | 51 | Hãng/tháng thực tế |
| `kpi_month_of_year_carrier` | `month, carrier` | Có | 50 | Hãng/tháng-trong-năm |
| `kpi_year_carrier` | `year, carrier` | Có | 50 | Hãng/năm |
| `kpi_month_origin` | `year, month, origin` | Có | 51 | Sân bay đi/tháng |
| `kpi_year_origin` | `year, origin` | Có | 50 | Sân bay đi/năm |
| `kpi_year_route` | `year, origin, dest` | Không | 50 | Tuyến có hướng/năm |
| `kpi_year_carrier_origin` | `year, carrier, origin` | Không | 50 | Hãng/sân bay đi/năm |
| `kpi_hour_overall` | `dep_hour` | Không | 48 | Giờ lịch, gộp toàn phạm vi |

Ví dụ kpi_year_route = year/origin/dest + K = 50 cột, **không có n_days**; kpi_day_overall = year/month/day + K + n_days = 51 cột.

### 1.8. Toàn bộ 7 bảng Box Plot và 21 cột thống kê

Gọi **B** là 21 trường bên dưới. Tính từ base/hist đã làm tròn phút nguyên, dùng **nearest-rank có trọng số tần suất**: lấy v đầu tiên có tích lũy đạt max(1, ceil(n×p−1e−9)). Không phải phương pháp R-7 của Streaming.

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `n` | long | Số mẫu delay hợp lệ trong quần thể. |
| `min` | integer | Delay nhỏ nhất, phút. |
| `max` | integer | Delay lớn nhất, phút. |
| `p05` | integer | Phân vị 5%, phút. |
| `q1` | integer | Phân vị 25%, phút. |
| `median` | integer | Phân vị 50%, phút. |
| `q3` | integer | Phân vị 75%, phút. |
| `p90` | integer | Phân vị 90%, phút. |
| `p95` | integer | Phân vị 95%, phút. |
| `p99` | integer | Phân vị 99%, phút. |
| `mean` | double | sum(v×n_v)/n, phút có dấu. |
| `std` | double | Độ lệch chuẩn quần thể: sqrt(max(0,sum(v²×n_v)/n−mean²)); không dùng n−1. |
| `iqr` | integer | q3−q1, phút. |
| `fence_low` | double | Hàng rào Tukey dưới q1−1.5×iqr, phút. |
| `fence_high` | double | Hàng rào Tukey trên q3+1.5×iqr, phút. |
| `whisker_low` | integer | Giá trị quan sát nhỏ nhất >=fence_low; khác hàng rào lý thuyết. |
| `whisker_high` | integer | Giá trị quan sát lớn nhất <=fence_high. |
| `n_out_low` | long | Số mẫu v<fence_low. |
| `n_out_high` | long | Số mẫu v>fence_high. |
| `out_high_rate` | double | n_out_high/n, tỷ lệ 0–1. |
| `reliable` | boolean | n>=MIN_BOX_N; mặc định M2 là 30 mẫu, không bảo đảm mọi kết luận đều chắc chắn. |

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `var` | string arr/dep | arr dùng arr_delay_ok; dep dùng dep_delay_ok. |
| `population` | string all/late | all: mọi mẫu hợp lệ của var, gồm âm/0; late: chỉ v>=15. Không phải mọi flights khi thiếu delay. |

| Bảng / collection | Khóa đầy đủ | Số cột M2 | Cột còn lại |
| --- | --- | --- | --- |
| `box_day_overall` | `year, month, day, var, population` | 26 | Toàn bộ B (21 cột) |
| `box_month_overall` | `year, month, var, population` | 25 | Toàn bộ B (21 cột) |
| `box_month_carrier` | `year, month, carrier, var, population` | 26 | Toàn bộ B (21 cột) |
| `box_month_of_year_overall` | `month, var, population` | 24 | Toàn bộ B (21 cột) |
| `box_month_of_year_carrier` | `month, carrier, var, population` | 25 | Toàn bộ B (21 cột) |
| `box_year_overall` | `year, var, population` | 24 | Toàn bộ B (21 cột) |
| `box_year_carrier` | `year, carrier, var, population` | 25 | Toàn bộ B (21 cột) |

HDFS `/aero/analytics/eda/box/<tên sau box_>`. Có thể có bốn tổ hợp arr/all, arr/late, dep/all, dep/late khi có mẫu. Khi gộp nhóm phải cộng histogram và tính lại phân vị, không cộng các trường B.

<a id="schema-m2"></a>

#### 1.8.a. Schema đầy đủ từng bảng — tra trực tiếp tên cột

Lấy đúng thứ tự cột từ manifest đã đối chiếu. Mọi cột có giải thích ở 1.6 hoặc 1.8. Chưa thêm metadata MongoDB.

<details><summary>kpi_day_overall — 51 cột M2</summary>

```text
year, month, day, n_days, flights, cancelled
diverted, arr_n, on_time, delayed15, delayed60, sum_arr_delay
sum_arr_delay_pos, sum_arr_delay_late, dep_n, dep_delayed15, sum_dep_delay_pos, gain_n
sum_air_gain, cause_carrier, cause_weather, cause_nas, cause_security, cause_late_aircraft
cancel_a, cancel_b, cancel_c, cancel_d, cancel_rate, divert_rate
otp_operated, otp_scheduled, delay15_rate, severe60_rate, avg_arr_delay_net, avg_arr_delay_pos
avg_delay_when_late, dep_delay15_rate, avg_dep_delay_pos, avg_air_gain, cancel_share_carrier, cancel_share_weather
cancel_share_nas, cancel_share_security, cause_total, cause_carrier_share, cause_weather_share, cause_nas_share
cause_security_share, cause_late_aircraft_share, reliability_score
```

</details>

<details><summary>kpi_calendar_day_overall — 50 cột M2</summary>

```text
month, day, n_days, flights, cancelled, diverted
arr_n, on_time, delayed15, delayed60, sum_arr_delay, sum_arr_delay_pos
sum_arr_delay_late, dep_n, dep_delayed15, sum_dep_delay_pos, gain_n, sum_air_gain
cause_carrier, cause_weather, cause_nas, cause_security, cause_late_aircraft, cancel_a
cancel_b, cancel_c, cancel_d, cancel_rate, divert_rate, otp_operated
otp_scheduled, delay15_rate, severe60_rate, avg_arr_delay_net, avg_arr_delay_pos, avg_delay_when_late
dep_delay15_rate, avg_dep_delay_pos, avg_air_gain, cancel_share_carrier, cancel_share_weather, cancel_share_nas
cancel_share_security, cause_total, cause_carrier_share, cause_weather_share, cause_nas_share, cause_security_share
cause_late_aircraft_share, reliability_score
```

</details>

<details><summary>kpi_month_overall — 50 cột M2</summary>

```text
year, month, n_days, flights, cancelled, diverted
arr_n, on_time, delayed15, delayed60, sum_arr_delay, sum_arr_delay_pos
sum_arr_delay_late, dep_n, dep_delayed15, sum_dep_delay_pos, gain_n, sum_air_gain
cause_carrier, cause_weather, cause_nas, cause_security, cause_late_aircraft, cancel_a
cancel_b, cancel_c, cancel_d, cancel_rate, divert_rate, otp_operated
otp_scheduled, delay15_rate, severe60_rate, avg_arr_delay_net, avg_arr_delay_pos, avg_delay_when_late
dep_delay15_rate, avg_dep_delay_pos, avg_air_gain, cancel_share_carrier, cancel_share_weather, cancel_share_nas
cancel_share_security, cause_total, cause_carrier_share, cause_weather_share, cause_nas_share, cause_security_share
cause_late_aircraft_share, reliability_score
```

</details>

<details><summary>kpi_month_of_year_overall — 49 cột M2</summary>

```text
month, n_days, flights, cancelled, diverted, arr_n
on_time, delayed15, delayed60, sum_arr_delay, sum_arr_delay_pos, sum_arr_delay_late
dep_n, dep_delayed15, sum_dep_delay_pos, gain_n, sum_air_gain, cause_carrier
cause_weather, cause_nas, cause_security, cause_late_aircraft, cancel_a, cancel_b
cancel_c, cancel_d, cancel_rate, divert_rate, otp_operated, otp_scheduled
delay15_rate, severe60_rate, avg_arr_delay_net, avg_arr_delay_pos, avg_delay_when_late, dep_delay15_rate
avg_dep_delay_pos, avg_air_gain, cancel_share_carrier, cancel_share_weather, cancel_share_nas, cancel_share_security
cause_total, cause_carrier_share, cause_weather_share, cause_nas_share, cause_security_share, cause_late_aircraft_share
reliability_score
```

</details>

<details><summary>kpi_year_overall — 49 cột M2</summary>

```text
year, n_days, flights, cancelled, diverted, arr_n
on_time, delayed15, delayed60, sum_arr_delay, sum_arr_delay_pos, sum_arr_delay_late
dep_n, dep_delayed15, sum_dep_delay_pos, gain_n, sum_air_gain, cause_carrier
cause_weather, cause_nas, cause_security, cause_late_aircraft, cancel_a, cancel_b
cancel_c, cancel_d, cancel_rate, divert_rate, otp_operated, otp_scheduled
delay15_rate, severe60_rate, avg_arr_delay_net, avg_arr_delay_pos, avg_delay_when_late, dep_delay15_rate
avg_dep_delay_pos, avg_air_gain, cancel_share_carrier, cancel_share_weather, cancel_share_nas, cancel_share_security
cause_total, cause_carrier_share, cause_weather_share, cause_nas_share, cause_security_share, cause_late_aircraft_share
reliability_score
```

</details>

<details><summary>kpi_month_carrier — 51 cột M2</summary>

```text
year, month, carrier, n_days, flights, cancelled
diverted, arr_n, on_time, delayed15, delayed60, sum_arr_delay
sum_arr_delay_pos, sum_arr_delay_late, dep_n, dep_delayed15, sum_dep_delay_pos, gain_n
sum_air_gain, cause_carrier, cause_weather, cause_nas, cause_security, cause_late_aircraft
cancel_a, cancel_b, cancel_c, cancel_d, cancel_rate, divert_rate
otp_operated, otp_scheduled, delay15_rate, severe60_rate, avg_arr_delay_net, avg_arr_delay_pos
avg_delay_when_late, dep_delay15_rate, avg_dep_delay_pos, avg_air_gain, cancel_share_carrier, cancel_share_weather
cancel_share_nas, cancel_share_security, cause_total, cause_carrier_share, cause_weather_share, cause_nas_share
cause_security_share, cause_late_aircraft_share, reliability_score
```

</details>

<details><summary>kpi_month_of_year_carrier — 50 cột M2</summary>

```text
month, carrier, n_days, flights, cancelled, diverted
arr_n, on_time, delayed15, delayed60, sum_arr_delay, sum_arr_delay_pos
sum_arr_delay_late, dep_n, dep_delayed15, sum_dep_delay_pos, gain_n, sum_air_gain
cause_carrier, cause_weather, cause_nas, cause_security, cause_late_aircraft, cancel_a
cancel_b, cancel_c, cancel_d, cancel_rate, divert_rate, otp_operated
otp_scheduled, delay15_rate, severe60_rate, avg_arr_delay_net, avg_arr_delay_pos, avg_delay_when_late
dep_delay15_rate, avg_dep_delay_pos, avg_air_gain, cancel_share_carrier, cancel_share_weather, cancel_share_nas
cancel_share_security, cause_total, cause_carrier_share, cause_weather_share, cause_nas_share, cause_security_share
cause_late_aircraft_share, reliability_score
```

</details>

<details><summary>kpi_year_carrier — 50 cột M2</summary>

```text
year, carrier, n_days, flights, cancelled, diverted
arr_n, on_time, delayed15, delayed60, sum_arr_delay, sum_arr_delay_pos
sum_arr_delay_late, dep_n, dep_delayed15, sum_dep_delay_pos, gain_n, sum_air_gain
cause_carrier, cause_weather, cause_nas, cause_security, cause_late_aircraft, cancel_a
cancel_b, cancel_c, cancel_d, cancel_rate, divert_rate, otp_operated
otp_scheduled, delay15_rate, severe60_rate, avg_arr_delay_net, avg_arr_delay_pos, avg_delay_when_late
dep_delay15_rate, avg_dep_delay_pos, avg_air_gain, cancel_share_carrier, cancel_share_weather, cancel_share_nas
cancel_share_security, cause_total, cause_carrier_share, cause_weather_share, cause_nas_share, cause_security_share
cause_late_aircraft_share, reliability_score
```

</details>

<details><summary>kpi_month_origin — 51 cột M2</summary>

```text
year, month, origin, n_days, flights, cancelled
diverted, arr_n, on_time, delayed15, delayed60, sum_arr_delay
sum_arr_delay_pos, sum_arr_delay_late, dep_n, dep_delayed15, sum_dep_delay_pos, gain_n
sum_air_gain, cause_carrier, cause_weather, cause_nas, cause_security, cause_late_aircraft
cancel_a, cancel_b, cancel_c, cancel_d, cancel_rate, divert_rate
otp_operated, otp_scheduled, delay15_rate, severe60_rate, avg_arr_delay_net, avg_arr_delay_pos
avg_delay_when_late, dep_delay15_rate, avg_dep_delay_pos, avg_air_gain, cancel_share_carrier, cancel_share_weather
cancel_share_nas, cancel_share_security, cause_total, cause_carrier_share, cause_weather_share, cause_nas_share
cause_security_share, cause_late_aircraft_share, reliability_score
```

</details>

<details><summary>kpi_year_origin — 50 cột M2</summary>

```text
year, origin, n_days, flights, cancelled, diverted
arr_n, on_time, delayed15, delayed60, sum_arr_delay, sum_arr_delay_pos
sum_arr_delay_late, dep_n, dep_delayed15, sum_dep_delay_pos, gain_n, sum_air_gain
cause_carrier, cause_weather, cause_nas, cause_security, cause_late_aircraft, cancel_a
cancel_b, cancel_c, cancel_d, cancel_rate, divert_rate, otp_operated
otp_scheduled, delay15_rate, severe60_rate, avg_arr_delay_net, avg_arr_delay_pos, avg_delay_when_late
dep_delay15_rate, avg_dep_delay_pos, avg_air_gain, cancel_share_carrier, cancel_share_weather, cancel_share_nas
cancel_share_security, cause_total, cause_carrier_share, cause_weather_share, cause_nas_share, cause_security_share
cause_late_aircraft_share, reliability_score
```

</details>

<details><summary>kpi_year_route — 50 cột M2</summary>

```text
year, origin, dest, flights, cancelled, diverted
arr_n, on_time, delayed15, delayed60, sum_arr_delay, sum_arr_delay_pos
sum_arr_delay_late, dep_n, dep_delayed15, sum_dep_delay_pos, gain_n, sum_air_gain
cause_carrier, cause_weather, cause_nas, cause_security, cause_late_aircraft, cancel_a
cancel_b, cancel_c, cancel_d, cancel_rate, divert_rate, otp_operated
otp_scheduled, delay15_rate, severe60_rate, avg_arr_delay_net, avg_arr_delay_pos, avg_delay_when_late
dep_delay15_rate, avg_dep_delay_pos, avg_air_gain, cancel_share_carrier, cancel_share_weather, cancel_share_nas
cancel_share_security, cause_total, cause_carrier_share, cause_weather_share, cause_nas_share, cause_security_share
cause_late_aircraft_share, reliability_score
```

</details>

<details><summary>kpi_year_carrier_origin — 50 cột M2</summary>

```text
year, carrier, origin, flights, cancelled, diverted
arr_n, on_time, delayed15, delayed60, sum_arr_delay, sum_arr_delay_pos
sum_arr_delay_late, dep_n, dep_delayed15, sum_dep_delay_pos, gain_n, sum_air_gain
cause_carrier, cause_weather, cause_nas, cause_security, cause_late_aircraft, cancel_a
cancel_b, cancel_c, cancel_d, cancel_rate, divert_rate, otp_operated
otp_scheduled, delay15_rate, severe60_rate, avg_arr_delay_net, avg_arr_delay_pos, avg_delay_when_late
dep_delay15_rate, avg_dep_delay_pos, avg_air_gain, cancel_share_carrier, cancel_share_weather, cancel_share_nas
cancel_share_security, cause_total, cause_carrier_share, cause_weather_share, cause_nas_share, cause_security_share
cause_late_aircraft_share, reliability_score
```

</details>

<details><summary>kpi_hour_overall — 48 cột M2</summary>

```text
dep_hour, flights, cancelled, diverted, arr_n, on_time
delayed15, delayed60, sum_arr_delay, sum_arr_delay_pos, sum_arr_delay_late, dep_n
dep_delayed15, sum_dep_delay_pos, gain_n, sum_air_gain, cause_carrier, cause_weather
cause_nas, cause_security, cause_late_aircraft, cancel_a, cancel_b, cancel_c
cancel_d, cancel_rate, divert_rate, otp_operated, otp_scheduled, delay15_rate
severe60_rate, avg_arr_delay_net, avg_arr_delay_pos, avg_delay_when_late, dep_delay15_rate, avg_dep_delay_pos
avg_air_gain, cancel_share_carrier, cancel_share_weather, cancel_share_nas, cancel_share_security, cause_total
cause_carrier_share, cause_weather_share, cause_nas_share, cause_security_share, cause_late_aircraft_share, reliability_score
```

</details>

<details><summary>box_day_overall — 26 cột M2</summary>

```text
year, month, day, var, n, min
max, p05, q1, median, q3, p90
p95, p99, mean, std, iqr, fence_low
fence_high, whisker_low, whisker_high, n_out_low, n_out_high, population
out_high_rate, reliable
```

</details>

<details><summary>box_month_overall — 25 cột M2</summary>

```text
year, month, var, n, min, max
p05, q1, median, q3, p90, p95
p99, mean, std, iqr, fence_low, fence_high
whisker_low, whisker_high, n_out_low, n_out_high, population, out_high_rate
reliable
```

</details>

<details><summary>box_month_carrier — 26 cột M2</summary>

```text
year, month, carrier, var, n, min
max, p05, q1, median, q3, p90
p95, p99, mean, std, iqr, fence_low
fence_high, whisker_low, whisker_high, n_out_low, n_out_high, population
out_high_rate, reliable
```

</details>

<details><summary>box_month_of_year_overall — 24 cột M2</summary>

```text
month, var, n, min, max, p05
q1, median, q3, p90, p95, p99
mean, std, iqr, fence_low, fence_high, whisker_low
whisker_high, n_out_low, n_out_high, population, out_high_rate, reliable
```

</details>

<details><summary>box_month_of_year_carrier — 25 cột M2</summary>

```text
month, carrier, var, n, min, max
p05, q1, median, q3, p90, p95
p99, mean, std, iqr, fence_low, fence_high
whisker_low, whisker_high, n_out_low, n_out_high, population, out_high_rate
reliable
```

</details>

<details><summary>box_year_overall — 24 cột M2</summary>

```text
year, var, n, min, max, p05
q1, median, q3, p90, p95, p99
mean, std, iqr, fence_low, fence_high, whisker_low
whisker_high, n_out_low, n_out_high, population, out_high_rate, reliable
```

</details>

<details><summary>box_year_carrier — 25 cột M2</summary>

```text
year, carrier, var, n, min, max
p05, q1, median, q3, p90, p95
p99, mean, std, iqr, fence_low, fence_high
whisker_low, whisker_high, n_out_low, n_out_high, population, out_high_rate
reliable
```

</details>

### 1.9. MongoDB lịch sử và supplement tuyến–hãng

#### 1.9.a. Metadata thêm vào mỗi document của 20 bảng lõi

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `_id` | BSON ObjectId | ID document do MongoDB tạo, không phải ID chuyến bay. |
| `snapshot_id` | string SHA-256 | Phiên bản lịch sử; luôn lọc snapshot active trước khi gộp. Khóa unique là snapshot_id + các khóa M2. |

#### 1.9.b. route_carrier_counts

Bảng bổ sung từ [10_export_route_carriers.py](../spark_jobs/10_export_route_carriers.py), nạp bởi [route_carriers.py](../../serving-layer/m5/route_carriers.py); không thay 20 bảng lõi. Một dòng là hãng trên tuyến có hướng/năm trong một data_version.

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `_id` | BSON ObjectId | ID document. |
| `snapshot_id` | string | Snapshot M2 đã đối chiếu. |
| `data_version` | string SHA-256 | Version supplement đang publish. |
| `year` | integer | Năm bay. |
| `origin` | string | Sân bay đi. |
| `dest` | string | Sân bay đến. |
| `carrier` | string | Hãng trên đúng tuyến/năm này. |
| `flights` | integer dương | Số chuyến, không phải số hãng hoặc số tuyến. |

**route_carrier_state** — con trỏ supplement: `_id` (string snapshot M2), `status` (ready), `data_version` (string), `rows` (integer số dòng), `flights` (integer tổng chuyến), `verified_routes` (integer số tuyến năm đối chiếu), `verified_at` (BSON UTC datetime), `source` (object manifest dưới đây).

**Manifest supplement**: `format_version` (integer=1), `kind` (route_carrier_supplement), `rows` (integer), `flights` (integer), `file` (tên JSONL), `sha256` (hash file), `base_route_file_sha256` (hash export tuyến M2 gốc), `coverage` (array tháng YYYY-MM), `processed_source` (đường dẫn Parquet), `exported_at_utc` (ISO UTC), `reconciled_year_routes` (integer số nhóm tuyến năm), `reconciled_year_carrier_origins` (integer số nhóm hãng/sân bay đi/năm).

### 1.10. Manifest và collection quản lý snapshot

Nguồn: [09_export_m2_outputs.py](../spark_jobs/09_export_m2_outputs.py), [contracts.py](../../serving-layer/m5/contracts.py), [batch_writer.py](../../serving-layer/m5/batch_writer.py). Đây là metadata, không phải bảng chuyến bay.

**manifest.json M2**:

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `format_version` | integer | Phiên bản export, 1. |
| `exported_at_utc` | ISO UTC | Giờ export, không phải giờ bay/tải BTS. |
| `source` | string | Mô tả aggregate nguồn. |
| `analytics_root` | string | Đường dẫn HDFS analytics. |
| `coverage` | object | Độ phủ export. |
| `coverage.months` | array<string> | Tháng YYYY-MM. |
| `coverage.month_count` | integer | Số tháng. |
| `coverage.total_flights` | integer | Tổng flights từ month_overall. |
| `coverage.matches_project_period_2022_01_to_2026_03` | boolean | Có khớp 51 tháng kế hoạch không. |
| `conventions` | object<string> | Đủ các key: rates, delays, reliability_score, nulls, rollups, csv_encoding, preferred_mongo_input, exported_at_utc, consistency; là chuỗi giải thích định dạng. |
| `tables` | array<object> | 20 mô tả bảng. |
| `tables[].group` | string | kpi hoặc box. |
| `tables[].name` | string | Tên trong nhóm, ví dụ month_overall. |
| `tables[].source_path` | string | Nguồn Parquet. |
| `tables[].rows` | integer | Số dòng export. |
| `tables[].keys` | array<string> | Các cột khóa nhóm có thứ tự. |
| `tables[].suggested_collection` | string | Tên collection M5. |
| `tables[].csv` | string | Tên CSV. |
| `tables[].jsonl` | string | Tên JSONL, giữ kiểu/null/boolean. |
| `tables[].spark_schema` | object | type=struct và fields[]. |
| `tables[].spark_schema.fields[].name` | string | Tên cột. |
| `tables[].spark_schema.fields[].type` | string | Kiểu Spark. |
| `tables[].spark_schema.fields[].nullable` | boolean | Schema cho null; khóa nghiệp vụ vẫn không được null. |
| `tables[].spark_schema.fields[].metadata` | object | Metadata Spark, thường rỗng. |

**batch_runs** — một document cho một snapshot:

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `_id` | string SHA-256 | snapshot_id từ coverage/schema/digest. |
| `status` | string | loading, failed, published. |
| `manifest` | object | Manifest M2 ở trên. |
| `digests` | object theo collection | Mỗi bảng: rows (integer), sha256 (string), total_flights (integer), months (array). Chỉ month_overall mang tổng/coverage; các bảng khác helper để total_flights=0, months=[]. |
| `source` | object | Metadata nguồn loader; mặc định JSONL là format/path. Loader khác có thể truyền metadata nguồn khác. |
| `started_at` | BSON UTC datetime | Bắt đầu nạp. |
| `failed_at` | BSON UTC datetime, tùy | Thất bại. |
| `error` | string, tùy | Lỗi loader, không phải lỗi chuyến bay. |
| `verified_at` | BSON UTC datetime | Giờ xác minh. |
| `report` | object | result, snapshot_id, checked_at, tables, total_documents, coverage. tables[] có collection và bốn trường digest trên. |
| `previous_snapshot_id` | string / null | Snapshot active trước lần kích hoạt. |
| `activation_pending` | boolean | Phục hồi nếu crash giữa verify và đổi con trỏ; false sau hoàn tất. |

**serving_state**: `_id="historical"` (tên con trỏ), `snapshot_id` (string phiên bản đang phục vụ), `activated_at` (BSON UTC datetime).

**serving_locks**: `_id="batch_loader"` (khóa loader), `owner` (string UUID process sở hữu), `expires_at` (BSON UTC datetime hạn lease). Document thường bị xóa khi nạp xong; không có lock không phải mất dữ liệu.

### 1.11. Bảng tham chiếu dùng chung với Streaming

Nguồn: [OurAirports](https://ourairports.com/data/), [BTS Airline Codes](https://www.bts.gov/topics/airlines-and-airports/airline-codes). File .source.json kèm reference ghi nguồn/hash/ngày tải, không phải bảng chuyến bay.

**airport_coordinates.csv** — khóa code, trong serving-layer/assets:

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `code` | string | Mã sân bay dùng join, giữ alias lịch sử khi cần. |
| `name` | string | Tên sân bay. |
| `city` | string | Thành phố. |
| `country` | string | Mã quốc gia. |
| `latitude` | double, độ | Vĩ độ sân bay −90…90, không phải máy bay. |
| `longitude` | double, độ | Kinh độ sân bay −180…180. |
| `source_ident` | string | Ident OurAirports giữ identity khi mã đổi. |

**airport_details.csv** — khóa code:

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `code` | string | Mã join airport_coordinates. |
| `icao` | string | ICAO/ident theo reference. |
| `region` | string | Vùng như US-NY, API suy ra state=NY. |
| `airport_type` | string | Loại sân bay theo reference. |
| `elevation_ft` | Số/chuỗi CSV / rỗng, feet | Cao độ sân bay, không phải độ cao máy bay. |
| `website` | URL / rỗng | Website sân bay theo reference. |
| `reference_url` | URL | Trang sân bay OurAirports. |

**airline_reference.csv**: `code` (string mã hãng M2), `name` (string tên). Có tên lịch sử không chứng minh hãng còn hoạt động.

**Lookup EDA**: carrier_lookup() có `carrier`, `carrier_name` (string). holiday_df() có `fl_date` (date), `holiday` (string new_year/memorial/july4/labor/thanksgiving/christmas), `holiday_offset` (integer ngày cách lễ, mặc định −3…+3). Ngày lễ được code suy ra, không phải trường raw BTS.

**GeoJSON nền bản đồ** world.geojson/us-states.geojson: `type`, `features[]`, `features[].type`, `geometry.type`, `geometry.coordinates` mô tả hình học; bang dùng `properties.name`, `properties.postal`. Các metadata gốc Natural Earth khác không được chuyển thành trường KPI. Màu bang do UI gán; tọa độ sân bay lấy reference, không phải GPS máy bay.

### 1.12. Artifact visualization_metrics.json

File JSON aggregate, không phải collection. Nguồn [11_export_visualization_metrics.py](../spark_jobs/11_export_visualization_metrics.py), bind với snapshot qua scripts/bind_visualization_metrics.py.

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `format_version` | integer | Phiên bản artifact, 1. |
| `created_at` | ISO UTC | Giờ profiling, không phải giờ bay. |
| `histogram_source` | string | HDFS base/hist. |
| `bin_width_minutes` | integer | Độ rộng bin, 5 phút. |
| `snapshot_id` | string, sau bind | Snapshot M2 đã đối chiếu; API chỉ dùng khi khớp. |
| `histogram` | array<object> | Bảng bin delay. |
| `quality` | array<object> | Null count sau clean/năm. |
| `coverage` | array<object> | Dòng clean/tháng. |
| `raw` | array<object> | Số dòng nguồn/đạt điều kiện bắt buộc. |
| `storage` | array<object> | Dung lượng theo năm. |
| `hdfs` | object | Dung lượng filesystem lúc profiling. |
| `fields` | array<string> | Tên 10 trường được kiểm tra null. |

| Bảng/đối tượng con | Toàn bộ trường | Ý nghĩa |
| --- | --- | --- |
| histogram[] | `year, var, carrier, bucket, n` | year integer; var arr/dep; carrier string; bucket integer=floor(v/5)×5, bin [bucket,bucket+5); n long là tần suất. |
| quality[] | `year, clean, FL_DATE, ORIGIN, DEST, OP_UNIQUE_CARRIER, DEP_DELAY, ARR_DELAY, CANCELLED, DIVERTED, TAIL_NUM, DISTANCE` | year integer; clean long là số dòng clean; 10 cột mang tên BTS ở đây là SỐ LƯỢNG NULL long, không phải giá trị raw từng chuyến. |
| coverage[] | `year, month, count` | Hai khóa integer; count long là số dòng clean của tháng. |
| raw[] | `year, raw, valid_required` | raw/valid_required long. valid_required kiểm tra FL_DATE/ORIGIN/DEST không null và mã sân bay trim không rỗng; chưa kiểm tra parse ngày. |
| storage[] | `year, csv_bytes, parquet_bytes` | year integer; dung lượng byte nguyên đo thực. Parquet là content thư mục năm, không phải RAM. |
| hdfs | `capacity, used, remaining` | Byte nguyên từ filesystem.getStatus; không mặc định chỉ dữ liệu AERO. |

Waterfall dùng raw−valid_required và valid_required−clean. Không gán mọi chênh lệch cho một nguyên nhân cụ thể nếu chưa đo riêng.

**visualization_metrics.source.json**: `format_version` integer, `source` mô tả, `snapshot_id` string, `created_at` ISO UTC, `bin_width_minutes` integer, `clean_rows` integer tổng clean, `histogram_rows` integer số dòng bin, `validation` mô tả, `sha256` hash artifact.

### 1.13. Bảng kết quả phân tích EDA — không phải collection mới

Các trường K/chiều dùng nghĩa đã giải thích; metric là tên chỉ tiêu được chọn khi gọi hàm. Dưới đây liệt kê đầy đủ trường kết quả của các hàm phân tích chính.

| Hàm | Toàn bộ cột kết quả | Giải thích trường phát sinh |
| --- | --- | --- |
| overview() | `year, n_days, flights, flights_per_day, cancel_rate, divert_rate, otp_operated, otp_scheduled, avg_arr_delay_net, avg_arr_delay_pos, avg_delay_when_late, delay15_rate, severe60_rate, avg_air_gain, reliability_score` | flights_per_day=flights/n_days. |
| monthly_trend(metric) | `year, month, flights, <metric>, <metric>_prev_year, <metric>_ma3, yoy_change` | prev_year: cùng tháng năm trước; ma3: TB metric trong khoảng ba tháng hiện tại/trước, bỏ null; yoy_change=hiện tại−trước, là điểm tỷ lệ nếu metric là tỷ lệ. |
| seasonality(metric) | `month, flights, <metric>, overall_value, seasonality_index` | overall_value từ tổng mẫu; index=metric/overall_value. |
| month_matrix / carrier_matrix | `month hoặc carrier; các cột động 2022…2026 hoặc 1…12` | Pivot: ô chứa metric; tên cột số là giá trị chiều, không phải raw field cố định. |
| day_in_month() | `day, dow, flights, otp_scheduled, cancel_rate, delay15_rate, avg_arr_delay_pos, rank_worst` | dow 1=thứ Hai…7=Chủ nhật; rank_worst dense-rank giảm dần tỷ lệ trễ đến. |
| daily_anomalies() | `d, flights, <metric>, z, cancel_rate, avg_arr_delay_pos, holiday, holiday_offset` | d date; z là độ lệch chuẩn hóa so với cửa sổ các ngày trước (mặc định 28 ngày). Có thể null nếu thiếu nền/độ lệch chuẩn. holiday=none khi ngoài cửa sổ lễ. |
| calendar_day_across_years() | `month, day, n_days, flights, delay15_rate, cancel_rate, otp_scheduled` | Cùng ngày lịch qua các năm. |
| dow_profile() | `dow, flights, otp_scheduled, delay15_rate, cancel_rate, avg_arr_delay_pos` | Nhóm theo thứ rồi tính lại tỷ lệ. |
| holiday_effect() | `holiday, holiday_offset, flights, delay15_rate, delay15_lift, cancel_rate, cancel_lift` | Lift là tỷ số so với ngày thường, không phải điểm phần trăm; có thể không xác định nếu nền bằng 0. |
| hour_profile() | `dep_hour, flights, otp_scheduled, delay15_rate, avg_dep_delay_pos, cause_late_aircraft_share, cancel_rate` | Giờ khởi hành lịch địa phương chuẩn hóa. |
| carrier_ranking() | `year, rank, carrier, carrier_name, flights, otp_scheduled, cancel_rate, delay15_rate, avg_delay_when_late, severe60_rate, reliability_score` | rank dense-rank giảm dần điểm từng năm; có lọc MIN_FLIGHTS. |
| carrier_yoy() | `year, carrier, flights, otp_prev, otp_scheduled, otp_change, cancel_prev, cancel_rate, cancel_change` | prev: năm liền trước cùng hãng; change=hiện tại−trước. |
| unpivot_causes(df, keys) | `<keys>, cause_total, cause, minutes, share` | cause tên một trong năm nguyên nhân; minutes phút; share=minutes/cause_total. |
| worst_airports() | `year, origin, flights, otp_scheduled, cancel_rate, avg_dep_delay_pos, cause_late_aircraft_share` | Xếp sân bay đi theo delay dương khởi hành TB. |
| concentration() | `year, origin, airport_flights, hhi, dominant_carrier, dominant_share, hhi_class` | airport_flights tổng chuyến; hhi=tổng bình phương thị phần; dominant hãng lớn nhất/share; nhãn theo ngưỡng .15/.25 của code, không phải kết luận pháp lý hiện hành. |
| airport_network() | `airport, out_degree, flights_out, in_degree, flights_in, flow_balance, pagerank` | Degree: số sân bay nối; flow_balance=out−in; pagerank điểm thuật toán trong tập tuyến, không phải trạng thái flight. |
| route_excess_delay() | `year, origin, dest, flights, route_delay, origin_baseline, excess_delay` | Delay đến tuyến/baseline sân bay đi; excess_delay=route_delay−baseline, phút. |
| enrich_routes() | `year, origin, dest, tier_pair, flights, otp_scheduled, avg_arr_delay_net, origin_baseline` | tier_pair=origin_tier→dest_tier: large/other theo top 30 trong code, không phải phân hạng sân bay chính thức. |
| box_summary() | `<year/month/day/carrier có trong grain>, n, min, q1, median, q3, whisker_high, p90, p95, p99, max, mean, n_out_high, out_high_rate` | View lọc var/population/reliable và chọn các trường B. |

Các biến t, dn, cum, total, _s1, _s2, rk, f, b_delay, b_cancel chỉ tính nội bộ. Demo aero_bts_bucketed có `carrier, origin, arr_delay_ok, operated`, được drop sau đo; demo trimmed mean có `year, carrier, n, mean, median, trimmed_mean` (trung bình cắt ngọn theo hàm); demo propagation có `prev_state, n, avg_dep_delay, dep_late15_rate` (nhóm trạng thái delay đến trước, số mẫu, delay khởi hành TB, tỷ lệ khởi hành trễ). Các cột này không tự xuất hiện trong 20 collection.

### 1.14. Bảng API lịch sử, bản đồ và giám sát

API lọc/rollup lại dữ liệu; bảng hiển thị có thể chỉ chọn một phần cột lưu. Các trường phát sinh sau không tự thành collection mới.

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `code / name` | string | Mã và tên danh mục hãng/sân bay tùy view. |
| `first_month / last_month` | YYYY-MM | Tháng quan sát đầu/cuối của hãng trong dữ liệu truy vấn. |
| `observed_months` | integer ở hồ sơ hãng | Số tháng distinct; không phải thời gian hãng tồn tại. |
| `departures / arrivals` | integer | Tổng chuyến đi/đến sân bay trong tập tuyến. |
| `destinations / origins` | integer | Số sân bay đích/nguồn distinct. |
| `connections` | integer | Số peer sân bay trong hồ sơ. |
| `hub / peer` | string | Sân bay trung tâm/sân bay kết nối. |
| `outbound / inbound` | integer | Chuyến hub→peer / peer→hub. |
| `route` | string UI | Nhãn origin→dest. |
| `state / origin_state / dest_state` | string / null | Bang từ reference; thiếu không phải 0 chuyến. |
| `origin_name / dest_name` | string | Tên sân bay sau join. |
| `origin_city / dest_city` | string | Thành phố sau join. |
| `origin_lat / dest_lat` | double, độ | Vĩ độ đầu/cuối tuyến. |
| `origin_lon / dest_lon` | double, độ | Kinh độ đầu/cuối tuyến. |
| `map_nodes[].code / name` | string | Mã/tên node sân bay. |
| `map_nodes[].lon / lat` | double, độ | Tọa độ node. |
| `map_nodes[].state` | string / null | Bang node. |
| `map_nodes[].movements` | integer | Lượt đầu mút trong các tuyến đang vẽ; một tuyến góp hai đầu mút, không phải chuyến duy nhất toàn hệ thống. |

Danh mục hãng: các thống kê từ m5.metrics.summarize() + code/name/first_month/last_month/observed_months. Danh mục sân bay có code/departures/destinations/arrivals/origins/delay15_rate/avg_arr_delay_net/otp_operated + toàn bộ reference 1.11; ba KPI đến tính theo các tuyến **đến** sân bay đó.

map_edges giữ cột tuyến và bổ sung origin_*/dest_*/origin_state/dest_state; map_nodes React có đúng 6 trường code/name/lon/lat/state/movements. Bản Streamlit có thể thêm radius (kích thước), color (mảng màu), tip_title/tip_body (tooltip), source/target (tọa độ [lon,lat]); đây là trình bày, không phải phép đo chuyến mới.

**profile.monitoring[]** — tối đa 120 mẫu RAM của API:

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `period` | ISO UTC | Giờ lấy mẫu. |
| `ops_per_second` | double / null | Chênh tổng opcounters MongoDB chia số giây giữa mẫu; mẫu đầu/reset có thể null. Không phải Kafka events/s. |
| `storage_bytes` | integer byte | dbStats.storageSize của database. |
| `data_bytes` | integer byte | dbStats.dataSize; không mặc định bằng storageSize/Parquet. |

API restart làm mất chuỗi monitor trong RAM. HDFS dùng snapshot đo tại 1.12, không tự là số đo mới mỗi refresh. CPU/RAM/Kafka throughput chưa có exporter riêng.

profile nâng cao lịch sử gồm: calendar (KPI ngày), hierarchy (year/carrier/origin + K + state), boxes (Box năm/hãng), histogram/quality/quality_all/raw/storage/hdfs (1.12), monitoring như trên. details gồm year, airport, artifact_available (boolean), profiled_at (ISO UTC), histogram_bin_minutes (integer), count_basis (chuỗi giải thích), observed_months (danh sách YYYY-MM, khác số đếm tháng trong danh mục hãng).

<a id="du-lieu-streaming"></a>

## PHẦN 2 — DỮ LIỆU CHUYẾN BAY STREAMING

### 2.1. Luồng và nơi thực sự chứa dữ liệu

```text
AviationStack JSON / mock_flights()
 → M3 normalize → Kafka flight-realtime
 → M4 parse 12 trường → event_time → 8 scope/window
 → MongoDB stream_window_kpi (KPI + distribution cùng document)
 → API đọc → bảng/biểu đồ Streaming
```

Tám scope dùng chung **một collection**, không phải tám bảng riêng. M4 hiện dùng HDFS cho checkpoint/state khôi phục, **không ghi thêm bảng Parquet raw/normalized events**. Kafka giữ message theo retention, không phải archive vĩnh viễn.

Nguồn code: [flight_schema.py](../../streaming-layer/flight_schema.py), [producer.py](../../streaming-layer/producer.py), [m4_flight_status.py](../spark_jobs/m4_flight_status.py), [stream_data.py](../../serving-layer/m5/stream_data.py), [stream_writer.py](../../serving-layer/m5/stream_writer.py), [contract](../../serving-layer/contracts/M4_TO_M5.md).

source=aviationstack là thật, simulated là kiểm thử. Compose nền cấu hình pipeline m4-flight-snapshots-1m-v1/window 1 phút; script M4 không override có mặc định 5 phút. Poll API 12 giờ/lần khác cửa sổ Spark và khác UI đọc API mỗi 10 giây.

### 2.2. JSON API đầu vào được normalizer sử dụng

HTTP có data (array chuyến), pagination (object, code dùng total) hoặc error (object lỗi, chỉ trích code được cho phép). Không phải bảng MongoDB. Toàn bộ trường raw được code đọc:

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `flight_date` | string ngày | Bắt buộc tạo flight_key. |
| `flight_status` | string / null | Trạng thái nguồn, như scheduled/active/landed/cancelled/diverted. |
| `flight.iata` | string / null | Ưu tiên lấy số hiệu. |
| `flight.icao` | string / null | Fallback mã chuyến. |
| `flight.number` | string / null | Fallback cuối số hiệu. |
| `airline.iata` | string / null | Mã hãng. |
| `airline.name` | string / null | Tên hãng. |
| `departure.iata` | string | Sân bay đi bắt buộc. |
| `arrival.iata` | string | Sân bay đến bắt buộc. |
| `departure.scheduled` | timestamp string / null | Giờ khởi hành lịch, tham gia identity và điều kiện dep_n. |
| `departure.actual` | timestamp string / null | Giờ thực; M4 không tính delay bằng actual−scheduled. |
| `departure.delay` | Số/chuỗi số / null, phút | Delay khởi hành do nguồn trả. |
| `arrival.scheduled` | timestamp string / null | Giờ đến lịch. |
| `arrival.actual` | timestamp string / null | Giờ đến thực. |
| `arrival.delay` | Số/chuỗi số / null, phút | Delay đến; Kafka giữ nhưng M4 hiện không dùng cho KPI đến. |

Các trường khác của nhà cung cấp như aircraft/live/GPS/codeshare không mặc định được lưu. Cấu hình một trang/JFK giới hạn record hiện tại là mẫu quan sát, không phải mọi chuyến Mỹ.

<a id="kafka-event"></a>

### 2.3. Kafka message — đủ 22 trường

Một message là **một lần quan sát**. Key Kafka là bytes UTF-8 flight_key; value là JSON. observed_at do M3 tạo UTC; giờ scheduled/actual giữ chuỗi nguồn. flight_iata có thể chứa fallback ICAO/số hiệu.

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `schema_version` | integer | Event version=1. M4 đọc. |
| `source` | string | aviationstack/simulated. M4 đọc. |
| `event_type` | string | flight_status_observation. M4 đọc. |
| `observed_at` | ISO UTC | Giờ M3 quan sát batch, không phải lúc flight đổi trạng thái. M4 parse event_time. |
| `flight_key` | SHA-256 string | Hash [flight_date,mã chuyến,departure_iata,arrival_iata,departure_scheduled]. Không gồm source; state/sink tách nguồn riêng. M4 đọc. |
| `flight_date` | string | Ngày nguồn. |
| `flight_iata` | string | Số hiệu đã strip/upper, có thể fallback ICAO/number. |
| `airline_iata` | string / null | Mã hãng strip/upper, M4 đọc thành carrier. |
| `airline_name` | string / null | Tên hãng, không dùng làm khóa M4. |
| `flight_status` | string / null | Trạng thái nguồn; M4 đọc. |
| `departure_iata` | string | Sân bay đi upper; M4 đọc thành origin. |
| `arrival_iata` | string | Sân bay đến upper; M4 đọc thành dest. |
| `departure_scheduled` | string / null | Giờ lịch; M4 đọc và kiểm tra parse. |
| `departure_actual` | string / null | Giờ khởi hành thực; không có trong EVENT_SCHEMA M4. |
| `departure_delay` | double / null, phút | Delay nguồn; M4 đọc và cần hữu hạn. |
| `arrival_scheduled` | string / null | Giờ đến lịch; không có trong EVENT_SCHEMA. |
| `arrival_actual` | string / null | Giờ đến thực; không có trong EVENT_SCHEMA. |
| `arrival_delay` | double / null, phút | Delay đến; không có trong EVENT_SCHEMA hiện tại. |
| `state_fingerprint` | SHA-256 string | Hash nội dung chuẩn hóa trước event_id/cờ publication, bỏ observed_at; nhận biết nội dung không đổi. |
| `event_id` | SHA-256 string | Hash [flight_key,state_fingerprint,observed_at], tie-break M4. M4 đọc. |
| `publication_mode` | string | Producer thêm: changes chỉ gửi mẫu đổi; snapshots gửi cả mẫu hợp lệ không đổi. |
| `state_changed` | boolean | Fingerprint có khác state trước đó không; false vẫn gửi trong snapshots. |

Normalizer tạo 20 trường, producer thêm hai cờ publication. Thiếu ngày/mã chuyến/hai sân bay thì không publish record như event hợp lệ. Trong một response, M3 giữ record đầu cho từng flight_key; giữa các poll, mode quyết định gửi lại snapshot.

Metadata Kafka ngoài JSON: `topic` string, `partition` integer, `offset` integer trong partition, `timestamp` epoch milliseconds Kafka (không mặc định bằng observed_at), `key` bytes, `value` JSON. Offset riêng lẻ không phải ID chuyến và không duy nhất giữa partition.

### 2.4. Trường nội bộ M4 và chọn mẫu

EVENT_SCHEMA parse đúng 12 trường đánh dấu M4 đọc ở 2.3. Trường Kafka còn lại vẫn tồn tại trong message nhưng không có trong DataFrame parse M4.

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `event_time` | Spark timestamp UTC | Parse observed_at, dùng window/watermark. Chuỗi không có offset chịu timezone session UTC; không tự suy ra múi giờ sân bay. |
| `carrier` | string / null | airline_iata trim/upper. |
| `origin` | string / null | departure_iata trim/upper. |
| `dest` | string / null | arrival_iata trim/upper. |
| `departure_scheduled_valid` | boolean | scheduled parse được, không đòi departure_actual hay xác nhận đã cất cánh. |
| `scope` | string | Một trong tám cấp nhóm dưới đây. |
| `window` | struct<start,end> | Khoảng event_time đầu đóng/cuối mở. |
| `window.start / window.end` | timestamp UTC | Biên đầy đủ ngày/giờ. |
| `observations` | array<struct> | State có event_time, flight_key, event_id, flight_status, departure_scheduled_valid, departure_delay; không lưu array này vào MongoDB KPI. |
| `latest_by_flight` | Kết quả helper | Giữ observation có (event_time,event_id) lớn nhất cho mỗi flight_key trong source/window/group; không phải cột lưu. |

Dedup là **trong từng nhóm/cửa sổ**, không chứng minh duy nhất toàn lịch sử. Watermark mặc định 10 phút theo event_time; late event có thể không sửa được state cũ. Checkpoint chứa state/offset phục hồi, không phải bảng chuyến dùng cộng KPI.

### 2.5. Một collection, tám scope

Collection mặc định aero_m5.stream_window_kpi; database đổi được theo cấu hình. Khóa logic gồm source + pipeline + biên cửa sổ + đúng các chiều của scope.

| scope | Các chiều trong dimensions | Một dòng |
| --- | --- | --- |
| `all` | {} | Toàn mẫu trong cửa sổ |
| `carrier` | carrier | Hãng |
| `origin` | origin | Sân bay đi |
| `dest` | dest | Sân bay đến |
| `carrier_origin` | carrier, origin | Hãng × sân bay đi |
| `carrier_dest` | carrier, dest | Hãng × sân bay đến |
| `origin_dest` | origin, dest | Tuyến có hướng |
| `carrier_origin_dest` | carrier, origin, dest | Hãng × tuyến |

Scope all dùng dimensions={}, bản phẳng hiển thị carrier/origin/dest=".". Đó là tổng thể, không phải ba mã bị thất lạc. Không tạo nhóm cần một chiều đang thiếu. Không cộng all với carrier/origin hoặc các scope khác.

### 2.6. Contract M4 → M5 — bảy trường cấp cao

Đây là object gọi sink/JSONL canonical, không phải hình dạng phẳng cuối.

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `pipeline_id` | string, <=160 ký tự | Luồng/phiên bản KPI; không trộn pipeline 1 phút và 5 phút. |
| `source` | string | aviationstack hoặc simulated. |
| `window_start` | ISO có timezone | Biên đầu đầy đủ, normalize UTC. |
| `window_end` | ISO có timezone | Biên cuối, phải >window_start. |
| `revision` | integer >=0 | Auto sink nhận placeholder 0 rồi cấp version bền; CLI/explicit writer cần revision do upstream cấp. |
| `dimensions` | object | Chỉ carrier/origin/dest thuộc scope; giá trị mã thực không rỗng. all dùng {}. |
| `metrics` | object | Tám chỉ tiêu hiện tại ở 2.7; không thêm raw field tùy ý vào đây. |

### 2.7. Tám chỉ tiêu M4 hiện tại

Quần thể: observation mới nhất của flight_key trong source/window/group. Delay hợp lệ cần departure_scheduled parse được và departure_delay hữu hạn. Status hủy/chuyển hướng được đếm độc lập: nguồn vẫn có delay hợp lệ thì vẫn có thể góp vào dep_n.

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `flights` | Số nguyên không âm | Số flight_key distinct trong nhóm/cửa sổ sau chọn observation mới nhất. |
| `dep_n` | Số nguyên không âm | Số mẫu scheduled departure hợp lệ và delay hữu hạn. |
| `on_time` | Số nguyên không âm | Số departure_delay <15 trong dep_n, gồm sớm/trễ dưới 15; không yêu cầu status=landed. |
| `delayed15` | Số nguyên không âm | Số departure_delay >=15. |
| `delayed60` | Số nguyên không âm | Số departure_delay >=60; tập con delayed15. |
| `cancelled` | Số nguyên không âm | Status trim/lower là cancelled hoặc canceled. |
| `diverted` | Số nguyên không âm | Status trim/lower là diverted. |
| `sum_dep_delay` | double >=0, phút | Tổng max(departure_delay,0) trên dep_n. Không phải delay đến; tên không có _pos dù chỉ cộng phần dương. |

on_time+delayed15=dep_n; delayed60<=delayed15; mỗi count<=flights. Counts là số nguyên phạm vi signed-64-bit, không dùng boolean. Ba nhóm donut không chồng lấn: on_time, delayed15−delayed60, delayed60. Không cộng cancelled/diverted vào ba nhóm để tạo tổng flights.

<a id="mongo-stream"></a>

### 2.8. Toàn bộ trường MongoDB stream_window_kpi

Schema hiện tại: các trường nhận dạng/metadata dưới đây + **đủ tám KPI 2.7** + supplement tùy chọn 2.9. Không lưu observations/raw response trong document KPI.

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `_id` | SHA-256 string | Hash source/pipeline/full UTC window/dimensions; không phải ObjectId hoặc flight_key từng chuyến. |
| `schema_version` | integer | Storage version=2, khác event version=1. |
| `pipeline_id` | string | Pipeline KPI. |
| `source` | string | Nguồn thật/mô phỏng. |
| `window_start_utc` | BSON UTC datetime | Biên đầu đầy đủ, dùng lọc/sort xuyên ngày. |
| `window_end_utc` | BSON UTC datetime | Biên cuối đầy đủ. |
| `date` | YYYY-MM-DD | Ngày UTC của biên đầu. |
| `window_start` | HH:MM:SS | Giờ UTC để hiển thị, không đủ định danh xuyên ngày. |
| `window_end` | HH:MM:SS | Giờ biên cuối, có thể nhỏ hơn giờ đầu khi qua nửa đêm. |
| `scope` | string | Một trong tám giá trị 2.5. |
| `dimensions_key` | Canonical JSON string | Các chiều thực serialize ổn định, API không xuất. |
| `carrier` | string | Mã nếu thuộc scope, ngoài scope là ".". |
| `origin` | string | Mã sân bay đi nếu thuộc scope, ngoài scope ".". |
| `dest` | string | Mã sân bay đến nếu thuộc scope, ngoài scope ".". |
| `delay_basis` | string | departure khi có dep_n/sum_dep_delay; arrival cho record cũ có arr_n/sum_arr_delay; còn lại unknown. |
| `revision` | integer | Auto: bản đầu 1, nghiệp vụ/phân phối đổi tăng 1, replay không đổi giữ nguyên. |
| `business_sha256` | SHA-256 string | Hash KPI business/identity, không gồm revision và không gồm distribution. |
| `payload_sha256` | SHA-256 string | Hash business cùng revision; distribution có guard riêng khiến revision tăng dù business hash KPI có thể giữ nguyên. |
| `ingested_at` | BSON UTC datetime | Giờ sink ghi/cập nhật KPI, không phải observed_at hay giờ bay. |
| `departure_distribution` | object, tùy chọn | Phân phối cùng document, đủ trường 2.9. |
| `distribution_provenance` | string, tùy chọn | m4_window_state hoặc retained_kafka_kpi_reconciled; reader dùng unspecified nếu cũ thiếu nguồn. |
| `distribution_profiled_at` | BSON UTC datetime, tùy chọn | Giờ profile Kafka cũ riêng; attach không đổi KPI revision/ingested_at. |

**Schema cũ:** với date/clock qua nửa đêm, reader dựng biên cuối sang ngày kế tiếp khi cần; dữ liệu mới dùng biên BSON UTC đầy đủ. Reader còn chấp nhận dimensions/metrics lồng như object bảy trường hoặc flat date/clock cũ. `arr_n` (count mẫu đến) và `sum_arr_delay` (double tổng delay đến có dấu) là KPI legacy còn đọc được, **M4 hiện tại không tạo chúng**. Không thay arr_n thành dep_n để có số liệu. `legacy` boolean và `distribution_invalid` boolean khi lỗi supplement là cờ đọc trong RAM, không mặc định là cột writer lưu.

<a id="delay-distribution"></a>

### 2.9. departure_distribution v1 — đủ trường

Tính từ chính các delay hợp lệ đã dedup dùng KPI, lưu atomically cùng document. Phân phối đổi dù tám KPI không đổi vẫn tăng revision; không đưa flight_key/raw chuyến vào mảng bin.

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `version` | integer | Supplement version=1. |
| `n` | integer | Cỡ mẫu, phải bằng dep_n. |
| `bin_width` | integer phút | 5. |
| `range_start` | integer phút | −60, đầu khoảng có bao gồm. |
| `range_end` | integer phút | 240, đầu cuối không bao gồm. |
| `below_range` | integer | Số delay<−60, vẫn tính trong n và quartile. |
| `above_range` | integer | Số delay>=240, vẫn tính trong n và quartile. |
| `bins` | array<object> | Các bin có mẫu trong [−60,240), tối đa 60; bin 0 mẫu có thể không có phần tử. |
| `bins[].bucket` | integer phút | floor(delay/5)×5, bin [bucket,bucket+5). |
| `bins[].n` | integer dương | Số mẫu trong bin. |
| `min` | double / null phút | Nhỏ nhất của toàn mẫu, gồm đuôi ngoài miền bin. |
| `q1` | double / null phút | Phân vị 25% R-7 trên giá trị chưa làm tròn. |
| `median` | double / null phút | Phân vị 50% R-7. |
| `q3` | double / null phút | Phân vị 75% R-7. |
| `max` | double / null phút | Lớn nhất toàn mẫu, gồm đuôi. |

R-7: x=(n−1)×p, nội suy giữa phần tử floor(x) và ceil(x) của dãy tăng. n=0 thì min/q1/median/q3/max đều null. Kiểm tra sum(bins[].n)+below_range+above_range=n=dep_n.

Box Streaming dùng min/Q1/median/Q3/max, râu min/max, **không phải Tukey whiskers lịch sử**. UI Box/Violin cần >=20 mẫu/nhóm. Violin là KDE xấp xỉ tâm bin 5 phút, bandwidth 10 phút, miền −60…240; chiều rộng chuẩn hóa mỗi nhóm, không phải raw density chính xác.

Provenance:

- m4_window_state: tính trực tiếp từ state M4.
- retained_kafka_kpi_reconciled: [job profile Kafka cũ](../spark_jobs/12_backfill_stream_distributions.py) chỉ attach khi KPI tính lại khớp document hiện hữu qua CAS. Giữ KPI/revision/ingested_at, ghi distribution_profiled_at. Khớp KPI không chứng minh khôi phục nguyên tập state/observation Spark cũ khi có late event; UI ghi rõ.
- Supplement sai bị bỏ ở reader, KPI hợp lệ vẫn đọc được. Không suy ra quartile từ trung bình.

### 2.10. Các bảng API Streaming — không phải collection mới

Endpoint /api/v1/streaming/windows trả {data,meta}.

#### 2.10.a. Chỉ tiêu và thời gian dẫn xuất

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `otp_departure` | double / null | on_time/dep_n khi dep_n>0. |
| `delay15_rate` | double / null | delayed15/dep_n, là KHỞI HÀNH trong M4 hiện tại, khác lịch sử. |
| `avg_dep_delay_pos` | double / null phút | sum_dep_delay/dep_n, tính cả mẫu sớm/0 trong mẫu số. |
| `delay_coverage_rate` | double / null | dep_n/flights; độ phủ mẫu, không phải OTP. |
| `cancel_rate` | double / null | cancelled/flights. |
| `period` | ISO UTC | Biên đầu cửa sổ series, không phải giờ bay từng chuyến. |
| `window_end` | ISO UTC trong series | Biên cuối đầy đủ; khác window_end HH:MM:SS lưu trong MongoDB. |
| `legacy` | boolean RAM | Có dùng schema cũ khi đọc không. |
| `distribution_invalid` | boolean RAM tùy lỗi | Supplement sai, không phải số chuyến hủy/record raw sai. |

| View | Đầy đủ schema/nội dung | Phạm vi |
| --- | --- | --- |
| data.totals | `flights, cancelled, diverted, dep_n, arr_n, on_time, delayed15, delayed60, sum_dep_delay, sum_arr_delay` + 5 chỉ tiêu trên | Một source/pipeline/window/scope sau bộ lọc; legacy không có có thể null. |
| data.series[] | `period, window_end` + totals từng cửa sổ; hàng gap chỉ có period và một số KPI null | Giữ khoảng không quan sát là thiếu, không thay 0. |
| data.rankings[scope][] | Document normalize/đọc + tổng/tỷ lệ của document | Scope khác all, toàn nguồn/pipeline trong cửa sổ; không mặc định áp dụng bộ lọc chiều KPI. |
| data.comparison[] | Các dòng rankings.origin_dest | Tuyến tham chiếu cửa sổ. |
| data.rows[] | `source, pipeline_id, scope, window_start_utc, window_end_utc, carrier, origin, dest, flights, dep_n, on_time, delayed15, delayed60, cancelled, diverted, sum_dep_delay, revision, ingested_at, delay_basis, legacy` nếu tồn tại | Bảng phân trang/CSV; không xuất raw observation/hash nội bộ. |
| data.windows[] | `start, end` ISO UTC | Các cửa sổ có dữ liệu của scope/bộ lọc. |
| data.catalog[] | `source, pipeline, documents` | documents là số aggregate document, không phải chuyến. |
| data.options | scope và mảng mã carrier/origin/dest áp dụng | Lựa chọn bộ lọc. |
| data.map_edges[] / map_nodes[] | Schema tuyến/node ở 1.14 | Reference origin_dest cửa sổ, thiếu tọa độ có cảnh báo. |
| data.details | `legacy_count, anchor, count_basis` | Số document cũ, biên window_end mới nhất trong tập đọc, chuỗi giải thích cách đếm. |

#### 2.10.b. Các bảng data.profile

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `hourly[].period` | HH:00 | Giờ UTC của cửa sổ quan sát. |
| `daily[].period` | YYYY-MM-DD | Ngày UTC quan sát. |
| `hourly[]/daily[].windows` | integer | Số cửa sổ flights không null. |
| `hourly[]/daily[].mean_flights` | double | TB flights/cửa sổ có quan sát, không phải tổng chuyến duy nhất. |
| `hourly[]/daily[].min_flights` | integer | Ít nhất trong một cửa sổ. |
| `hourly[]/daily[].max_flights` | integer | Nhiều nhất trong một cửa sổ. |
| `distribution` | object | Phân phối các nhóm theo bộ lọc KPI; schema dưới. |
| `carrier_distribution` | object | Cùng schema distribution, tham chiếu các hãng trong cửa sổ toàn nguồn/pipeline. |
| `hierarchy[]` | object | Đúng carrier, origin, flights, state từ scope carrier_origin; state có nhãn ngoài Mỹ/chưa xác định. |
| `carrier_timeline[]` | object | Đúng period, window_end, carrier, flights trong phạm vi scope carrier. |

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `distribution.complete` | boolean | Có ít nhất một nhóm và đủ supplement hợp lệ cho mọi nhóm. |
| `distribution.available_groups` | integer | Số nhóm có supplement. |
| `distribution.expected_groups` | integer | Số nhóm cần có. |
| `distribution.statistics[]` | object | Các chiều thực carrier/origin/dest + mọi field supplement TRỪ bins + group/provenance. |
| `distribution.statistics[].group` | string | Nhãn ghép mã chiều hoặc Tổng thể, không phải khóa MongoDB mới. |
| `distribution.statistics[].provenance` | string | Nguồn distribution_provenance của document. |
| `distribution.bins[]` | object | Chiều thực + bucket, n, group. Chưa complete thì trả [] để không vẽ histogram tổng thiếu như đầy đủ. |
| `distribution.below_range` | integer | Tổng đuôi dưới của các nhóm đã có supplement; nếu thiếu nhóm chỉ là phần đã có. |
| `distribution.above_range` | integer | Tương tự đuôi từ 240 phút. |

carrier_distribution có cùng toàn bộ key như distribution. UI tạo thêm day/hour/mean_flights/route và các nút Sunburst name/value/children từ aggregate; không phải raw field mới. ThemeRiver chỉ nối đoạn cửa sổ liên tiếp, không lấp 12 giờ thiếu. Calendar đếm độ phủ quan sát, không chứng minh mùa vụ toàn thị trường.

#### 2.10.c. Metadata API dùng chung lịch sử và Streaming

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `meta.snapshot_id` | string / null | Snapshot lịch sử; Streaming độc lập thường null. |
| `meta.source` | string | bts hoặc aviationstack/simulated. |
| `meta.pipeline` | string / null | Pipeline query. |
| `meta.scope` | string / null | Scope query. |
| `meta.fetched_at` | ISO UTC | Giờ backend tạo phản hồi, không phải giờ nguồn mới. |
| `meta.latest_ingested_at` | ISO UTC / null | Giờ sink ghi mới nhất trong tập đọc. |
| `meta.window_start / meta.window_end` | ISO UTC / null | Biên cửa sổ KPI được chọn. |
| `meta.count` | integer | Dòng phù hợp trước phân trang. |
| `meta.read` | integer | Document đã đọc trong giới hạn. |
| `meta.invalid` | integer | Document bỏ do schema/validation, không phải chuyến hủy. |
| `meta.truncated` | boolean | Chạm giới hạn đọc, không đại diện phần ngoài. |
| `meta.page / meta.page_size` | integer | Phân trang. |
| `meta.warnings` | array<string> | Cảnh báo coverage/giới hạn/tọa độ/supplement. |

Các container data chung: rows, totals, series, yearly, comparison, share, rankings, catalog, windows, map_nodes, map_edges, options, capabilities, coverage, profile, details, ingestion. Container không dùng có thể rỗng; không phải 18 collection mới. capabilities ánh xạ tên bảng sang khóa; coverage lịch sử theo 1.10.

<a id="trang-thai"></a>

### 2.11. File trạng thái và sổ ngân sách — dữ liệu vận hành

Đây là dữ liệu về process, không cộng như chuyến bay. API key không thuộc từ điển/public state/frontend.

#### 2.11.a. producer_state.json

Object ánh xạ động `<source>:<flight_key>` → `state_fingerprint` (string hash). Nhận biết nội dung đổi giữa poll, không lưu toàn bộ lịch sử observation. Prefix nguồn tách mock và thật.

#### 2.11.b. producer_status.json

Hợp nhất các trường có thể xuất hiện ở daemon và manual; trường có nhãn tùy chế độ không bắt buộc hiện ở mọi file.

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `runtime_mode` | string, daemon | Có ở scheduler nền, phân biệt budget tháng và budget process. |
| `source` | string | aviationstack hoặc simulated. |
| `target_pipeline` | string / null | Pipeline M3 cấp, API đổi tên ingestion.pipeline. |
| `pid` | integer | PID producer, không phải ID flight. |
| `started_at` | ISO UTC | Giờ process bắt đầu. |
| `state` | string | starting/polling/waiting/stopped/paused/quota_wait/blocked. |
| `pause_reason` | string / null, daemon | disabled, m4_unavailable, monthly_budget, provider_error, invalid_config, connection_error, operator_stopped theo nhánh code. |
| `polls` | integer | Số poll process hiện tại, restart về 0; khác request bền theo tháng. |
| `publish_mode` | string | Daemon snapshots; manual changes/snapshots. |
| `last_success_at` | ISO UTC / null | Poll thành công gần nhất; có thể không có thay đổi/message mới. |
| `last_attempt_at` | ISO UTC, tùy manual | Giờ thử poll. Ledger daemon có bản Unix time riêng. |
| `last_result` | object / null | Báo cáo poll 2.11.c; có thể null sau restart dù last_success_at còn lưu bền. |
| `last_error` | string / null | Lỗi rút gọn; UI chỉ nhận has_error. |
| `next_poll_at` | ISO UTC / null | Lịch có thể gọi tiếp, không phải giờ flight chắc chắn đổi trạng thái. |
| `updated_at` | ISO UTC | Heartbeat process, không phải snapshot bay mới. |
| `interval_seconds` | integer giây | Chu kỳ nguồn, cấu hình nền hiện tại 43200. |
| `requests_used` | integer | Daemon: attempt dự án/tháng UTC. Manual: attempt process. Có thể tính cả request lỗi. |
| `session_request_budget` | integer | Tên tương thích: daemon dùng cap tháng, manual dùng cap process. Không phải quota account toàn nhà cung cấp. |
| `requests_remaining` | integer | max(0, cap−used) trong phạm vi bộ đếm. |
| `budget_period` | YYYY-MM, daemon | Tháng UTC. |
| `budget_scope` | string, daemon | project_month_utc. |
| `stop_reason` | string, tùy manual | completed/operator_stopped/interrupted/poll_limit_reached/session_request_budget_exhausted theo nhánh. |
| `mode` | string, manual config | api hoặc mock. |
| `loop` | boolean, manual config | Có lặp poll. |
| `max_polls` | integer / null, manual | Cap poll. |
| `max_pages_per_poll` | integer, manual | Cap trang/poll. |
| `departure_iata` | string, manual config | Bộ lọc sân bay đi, mặc định JFK. |
| `page_limit` | string/số config | Limit từ env; last_result chuẩn hóa integer. |

| Trạng thái | Ý nghĩa |
| --- | --- |
| starting | Process khởi tạo. |
| polling | Đang poll. |
| waiting | Process còn chạy, chờ lịch, không phải đã dừng. |
| paused | Chưa gọi do cấu hình/phụ thuộc/kết nối. |
| quota_wait | Đạt budget dự án tháng, chờ kỳ/lịch hợp lệ. |
| blocked | Cần xử lý lỗi provider/quyền/cấu hình và resume có kiểm soát. |
| stopped | Process kết thúc/người vận hành dừng. |

read_status() thêm `overdue` boolean và `updated_at_utc` datetime trong RAM, không mặc định lưu file. Daemon heartbeat quá 90 giây có thể overdue; không cần đợi hết chu kỳ 12 giờ.

#### 2.11.c. last_result / log POLL

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `source` | string | Nguồn poll. |
| `observed_at` | ISO UTC | Giờ chuẩn hóa batch. |
| `publish_mode` | string | changes/snapshots. |
| `returned` | integer | Raw record trong các trang tải, trước invalid/dedup. |
| `published` | integer | Số message Kafka acknowledge. |
| `changed` | integer | Số flight_key hợp lệ duy nhất có fingerprint khác state; chuyến mới cũng tính đổi. |
| `unchanged` | integer | Số flight_key hợp lệ duy nhất không đổi; snapshots vẫn có thể gửi. |
| `invalid` | integer | Raw record không tạo identity, khác invalid document API. |
| `duplicates` | integer | Record trùng flight_key trong cùng response bị bỏ. |
| `total` | integer / null | Tổng provider báo trong pagination, không phải flight độc nhất project. |
| `fetched_pages` | integer | Trang thực tải. |
| `offset` | integer | Offset bắt đầu HTTP batch, hiện 0; không phải Kafka offset. |
| `partial` | boolean | Tải một phần total hoặc không biết total. |
| `departure_iata` | string | Sân bay lọc hoặc ALL. |
| `page_limit` | integer | Giới hạn record/trang. |

Poll hoàn thành bình thường: returned=invalid+duplicates+changed+unchanged. changes chỉ publish mẫu changed; snapshots gửi cả changed/unchanged hợp lệ. Lỗi giữa chừng không có nghĩa toàn poll đã được publish.

#### 2.11.d. automation_config.json và SQLite ledger

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `enabled` | boolean | Cho daemon gọi API khi đủ điều kiện. |
| `interval_seconds` | integer >=60 giây | Chu kỳ; hiện 43200. |
| `monthly_request_limit` | integer >=0 | Cap tháng UTC của dự án, phải dương khi enabled; cấu hình chọn 60. |
| `resume_token` | integer >=0 | Số điều khiển resume sau lỗi đã xử lý, không phải API token. |

| Bảng SQLite | Khóa | Đủ cột | Ý nghĩa |
| --- | --- | --- | --- |
| usage | period | `period TEXT`, `used INTEGER NOT NULL` | YYYY-MM UTC và số request reserve trước HTTP, used>=0; giữ khi restart. |
| settings | name | `name TEXT`, `value TEXT NOT NULL` | Key/value lịch và lỗi bền, value lưu text. |

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `settings[name=next_poll_at].value` | Chuỗi Unix seconds | Lịch cho phép gọi tiếp. |
| `settings[name=last_attempt_at].value` | Chuỗi Unix seconds | Reserve gần nhất. |
| `settings[name=last_success_at].value` | Chuỗi ISO UTC | Poll thành công gần nhất bền. |
| `settings[name=blocked_reason].value` | Chuỗi | Lỗi provider chặn; rỗng sau xử lý/resume. |
| `settings[name=blocked_token].value` | Chuỗi số | Giá trị resume_token khi chốt lỗi, so với cấu hình để resume. |

Ledger nằm trong named volume tại /var/lib/aero-producer/requests.sqlite3. .initialized là marker, file lock là quản lý quyền process, không phải bảng chuyến bay.

#### 2.11.e. m4_status.json và m4_query.json

| Trường | Kiểu / đơn vị | Giải thích và quy tắc |
| --- | --- | --- |
| `m4_status.state` | string | waiting/starting/ready/stopped của supervisor. |
| `m4_status.reason` | string / null | dependencies, driver_restart, operator_stopped hoặc null. |
| `m4_status.pid` | integer | PID supervisor. |
| `m4_status.updated_at` | ISO UTC | Heartbeat supervisor. |
| `m4_status.pipeline_id` | string | Pipeline worker. |
| `m4_status.source` | string | Nguồn worker. |
| `m4_status.database` | string | Database sink. |
| `m4_query.updated_at` | ISO UTC | Heartbeat Spark query. |
| `m4_query.pipeline_id` | string | Pipeline query. |
| `m4_query.active` | boolean | Query hoạt động; finally ghi false. |
| `m4_query.ready` | boolean, khi active | Có progress hoặc khởi tạo offsets đầu; consumer readiness, chưa chứng minh có KPI mới. |
| `m4_query.query_id` | UUID string, khi active | ID query, giữ khi phục hồi checkpoint. |
| `m4_query.run_id` | UUID string, khi active | ID lần chạy, đổi khi restart. |

Khi query dừng, file cuối có thể chỉ còn updated_at/pipeline_id/active=false.

#### 2.11.f. data.ingestion công khai trên dashboard

Đủ trường API: `source`, `pipeline` (đổi từ target_pipeline), `state`, `overdue`, `updated_at`, `last_success_at`, `next_poll_at`, `interval_seconds`, `requests_used`, `session_request_budget`, `stop_reason`, `has_error` (boolean last_error có/không), `runtime_mode`, `pause_reason`, `budget_scope`, `budget_period`. Nghĩa/kiểu theo định nghĩa trên. Không đưa API key/raw lỗi/đường dẫn secret lên UI. Ingestion có thể thuộc pipeline khác bộ lọc; UI kiểm tra source/pipeline trước khi dùng trạng thái/Gauge.

### 2.12. So sánh hai nhánh để tránh dùng nhầm trường

| Vấn đề | Lịch sử BTS / M2 | Streaming hiện tại / M4 |
| --- | --- | --- |
| Một dòng nguồn | Record chuyến BTS | Một observation, có thể lặp qua nhiều cửa sổ |
| Một dòng KPI | Khóa thời gian/hãng/sân bay/tuyến trong 13 bảng | source/pipeline/window/scope trong một collection |
| carrier | Unique reporting carrier BTS được ưu tiên | airline_iata API, không tự coi cùng hệ mã |
| on_time/delayed15/delayed60 | Delay ĐẾN arr_delay_ok | Delay KHỞI HÀNH departure_delay |
| dep_n | Không hủy và dep_delay_ok có mẫu | scheduled parse được + delay hữu hạn; trạng thái đếm độc lập |
| Tổng delay khởi hành dương | sum_dep_delay_pos | sum_dep_delay; tên/quần thể hợp lệ khác M2 |
| OTP | otp_operated=on_time/arr_n; otp_scheduled=on_time/flights | otp_departure=on_time/dep_n |
| Phân vị Box | Histogram phút nguyên, nearest-rank, râu Tukey | Giá trị thực R-7, râu min/max |
| Ngưỡng nhóm | reliable>=30 mẫu theo M2 | Box/Violin UI>=20 mẫu/nhóm |
| Thời gian | Ngày bay + HHMM địa phương | observed_at UTC để phân cửa sổ |
| Độ mới | exported_at/verified_at khác ngày bay | observed_at, ingested_at, fetched_at, updated_at là bốn mốc khác nhau |
| Cộng tổng | Không cộng year_overall với month_overall cùng tập | Không cộng all với carrier/origin; tổng nhiều window không phải chuyến vật lý duy nhất |

Ví dụ minh họa, không phải số liệu một ngày thật: lịch sử flights=100, arr_n=90, on_time=72 thì otp_operated=80%, otp_scheduled=72%. Streaming flights=10, dep_n=8, on_time=6 thì otp_departure=75%, delay_coverage_rate=80%; hai mẫu thiếu delay không tự coi đúng giờ.

**Khi schema đổi:** cập nhật notebook/contract/manifest hoặc version event/storage, rồi cập nhật tài liệu. Nguồn kiểm tra cuối cho lịch sử là tables[].spark_schema của đúng snapshot; nguồn Streaming là normalizer, EVENT_SCHEMA, normalize_record và distribution contract của đúng pipeline.

Liên quan: [chạy toàn project](../../HUONG_DAN_CHAY_TOAN_BO_M1_M2_M5_M3_M4.md), [Streaming và chart theo PDF](../../serving-layer/doc_guide/STREAMING_CHARTS_THEO_PDF.md), [thu thập nền](../../streaming-layer/BACKGROUND_STREAMING.md).
