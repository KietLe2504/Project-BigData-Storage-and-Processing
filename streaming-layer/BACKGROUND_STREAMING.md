# Streaming tự động bằng Docker: M3 → M4 → M5

Cập nhật 30/11/2026. Chế độ chạy nền dành cho AviationStack thật, pipeline
`m4-flight-snapshots-1m-v1`, database `aero_m5`. M3 và M4 chạy trong hai container riêng,
không cần giữ terminal producer/Spark mở.

## 1. Cách hoạt động

```text
Docker Desktop / Docker Engine đang chạy
   ├─ aero-m3-producer: đọc lịch, kiểm tra M4, gọi AviationStack, gửi Kafka
   ├─ aero-kafka: giữ observation
   ├─ aero-m4-worker: chờ HDFS/Kafka/Mongo, chạy Spark, giữ checkpoint cũ
   └─ MongoDB → FastAPI → React :3000/streaming
```

M3 lấy snapshot thật của một trang API, filter/limit từ `.env` hiện có (mặc định JFK,
25 bản ghi). Mỗi lần gọi mới có `observed_at` mới; không phát lại response cache để giả live.
M4 dùng cửa sổ 1 phút và trigger 10 giây. UI đọc dữ liệu mỗi 10 giây.
Số chuyến có thể giữ nguyên giữa các lần gọi, và API có thể trả về rỗng.

Profile người dùng đã chọn: **tối đa 60 request cho dự án trong một tháng UTC,
chu kỳ 43.200 giây = 12 giờ**. Một tháng 31 ngày có thể cần 62 lần nếu cứ 12 giờ/lần;
bộ đếm sẽ chặn tại 60 và chờ tháng sau. Cửa sổ 1 phút không có nghĩa API được gọi mỗi phút.

Đây là budget của dịch vụ chạy nền này, không phải số dư quota tài khoản AviationStack.
Các lần gọi trước khi chuyển sang daemon, hoặc từ ứng dụng khác, không nằm trong ledger.
Chọn budget không vượt số request còn lại trên Usage Summary của tài khoản.

## 2. Chuẩn bị một lần

- Docker Desktop dùng Linux containers; dữ liệu M1/M2 và MongoDB hiện có được giữ nguyên.
- `streaming-layer/.env` có API key thật. Key được cấp riêng cho producer bằng Docker secret
  đọc từ file local; không copy vào image, không gửi đến frontend.
- Nếu query M4/producer thủ công đang chạy, dừng chúng trước. Script sẽ phát hiện query cũ
  trong `aero-spark` và từ chối chạy trùng; không xóa checkpoint.
- Cần mạng để build image lần đầu. Kafka connector Spark 3.5.3 được tải vào image khi build.
  Lần restart thông thường dùng connector đã có.

PowerShell tại root repo:

```powershell
Set-Location 'F:\Project-BigData-Storage-and-Processing'
powershell -NoProfile -ExecutionPolicy Bypass `
  -File .\streaming-layer\start_background_streaming.ps1 `
  -EnableApi -MonthlyRequests 60 -IntervalSeconds 43200
```

Script khởi động NameNode/DataNode, MongoDB/API/web, Kafka, M4 và producer; tự xác định
network của NameNode và kết nối MongoDB vào đó với alias `mongo` nếu cần. M4 chờ HDFS
thoát safe mode và có DataNode; không ép `safemode leave` hoặc xóa dữ liệu.
M3 chỉ gọi API khi M4 đã khởi tạo offset và có heartbeat sẵn sàng.

Sau khi hoàn tất, đóng terminal được. Mở http://localhost:3000/streaming, chọn
AviationStack, pipeline `m4-flight-snapshots-1m-v1`, bật **Theo cửa sổ mới nhất**.
Muốn chỉ chuẩn bị dịch vụ mà chưa gọi API, chạy script không có `-EnableApi` trên cấu hình mới;
file mẫu có `enabled: false`, budget 0. Script không tự tắt cấu hình đã được bật trước đó.

Nếu network hoặc database khác mặc định, truyền `-BatchNetwork` / `-Database` khi khởi động.
Các lệnh Compose thủ công sau đó cần dùng cùng `AERO_BATCH_NETWORK` / `M5_DATABASE`.

## 3. Những lần sử dụng sau

- Khi Docker đang chạy, các container chạy nền và tự phục hồi khi tiến trình bị thoát.
- Trong Docker Desktop, bật **Start Docker Desktop when you sign in** nếu muốn Docker chạy
  sau đăng nhập Windows. Đây là thiết lập người dùng thực hiện một lần; script không sửa Windows.
- Sau khi Docker khởi động lại, policy `unless-stopped` cho phép các container chưa bị dừng
  thủ công chạy lại. M4 tự chờ các phụ thuộc; M3 tự chờ M4.
- Khi đã bấm Stop container hoặc dùng script dừng, chúng giữ trạng thái dừng. Nhấp đúp
  **START_STREAMING.cmd** ở root project để khởi động lại stack; lịch và bộ đếm được giữ nguyên.
- Máy tính cần bật, không sleep và có mạng. Muốn cập nhật khi máy cá nhân tắt cần chạy stack
  trên máy chủ luôn hoạt động.

Nguồn: [Docker restart policy](https://docs.docker.com/engine/containers/start-containers-automatically/),
[Compose readiness](https://docs.docker.com/compose/how-tos/startup-order/).
Healthcheck báo sức khỏe; Docker restart policy xử lý tiến trình thoát. Worker tự giám sát
và chạy lại Spark driver khi driver kết thúc; không dựa vào việc unhealthy sẽ tự restart.

## 4. Tạm dừng, bật lại, đổi lịch

Những lệnh này chỉ sửa cấu hình local và được daemon đọc lại khoảng 10 giây/lần;
không cần giữ terminal sau khi chạy.

```powershell
# Tạm dừng gọi API, vẫn giữ các container và dữ liệu:
.\streaming-layer\configure_background_streaming.ps1 -DisableApi

# Bật lại với budget đã chọn:
.\streaming-layer\configure_background_streaming.ps1 `
  -EnableApi -MonthlyRequests 60 -IntervalSeconds 43200

# Dừng cả producer và M4, giữ Kafka/HDFS/MongoDB và ledger:
.\streaming-layer\stop_background_streaming.ps1
```

Có thể sửa `streaming-layer/state/automation_config.json` bằng editor, không chứa API key:

```json
{
  "enabled": true,
  "interval_seconds": 43200,
  "monthly_request_limit": 60,
  "resume_token": 0
}
```

`enabled` là boolean, interval tối thiểu 60 giây, monthly limit phải dương khi bật.
Config sai thì producer không gọi API và dashboard hiển thị cần kiểm tra.
Đổi interval/budget hoặc restart không xóa lịch tiếp theo đã được lưu. Khoảng chờ hiện tại
được giữ; interval mới áp dụng khi đặt lịch cho lần gọi tiếp theo. Hạ budget thấp hơn số đã
dùng sẽ tạm ngừng gọi đến tháng sau.

Với budget 60/tháng, chọn 60 giây/lần chỉ chạy được khoảng một giờ trước khi chạm giới hạn;
không thể duy trì dữ liệu thật cập nhật theo phút suốt tháng bằng mức request này.

## 5. Bộ đếm bền vững và xử lý lỗi

- SQLite trong named volume `aero-streaming_producer_ledger` (prefix theo Compose project).
- Trước mỗi lần gọi HTTP, commit đồng thời request đã dùng và thời gian gọi tiếp theo;
  request lỗi vẫn tính theo cách bảo thủ. Không gọi API để tính quota.
- Một trang/poll, không tự tăng phân trang, không retry HTTP liên tục khi restart.
- Khởi động lại / rebuild / tạo lại container giữ named volume nên không reset budget/lịch.
- Tách đếm theo **tháng lịch UTC**. Tháng mới có budget dự án mới, nhưng vẫn giữ khoảng chờ
  từ lần gọi trước; không thực hiện bù những lần đã bỏ lỡ khi máy tắt.
- M3 kiểm tra M4 trước khi gọi nguồn; tạo kết nối Kafka mới cho mỗi poll để xử lý việc
  broker đã restart hoặc đổi IP trong khoảng chờ dài.
- Lỗi mạng tạm thời dùng backoff được lưu. Lỗi key/quota/quyền API làm dịch vụ bị block;
  restart không tự xóa block, tránh tiếp tục tiêu request khi nguyên nhân chưa được xử lý.
- Ledger bị mất trong volume đã khởi tạo hoặc không đọc được: dừng gọi API, hiển thị lỗi;
  không tự reset về 0. Cần khôi phục volume/ledger trước khi chạy tiếp.
- Không dùng `down -v`, xóa volume ledger hoặc xóa checkpoint để xử lý trạng thái chờ.

Sau khi đã sửa nguyên nhân lỗi API, xác nhận cho phép thử lại:

```powershell
.\streaming-layer\configure_background_streaming.ps1 -ResumeAfterError
```

Nếu đổi key/filter/limit trong `.env`, tạo lại producer để cập nhật secret/env;
ledger vẫn giữ nguyên:

```powershell
docker compose -f .\streaming-layer\compose.yml `
  -f .\streaming-layer\compose.background.yml up -d --force-recreate producer
```

## 6. Kiểm tra trạng thái

```powershell
docker compose -f .\streaming-layer\compose.yml `
  -f .\streaming-layer\compose.background.yml ps

docker compose -f .\streaming-layer\compose.yml `
  -f .\streaming-layer\compose.background.yml logs --tail 80 producer m4-worker
```

Docker Desktop cũng hiển thị hai container `aero-m3-producer` và `aero-m4-worker`.
Dashboard → Streaming → Chất lượng dữ liệu / Thiết lập hiển thị request dự án theo tháng,
chu kỳ và lần lấy tiếp. Nhãn trạng thái phân biệt:

| Trạng thái | Ý nghĩa |
|---|---|
| Thu thập định kỳ · chờ lịch | Daemon đang hoạt động, lần gọi sau chưa đến hạn |
| Đã tạm dừng thu thập tự động | `enabled: false` |
| Đang chờ M4 sẵn sàng | Worker chưa sẵn sàng hoặc heartbeat quá cũ |
| Đã đạt giới hạn request tháng | Chờ tháng UTC tiếp theo |
| Cần kiểm tra cấu hình/API | Lỗi cấu hình, ledger hoặc lỗi API cần xử lý |
| Nguồn thu thập quá hạn | Daemon không có heartbeat mới quá 90 giây |

Trạng thái dịch vụ và thời gian aggregate là hai thông tin riêng. API trả rỗng hoặc
không có record hợp lệ thì có thể lấy nguồn thành công nhưng chưa có cửa sổ aggregate mới.

## 7. Kiểm thử đã bổ sung

- Unit tests `streaming-layer/tests/test_background_automation.py`: restart giữ lịch/budget,
  giới hạn tháng, rollover UTC, lỗi API, cấu hình sai, guard trùng producer, readiness.
- API / ingestion tests kiểm tra telemetry allowlist và heartbeat daemon.
- Browser tests `background-status.spec.ts` dùng response bị chặn ở trình duyệt để kiểm tra
  các trạng thái tạm dừng / chờ quota; không ghi fixture vào MongoDB phục vụ.
- `serving-layer/scripts/smoke_background_streaming.py` tạo topic, database, checkpoint,
  state và ledger riêng; phát đúng hai observation `source=simulated`, kiểm tra 15 aggregate
  theo tám grouping sets, restart producer giữ lịch, restart M4 giữ checkpoint, rồi dọn
  tài nguyên test. Không gọi AviationStack.
- Bằng chứng: `serving-layer/evidence/background_streaming/`.

Các script manual cũ vẫn giữ cho thao tác phát triển khi daemon đã dừng. Không mở thêm query
cùng checkpoint hoặc producer thủ công song song với dịch vụ chạy nền.
