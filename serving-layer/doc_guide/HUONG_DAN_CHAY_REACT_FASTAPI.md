# AERO M5 — React, FastAPI và MongoDB

Ngày cập nhật: 30/11/2026. Các lệnh dưới chạy bằng Windows PowerShell tại root repo.

Bản mới đọc dữ liệu thật đang có trong MongoDB. Không cần tải lại CSV, chạy lại M1/M2,
nạp lại snapshot hoặc gọi AviationStack chỉ để đổi giao diện.

## 1. Kiến trúc và phạm vi

```text
BTS → HDFS → M2 → MongoDB ──────────────────────────┐
AviationStack → M3 → Kafka → M4 → MongoDB ──────────┤
                                                 v
                              FastAPI :8000 → Nginx / React :3000
                              Streamlit :8501 được giữ để đối chiếu
```

Frontend: React/TypeScript/Vite, Tailwind, các component theo shadcn/ui + Radix,
TanStack Query, ECharts, deck.gl, Phosphor. Backend chỉ đọc, tái sử dụng các module
Python M5; không import `app.py`. PyMongo đồng bộ chạy trong endpoint `def` của FastAPI.

| Trang cũ → React | Nguồn / grain | API | Chức năng chính |
|---|---|---|---|
| Tổng quan → `/overview` | `kpi_month_overall` | `/api/v1/historical/overview` | KPI có trọng số, lưu lượng, cơ cấu đến, diễn biến đúng giờ |
| Thời gian → `/time` | ngày, tháng lịch, ngày/tháng, giờ | `/api/v1/historical/time?grain=...` | ngày + TB 7 ngày, seasonality, heatmap, polar 24h |
| Hãng → `/airlines` | `kpi_month_carrier` | `/api/v1/historical/airlines` | ranking, bubble, treemap, diễn biến năm |
| Sân bay → `/airports` | `kpi_month_origin` | `/api/v1/historical/airports` | ranking, bubble, treemap, diễn biến năm |
| Tuyến → `/routes` | `kpi_year_route`, một năm | `/api/v1/historical/routes` | deck.gl 2D/3D, Sankey, lưu lượng, độ trễ |
| Danh mục → `/directory` | carrier/month, year/route, reference, supplement | `/api/v1/historical/directory` | hồ sơ, điểm đến, mạng sân bay, cặp và chiều, hãng trên tuyến |
| Phân phối → `/distributions` | 7 grain `box_*` | `/api/v1/historical/distributions` | box plot, Q1/median/Q3, ngoại lệ |
| Streaming → `/streaming` | `stream_window_kpi` | `/api/v1/streaming/windows`, `catalog`, `status` | KPI cửa sổ, timeline, delay, ranking, mạng tuyến, telemetry |
| Vận hành → `/status` | manifest published và telemetry M3 | `/api/v1/historical/status` | inventory, coverage, snapshot, trạng thái nguồn |

`api/service.py` sở hữu việc đọc có giới hạn, tổng hợp, phân trang và DTO trình bày.
`m5/metrics.py`, `m5/stream_data.py`, reference/directory/route helpers được dùng lại.
Writer, checkpoint, offset, M1–M4 và dữ liệu raw không thay đổi.

Streaming có bảy góc nhìn với 22 panel biểu đồ và bản đồ. Xem [Streaming Explorer](STREAMING_EXPLORER.md) để dùng các điều khiển, đọc phạm vi và công thức đúng.

Trang **Phân tích nâng cao** tại `/visualizations` bổ sung các chart family trong PDF,
bản đồ 50 bang + DC, Hexagon 3D và profiling từ HDFS. Xem
[Hướng dẫn bản đồ bang và các chart theo PDF](CHARTS_THEO_PDF_VA_BAN_DO_BANG.md)
để đọc dữ liệu, phạm vi, cách cập nhật supplement và monitoring.

## 2. Chuẩn bị

- Docker Desktop đang chạy Linux containers, Docker Compose sẵn có.
- Dùng đúng repo và Compose project `aero-serving` hiện có.
- Muốn xem lịch sử: đã có snapshot M2 được publish trong `aero_m5`.
- Muốn xem Streaming: M4 đã ghi aggregate. Chưa có thì trang hiển thị trạng thái chờ,
  không tạo mẫu giả.
- Chạy Docker không đòi hỏi cài Node hoặc Python trên máy host.
- Phát triển frontend/kiểm thử trình duyệt cần Node >=22.12; đã kiểm tra với 24.15.0.
- Phát triển API host dùng Python 3.12. Không tự cài công cụ hệ thống qua script.

```powershell
$AeroProject = 'F:\Project-BigData-Storage-and-Processing'
Set-Location $AeroProject
docker version
docker compose -f .\serving-layer\compose.yml ps
```

Nếu Docker báo thiếu `dockerDesktopLinuxEngine`, mở Docker Desktop rồi chờ engine sẵn sàng.
Không dùng `down -v`, xóa checkpoint hoặc đổi tên project để xử lý lỗi này.

## 3. Build và mở web mới

```powershell
Set-Location $AeroProject
powershell -NoProfile -ExecutionPolicy Bypass -File .\serving-layer\scripts\start_web.ps1
if ($LASTEXITCODE -ne 0) { throw 'Khoi dong web that bai; doc log truoc khi tiep tuc.' }
Start-Process 'http://localhost:3000'
```

Hoặc dùng trực tiếp:

```powershell
docker compose -f .\serving-layer\compose.yml -f .\serving-layer\compose.web.yml config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Compose web khong hop le.' }
docker compose -f .\serving-layer\compose.yml -f .\serving-layer\compose.web.yml up -d --build --wait --wait-timeout 180 api web
if ($LASTEXITCODE -ne 0) { throw 'Build/start web that bai.' }
```

- Dashboard mới: http://localhost:3000
- API docs: http://localhost:8000/docs
- API readiness: http://localhost:8000/api/v1/ready
- Dashboard đối chiếu: http://localhost:8501 (nếu service `dashboard` đang chạy).

Override Compose sử dụng Mongo service và volume của file gốc. Không chạy nó như
một Compose độc lập. Không dùng `-p` khác khi muốn đọc kho hiện có.

## 4. Biến môi trường và mạng

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `M5_DATABASE` | `aero_m5` | Database dùng chung với M5 hiện có |
| `M5_API_PORT` | `8000` | Cổng API publish trên loopback |
| `M5_WEB_PORT` | `3000` | Cổng web publish trên loopback |
| `M5_MONGO_URI` | `mongodb://mongo:27017` trong container | Chỉ backend sử dụng |
| `M5_INGESTION_STATUS_PATH` | `/app/m3-state/producer_status.json` | Telemetry được mount read-only |

Ví dụ khi cổng 3000 đã bận:

```powershell
$env:M5_WEB_PORT = '3001'
docker compose -f .\serving-layer\compose.yml -f .\serving-layer\compose.web.yml up -d web
Start-Process 'http://localhost:3001'
```

Frontend gọi `/api/v1` cùng origin qua Nginx. Không có API key hoặc URI MongoDB
trong bundle. Nginx phục vụ static build, hỗ trợ reload đường dẫn SPA và proxy API.
Basemap Natural Earth được đóng gói cục bộ; không cần token bản đồ trả phí.

## 5. Kiểm tra dữ liệu và xem log

```powershell
docker compose -f .\serving-layer\compose.yml -f .\serving-layer\compose.web.yml ps
Invoke-RestMethod 'http://localhost:8000/api/v1/ready'
$Meta = Invoke-RestMethod 'http://localhost:8000/api/v1/metadata'
$Meta.meta.snapshot_id
$Meta.data.coverage
$Meta.data.catalog
docker compose -f .\serving-layer\compose.yml -f .\serving-layer\compose.web.yml logs --tail=100 api web
```

Khi kho thật trống, dùng guide nạp M2 hiện có:
[Hướng dẫn M5 từ đầu](HUONG_DAN_CHAY_TU_DAU_DEN_OUTPUT_M5.md).
Khi chỉ thiếu Streaming, đọc [runbook M3](../../streaming-layer/LIVE_AVIATIONSTACK.md)
và [guide M4/M5](HOAN_THIEN_M5_STREAMING.md). Việc chạy producer thật là thao tác
riêng có sử dụng quota; script web không thực hiện thao tác đó.

## 6. Cách sử dụng

Chọn trang ở sidebar; dùng nút thu gọn hoặc menu trên điện thoại. Filter và tab
được lưu trong URL; reload và chia sẻ URL giữ cùng góc nhìn. Các grain đã gộp
toàn snapshot không hiện filter năm không hợp lệ. Tuyến dùng một năm mỗi lần.

Biểu đồ có tooltip, bảng thay thế và PNG. Chart thời gian có nút zoom/reset dùng
bàn phím. Bảng có tìm kiếm, sort, phân trang; CSV xuất toàn bộ dòng phù hợp trong
giới hạn đọc, không chỉ trang hiện tại. CSV giữ tỷ lệ 0–1; bảng hiển thị %.

Danh mục sân bay: chọn hồ sơ → mạng kết nối → sân bay peer → chiều đi/về.
Thiếu supplement thì báo rõ, không suy ra danh sách hãng từ bảng tổng tuyến.
Đối với animation hãng/sân bay, chỉ giữ nhóm có quan sát ở mọi năm và giữ trục cố
định. Reduced motion tắt autoplay; bộ chọn năm vẫn hoạt động.

Streaming:
- Chọn source, pipeline, scope và dimension tương ứng.
- KPI thuộc một cửa sổ. Theo mới nhất hoặc bỏ chọn để xem cửa sổ cũ.
- API nội bộ và danh mục pipeline được đọc mỗi 10 giây khi tab hiện; tạm dừng khi tab ẩn.
- Pipeline mới xuất hiện sau khi mở trang được nhận tự động. Metadata lịch sử được cập nhật định kỳ; cache dữ liệu tách theo snapshot.
- “Tạm dừng làm mới” chỉ dừng cập nhật giao diện, không điều khiển M3/M4.
- Drawer “Thiết lập” hiển thị trạng thái M3, thời điểm API nguồn thành công,
  budget phiên, lần ghi aggregate và lần frontend đọc.
- Khi API lỗi, bản dữ liệu trước được giữ cùng cảnh báo; không reset filter.
- Producer stopped/quá hạn/unknown được ghi đúng; polling UI không đồng nghĩa LIVE.

## 7. Kiểm thử API và đối chiếu thật

API tests chạy trong container tạm và database ngẫu nhiên `aero_m5_test_*`:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\serving-layer\scripts\test_web.ps1
```

Toàn bộ test M5 cũ + API mới:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\serving-layer\scripts\test_m5.ps1
```

Đối chiếu thật chỉ đọc MongoDB và API (Python host có dependency API):

```powershell
py -3.12 -m venv .\serving-layer\.venv-web
.\serving-layer\.venv-web\Scripts\python.exe -m pip install -r .\serving-layer\api\requirements-dev.txt
.\serving-layer\.venv-web\Scripts\python.exe .\serving-layer\scripts\verify_web.py
```

Report: `serving-layer/evidence/web_migration/reconciliation.json`. Script kiểm tra
KPI với `m5.metrics.summarize`, số dòng 20 bảng với manifest và cửa sổ của từng pipeline.
Không ghi database, không gọi AviationStack. Thiếu snapshot được báo rõ là chưa xác minh.

## 8. Build, lint, browser tests và phát triển cục bộ

```powershell
Set-Location (Join-Path $AeroProject 'serving-layer\web')
npm ci
npm run typecheck
npm run lint
npm run build
npx playwright install chromium
```

Tạo fixture test từ database tạm, rồi chạy browser tests (web/API phải đang chạy):

```powershell
Set-Location (Join-Path $AeroProject 'serving-layer')
.\.venv-web\Scripts\python.exe .\tests\generate_web_fixtures.py
Set-Location .\web
npm test
```

Smoke/screenshots dùng kho phục vụ thật. Bài polling dùng response mô phỏng sinh
từ database test và intercept chỉ trong Playwright; không phải evidence live.
Chromium temp nằm trong `serving-layer/logs/playwright-tmp` để tránh quyền Temp Windows.
Khi gọi từ WSL có PATH/PATHEXT khác Windows, dùng wrapper:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\npm.ps1 run build
```

Phát triển API: tại `serving-layer`, cấu hình `M5_MONGO_URI=mongodb://localhost:27017`
và chạy `.venv-web\Scripts\python.exe -m uvicorn api.main:app --host 127.0.0.1 --port 8000`.
Tại `web`, chạy `npm run dev`; Vite proxy `/api` tới API host. Dừng container API
trước nếu cổng 8000 đang dùng. Không dùng dev server thay production build.

Sinh lại type sau khi đổi schema (tại `serving-layer`, dùng Python có FastAPI):

```powershell
.\.venv-web\Scripts\python.exe -c "import json;from pathlib import Path;from api.main import app;Path('api/openapi.json').write_text(json.dumps(app.openapi(),ensure_ascii=False,indent=2),encoding='utf-8')"
Set-Location .\web
npm run generate:types
npm run typecheck
```

`api/openapi.json` và `web/src/api-schema.d.ts` được lưu cùng code. Không bỏ typecheck
hoặc thêm `any` để che sai khác contract. Phosphor 2.1.10 được map type declaration
trong tsconfig để tương thích thứ tự conditional exports của package.

## 9. Dừng và quay lại Streamlit

```powershell
Set-Location $AeroProject
powershell -NoProfile -ExecutionPolicy Bypass -File .\serving-layer\scripts\stop_web.ps1
docker compose -f .\serving-layer\compose.yml up -d dashboard
Start-Process 'http://localhost:8501'
```

Chỉ dừng `web`/`api`; không dùng `down` cho toàn project nếu M4 đang dùng MongoDB.
Streamlit, writer, dữ liệu và contract cũ được giữ. Không xóa volume để rollback.

## 10. Khác biệt tài liệu và giới hạn

- PDF kế hoạch còn nêu mẫu 01/2020; snapshot hiện tại dùng 2022-01 → 2026-03.
  UI đọc coverage thật, không cố định phạm vi theo PDF.
- README gốc ghi Streaming/serving còn planned. Code mới và dữ liệu MongoDB đã có
  M4/M5; dùng report kiểm chứng thay vì xem mô tả planned là trạng thái runtime.
- Guide M4 cũ mô tả cửa sổ 5 phút/date+clock. Contract v2 lưu UTC đầy đủ và có profile
  một phút riêng. API đọc tương thích, không sửa schema/checkpoint hoặc gom pipeline.
- Repo có aggregate, không đủ dữ liệu để dựng theo dõi vị trí từng máy bay trực tiếp.
- API lịch sử đọc tối đa 50.000 dòng/bảng; Streaming mặc định 20.000, tối đa 50.000
  document. `truncated` và cảnh báo được giữ trong response; cần thu hẹp filter khi bị giới hạn.
- Demo AviationStack giữ nguyên quota/lịch nguồn. UI không làm nguồn cập nhật nhanh hơn.
- PDF có yêu cầu Kubernetes/Cloud cho milestone triển khai cuối. Công việc này hoàn tất
  chuyển đổi local bằng Docker Compose; không tuyên bố đã nghiệm thu triển khai cloud/Kubernetes.
- Web/API bind loopback phục vụ local. Chưa triển khai public hoặc bổ sung tài khoản người dùng.

Design system: `design-system/aero-web/MASTER.md`. Ảnh và report thực tế:
`serving-layer/evidence/web_migration/`. Log test/builder có kết quả chạy thực tế;
không dùng fixture browser làm bằng chứng đã gọi API nguồn.


## M3/M4 chạy nền

Để dashboard tự nhận dữ liệu khi Docker đang hoạt động mà không giữ terminal M3/M4,
xem [Streaming tự động bằng Docker](../../streaming-layer/BACKGROUND_STREAMING.md).
Cấu hình nền có giới hạn request theo tháng và lịch bền vững; nút Làm mới UI chỉ đọc MongoDB.
