# M5 — Chạy dashboard lịch sử và streaming thật sau khi cập nhật code

Ngày cập nhật: 29/11/2026. Windows PowerShell, Docker Desktop/Linux containers.
Code mới có writer chung M4/M5, schema v2, truy vấn UTC và dashboard Streaming.
Không tự tạo dữ liệu khi MongoDB trống. Chỉ mở các trang lịch sử khi đã nạp output M2.

**Cập nhật API mỗi phút:** xem [runbook snapshot AviationStack](../../streaming-layer/LIVE_AVIATIONSTACK.md).
Gói Free chỉ phù hợp demo ngắn ở nhịp này; vòng lặp mới yêu cầu budget request rõ.

## 1. Chuẩn bị

Trong PowerShell mới:

```powershell
Set-Location 'F:\Project-BigData-Storage-and-Processing'
docker version
```

Giữ mount `../serving-layer:/opt/serving-layer:ro` trong service Spark.
Nếu mount chưa tồn tại, thêm rồi recreate riêng Spark sau khi dừng mọi job của nó.
Không xóa HDFS/Kafka/Mongo volumes hay checkpoint. Nếu một M4 cũ đang chạy,
dừng nó trước khi khởi động bản mới; script mới kiểm tra và từ chối chạy trùng.
Code không thay đổi cấu trúc stateful aggregation của Spark: thay đổi chỉ ở
metric driver và sink, nên dùng lại checkpoint đúng pipeline.

## 2. Hoàn tất các trang lịch sử M5

Script tự tìm snapshot M2 hoàn tất mới nhất và supplement khớp SHA-256 của bảng
tuyến; hoặc truyền rõ đường dẫn. Chỉ dùng dữ liệu export thật đã có trên máy.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\serving-layer\scripts\complete_m5.ps1
```

Script build lại image M5, start Mongo/dashboard, check input, load, verify và
load supplement nếu tìm được. Khi chưa có export M2, phải hoàn thành ETL/EDA/
script 09 và 10 theo guide tổng hợp; script không bịa dữ liệu thay thế.
Nếu thiếu supplement, các trang lịch sử vẫn dùng 20 bảng; chi tiết hãng trên
tuyến cần nạp supplement để hoàn tất. Không coi cảnh báo thiếu supplement là
đã hoàn thành mọi chức năng bản đồ.

Mở http://localhost:8501. Các trang lịch sử gồm tổng quan, mùa vụ/giờ,
hãng, sân bay, tuyến/bản đồ/Sankey, danh mục, box-plot và dữ liệu vận hành.
CSV giữ tỷ lệ gốc 0–1; bảng trên UI hiển thị phần trăm.

## 3. Start hạ tầng streaming còn đang dừng

```powershell
docker compose -f .\batch-layer\docker-compose.yml up -d
$env:AERO_BATCH_NETWORK = 'batch-layer_default'
docker compose -f .\streaming-layer\compose.yml up -d kafka
```

Nếu network batch có tên khác, lấy đúng tên từ `docker inspect aero-spark`.
Chờ NameNode safe mode OFF và Kafka sẵn sàng. Không chạy notebook/ETL đồng
thời M4 khi Docker thiếu RAM. Script M4 cần topic flight-realtime đã có.

## 4. Start M4 live trong terminal riêng

```powershell
Set-Location 'F:\Project-BigData-Storage-and-Processing'
powershell -NoProfile -ExecutionPolicy Bypass -File .\serving-layer\scripts\start_m4.ps1 -InstallDependencies
```

Script kiểm tra services, tìm network chung Spark/NameNode, nối Kafka/Mongo nếu
cần, kiểm tra mount/package/contract, kiểm tra HDFS/topic và từ chối chạy nếu
phát hiện M4 cũ. `-InstallDependencies` chỉ cài PyMongo khi còn thiếu trong Spark.
Mặc định source=aviationstack, database=aero_m5, pipeline=m4-flight-status-v1,
checkpoint=/aero/checkpoints/m4/flight-status-v1. Có thể truyền -Database,
-PipelineId, -Checkpoint, -BatchNetwork để khớp cấu hình đang dùng.

Giữ terminal mở. Cần M4_STARTED rồi M4_WINDOW. Script không gọi AviationStack;
nếu Kafka đã giữ 25 message API trước đó, chưa cần tiêu thụ quota thêm.
Chỉ đổi biến môi trường không tự đổi query cũ: phải stop và khởi chạy job mới.

## 5. Kiểm tra output trong terminal khác

```powershell
Set-Location 'F:\Project-BigData-Storage-and-Processing'
powershell -NoProfile -ExecutionPolicy Bypass -File .\serving-layer\scripts\verify_streaming.ps1
```

Cần valid_aggregate_documents > 0 và query.invalid = 0. Report và JSONL nằm ở
`serving-layer/evidence/streaming_report.json` và `streaming_windows.jsonl`.
Đây là evidence của dữ liệu đang có, chưa chứng minh nguồn API đang poll liên tục.

Nếu dashboard vẫn trống, dùng chẩn đoán từ Spark (không in key):

```powershell
docker exec -u root -e PYTHONPATH=/opt/serving-layer -e M5_MONGO_URI=mongodb://mongo:27017 -e M5_DATABASE=aero_m5 aero-spark python3 -m m5.stream_health --source aviationstack --pipeline m4-flight-status-v1 --processes
```

Phân biệt: không có message API trong Kafka; M4 dừng/lỗi; query còn source
simulated; checkpoint đã đi qua data; hoặc dashboard đọc sai database.
Không xóa checkpoint để ép replay. Nếu cần một lần backfill có chủ đích,
chạy pipeline/checkpoint RIÊNG và ghi rõ dữ liệu đọc lại, không giả là API mới.

## 6. Mở Streaming

http://localhost:8501 → Streaming. Chọn source AviationStack và đúng pipeline.
Mặc định bật Tự theo cửa sổ mới nhất; tắt để chọn Cửa sổ chi tiết và xem các quan sát trước đó.
Có KPI cửa sổ đang chọn, diện tích lưu lượng, đường mức trễ, donut dep_n,
xếp hạng hãng/sân bay, Sankey, heatmap và bảng/CSV có bộ lọc.

- Thẻ KPI chỉ tính một cửa sổ và cấp tổng hợp; không cộng các grouping chồng lấn.
- Cửa sổ thiếu giữ khoảng trống, không điền 0 hay tạo chuyến bay giả.
- Nguồn mock được gắn nhãn rõ. Dữ liệu legacy được đọc tương thích, không xóa.
- API quan sát một mẫu chuyến, không phải toàn bộ chuyến bay Hoa Kỳ.
- Refresh UI 10 giây khác với tần suất gọi API. Ngày/giờ và ingestion time hiển thị UTC.
- Giới hạn đọc 20.000 documents có cảnh báo; không tuyên bố là toàn bộ lịch sử.

## 7. Khi thực sự cần thêm observations API

Chỉ sau khi Kafka/M4 đã sẵn sàng và kiểm tra quota tài khoản:

```powershell
Set-Location 'F:\Project-BigData-Storage-and-Processing\streaming-layer'
$env:KAFKA_BOOTSTRAP_SERVERS = '127.0.0.1:29092'
.\.venv\Scripts\python.exe producer.py --mode api
```

Key giữ trong `.env`; không gửi key lên chat/Git. Mặc định một poll, chỉ trang
đầu, limit theo .env. Published=0 có thể vì không đổi/rỗng/invalid, không phải
bằng chứng Kafka lỗi. Không bật polling nhanh chỉ để giữ UI trông mới.

Nếu muốn tiếp tục thu thập định kỳ, giữ M4 đang chạy và dùng terminal M3 riêng:

```powershell
$env:POLL_INTERVAL_SECONDS = '43200'  # 12 giờ; điều chỉnh theo quota thực tế
.\.venv\Scripts\python.exe producer.py --mode api --loop --max-requests 60
```

Lệnh loop gọi API ngay khi khởi động rồi đợi giữa các lần poll. Trong lượt nghiệm thu
M5 này chưa bật loop hoặc gọi thêm API: đã dùng observations API giữ trong Kafka.
Một poll không đổi có thể không phát message. Muốn số liệu mới phải có observation
mới từ M3, không chỉ refresh trình duyệt.

## 8. Mock riêng và dashboard 8502

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\serving-layer\scripts\start_m4.ps1 -Source simulated -InstallDependencies
```

Không chạy nếu job M4 khác còn trong cùng Spark container. Database mặc định
là aero_m4_test, pipeline/checkpoint mock riêng. Dashboard thử:

```powershell
docker compose -f .\serving-layer\compose.yml run --rm --no-deps -p 127.0.0.1:8502:8501 -e M5_DATABASE=aero_m4_test dashboard
```

Mở http://localhost:8502. Các trang lịch sử trống ở DB thử khi chưa có M2 là
đúng; quay 8501 để xem dữ liệu lịch sử đã nạp trong aero_m5.

## 9. Kiểm thử và giới hạn nghiệm thu

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\serving-layer\scripts\test_m5.ps1
```

Tests chạy trong container dùng database ngẫu nhiên aero_m5_test_*; không seed
fixture vào DB phục vụ. Test coverage gồm contract, replay/revision/conflict,
UTC/midnight, legacy, mẫu số dep_n, source/scope isolation, gap/visuals,
UI streaming không cần historical snapshot và các trang lịch sử.

M4 giữ nguyên state/window semantics. HDFS hiện có checkpoint, chưa có event
sink chuẩn hóa; đó là công việc M4 riêng. Không tuyên bố exactly-once end-to-end.
M5 hoàn thành chức năng khi input thực → M4 → MongoDB → UI có evidence, các
kiểm thử phù hợp đạt và giới hạn nguồn/refresh/polling được trình bày đúng.
