# AviationStack thật: cập nhật định kỳ từ M3 đến dashboard M5

Ảnh tài khoản ngày 29/11/2026: Free, 100 request/tháng, đã dùng 2. Đây là số
ở thời điểm chụp, không phải quota được code tự truy vấn. Profile dưới dùng tối
đa 15 request một phiên, một trang/lần và không mua/nâng cấp gói.

## Vì sao trước đây chỉ có hai cột 25 và 1?

Client chỉ lấy trang đầu, departure JFK, limit 25. Producer cũ chỉ phát những
chuyến đổi fingerprint; mặc định gọi một lần, hoặc 12 giờ/lần với --loop.
Do đó số 1 trong cửa sổ là một chuyến có update, không phải toàn bộ chuyến đang
bay. 116 document MongoDB là nhiều cấp grouping, không phải 116 chuyến riêng.

Producer mới có hai chế độ:

- `changes`: chỉ phát observation khi thông tin thay đổi, giữ tương thích chế độ cũ.
- `snapshots`: sau MỖI lần gọi API thật, phát các chuyến trả về dù status/delay
  không đổi. Mỗi observation có observed_at mới; state_changed cho biết có đổi
  thông tin thực sự hay không. Không phát lại response đã cache để giả dữ liệu mới.

## 1. Kiểm tra hạ tầng và build UI mới

PowerShell tại root project:

```powershell
Set-Location 'F:\Project-BigData-Storage-and-Processing'
docker compose -f .\batch-layer\docker-compose.yml up -d
docker compose -f .\streaming-layer\compose.yml up -d kafka
docker compose -f .\serving-layer\compose.yml up -d --build --wait mongo dashboard
```

Không chạy lại ETL/EDA. MongoDB/HDFS/Kafka volumes giữ nguyên. Dashboard mount
chỉ đọc file trạng thái M3; không mount .env hay API key vào dashboard.

## 2. Đổi sang pipeline cửa sổ một phút

Dừng query cũ nếu nó đang chạy. Script chỉ gửi SIGTERM đến đúng Spark driver
M4 có pipeline ID được chỉ định, không xóa checkpoint hoặc dữ liệu:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\serving-layer\scripts\stop_m4.ps1 -PipelineId m4-flight-status-v1
```

Terminal B, giữ mở:

```powershell
Set-Location 'F:\Project-BigData-Storage-and-Processing'
powershell -NoProfile -ExecutionPolicy Bypass -File .\serving-layer\scripts\start_m4.ps1 -InstallDependencies -PipelineId m4-flight-snapshots-1m-v1 -Checkpoint hdfs://namenode:9000/aero/checkpoints/m4/flight-snapshots-1m-v1 -WindowDuration '1 minute' -StartingOffsets latest
```

Chờ M4_STARTED và query sẵn sàng trước khi gọi API. Pipeline/checkpoint RIÊNG
vì đã đổi window 5 phút thành 1 phút. `latest` chỉ áp dụng cho lần tạo query;
restart dùng lại offset từ checkpoint. Không xóa checkpoint cũ để ép replay.
Script từ chối nếu vẫn có query M4 đang chạy trong cùng Spark container.

## 3. Kiểm tra kế hoạch không tiêu quota

Terminal A:

```powershell
Set-Location 'F:\Project-BigData-Storage-and-Processing'
powershell -NoProfile -ExecutionPolicy Bypass -File .\streaming-layer\start_live_api.ps1 -PlanOnly
```

Kỳ vọng snapshots, 60 giây, tối đa 15 poll/request, một trang, JFK, 25 record/trang.
PlanOnly không gọi Kafka/API và không tạo state. Cài dependencies bằng
`.\streaming-layer\.venv\Scripts\python.exe -m pip install -r .\streaming-layer\requirements.txt`
nếu môi trường thiếu gói.

## 4. Chạy demo dữ liệu thật

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\streaming-layer\start_live_api.ps1
```

Gọi đầu tiên ngay khi chạy, rồi nghỉ 60 giây SAU khi xử lý mỗi poll. Tối đa 15
poll/request; kết thúc sau khoảng 14 phút cộng thời gian API/Kafka. Một phiên
đủ 15 request dùng tối đa 15 trong số quota còn lại; chi tiêu ở app khác không
được code theo dõi. Budget tính cả request lỗi theo cách bảo thủ. Lỗi key/quota/
quyền endpoint sẽ dừng; không tự restart để thử liên tục. Ctrl+C dừng sớm.

Không khởi động lại script nhiều lần vì mỗi lần tạo một budget phiên mới.
Kiểm tra Usage Summary thực tế trước mỗi phiên. Khóa trạng thái của hệ điều hành
ngăn hai producer của repo chạy đồng thời; khóa tự nhả khi tiến trình kết thúc.

## 5. Xem web cập nhật

Mở http://localhost:8501 → Streaming → AviationStack → pipeline
`m4-flight-snapshots-1m-v1`. Giữ **Tự theo cửa sổ mới nhất** bật.

- API INGESTION: lần gọi thành công, số record trả về/gửi Kafka, số chuyến đổi
  thông tin, lần poll tiếp, request dùng/còn trong PHIÊN.
- UI refresh 10 giây, M4 trigger 10 giây; producer gọi API khoảng 60 giây/lần.
  Dữ liệu nguồn có thể chậm hơn; không hứa máy bay đổi trạng thái mỗi phút.
- Mỗi lần API trả dữ liệu có thể tạo một điểm cửa sổ mới. Số chuyến/delay có thể
  giữ nguyên vì thực tế không thay đổi. Thiếu delay vẫn là thiếu, không điền 0.
- Đếm flight_key trong source/window/group. Không cộng 15 cửa sổ thành số
  chuyến vật lý phân biệt. Đây là mẫu theo filter/trang, không phải toàn nước Mỹ.
- Tắt theo dõi tự động để chọn xem lại một cửa sổ cũ.
- Khi producer tự dừng, UI báo rõ và dữ liệu đã nhận vẫn xem được.

Kiểm tra MongoDB:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\serving-layer\scripts\verify_streaming.ps1 -PipelineId m4-flight-snapshots-1m-v1
```

## 6. Thay đổi phạm vi và tần suất

```powershell
# Một phiên 10 lần lấy, 2 phút/lần, một trang, tối đa 10 request:
powershell -NoProfile -ExecutionPolicy Bypass -File .\streaming-layer\start_live_api.ps1 -IntervalSeconds 120 -MaxPolls 10 -MaxRequests 10
```

`-PageLimit` tối đa 100 theo client; quyền và giới hạn thực tế do gói API quyết
định. `-MaxPages` tăng số trang và chi phí request; không mặc định lấy hết dữ
liệu. Mỗi trang là một lần gọi. Khi budget gần hết, chỉ lấy số trang còn trong
budget. API có thể không trả thêm chuyến phù hợp dù tăng limit.

Một request/phút suốt 30 ngày cần 43.200 request (chưa tính phân trang), vượt
rất xa gói Free 100. Giữ gói Free thì chọn demo ngắn hoặc lịch thưa; muốn chạy
nhanh suốt tháng cần gói/quota phù hợp. Không có thay đổi UI nào tạo thêm dữ
liệu thật khi nguồn không được gọi.

## 7. Kiểm thử không tiêu API quota

```powershell
Set-Location 'F:\Project-BigData-Storage-and-Processing\streaming-layer'
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

Tests mock HTTP/Kafka, kiểm tra snapshot/changes, pagination/budget, lỗi 429,
không lộ key, giới hạn poll, dừng Ctrl+C, khóa producer và dry-run. Fixture chỉ
ở test, không ghi vào Kafka/MongoDB phục vụ.
