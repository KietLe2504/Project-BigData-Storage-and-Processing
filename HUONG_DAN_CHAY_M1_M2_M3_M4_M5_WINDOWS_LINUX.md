# AERODATA — Hướng dẫn chạy M1 → M2 → M3 → M4 → M5 trên Windows và Linux

Đối chiếu với code trong repository ngày **01/12/2026**. Dashboard đích là **React + FastAPI tại http://localhost:3000**, đọc MongoDB `aero_m5`. Tài liệu này hướng dẫn chạy, không tự chạy ETL hoặc gọi API khi bạn mở file.

## Mục lục

1. [Hiểu luồng và kết quả cần đạt](#1-hiểu-luồng-và-kết-quả-cần-đạt)
2. [Chuẩn bị môi trường](#2-chuẩn-bị-môi-trường)
3. [Khai báo terminal và các lệnh dùng chung](#3-khai-báo-terminal-và-các-lệnh-dùng-chung)
4. [M1 — Chuẩn bị CSV BTS](#4-m1--chuẩn-bị-csv-bts)
5. [M1 — HDFS và nạp raw](#5-m1--hdfs-và-nạp-raw)
6. [M2 — ETL và xác minh Parquet](#6-m2--etl-và-xác-minh-parquet)
7. [M2 — EDA, KPI và box plot](#7-m2--eda-kpi-và-box-plot)
8. [M2 — Xuất snapshot và dữ liệu cho chart nâng cao](#8-m2--xuất-snapshot-và-dữ-liệu-cho-chart-nâng-cao)
9. [M3 — Cấu hình AviationStack và Kafka](#9-m3--cấu-hình-aviationstack-và-kafka)
10. [M4 — MongoDB, mạng Docker và Spark Streaming](#10-m4--mongodb-mạng-docker-và-spark-streaming)
11. [M5 — Nạp Historical và khởi động web](#11-m5--nạp-historical-và-khởi-động-web)
12. [M3 → M4 → M5 — Bật thu thập thật chạy nền](#12-m3--m4--m5--bật-thu-thập-thật-chạy-nền)
13. [Nghiệm thu cả Historical và Streaming](#13-nghiệm-thu-cả-historical-và-streaming)
14. [Dừng, mở lại và cập nhật dữ liệu](#14-dừng-mở-lại-và-cập-nhật-dữ-liệu)
15. [Chẩn đoán lỗi theo từng chặng](#15-chẩn-đoán-lỗi-theo-từng-chặng)
16. [Vị trí output và tài liệu đối chiếu](#16-vị-trí-output-và-tài-liệu-đối-chiếu)

## 1. Hiểu luồng và kết quả cần đạt

M1–M5 là các phần công việc. Dữ liệu **không** đi từ M2 sang AviationStack. Hệ thống có hai nhánh cùng đổ về M5:

```mermaid
flowchart LR
  BTS[CSV BTS] --> M1[M1: HDFS raw]
  M1 --> M2[M2: Spark ETL + EDA]
  M2 --> OUT[Parquet + snapshot + chart supplements]
  OUT --> HIST[MongoDB: Historical]
  API[AviationStack] --> M3[M3: Producer]
  M3 --> K[Kafka: flight-realtime]
  K --> M4[M4: Spark Structured Streaming]
  M4 --> STREAM[MongoDB: stream_window_kpi]
  HIST --> SERVE[M5: FastAPI]
  STREAM --> SERVE
  SERVE --> WEB[React Dashboard :3000]
```

Thứ tự thao tác trong tài liệu là **M1 → M2 → chuẩn bị M3 → khởi động M4 → hoàn thiện M5 → bật nguồn M3**. MongoDB được khởi động trước M4 vì M4 cần nơi ghi; producer chỉ được bật sau khi M4 sẵn sàng. Như vậy, lần gọi API thật đầu tiên có thể đi ngay đến dashboard.

| Phần | Công việc | Điều kiện chuyển bước |
|---|---|---|
| M1 | Đặt 51 CSV đúng tên, nạp HDFS | DataNode hoạt động, safe mode OFF, đủ raw |
| M2 | Làm sạch, xác minh, EDA, xuất snapshot và supplements | ETL/verifier đạt, 20 bảng và các artifact đầy đủ |
| M3 | API key, Kafka và topic | Broker trả lời, topic có leader; chưa gọi API |
| M4 | Đọc Kafka, tổng hợp theo cửa sổ, ghi MongoDB | Worker healthy; query giữ checkpoint riêng |
| M5 | Nạp Historical, bind chart artifact, dựng API/web | Historical có dữ liệu, Streaming đọc được cửa sổ thật sau poll |

**Đích cuối:** cùng một dashboard có Historical của BTS và Streaming của AviationStack; API/web/producer/M4 chạy nền trong Docker. Không cần giữ terminal sau khi hoàn tất.

Nếu máy đã có kết quả hợp lệ, không phải chạy lại toàn bộ batch. Xem [mục 14](#14-dừng-mở-lại-và-cập-nhật-dữ-liệu). Chỉ dùng hướng dẫn từ đầu khi chưa có output, hoặc chủ động muốn dựng lại.

Nếu đang chạy thu thập nền mà muốn dựng lại batch, tạm dừng nguồn theo mục 14.1, chờ poll đang chạy kết thúc rồi `dstream stop producer m4-worker` trước các job Spark dài. Thực hiện việc này sau khi khai báo mục 3 và xác định network/config cần thiết; không chạy một batch mới đồng thời với M4 trên máy ít tài nguyên.

## 2. Chuẩn bị môi trường

### 2.1. Windows

- Windows có Docker Desktop đang chạy, backend **Linux containers**.
- Dùng **PowerShell**, không dán lệnh Bash vào PowerShell hoặc ngược lại.
- `docker version` phải hiển thị cả Client và Server; `docker compose version` phải chạy được. Dùng Compose v2 hỗ trợ `--wait`.
- Python 3.12 (`py -3.12`) chỉ cần trên host nếu chạy notebook tải dữ liệu. ETL, loader, API và web trong luồng chính chạy bằng Docker.
- Ví dụ repository: `F:\Project-BigData-Storage-and-Processing`.

### 2.2. Linux

- Docker Engine và Docker Compose v2 đang hoạt động; tài khoản hiện tại gọi được `docker`.
- Bash và Python 3; nếu chạy downloader, cần Python có hỗ trợ tạo `venv`.
- Ví dụ repository: `$HOME/Project-BigData-Storage-and-Processing`.
- WSL2 dùng các khối Bash nếu Docker integration hoạt động trong distro đó. Không luân phiên tạo hai bộ volume bằng hai Docker daemon khác nhau.
- Tên file Linux phân biệt hoa/thường. Đường dẫn phải đúng với thư mục thật của bạn.

### 2.3. Tài nguyên và dữ liệu

- Dành dung lượng cho CSV, HDFS raw, Parquet, analytics, export, images và volume. CSV riêng khoảng vài GB; cần dự phòng **hàng chục GB** cho cả hệ thống.
- Nên có khoảng 8 GB RAM hoặc hơn dành cho Docker để chạy lần lượt các tác vụ; mức phù hợp còn tùy máy. Spark driver trong hướng dẫn dùng 2 GB, `local[2]`. Không chạy ETL, EDA, profiling và M4 đồng thời trên máy ít RAM.
- Có mạng cho lần tải CSV/build image/tải Kafka connector và các lần gọi nguồn thật.
- API key AviationStack hợp lệ, endpoint `/v1/flights` có quyền truy cập, đủ quota còn lại.
- Máy phải bật, có mạng và không sleep nếu muốn tiếp tục thu thập. Đóng trình duyệt không dừng pipeline; tắt máy thì pipeline không tiếp tục lấy nguồn.

Luồng Docker không yêu cầu cài Node.js, Java, Spark hay MongoDB trực tiếp lên host. Streamlit `:8501` là ứng dụng cũ, không phải dashboard đích của hướng dẫn này.

## 3. Khai báo terminal và các lệnh dùng chung

Chạy **một** khối theo hệ điều hành. Các mục phía sau dùng các hàm `dbatch`, `dserve`, `dstream`, `djob` đã khai báo ở đây. Đây là hàm terminal, không phải chương trình cài sẵn.

| Hàm | Compose / tác dụng |
|---|---|
| `dbatch` | `batch-layer/docker-compose.yml` |
| `dserve` | Gộp `serving-layer/compose.yml` và `compose.web.yml` |
| `dstream` | Gộp `streaming-layer/compose.yml` và `compose.background.yml` |
| `djob` | `spark-submit` trong service Spark với cấu hình dùng chung |

Giữ nguyên terminal điều khiển trong quá trình cài đặt. Nếu mở terminal mới, khai báo lại mục 3; biến và hàm không tự truyền sang cửa sổ khác. Khi đang chọn snapshot, giữ đúng cặp đường dẫn tại mục 8.

### Windows PowerShell

```powershell
$AeroProject = 'F:\Project-BigData-Storage-and-Processing' # Sửa theo máy bạn
Set-Location $AeroProject
$ErrorActionPreference = 'Stop'
$env:M5_DATABASE = 'aero_m5'
$AeroBatchCompose = Join-Path $AeroProject 'batch-layer\docker-compose.yml'
$AeroServingCompose = Join-Path $AeroProject 'serving-layer\compose.yml'
$AeroWebCompose = Join-Path $AeroProject 'serving-layer\compose.web.yml'
$AeroKafkaCompose = Join-Path $AeroProject 'streaming-layer\compose.yml'
$AeroBackgroundCompose = Join-Path $AeroProject 'streaming-layer\compose.background.yml'
$AeroLog = Join-Path $AeroProject ('serving-layer\logs\end_to_end_' + (Get-Date -Format 'yyyyMMdd_HHmmss'))
New-Item -ItemType Directory -Force $AeroLog | Out-Null

function Invoke-AeroDocker {
    param([string[]]$Arguments)
    $AeroPreviousPreference = $ErrorActionPreference
    try {
        # Docker/Spark có thể ghi progress vào stderr dù lệnh thành công.
        $ErrorActionPreference = 'Continue'
        & docker @Arguments
        $AeroExitCode = $LASTEXITCODE
        if ($AeroExitCode -ne 0) { throw "Docker failed: exit $AeroExitCode. Read the preceding error." }
    } finally { $ErrorActionPreference = $AeroPreviousPreference }
}
function dbatch { Invoke-AeroDocker -Arguments (@('compose','-f',$AeroBatchCompose) + $args) }
function dserve { Invoke-AeroDocker -Arguments (@('compose','-f',$AeroServingCompose,'-f',$AeroWebCompose) + $args) }
function dstream { Invoke-AeroDocker -Arguments (@('compose','-f',$AeroKafkaCompose,'-f',$AeroBackgroundCompose) + $args) }
function djob {
    dbatch exec -T -u root spark /opt/spark/bin/spark-submit --master 'local[2]' --driver-memory 2g --conf spark.sql.shuffle.partitions=8 --conf spark.hadoop.fs.defaultFS=hdfs://namenode:9000 @args
}

Invoke-AeroDocker -Arguments @('version')
Invoke-AeroDocker -Arguments @('compose','version')
dbatch config --quiet
dserve config --quiet
```

Lỗi native command sẽ dừng qua hàm helper; không bỏ qua lỗi rồi chuyển bước. Với lệnh PowerShell nhiều dòng, backtick phải nằm cuối dòng và không có dấu cách phía sau. Các khối này ưu tiên một lệnh mỗi dòng để dễ sao chép.

### Linux Bash

```bash
set -Eeuo pipefail
export AERO_PROJECT="$HOME/Project-BigData-Storage-and-Processing" # Sửa theo máy bạn
cd "$AERO_PROJECT"
export M5_DATABASE=aero_m5
AERO_LOG="$AERO_PROJECT/serving-layer/logs/end_to_end_$(date +%Y%m%d_%H%M%S)"
mkdir -p "$AERO_LOG"

dbatch() { docker compose -f "$AERO_PROJECT/batch-layer/docker-compose.yml" "$@"; }
dserve() { docker compose -f "$AERO_PROJECT/serving-layer/compose.yml" -f "$AERO_PROJECT/serving-layer/compose.web.yml" "$@"; }
dstream() { docker compose -f "$AERO_PROJECT/streaming-layer/compose.yml" -f "$AERO_PROJECT/streaming-layer/compose.background.yml" "$@"; }
djob() {
  dbatch exec -T -u root spark /opt/spark/bin/spark-submit --master 'local[2]' --driver-memory 2g --conf spark.sql.shuffle.partitions=8 --conf spark.hadoop.fs.defaultFS=hdfs://namenode:9000 "$@"
}

docker version
docker compose version
python3 --version
dbatch config --quiet
dserve config --quiet
```

`pipefail` giúp lệnh Spark lỗi vẫn làm pipeline lưu log thất bại. Nếu shell kết thúc sau một lỗi, mở lại terminal và khai báo lại mục 3 trước khi tiếp tục.

## 4. M1 — Chuẩn bị CSV BTS

### 4.1. Nếu đã có CSV

Đặt các CSV đã giải nén trực tiếp trong `batch-layer/BTS_ZIP/`. Không lồng thêm một tầng `BTS_ZIP/BTS_ZIP`.

```text
batch-layer/BTS_ZIP/
├── On_Time_Reporting_2022_1.csv
├── On_Time_Reporting_2022_2.csv
├── ...
└── On_Time_Reporting_2026_3.csv
```

Tên CSV dùng tháng **không có số 0 đầu**. Phân vùng Parquet sau ETL sẽ có `month=01`; hai quy ước này khác nhau là đúng.

### 4.2. Nếu chưa có CSV

Repository có [batch_data_bureau.ipynb](batch_data_bureau.ipynb), tải archive BTS và chuẩn hóa về 38 trường của project. Dùng bộ dữ liệu đã chuẩn hóa phù hợp; không chỉ đổi tên CSV gốc BTS rồi mặc định schema đã khớp.

Trong cell cấu hình notebook, thay đường dẫn Kaggle mặc định bằng:

```python
OUTPUT_DIR = Path.cwd() / "batch-layer" / "BTS_ZIP"
START_YEAR, START_MONTH = 2022, 1
END_YEAR, END_MONTH = 2026, 3
```

Khởi động Jupyter từ **root repository** như dưới; kiểm tra `Path.cwd()` trong notebook đúng root trước khi tải. Đây là bước tương tác, dùng terminal riêng cho Jupyter nếu cần; sau khi notebook hoàn tất, dừng Jupyter bằng Ctrl+C.

**Windows PowerShell:**

```powershell
Set-Location $AeroProject
py -3.12 -m venv .\batch-layer\.venv
if ($LASTEXITCODE -ne 0) { throw 'Cannot create downloader environment.' }
.\batch-layer\.venv\Scripts\python.exe -m pip install jupyterlab requests pandas tqdm
if ($LASTEXITCODE -ne 0) { throw 'Cannot install downloader dependencies.' }
.\batch-layer\.venv\Scripts\python.exe -m jupyterlab batch_data_bureau.ipynb --port=8889
```

**Linux Bash:**

```bash
cd "$AERO_PROJECT"
python3 -m venv batch-layer/.venv
batch-layer/.venv/bin/python -m pip install jupyterlab requests pandas tqdm
batch-layer/.venv/bin/python -m jupyterlab batch_data_bureau.ipynb --port=8889 --no-browser
```

Mở URL có token Jupyter in ra, chọn kernel của môi trường vừa tạo, chạy notebook theo thứ tự. Nếu đã có `venv` dùng được thì tái sử dụng, không cần tạo lại. Mất mạng/tháng tải thất bại phải xử lý trước bước HDFS.

### 4.3. Kiểm tra đủ 51 file dự kiến

**Windows PowerShell:**

```powershell
$AeroMissing = @(
    foreach ($AeroYear in 2022..2026) {
        $AeroLastMonth = if ($AeroYear -eq 2026) { 3 } else { 12 }
        foreach ($AeroMonth in 1..$AeroLastMonth) {
            $AeroCsv = Join-Path $AeroProject "batch-layer\BTS_ZIP\On_Time_Reporting_${AeroYear}_${AeroMonth}.csv"
            if (-not (Test-Path $AeroCsv) -or (Get-Item $AeroCsv).Length -eq 0) { $AeroCsv }
        }
    }
)
if ($AeroMissing.Count -gt 0) { $AeroMissing; throw 'Missing or empty CSV files.' }
Write-Host 'CSV_CHECK_OK: 51 expected monthly files exist.'
```

**Linux Bash:**

```bash
for year in {2022..2026}; do
  for month in {1..12}; do
    if (( year == 2026 && month > 3 )); then continue; fi
    csv="$AERO_PROJECT/batch-layer/BTS_ZIP/On_Time_Reporting_${year}_${month}.csv"
    if [[ ! -s "$csv" ]]; then printf 'Missing/empty: %s\n' "$csv"; exit 1; fi
  done
done
printf 'CSV_CHECK_OK: 51 expected monthly files exist.\n'
```

Kiểm tra này xác nhận tên và file không rỗng, chưa thay thế ETL/verifier kiểm tra nội dung.

## 5. M1 — HDFS và nạp raw

### 5.1. Khởi động và kiểm tra

Các lệnh sau dùng giống nhau trong cả PowerShell và Bash sau mục 3:

```text
dbatch up -d namenode datanode spark
dbatch ps
dbatch exec -T -u root namenode hdfs dfsadmin -report
dbatch exec -T -u root namenode hdfs dfsadmin -safemode get
dbatch exec -T spark ls -lh /data/input/On_Time_Reporting_2022_1.csv /opt/spark_jobs/eda_lite.ipynb
dbatch exec -T -u root spark /opt/spark/bin/spark-submit --version
```

Các khối `text` trong tài liệu là lệnh **dùng cho cả hai shell**, không cần gõ chữ `text`. Những khối `powershell`/`bash` chỉ dành cho shell tương ứng.

Điều kiện: có ít nhất **1 Live DataNode**, `Safe mode is OFF`, Spark 3.5.3, mount CSV/notebook tồn tại. Web NameNode: **http://localhost:9870**.

Safe mode ON sau khi vừa bật HDFS có thể là đang chờ block report. Chờ rồi kiểm tra lại. Nếu kéo dài, đọc `dbatch logs --tail 100 namenode datanode`. Không format NameNode, xóa volume hoặc ép thoát safe mode như thao tác chạy thường lệ.

### 5.2. Tạo thư mục và nạp những file chưa có

**Cả hai hệ điều hành:**

```text
dbatch exec -T -u root namenode hdfs dfs -mkdir -p /aero/raw/bts /aero/processed /aero/analytics /aero/warehouse /aero/checkpoints/m4
dbatch exec -T -u root namenode bash -c 'set -eu; for f in /data/input/On_Time_Reporting_*.csv; do [ -f $f ] || exit 1; name=${f##*/}; if ! hdfs dfs -test -e /aero/raw/bts/$name; then hdfs dfs -put $f /aero/raw/bts/; fi; done'
dbatch exec -T namenode hdfs dfs -count /aero/raw/bts
dbatch exec -T namenode hdfs dfs -ls /aero/raw/bts
```

Vòng lặp dùng tên file chuẩn không chứa khoảng trắng, bỏ qua file đã tồn tại, không ghi đè raw. Nếu nguồn CSV cùng tên đã đổi nội dung, phải đối chiếu trước khi chủ động thay raw và dựng lại các output phụ thuộc. Không coi file cũ cùng tên là dữ liệu mới đã được nạp.

Với thư mục raw chỉ chứa bộ dữ liệu này, cột số file của `-count` cần bằng 51. HDFS writable là yêu cầu cho cả batch lẫn checkpoint streaming.

## 6. M2 — ETL và xác minh Parquet

### Windows PowerShell

```powershell
djob /opt/spark_jobs/06_batch_process_all.py 2>&1 | Tee-Object -FilePath (Join-Path $AeroLog '06_etl.log')
djob /opt/spark_jobs/08_verify_partition.py 2>&1 | Tee-Object -FilePath (Join-Path $AeroLog '08_verify.log')
```

### Linux Bash

```bash
djob /opt/spark_jobs/06_batch_process_all.py 2>&1 | tee "$AERO_LOG/06_etl.log"
djob /opt/spark_jobs/08_verify_partition.py 2>&1 | tee "$AERO_LOG/08_verify.log"
```

Chạy lần lượt, chờ lệnh trước xong. ETL lọc trường bắt buộc thiếu/rỗng, trim sân bay, loại trùng theo khóa có sẵn và ghi theo tháng. **Script 06 dùng overwrite từng phân vùng**: chạy lại tức dựng lại Parquet sạch của 51 tháng, không phải chỉ mở dịch vụ.

Cần đạt:

- ETL: `Successful: 51 / 51`, `Failed: 0 / 51`.
- Verifier: đủ 51 tháng có dữ liệu, không thiếu/empty partition, ngày hợp lệ/khớp partition, `RESULT: PASS`.
- Output, ví dụ: `hdfs://namenode:9000/aero/processed/year=2022/month=01`.

Không cần chạy liên tiếp các file `02`, `03`, `04`, `05`: đó là tiện ích hoặc phiên bản xử lý ban đầu. File `07_retry_2022_01.py` dành cho khôi phục tháng xác định, không phải bước bắt buộc.

Snapshot hiện tại từng đối chiếu có 29.328.846 dòng sạch. Đây là số tham chiếu của bộ nguồn đó; lấy tổng của **lần chạy thực tế**, không sửa số để ép trùng hướng dẫn.

## 7. M2 — EDA, KPI và box plot

Chỉ ETL xong chưa có bảng tổng hợp cho M5. Phải chạy [eda_lite.ipynb](batch-layer/spark_jobs/eda_lite.ipynb) để tạo **13 KPI + 7 box tables**. Không dùng `eda.ipynb` cũ trong luồng này.

### 7.1. Chuẩn bị Python trong container Spark

**Cả hai hệ điều hành:**

```text
dbatch exec -T -u root spark python3 -m pip --version
```

Chỉ nếu image chưa có pip, cài **trong container** rồi chạy lại kiểm tra:

```text
dbatch exec -T -u root spark bash -c 'apt-get update && apt-get install -y python3-pip'
```

Sau đó:

```text
dbatch exec -T -u root spark python3 -m pip install pyspark==3.5.3 pandas pyarrow plotly nbconvert ipykernel
dbatch exec -T -u root spark python3 -m ipykernel install --sys-prefix --name aero-spark --display-name Aero-Spark-Docker
dbatch exec -T -u root spark python3 -c "import pyspark,pandas,pyarrow,plotly; print('IMPORT_OK',pyspark.__version__)"
dbatch exec -T -u root spark mkdir -p /opt/spark_jobs/evidence
```

Gói cài bằng `docker exec` thuộc container Spark hiện tại; khi xóa/tạo lại container đó cần cài lại mục 7.1. Giữ PySpark khớp 3.5.3. Không cài toàn bộ serving requirements vào image Spark.

### 7.2. Kiểm tra notebook và thực thi

Mặc định `FORCE_REBUILD = False`, `ANALYTICS=/aero/analytics/eda`, đủ 51 tháng. Resume bỏ qua tháng có histogram đã ghi; nếu tháng bị ghi dở hoặc logic EDA vừa đổi, phải xác định tháng cần dựng lại, dùng `FORCE_REBUILD=True` có chủ đích rồi trả về `False`. Không tùy tiện xóa toàn bộ analytics.

**Windows PowerShell:**

```powershell
dbatch exec -T -u root -e AERO_MONTHS=2022-01:2026-03 -e AERO_EVIDENCE=/opt/spark_jobs/evidence spark bash -c 'cd /opt/spark_jobs && python3 -m jupyter nbconvert --to notebook --execute eda_lite.ipynb --ExecutePreprocessor.kernel_name=aero-spark --ExecutePreprocessor.timeout=-1 --output eda_lite.executed.ipynb --output-dir /opt/spark_jobs/evidence' 2>&1 | Tee-Object -FilePath (Join-Path $AeroLog 'eda_lite.log')
```

**Linux Bash:**

```bash
dbatch exec -T -u root -e AERO_MONTHS=2022-01:2026-03 -e AERO_EVIDENCE=/opt/spark_jobs/evidence spark bash -c 'cd /opt/spark_jobs && python3 -m jupyter nbconvert --to notebook --execute eda_lite.ipynb --ExecutePreprocessor.kernel_name=aero-spark --ExecutePreprocessor.timeout=-1 --output eda_lite.executed.ipynb --output-dir /opt/spark_jobs/evidence' 2>&1 | tee "$AERO_LOG/eda_lite.log"
```

Không mở thêm kernel Spark/Jupyter đang chạy notebook này cùng lúc. Notebook đã execute được lưu ra host tại `batch-layer/spark_jobs/evidence/eda_lite.executed.ipynb`. Không cần mở Jupyter server để `nbconvert` chạy.

### 7.3. Kiểm tra output EDA

```text
dbatch exec -T namenode hdfs dfs -ls /aero/analytics/eda/base
dbatch exec -T namenode hdfs dfs -ls /aero/analytics/eda/kpi
dbatch exec -T namenode hdfs dfs -ls /aero/analytics/eda/box
```

Cần 13 thư mục bảng KPI và 7 bảng box. Cell CSV nhanh của notebook không thay snapshot chuẩn ở bước kế tiếp. Chỉ chuyển bước sau khi toàn bộ notebook kết thúc thành công, kể cả cell cuối.

## 8. M2 — Xuất snapshot và dữ liệu cho chart nâng cao

M5 cần ba loại output, không thay thế lẫn nhau:

| Output | Vì sao cần |
|---|---|
| Snapshot 20 bảng JSONL + manifest | Historical KPI, so sánh năm/tháng, bảng và box plot |
| Supplement year–origin–dest–carrier | Thị phần hãng trên tuyến, Sankey/Sunburst và quan hệ joint |
| Artifact visualization có flight analytics | Histogram/violin, quality/storage, thứ–giờ, distance/delay, tail, transition, mẫu chuyến |

### 8.1. Xuất và chọn snapshot hoàn tất

**Cả hai hệ điều hành:**

```text
djob /opt/spark_jobs/09_export_m2_outputs.py
```

Chờ `EXPORT COMPLETE`. Mỗi lần xuất tạo một folder timestamp trong `batch-layer/spark_jobs/export/m2_to_m5/`; không hardcode timestamp từ máy khác.

**Windows PowerShell:**

```powershell
$AeroSnapshotFolder = Get-ChildItem (Join-Path $AeroProject 'batch-layer\spark_jobs\export\m2_to_m5') -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'manifest.json') } | Sort-Object Name -Descending | Select-Object -First 1
if ($null -eq $AeroSnapshotFolder) { throw 'No completed M2 snapshot.' }
$AeroSnapshot = $AeroSnapshotFolder.FullName
$AeroContainerSnapshot = '/opt/spark_jobs/export/m2_to_m5/' + $AeroSnapshotFolder.Name
$AeroManifest = Get-Content (Join-Path $AeroSnapshot 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($AeroManifest.coverage.month_count -ne 51 -or $AeroManifest.coverage.matches_project_period_2022_01_to_2026_03 -ne $true -or @($AeroManifest.tables).Count -ne 20) { throw 'Incomplete snapshot.' }
$AeroSnapshot
$AeroManifest.coverage
```

**Linux Bash:**

```bash
AERO_SNAPSHOT=$(python3 - <<'PY'
from pathlib import Path
import json
folders = sorted(p.parent for p in Path('batch-layer/spark_jobs/export/m2_to_m5').glob('*/manifest.json') if not p.parent.name.startswith('.'))
if not folders: raise SystemExit('No completed M2 snapshot')
p = folders[-1]
m = json.loads((p/'manifest.json').read_text())
assert m['coverage']['month_count'] == 51
assert m['coverage']['matches_project_period_2022_01_to_2026_03'] is True
assert len(m['tables']) == 20
print(p.resolve())
PY
)
AERO_CONTAINER_SNAPSHOT="/opt/spark_jobs/export/m2_to_m5/$(basename "$AERO_SNAPSHOT")"
printf 'Snapshot: %s\n' "$AERO_SNAPSHOT"
```

Giữ biến snapshot này đến mục 11. Folder chuẩn có 20 JSONL, 20 CSV và 1 manifest. Loader sẽ kiểm tra schema/digest/giá trị; chỉ thấy 41 file chưa chứng minh nội dung hợp lệ.

### 8.2. Supplement hãng–tuyến khớp snapshot vừa chọn

**Windows PowerShell:**

```powershell
djob /opt/spark_jobs/10_export_route_carriers.py --base-snapshot $AeroContainerSnapshot
$AeroSupplementFolder = Get-ChildItem (Join-Path $AeroProject 'batch-layer\spark_jobs\export\m2_route_carriers') -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'manifest.json') } | Sort-Object Name -Descending | Select-Object -First 1
if ($null -eq $AeroSupplementFolder) { throw 'No completed route-carrier supplement.' }
$AeroSupplement = $AeroSupplementFolder.FullName
$AeroSupplement
```

**Linux Bash:**

```bash
djob /opt/spark_jobs/10_export_route_carriers.py --base-snapshot "$AERO_CONTAINER_SNAPSHOT"
AERO_SUPPLEMENT=$(python3 - <<'PY'
from pathlib import Path
folders = sorted(p.parent for p in Path('batch-layer/spark_jobs/export/m2_route_carriers').glob('*/manifest.json') if not p.parent.name.startswith('.'))
if not folders: raise SystemExit('No completed route-carrier supplement')
print(folders[-1].resolve())
PY
)
printf 'Supplement: %s\n' "$AERO_SUPPLEMENT"
```

Exporter phải trả `result: PASS`, đối soát với `year_route` và `year_carrier_origin` của đúng snapshot. Không chọn ngẫu nhiên supplement cũ chỉ vì file tồn tại.

### 8.3. Profiling chart cơ sở và nâng cao

Chạy lần lượt sau khi ETL/EDA đã ngừng ghi. File timezone đi kèm cần có tại `batch-layer/spark_jobs/airport_timezones.csv`; provenance tại `.source.json`.

```text
dbatch exec -T spark ls -l /opt/spark_jobs/airport_timezones.csv /opt/spark_jobs/flight_analytics.py
djob /opt/spark_jobs/11_export_visualization_metrics.py
djob /opt/spark_jobs/13_export_advanced_flight_metrics.py
```

Cần `VIZ_EXPORT_COMPLETE`, sau đó `ADVANCED_FLIGHTS_COMPLETE`. Output trên host:

```text
batch-layer/spark_jobs/export/visualization_metrics.json
batch-layer/spark_jobs/export/visualization_metrics_advanced.json
```

File 13 mở rộng kết quả của file 11, đọc Parquet từng tháng và chuẩn hóa kiểu cần thiết trước union. Không dùng `--transitions-only` cho lần dựng mới; tùy chọn đó chỉ dành cho backfill artifact đã có flight analytics.

Các job profiling đọc nhiều dữ liệu, có thể mất đáng kể thời gian. Không chạy lại chỉ để mở dashboard. Sau bước này không cần giữ Spark batch chạy job nào nữa.

## 9. M3 — Cấu hình AviationStack và Kafka

### 9.1. Tạo `.env`, giữ nguyên key nếu đã có

**Windows PowerShell:**

```powershell
$AeroSecret = Join-Path $AeroProject 'streaming-layer\.env'
if (-not (Test-Path $AeroSecret)) { Copy-Item (Join-Path $AeroProject 'streaming-layer\.env.example') $AeroSecret }
notepad $AeroSecret
```

**Linux Bash:**

```bash
if [[ ! -f streaming-layer/.env ]]; then cp streaming-layer/.env.example streaming-layer/.env; fi
chmod 600 streaming-layer/.env
nano streaming-layer/.env
```

Nếu không có `nano`, dùng editor bạn đang có. Sửa và lưu các giá trị:

```dotenv
AVIATIONSTACK_API_KEY=YOUR_PRIVATE_KEY
AVIATIONSTACK_URL=https://api.aviationstack.com/v1/flights
AVIATIONSTACK_DEP_IATA=JFK
AVIATIONSTACK_LIMIT=25
KAFKA_BOOTSTRAP_SERVERS=localhost:29092
KAFKA_TOPIC=flight-realtime
POLL_INTERVAL_SECONDS=43200
```

Lấy key từ dashboard tài khoản AviationStack, ô **Your API Key**. Không chép placeholder `YOUR_PRIVATE_KEY` làm key thật. Không đưa `.env` vào Git, ảnh báo cáo hoặc frontend. Không cần gửi key cho người khác để họ xem dashboard.

Trong Docker, Compose tự đặt producer dùng **`kafka:9092`**. `localhost:29092` trong `.env` dành cho chương trình chạy trực tiếp trên host. Không dùng IP container `172.x.x.x` cố định. Filter JFK/limit 25 chỉ là một trang quan sát, không phải toàn bộ chuyến bay Hoa Kỳ.

### 9.2. Giữ thu thập tạm tắt trong lúc lắp hệ thống

Nếu máy đang có producer/M4 thủ công chạy từ trước, dừng đúng các tiến trình đó trước khi chuyển sang worker nền; giữ checkpoint. Không khởi động hai M4 cùng checkpoint. Với cài mới, không có gì phải dừng.

**Windows PowerShell:**

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\streaming-layer\configure_background_streaming.ps1 -DisableApi
if ($LASTEXITCODE -ne 0) { throw 'Cannot disable collection while preparing services.' }
```

**Linux Bash:**

```bash
mkdir -p streaming-layer/state
python3 - <<'PY'
from pathlib import Path
import json
p = Path('streaming-layer/state/automation_config.json')
c = json.loads(p.read_text(encoding='utf-8-sig')) if p.exists() else {
    'enabled': False, 'interval_seconds': 43200,
    'monthly_request_limit': 0, 'resume_token': 0}
c['enabled'] = False
t = p.with_suffix('.tmp')
t.write_text(json.dumps(c, indent=2) + '\n', encoding='utf-8')
t.replace(p)
print('Collection disabled; persistent ledger unchanged.')
PY
```

Lệnh chỉ sửa cấu hình local, không gọi nguồn và không reset request ledger. Nếu đang có daemon chạy, đợi dashboard/status xác nhận đã tạm dừng; một request đang thực hiện có thể cần hoàn tất. Không dùng lệnh trên như cách hủy giữa chừng một HTTP request đã gửi.

### 9.3. Xác định network của NameNode

Không tạo một mạng rỗng đặt tên giống ví dụ rồi mặc định NameNode nằm trong đó. Lấy mạng thật của container đã chạy ở mục 5.

**Windows PowerShell:**

```powershell
$AeroNameNodeInfo = Invoke-AeroDocker -Arguments @('inspect','aero-namenode') | ConvertFrom-Json
$AeroNetworks = @($AeroNameNodeInfo[0].NetworkSettings.Networks.PSObject.Properties.Name)
if ($AeroNetworks.Count -ne 1) { throw 'NameNode has multiple networks; explicitly select its batch network.' }
$env:AERO_BATCH_NETWORK = $AeroNetworks[0]
$env:AERO_BATCH_NETWORK
dstream config --quiet
```

**Linux Bash:**

```bash
export AERO_BATCH_NETWORK=$(docker inspect aero-namenode | python3 -c 'import sys,json; n=list(json.load(sys.stdin)[0]["NetworkSettings"]["Networks"]); assert len(n)==1,"Select the batch network explicitly"; print(n[0])')
printf 'Batch network: %s\n' "$AERO_BATCH_NETWORK"
dstream config --quiet
```

Mặc định thường là `batch-layer_default`. Biến môi trường phải giữ cùng giá trị cho các lệnh streaming sau này; nếu NameNode có nhiều mạng, chọn mạng thật có alias `namenode` và DataNode.

### 9.4. Khởi động và kiểm tra Kafka

**Cả hai hệ điều hành:**

```text
dstream up -d kafka
dstream ps kafka
dstream exec -T kafka /opt/kafka/bin/kafka-broker-api-versions.sh --bootstrap-server kafka:9092
```

Broker vừa bật có thể cần thời gian khởi tạo. Nếu lần kiểm tra đầu chưa được, đọc `dstream logs --tail 100 kafka`, đợi rồi chạy lại API versions. Kết quả phải liệt kê broker/API; chỉ `TcpTestSucceeded: True` chưa đủ chứng minh Kafka handshake thành công.

```text
dstream exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 --create --if-not-exists --topic flight-realtime --partitions 3 --replication-factor 1
dstream exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 --describe --topic flight-realtime
```

Mỗi partition phải có leader và ISR. Topic đã tồn tại giữ dữ liệu/cấu hình cũ; không xóa để chữa một lỗi kết nối.

**Chưa chạy `producer.py --mode api` ở đây.** Luồng chính dùng producer nền ở mục 12, sau khi M4 sẵn sàng. Không cần chạy consumer Python để M4 hoạt động.

## 10. M4 — MongoDB, mạng Docker và Spark Streaming

### 10.1. Khởi động MongoDB trước

```text
dserve up -d --wait --wait-timeout 180 mongo
dserve ps mongo
```

Đây là chuẩn bị sink cho M4, chưa phải nạp Historical. Cả API/loader/M4 cần dùng cùng `aero_m5`, không một bên `aero_m5` còn bên kia `aero_m4_test`.

### 10.2. Nối MongoDB vào network batch với alias `mongo`

**Windows PowerShell:**

```powershell
$AeroMongoId = dserve ps -q mongo
$AeroMongoInfo = Invoke-AeroDocker -Arguments @('inspect',$AeroMongoId) | ConvertFrom-Json
$AeroMongoNetworks = @($AeroMongoInfo[0].NetworkSettings.Networks.PSObject.Properties.Name)
if ($AeroMongoNetworks -notcontains $env:AERO_BATCH_NETWORK) {
    Invoke-AeroDocker -Arguments @('network','connect','--alias','mongo',$env:AERO_BATCH_NETWORK,$AeroMongoId)
}
```

**Linux Bash:**

```bash
AERO_MONGO_ID=$(dserve ps -q mongo)
if ! docker inspect "$AERO_MONGO_ID" | python3 -c 'import sys,json; n=json.load(sys.stdin)[0]["NetworkSettings"]["Networks"]; sys.exit(0 if sys.argv[1] in n else 1)' "$AERO_BATCH_NETWORK"; then
  docker network connect --alias mongo "$AERO_BATCH_NETWORK" "$AERO_MONGO_ID"
fi
```

MongoDB vẫn giữ mạng serving của nó và thêm mạng batch. Nếu đã kết nối sẵn nhưng DNS `mongo` không resolve được từ worker, kiểm tra alias của attachment; không đổi sang IP tĩnh. Khi MongoDB bị tạo lại container, cần kiểm tra/kết nối lại bước này.

### 10.3. Build worker và producer, chỉ bật worker

```text
dstream build m4-worker producer
dstream up -d --no-deps --wait --wait-timeout 300 m4-worker
dstream ps m4-worker
dstream logs --tail 100 m4-worker
```

Image M4 tải Kafka connector khớp Spark 3.5.3 khi build. Không cần cài connector hoặc pymongo vào Spark batch để chạy worker nền này.

Worker healthy sau khi HDFS writable, Kafka/MongoDB kết nối được và query đã sẵn sàng khởi tạo offset. Nếu timeout, đọc log sửa nguyên nhân rồi chạy lại; đừng bật API để thử khi M4 chưa ready.

| Tham số của worker nền | Giá trị trong Compose |
|---|---|
| Kafka | `kafka:9092`, topic `flight-realtime` |
| Source | `aviationstack` |
| Pipeline | `m4-flight-snapshots-1m-v1` |
| Cửa sổ | 1 phút, theo `observed_at` |
| Watermark | 10 phút theo mặc định code; không phải tần suất gọi API |
| Trigger | 10 giây theo mặc định code |
| Checkpoint | `hdfs://namenode:9000/aero/checkpoints/m4/flight-snapshots-1m-v1` |
| Sink | `aero_m5.stream_window_kpi` |
| Offset khi checkpoint mới | `latest`; checkpoint đã có thì phục hồi offset đã lưu |

Một observation được tổng hợp theo các grain `all`, `carrier`, `origin`, `dest`, `carrier_origin`, `carrier_dest`, `origin_dest`, `carrier_origin_dest` khi dimension có dữ liệu. Không cộng lẫn mọi grain thành tổng chuyến. Flight key được loại trùng **trong cùng cửa sổ**; một chuyến có thể xuất hiện ở nhiều lần quan sát/cửa sổ.

`M4_STARTED` chỉ báo tiến trình đã mở query. Sau khi có đầu vào, phải thấy `M4_WINDOW` và document MongoDB mới để chứng minh dữ liệu đã đi qua sink. Worker hiện dùng HDFS cho checkpoint; không diễn giải checkpoint là kho raw streaming events hoàn chỉnh.

## 11. M5 — Nạp Historical và khởi động web

### 11.1. Build loader

```text
dserve build loader
```

Loader dùng image phục vụ Python hiện có. MongoDB đang chạy từ mục 10. Snapshot không đọc qua đường dẫn Windows từ bên trong Linux container; các lệnh dưới mount đường dẫn host vào `/data/snapshot`.

### 11.2. Kiểm tra, nạp và xác minh 20 bảng

**Windows PowerShell:**

```powershell
# Dùng đúng $AeroSnapshot đã chọn ở mục 8.
dserve run --rm -T --no-deps --volume "${AeroSnapshot}:/data/snapshot:ro" loader python -m m5.load_batch --snapshot /data/snapshot --check-only
dserve run --rm -T --no-deps --volume "${AeroSnapshot}:/data/snapshot:ro" loader python -m m5.load_batch --snapshot /data/snapshot
dserve run --rm -T --no-deps loader python -m m5.verify_batch
```

**Linux Bash:**

```bash
# Dùng đúng $AERO_SNAPSHOT đã chọn ở mục 8.
dserve run --rm -T --no-deps --volume "$AERO_SNAPSHOT:/data/snapshot:ro" loader python -m m5.load_batch --snapshot /data/snapshot --check-only
dserve run --rm -T --no-deps --volume "$AERO_SNAPSHOT:/data/snapshot:ro" loader python -m m5.load_batch --snapshot /data/snapshot
dserve run --rm -T --no-deps loader python -m m5.verify_batch
```

Cần `result: PASS` và `ALL 20 COLLECTIONS CHECKED: PASS`. Nạp đúng snapshot có kiểm chứng/publish state, không import CSV bằng tay. Không dùng `--allow-partial` cho mục tiêu đủ 51 tháng của hướng dẫn này. Loader không xóa dữ liệu streaming.

### 11.3. Nạp supplement hãng–tuyến

**Windows PowerShell:**

```powershell
dserve run --rm -T --no-deps --volume "${AeroSupplement}:/data/route-supplement:ro" --volume "${AeroSnapshot}:/data/base-snapshot:ro" loader python -m m5.route_carriers --supplement /data/route-supplement --base-snapshot /data/base-snapshot
```

**Linux Bash:**

```bash
dserve run --rm -T --no-deps --volume "$AERO_SUPPLEMENT:/data/route-supplement:ro" --volume "$AERO_SNAPSHOT:/data/base-snapshot:ro" loader python -m m5.route_carriers --supplement /data/route-supplement --base-snapshot /data/base-snapshot
```

Cần `status: ready` và đúng snapshot. Thiếu supplement này, các chart chỉ có marginal totals không thể tự suy ra hãng nào bay trên tuyến nào.

### 11.4. Bind artifact nâng cao với snapshot đã publish

Chạy bằng loader container nên không phải cài thêm pymongo lên host. Mount assets writable chỉ để ghi artifact đã được kiểm chứng; MongoDB chỉ được đọc ở bước bind.

**Windows PowerShell:**

```powershell
$AeroExport = Join-Path $AeroProject 'batch-layer\spark_jobs\export'
$AeroAssets = Join-Path $AeroProject 'serving-layer\assets'
dserve run --rm -T --no-deps --volume "${AeroExport}:/data/export:ro" --volume "${AeroAssets}:/app/assets" loader python scripts/bind_visualization_metrics.py --input /data/export/visualization_metrics_advanced.json --mongo-uri mongodb://mongo:27017 --database aero_m5
```

**Linux Bash:**

```bash
dserve run --rm -T --no-deps --volume "$AERO_PROJECT/batch-layer/spark_jobs/export:/data/export:ro" --volume "$AERO_PROJECT/serving-layer/assets:/app/assets" loader python scripts/bind_visualization_metrics.py --input /data/export/visualization_metrics_advanced.json --mongo-uri mongodb://mongo:27017 --database aero_m5
```

Cần `validated: true`. Binder kiểm tra coverage, clean count, histogram count theo năm/biến và advanced coverage với snapshot. Nếu không khớp, dựng lại đúng artifact/snapshot; không sửa tay `snapshot_id` trong JSON để bỏ qua lỗi.

Output: `serving-layer/assets/visualization_metrics.json` và `.source.json`. API image copy các asset này khi build, vì vậy **bind trước khi build lại API**. Trên Linux file tạo bởi container có thể thuộc root; dùng Docker để thực hiện những lần bind sau, không cần mở quyền toàn bộ repository bằng `chmod 777`.

### 11.5. Dựng FastAPI + React

```text
dserve up -d --build --wait --wait-timeout 300 api web
dserve ps mongo api web
```

Mở trình duyệt:

| Địa chỉ | Chức năng |
|---|---|
| http://localhost:3000/overview | Historical dashboard |
| http://localhost:3000/streaming | Streaming dashboard |
| http://localhost:8000/docs | OpenAPI / thử API đọc dữ liệu |
| http://localhost:9870 | Theo dõi HDFS |

Windows có thể mở bằng `Start-Process 'http://localhost:3000/overview'`. Linux mở URL trong trình duyệt; trên desktop có `xdg-open` thì dùng `xdg-open 'http://localhost:3000/overview'`.

`0.0.0.0` là địa chỉ bind trong container, không phải link truy cập. Dùng `localhost` với cổng đã publish. Nếu cổng bị chiếm, dừng dịch vụ xung đột hoặc cấu hình cổng riêng rồi dùng đúng cổng đó; ví dụ trong tài liệu dùng mặc định.

Historical lúc này phải có dữ liệu. Streaming có thể đang chờ vì producer chưa được bật ở bước tiếp theo.

## 12. M3 → M4 → M5 — Bật thu thập thật chạy nền

### 12.1. Khởi động producer trong trạng thái tạm dừng

```text
dstream up -d --no-deps --wait --wait-timeout 180 producer
dstream ps producer m4-worker kafka
```

Config mục 9 đang `enabled: false`, nên container có heartbeat nhưng chưa gọi AviationStack. Trước bước bật, kiểm tra Usage Summary của tài khoản: budget dự án không được vượt quota còn lại và còn phải tính những ứng dụng khác dùng cùng key.

### 12.2. Bật lịch 12 giờ/lần, tối đa 60 request/tháng UTC

**Windows PowerShell:**

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\streaming-layer\configure_background_streaming.ps1 -EnableApi -MonthlyRequests 60 -IntervalSeconds 43200
if ($LASTEXITCODE -ne 0) { throw 'Cannot enable background collection.' }
```

**Linux Bash:**

```bash
python3 - <<'PY'
from pathlib import Path
import json
p = Path('streaming-layer/state/automation_config.json')
c = json.loads(p.read_text(encoding='utf-8-sig'))
c.update(enabled=True, interval_seconds=43200, monthly_request_limit=60)
t = p.with_suffix('.tmp')
t.write_text(json.dumps(c, indent=2) + '\n', encoding='utf-8')
t.replace(p)
print('Enabled: 60 project requests/month UTC; 43200 seconds between polls.')
PY
```

Đây là bước cho phép **gọi API thật**, có thể tiêu quota. Daemon đọc config lại khoảng 10 giây/lần. Cài mới, còn budget và M4 ready thì poll khi đến hạn; cài đã chạy trước giữ `next_poll_at` và ledger, không ép poll ngay chỉ vì vừa bật/restart.

Một tháng 31 ngày có thể có 62 mốc cách nhau 12 giờ; dịch vụ chặn tại **60** rồi chờ tháng UTC kế tiếp. Đây là giới hạn dự án, **không phải** truy vấn số dư quota của nhà cung cấp. Lần gọi lỗi vẫn được ghi nhận bảo thủ vào budget.

### 12.3. Theo dõi lần nhận thật đầu tiên

```text
dstream logs --tail 100 producer m4-worker
```

Cần quan sát đủ ba lớp:

1. Producer: `AUTO_POLL_OK source=aviationstack published=...` với số published dương để có dữ liệu mới.
2. Worker: `M4_WINDOW` cho source/pipeline đúng, ghi cửa sổ thành công.
3. API/MongoDB/UI: có window và thời điểm aggregate tương ứng.

Nếu API trả rỗng hoặc mọi record không hợp lệ, poll có thể thành công nhưng chưa tạo window mới. Không gọi lặp để ép có số liệu. Đọc status/log và bộ lọc nguồn; nếu `published=0`, kiểm tra returned/invalid và dữ liệu API trong log đã được làm sạch.

Nếu Usage đã hết quota hoặc không có key, phần Historical vẫn chạy; không thể khẳng định luồng dữ liệu **thật mới** đã hoàn tất khi chưa có observation hợp lệ. Các test/mock phải giữ `source=simulated`, không đổi nhãn thành AviationStack. Luồng mock thử nghiệm riêng được mô tả trong [runbook thủ công cũ](HUONG_DAN_CHAY_TOAN_BO_M1_M2_M5_M3_M4.md); không chạy cùng worker nền chung checkpoint.

### 12.4. Ba nhịp cập nhật khác nhau

| Nhịp | Giá trị hiện tại | Điều gì thực sự xảy ra |
|---|---|---|
| Poll nguồn M3 | 12 giờ/lần, budget 60/tháng UTC | Gọi một trang AviationStack để tạo observation mới |
| Window/trigger M4 | Window 1 phút, trigger 10 giây | Xử lý dữ liệu đã vào Kafka; không tự gọi nguồn |
| Refresh UI | Khoảng 10 giây khi bật auto-refresh | Đọc FastAPI/MongoDB; không tiêu request AviationStack |

Vì vậy dashboard hoạt động tự động không đồng nghĩa có chuyến mới mỗi 10 giây. Với filter JFK và limit 25, các biểu đồ thường là mẫu quan sát nhỏ. Muốn tăng nhịp/độ phủ thật cần quyền và quota phù hợp, không dùng phát lại cache để giả dữ liệu mới.

## 13. Nghiệm thu cả Historical và Streaming

### 13.1. Kiểm tra API và Historical

**Windows PowerShell:**

```powershell
Invoke-RestMethod 'http://localhost:8000/api/v1/ready'
$AeroMetadata = Invoke-RestMethod 'http://localhost:8000/api/v1/metadata'
$AeroHistorical = Invoke-RestMethod 'http://localhost:8000/api/v1/historical/overview'
if (-not $AeroMetadata.meta.snapshot_id) { throw 'Historical snapshot is not published.' }
if ($AeroMetadata.data.coverage.month_count -ne 51) { throw 'Historical coverage is incomplete.' }
if ($AeroHistorical.data.totals.flights -le 0) { throw 'Historical has no flights.' }
$AeroMetadata.data.coverage
$AeroHistorical.data.totals
```

**Linux Bash:**

```bash
python3 - <<'PY'
import json
from urllib.request import urlopen
def get(p):
    with urlopen('http://localhost:8000/api/v1/' + p, timeout=30) as r:
        return json.load(r)
print(get('ready'))
m, h = get('metadata'), get('historical/overview')
assert m['meta']['snapshot_id'], 'No published snapshot'
assert m['data']['coverage']['month_count'] == 51, 'Incomplete coverage'
assert h['data']['totals']['flights'] > 0, 'No historical flights'
print(json.dumps({'coverage': m['data']['coverage'], 'totals': h['data']['totals']}, indent=2))
PY
```

`ready` chỉ kiểm tra API kết nối MongoDB, không chứng minh cả Historical/Streaming đã có dữ liệu. Vì thế phải kiểm tra thêm coverage/totals như trên.

### 13.2. Kiểm tra Streaming đúng source/pipeline

**Windows PowerShell:**

```powershell
$AeroStreamUrl = 'http://localhost:8000/api/v1/streaming/windows?source=aviationstack&pipeline=m4-flight-snapshots-1m-v1&hours=0&scope=all'
$AeroStream = Invoke-RestMethod $AeroStreamUrl
$AeroStream.meta
$AeroStream.data.totals
if (-not $AeroStream.meta.window_start -or $AeroStream.data.totals.flights -le 0) { throw 'No valid streaming window yet; inspect producer and M4 logs.' }
```

**Linux Bash:**

```bash
python3 - <<'PY'
import json
from urllib.request import urlopen
u = 'http://localhost:8000/api/v1/streaming/windows?source=aviationstack&pipeline=m4-flight-snapshots-1m-v1&hours=0&scope=all'
with urlopen(u, timeout=30) as r: s = json.load(r)
print(json.dumps({'meta': s['meta'], 'totals': s['data']['totals']}, indent=2))
assert s['meta']['window_start'], 'No valid streaming window yet'
assert s['data']['totals'].get('flights', 0) > 0, 'No observed flights in selected window'
PY
```

`hours=0` là toàn bộ thời gian đã lưu, tránh lọc mất cửa sổ cũ. Nó không tạo thêm observation. Có window cũ chỉ chứng minh dữ liệu đã lưu; để chứng minh **poll mới vừa chạy**, đối chiếu window/latest ingestion với lần producer và `M4_WINDOW` mới nhất.

Nếu muốn kiểm tra trực tiếp MongoDB sau khi API đã dựng, lệnh dưới dùng chung hai shell, chỉ đọc các trường thống kê:

```text
dserve exec -T api python -c "import os; from pymongo import MongoClient; d=MongoClient(os.environ['M5_MONGO_URI'])[os.environ['M5_DATABASE']]; print(d.stream_window_kpi.find_one({'source':'aviationstack','pipeline_id':'m4-flight-snapshots-1m-v1','scope':'all'},{'_id':0,'source':1,'pipeline_id':1,'window_start_utc':1,'window_end_utc':1,'flights':1,'dep_n':1,'ingested_at':1},sort=[('window_start_utc',-1)]))"
```

Không dùng tổng document của collection làm tổng chuyến: collection có nhiều grain và nhiều cửa sổ của cùng các chuyến.

### 13.3. Đối soát API với MongoDB tự động

Lệnh này đọc dữ liệu thật, lưu báo cáo, không gọi AviationStack:

```text
dserve run --rm -T --no-deps loader python scripts/verify_web.py --api http://api:8000 --mongo-uri mongodb://mongo:27017 --database aero_m5
```

Cần `passed: true`. Lưu ý script có thể đạt khi chưa có catalog Streaming, nên **không bỏ qua mục 13.2**. Báo cáo nằm trong `serving-layer/evidence/web_migration/reconciliation.json`.

### 13.4. Checklist trên trình duyệt

- Mở **http://localhost:3000/overview**, nhấn Ctrl+F5 sau build.
- Chọn **Historical**: Overview, Airlines, Departure Airports, Routes, Delays & Disruptions và Time & Seasonality có dữ liệu theo phạm vi đã chọn.
- Trong **Explore → Flight Analytics**, kiểm tra heatmap thứ/giờ, distance/delay, tail, transition và Flight Explorer. Thiếu những nhóm này thường do chưa chạy file 13, chưa bind hoặc chưa rebuild API.
- Chọn **Streaming**: nguồn **AviationStack**, pipeline **`m4-flight-snapshots-1m-v1`**, khoảng quan sát phù hợp, bật theo cửa sổ mới nhất/auto-refresh.
- Nếu dữ liệu đã cũ hơn 24 giờ, chọn toàn bộ thời gian hoặc mở URL `http://localhost:3000/streaming?source=aviationstack&pipeline=m4-flight-snapshots-1m-v1&hours=0&scope=all&tab=pulse`.
- Kiểm tra window được chọn, số chuyến, độ phủ delay và timestamp. Không đổi sang pipeline cũ `m4-flight-status-v1` rồi kết luận worker mới chưa có dữ liệu.
- Thử checkbox hãng/sân bay, fullscreen bản đồ, tooltip, bảng và CSV. Nhãn bang màu trắng không viền áp dụng qua map component chung.
- Trạng thái chờ lịch 12 giờ là bình thường. Không nhầm nút Refresh UI với thao tác gọi API nguồn.

**Giới hạn chart cần hiểu:** box/violin/quantile Streaming cần đủ mẫu hợp lệ; bản đồ cần tọa độ; joint chart cần đủ dimension. Thiếu delay không được tính thành đúng giờ. Historical Flight Explorer hiện là mẫu tối đa **250 chuyến/năm**, không phải tra cứu toàn bộ gần 30 triệu flight records. Năm 2026 của bộ BTS hiện chỉ có Q1.

### 13.5. Điều kiện hoàn tất

| Kiểm tra | Kết quả cần có |
|---|---|
| M1 | 51 CSV đúng tên trên host/HDFS, Live DataNode, safe mode OFF |
| M2 | ETL đủ kỳ, verifier PASS, notebook chạy hết, snapshot đủ 20 bảng |
| Supplements | Route-carrier ready, profiling cơ sở/nâng cao xuất được, binder validated |
| M3 | Kafka API handshake/topic tốt, poll thật hợp lệ đã publish hoặc xác định rõ đang chờ nguồn |
| M4 | Healthy, đúng checkpoint/source/pipeline, `M4_WINDOW` sau input |
| M5 Historical | Verify 20 collections PASS, API có snapshot/coverage/totals, UI có dữ liệu |
| M5 Streaming | API có window AviationStack đúng pipeline, UI hiện cùng window |
| Chạy nền | Producer/worker/API/web hoạt động, config/ledger/checkpoint giữ qua restart |

Nếu API thật chưa trả record hợp lệ thì ghi rõ điểm đó trong nghiệm thu; đừng thay bằng fixture và báo cả luồng thật đã đạt.

## 14. Dừng, mở lại và cập nhật dữ liệu

### 14.1. Tạm dừng gọi nguồn, giữ dashboard và dữ liệu

Windows:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\streaming-layer\configure_background_streaming.ps1 -DisableApi
```

Linux: chạy lại khối Python **mục 9.2** để đặt `enabled: false`. Muốn bật lại, dùng mục 12.2. Hai thao tác giữ nguyên ledger và lịch đã lưu; không bảo đảm lần gọi mới diễn ra ngay.

### 14.2. Dừng dịch vụ có thứ tự

```text
dstream stop producer
dstream stop m4-worker
dstream stop kafka
dserve stop web api mongo
dbatch stop spark datanode namenode
```

Không dùng `down -v` hoặc xóa volume để dừng máy. Những volume sau chứa dữ liệu cần giữ: NameNode/DataNode, Kafka, MongoDB và `producer_ledger`. Folder `streaming-layer/state/` giữ config/status/locks; checkpoint nằm trên HDFS.

### 14.3. Mở lại ngày hôm sau — không chạy lại M1/M2

Khởi động Docker, khai báo lại **mục 3**, rồi:

```text
dbatch up -d namenode datanode
```

Chạy lại **mục 9.3** để lấy/export đúng batch network, sau đó:

```text
dserve up -d --wait --wait-timeout 180 mongo api web
```

Kiểm tra lại network Mongo theo **mục 10.2**, rồi:

```text
dstream up -d --wait --wait-timeout 300 kafka m4-worker producer
```

Không cần `spark` batch nếu chỉ phục vụ dashboard và chạy worker streaming. Không cần ETL, EDA, export, nạp lại MongoDB hay bind nếu các output/snapshot/image không đổi. Nếu đã tắt config API, bật lại tại mục 12.2; nếu vẫn bật, lịch cũ tiếp tục.

**Lối tắt Windows đã có trong repo:** khi Historical đã nạp và artifact đã bind, có thể dùng:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\streaming-layer\start_background_streaming.ps1
```

Script tự khởi động phụ thuộc và bridge Mongo; không truyền `-EnableApi` thì giữ trạng thái cấu hình đã lưu, **không tự tắt config đã bật**. Hoặc dùng `START_STREAMING.cmd`. Khi cần bật rõ ràng với budget đã chọn:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\streaming-layer\start_background_streaming.ps1 -EnableApi -MonthlyRequests 60 -IntervalSeconds 43200
```

Script này không tự dựng lại Historical từ CSV. Không dùng nó để bỏ qua các bước batch/loader khi máy chưa từng có dữ liệu.

### 14.4. Đổi key/filter/limit hoặc sửa code

- Đổi `.env`: giữ ledger, tạo lại producer bằng `dstream up -d --no-deps --force-recreate producer`; chỉ restart có thể chưa thay mount/secret như mong muốn. Lịch/budget không reset.
- Đổi code M3/M4: build lại service liên quan, rồi `up -d` service đó. M4 giữ cùng checkpoint nếu schema/logic state tương thích; thay logic state cần kế hoạch migration, không xóa checkpoint tùy tiện.
- Đổi frontend: `dserve up -d --build --no-deps web`, Ctrl+F5.
- Đổi API hoặc asset: `dserve up -d --build --no-deps api`, web gọi API mới. Nếu API thay container IP và nginx giữ upstream cũ, restart web rồi kiểm tra lại.
- Thay dữ liệu Historical: kiểm chứng lại M1/M2/EDA, xuất snapshot và supplements khớp, nạp/publish, bind rồi rebuild API. Không chỉ copy một JSON chart cũ sang snapshot mới.
- Budget bị chặn do lỗi provider: sửa nguyên nhân trước. Windows có `configure_background_streaming.ps1 -ResumeAfterError`; Linux tăng `resume_token` lên 1 trong JSON bằng editor, giữ nguyên các trường còn lại. Đây là cho phép thử lại khi đến hạn, không reset quota/lịch.

### 14.5. Tự hoạt động sau đăng nhập/reboot

Các service nền có `restart: unless-stopped`. Docker phải được bật; Windows có thể bật **Start Docker Desktop when you sign in** trong Docker Desktop. Linux cần Docker service được quản trị máy cấu hình chạy khi boot. Container đã bị `stop` thủ công cần khởi động lại bằng các lệnh trên.

Nếu toàn bộ network/volume được giữ, restart thông thường giữ lịch/offset. Nếu dùng `down` làm container/network bị tạo lại, phải kiểm tra bridge Mongo trước khi M4 kết nối lại. M4 tự chờ dependencies; healthcheck không tự mang nghĩa Docker sẽ restart mọi container unhealthy.

## 15. Chẩn đoán lỗi theo từng chặng

| Hiện tượng | Kiểm tra và xử lý |
|---|---|
| Không tìm thấy `streaming-layer/streaming-layer/compose.yml` | Đang ở sai thư mục khi dùng đường dẫn tương đối. Khai báo mục 3 bằng absolute path; các helper không bị lỗi lồng đường dẫn. |
| `Safe mode is ON` / nạp raw thất bại | Xem Live DataNode và log HDFS, chờ block report. Dừng bước ghi cho đến khi HDFS writable; không format/xóa volume. |
| `NoBrokersAvailable` | Kiểm tra container Kafka và API versions. Host dùng `localhost:29092`, Docker dùng `kafka:9092`; TCP mở chưa đủ. |
| Kafka network chưa tồn tại | Khởi động batch trước, lấy mạng thật mục 9.3. Không thay bằng mạng khác không có NameNode. |
| ETL/verifier/EDA lỗi | Đọc traceback đầu tiên liên quan và summary, không chỉ dòng `throw`/exit. Không chạy exporter/loader sau lỗi upstream. |
| Thiếu `pyspark`, `plotly`, kernel `aero-spark` | Cài trong đúng Spark container theo mục 7.1; tránh chọn kernel Python Windows cho notebook Spark. |
| Lỗi Parquet INT/DOUBLE | Schema vật lý có thể khác giữa các tháng. Xác định cột và job lỗi; cần chuẩn hóa schema theo tháng trước union nếu cột được đọc có khác kiểu. Không ghi đè HDFS toàn bộ chỉ để thử. |
| `OutOfMemory`, exit 137 | Dừng job Spark chạy trùng, tăng tài nguyên Docker phù hợp, chạy batch/profiling tuần tự trước M4. |
| Historical trống | Kiểm tra `serving_state`, loader/verify, snapshot publish và database API; `ready` một mình không chứng minh đã nạp dữ liệu. |
| Sankey/thị phần tuyến thiếu | Chưa nạp đúng route-carrier supplement hoặc thiếu joint dimension. Không suy ra joint từ các marginal totals. |
| Flight Analytics / histogram chưa có | Kiểm tra file 11/13, artifact bind đúng snapshot và API đã rebuild sau bind. |
| `mongo` hoặc `namenode` không resolve | Kiểm tra network worker, bridge Mongo và alias; dùng mục 9.3/10.2, không gán IP container cố định. |
| M4 unhealthy | `dstream logs --tail 150 m4-worker`; xem HDFS writable, broker/topic, Mongo và connector build. Không gọi thêm API để chữa sink. |
| `M4_STARTED` nhưng UI chưa có window | Đối chiếu producer đã publish record mới hợp lệ chưa, đúng source/pipeline chưa; checkpoint mới `latest` không đọc record trước khi query khởi tạo offset. |
| Streaming có trong Mongo nhưng UI trống | Chọn cùng database, source và pipeline; mở `hours=0` để loại trừ lọc 24 giờ; kiểm tra API windows. |
| “Phiên thu thập đã dừng”/status cũ | Kiểm tra producer container, daemon status heartbeat và đường mount state, không chỉ timestamp aggregate. |
| Chờ lịch / monthly budget | Đọc `next_poll_at` và Usage Summary; giữ lịch đã chọn. Restart không biến poll 12 giờ thành poll tức thì. |
| API key/quota/quyền endpoint lỗi | Sửa `.env` hoặc quyền tài khoản, recreate producer, xác nhận resume sau khi sửa; không retry liên tục. |
| Ledger lỗi/mất | Khôi phục volume/ledger; daemon dừng gọi nguồn có chủ đích. Không tạo ledger rỗng để reset số đã dùng. |
| Một số chart Streaming trống | Kiểm tra `dep_n`, coverage, số mẫu/nhóm, tọa độ/dimension. Nguồn null hoặc quá ít mẫu thì trạng thái thiếu dữ liệu là đúng. |
| Web hiện 502 | Kiểm tra `dserve ps` và `dserve logs --tail 100 api web`; sau khi API recreate thử restart web nếu upstream nginx cũ. |
| Link `0.0.0.0` không mở | Dùng `http://localhost:3000`, không dùng địa chỉ bind container. |
| UI vẫn là bản cũ sau build | Ctrl+F5; xác nhận đang mở :3000 thay vì Streamlit :8501 hoặc một dev server khác. |

Các lệnh log nhanh dùng chung hai shell:

```text
dbatch logs --tail 100 namenode datanode
dstream logs --tail 100 kafka m4-worker producer
dserve logs --tail 100 mongo api web
```

Không đăng toàn bộ `.env`, API key hoặc URL chứa access key vào log chia sẻ. Log daemon có bước che thông tin nhạy cảm, nhưng vẫn kiểm tra trước khi gửi.

## 16. Vị trí output và tài liệu đối chiếu

| Output / trạng thái | Vị trí |
|---|---|
| CSV local | `batch-layer/BTS_ZIP/` |
| Raw HDFS | `/aero/raw/bts/` |
| Clean Parquet | `/aero/processed/year=YYYY/month=MM/` |
| Base/KPI/box | `/aero/analytics/eda/{base,kpi,box}/` |
| Notebook có output | `batch-layer/spark_jobs/evidence/eda_lite.executed.ipynb` |
| Snapshot bàn giao | `batch-layer/spark_jobs/export/m2_to_m5/<timestamp>/` |
| Joint route-carrier | `batch-layer/spark_jobs/export/m2_route_carriers/<timestamp>/` |
| Profiling chưa bind | `batch-layer/spark_jobs/export/visualization_metrics*.json` |
| Profiling đã bind cho API | `serving-layer/assets/visualization_metrics.json` và `.source.json` |
| Historical Mongo | `aero_m5`: 20 KPI/box collections, `batch_runs`, `serving_state` |
| Joint Mongo | `route_carrier_counts`, `route_carrier_state` |
| Streaming Mongo | `aero_m5.stream_window_kpi` |
| Checkpoint M4 | HDFS `/aero/checkpoints/m4/flight-snapshots-1m-v1` |
| Cấu hình thu thập | `streaming-layer/state/automation_config.json` |
| Heartbeat/status | `streaming-layer/state/producer_status.json`, `m4_status.json`, `m4_query.json` |
| Request ledger | Named volume `producer_ledger` của project Compose `aero-streaming` |
| Báo cáo verify/load | `serving-layer/evidence/` |
| Log batch theo hướng dẫn | `serving-layer/logs/end_to_end_<timestamp>/` |

Giữ output sạch, analytics, snapshot và ledger để không phải dựng lại mỗi ngày. Các file dữ liệu lớn, `.env`, state/evidence có thể bị `.gitignore` bỏ qua; clone code không đồng nghĩa dữ liệu/volume đã đi kèm.

Các nguồn code/runbook đã dùng để đối chiếu lệnh:

- [Batch Compose](batch-layer/docker-compose.yml), [ETL 06](batch-layer/spark_jobs/06_batch_process_all.py), [verifier 08](batch-layer/spark_jobs/08_verify_partition.py), [EDA lite](batch-layer/spark_jobs/eda_lite.ipynb).
- [Snapshot exporter 09](batch-layer/spark_jobs/09_export_m2_outputs.py), [joint exporter 10](batch-layer/spark_jobs/10_export_route_carriers.py), [profiling 11](batch-layer/spark_jobs/11_export_visualization_metrics.py), [flight analytics 13](batch-layer/spark_jobs/13_export_advanced_flight_metrics.py).
- [Kafka Compose](streaming-layer/compose.yml), [background Compose](streaming-layer/compose.background.yml), [hướng dẫn chạy nền](streaming-layer/BACKGROUND_STREAMING.md), [worker M4](streaming-layer/m4_worker.py).
- [Serving Compose](serving-layer/compose.yml), [API/web Compose](serving-layer/compose.web.yml), [binder](serving-layer/scripts/bind_visualization_metrics.py), [verify API/Mongo](serving-layer/scripts/verify_web.py).
- [Đối chiếu 66 chart và phạm vi dữ liệu](serving-layer/doc_guide/DOI_CHIEU_TESTING_VA_NANG_CAP_CHART.md), [data dictionary](batch-layer/doc_guide/data_dictionary_vi.md).

**Phạm vi xác minh tài liệu:** các đường dẫn/tham số được đối chiếu với code hiện có; cấu hình Compose và các kiểm tra đọc có thể xác nhận độc lập. Đây không phải tuyên bố đã cài mới toàn bộ trên một máy Linux và một máy Windows trống trong lúc viết tài liệu. Khi chạy ở máy khác, dùng các điểm kiểm tra của từng bước để xác nhận thực tế; không bỏ qua điều kiện thiếu dữ liệu/quota.

Kiểm tra thực hiện khi viết tài liệu: 40 khối Bash/dùng chung qua `bash -n`, 43 khối PowerShell/dùng chung qua PowerShell parser, không lỗi cú pháp; các liên kết file nội bộ đều tồn tại. Ba cấu hình Compose batch/serving/streaming qua `config --quiet` đều đạt. Các helper PowerShell được kiểm tra bảo toàn đường dẫn có khoảng trắng bằng Docker stub. Không chạy lại ETL/EDA, không đổi dữ liệu phục vụ, không bật/tắt daemon và không gọi AviationStack để viết hướng dẫn này.
