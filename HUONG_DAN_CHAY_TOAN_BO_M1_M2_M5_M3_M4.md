# AERO — Chạy từ đầu: M1 → M2 → Dashboard M5 → M3 → M4

**Hướng dẫn tổng hợp mới cho cả Windows và Linux:** [M1 → M2 → M3 → M4 → M5](HUONG_DAN_CHAY_M1_M2_M3_M4_M5_WINDOWS_LINUX.md), dùng React/FastAPI và worker nền hiện tại. Tài liệu bên dưới được giữ để tham khảo luồng thao tác thủ công/Streamlit cũ.

**Chạy nền hiện tại:** xem [hướng dẫn thu thập tự động](streaming-layer/BACKGROUND_STREAMING.md): AviationStack **12 giờ/lần, tối đa 60 request/tháng UTC**. Cửa sổ Spark 1 phút không có nghĩa API được gọi mỗi phút. Khi worker nền đang chạy, không khởi động thêm query/producer thủ công dùng chung pipeline/checkpoint.

**Dashboard React mở rộng (30/11/2026):** mở `http://localhost:3000/streaming`; xem [các góc nhìn Streaming và biểu đồ theo PDF](serving-layer/doc_guide/STREAMING_CHARTS_THEO_PDF.md). Các bước Streamlit và API một lần bên dưới là luồng thủ công cũ, chỉ dùng khi đã dừng dịch vụ nền tương ứng.

Ngày đối chiếu code: **29/11/2026**.

**M5 đã cập nhật writer/visualization streaming v2:** xem [runbook mới](serving-layer/doc_guide/HOAN_THIEN_M5_STREAMING.md). Các bước M1/M2/M5 lịch sử vẫn áp dụng. Phần normalizer đã được tích hợp trong code; không chép lại bản sửa thủ công cũ. Môi trường hướng dẫn: **Windows, PowerShell, Docker Desktop dùng Linux containers và Python 3.12**.

Tài liệu dùng folder `F:\Project-BigData-Storage-and-Processing`. Nếu clone ở nơi khác, thay biến `$AeroProject` và đường dẫn tải CSV trong notebook. Chạy từng khối theo thứ tự; chỉ chuyển bước khi điều kiện kiểm tra đạt.

**Cập nhật nghiệm thu M5 (29/11/2026):** writer/visualization v2 đã nằm trong code. Đã chạy Docker với snapshot M2 thật, kiểm tra 20 collection (74.921 document), nạp supplement khớp và xử lý AviationStack observations sẵn có trong Kafka qua M4 → MongoDB → UI. Không chạy lại ETL 51 tháng hay gọi thêm API trong lượt nghiệm thu này. Xem runbook mới và `serving-layer/evidence/m5_completion_report.json`.

## Mục lục

1. [Luồng chạy, đầu vào và đầu ra](#1-luồng-chạy-đầu-vào-và-đầu-ra)
2. [Môi trường, terminal và biến đường dẫn](#2-môi-trường-terminal-và-biến-đường-dẫn)
3. [Chuẩn bị hai điểm tích hợp còn thiếu](#3-chuẩn-bị-hai-điểm-tích-hợp-còn-thiếu)
4. [M1 — Tải hoặc nhận CSV BTS](#4-m1--tải-hoặc-nhận-csv-bts)
5. [M1 — Khởi động HDFS và nạp raw](#5-m1--khởi-động-hdfs-và-nạp-raw)
6. [M2 — ETL và xác minh 51 tháng](#6-m2--etl-và-xác-minh-51-tháng)
7. [M2 — Chạy EDA, KPI và box](#7-m2--chạy-eda-kpi-và-box)
8. [M2 — Xuất snapshot và bảng hãng–tuyến](#8-m2--xuất-snapshot-và-bảng-hãngtuyến)
9. [M5 — Khởi động, nạp và xác minh MongoDB](#9-m5--khởi-động-nạp-và-xác-minh-mongodb)
10. [M5 — Xem dashboard lịch sử](#10-m5--xem-dashboard-lịch-sử)
11. [M3 — Dựng Kafka và topic](#11-m3--dựng-kafka-và-topic)
12. [M3 — Python, cấu hình và mock](#12-m3--python-cấu-hình-và-mock)
13. [Bàn giao output M3 cho M4](#13-bàn-giao-output-m3-cho-m4)
14. [M4 — Kết nối mạng, package và checkpoint](#14-m4--kết-nối-mạng-package-và-checkpoint)
15. [M4 — Chạy thử với mock](#15-m4--chạy-thử-với-mock)
16. [M4 — Kiểm tra MongoDB và dashboard thử](#16-m4--kiểm-tra-mongodb-và-dashboard-thử)
17. [Chạy AviationStack thật qua M3 → M4](#17-chạy-aviationstack-thật-qua-m3--m4)
18. [Dừng và tiếp tục hôm sau](#18-dừng-và-tiếp-tục-hôm-sau)
19. [Lỗi thường gặp](#19-lỗi-thường-gặp)
20. [Output, nghiệm thu và tài liệu gốc](#20-output-nghiệm-thu-và-tài-liệu-gốc)

## 1. Luồng chạy, đầu vào và đầu ra

Thứ tự thao tác theo yêu cầu là **M1 → M2 → dashboard M5 → M3 → M4**. Quan hệ dữ liệu thực tế gồm hai nhánh:

```text
Nhánh lịch sử:
BTS CSV → M1: HDFS raw → M2: Parquet sạch + KPI/box
                               ↓
                      snapshot JSONL + manifest
                               ↓
                    M5: MongoDB → Dashboard :8501

Nhánh streaming, triển khai sau khi dashboard lịch sử hoạt động:
API / mock → M3: Producer → Kafka flight-realtime
                                  ↓
                         M4: Spark Streaming
                                  ↓
                 MongoDB stream_window_kpi → M5 Streaming
```

M3 không lấy dữ liệu từ dashboard/MongoDB để tạo sự kiện. Việc chạy M5 trước M3 giúp có sẵn nơi lưu và quan sát kết quả. Nhánh streaming không yêu cầu chạy lại ETL lịch sử mỗi lần mở máy.

| Mốc | Input | Output cần đạt |
|---|---|---|
| M1 | CSV chuẩn hóa, 2022-01 đến 2026-03 | 51 CSV trong HDFS `/aero/raw/bts` |
| M2 ETL | HDFS raw | Parquet sạch `/aero/processed`, verifier `PASS` |
| M2 EDA | Parquet sạch | 13 KPI, 7 box trên HDFS; notebook và evidence |
| M2 bàn giao | KPI/box | Snapshot 20 JSONL + 20 CSV + manifest; supplement hãng–tuyến |
| M5 lịch sử | Snapshot và supplement | MongoDB được xác minh; dashboard lịch sử có dữ liệu |
| M3 | AviationStack hoặc mock | JSON observations trong Kafka `flight-realtime` |
| M4 | Kafka observations | KPI cửa sổ trong `stream_window_kpi`, checkpoint HDFS |

**Giới hạn M4 hiện tại:** có checkpoint HDFS nhưng chưa có sink ghi sự kiện chuẩn hóa xuống HDFS. Chạy đến MongoDB/dashboard chưa chứng minh toàn bộ yêu cầu M4 trong kế hoạch đã hoàn tất.

## 2. Môi trường, terminal và biến đường dẫn

### 2.1. Chuẩn bị

- Docker Desktop đang chạy, chọn Linux containers; `docker version` phải có Server.
- Python 3.12 trên Windows, gọi được bằng `py -3.12`.
- Trình duyệt và VS Code/Jupyter để xem notebook.
- Dung lượng trống cho khoảng 5,2 GB CSV, bản HDFS raw, Parquet, Docker images và export; dự phòng thêm vài chục GB thay vì chỉ đủ chỗ chứa CSV.
- RAM Docker đủ cho HDFS, Spark driver 2 GB và Python. Chạy ETL, verifier, EDA và exporter lần lượt. Dừng job batch trước khi chạy M4 để tránh tranh RAM.
- Internet để tải dữ liệu, Docker images, thư viện Python và Kafka connector. API key chỉ cần khi đến mục 17.

Các lệnh vận hành local dùng Docker Compose. Không cần Kubernetes để thực hiện quy trình này.

### 2.2. Quy ước terminal

| Terminal | Công việc |
|---|---|
| A | Cấu hình, tải dữ liệu, batch, export, MongoDB và Producer/Consumer |
| B | Giữ M4 `spark-submit` chạy ở foreground; trước đó có thể dùng cho Jupyter tải CSV |
| C | Tùy chọn: dashboard thử trên cổng 8502 |

Biến PowerShell không tự chia sẻ giữa các terminal. Mỗi cửa sổ mới phải khai báo lại những biến cần dùng. Backtick ở cuối dòng phải là ký tự cuối cùng, không thêm dấu cách phía sau.

### 2.3. Khai báo tại Terminal A

```powershell
$AeroProject = 'F:\Project-BigData-Storage-and-Processing'
$AeroBatch = Join-Path $AeroProject 'batch-layer'
$AeroServing = Join-Path $AeroProject 'serving-layer'
$AeroStreaming = Join-Path $AeroProject 'streaming-layer'
$AeroBatchCompose = Join-Path $AeroBatch 'docker-compose.yml'
$AeroServingCompose = Join-Path $AeroServing 'compose.yml'
$AeroStreamingCompose = Join-Path $AeroStreaming 'compose.yml'
$AeroRunTag = Get-Date -Format 'yyyyMMdd_HHmmss'
$AeroBatchLogs = Join-Path $AeroBatch ('logs\' + $AeroRunTag)
$AeroServingLogs = Join-Path $AeroServing ('logs\' + $AeroRunTag)
$AeroStreamingLogs = Join-Path $AeroStreaming ('logs\' + $AeroRunTag)

Set-Location $AeroProject
New-Item -ItemType Directory -Force $AeroBatchLogs, $AeroServingLogs, $AeroStreamingLogs |
    Out-Null
New-Item -ItemType Directory -Force (Join-Path $AeroServing 'evidence') | Out-Null

$AeroRequiredFiles = @(
    'batch_data_bureau.ipynb',
    'batch-layer\docker-compose.yml',
    'batch-layer\spark_jobs\06_batch_process_all.py',
    'batch-layer\spark_jobs\08_verify_partition.py',
    'batch-layer\spark_jobs\eda_lite.ipynb',
    'batch-layer\spark_jobs\09_export_m2_outputs.py',
    'batch-layer\spark_jobs\10_export_route_carriers.py',
    'batch-layer\spark_jobs\m4_flight_status.py',
    'serving-layer\compose.yml',
    'serving-layer\m5\stream_writer.py',
    'streaming-layer\compose.yml',
    'streaming-layer\producer.py',
    'streaming-layer\consumer.py'
)
foreach ($AeroRelativeFile in $AeroRequiredFiles) {
    if (-not (Test-Path (Join-Path $AeroProject $AeroRelativeFile))) {
        throw ('Thieu file: ' + $AeroRelativeFile)
    }
}

docker version
if ($LASTEXITCODE -ne 0) { throw 'Docker Server chua san sang.' }
docker compose version
py -3.12 --version
if ($LASTEXITCODE -ne 0) { throw 'Can Python 3.12 tren Windows.' }
```

## 3. Chuẩn bị hai điểm tích hợp còn thiếu

Thực hiện trước khi dựng container cho lần chạy mới. Hai thay đổi này được trình bày để áp dụng trong editor; tài liệu không tự sửa source.

### 3.1. Mount package M5 vào Spark

Mở [batch-layer/docker-compose.yml](batch-layer/docker-compose.yml). Trong service `spark`, giữ các mount đang có và thêm dòng M5:

```yaml
    volumes:
      - ./spark_jobs:/opt/spark_jobs
      - ./BTS_ZIP:/data/input:ro
      - ../serving-layer:/opt/serving-layer:ro
```

Đây là block nằm bên trong `services.spark`, không phải block `volumes` cấp root. Code M4 hiện import `m5.mongo` và `m5.stream_writer`, nên mount package M5 là bắt buộc.

Nếu container Spark đã chạy trước khi thêm mount, đợi job hiện tại kết thúc rồi thực hiện lại riêng Spark ở mục 5. Không tạo lại container khi EDA đang chạy.

### 3.2. Writer streaming v2 đã tích hợp trong code

Code hiện dùng `m5.stream_data.normalize_record` và `m5.stream_writer.write_full_aggregate`.
M4 gọi writer chung, nhận departure-delay metrics/dep_n, giữ logical ID và checkpoint cũ.
Không cần sửa `allowed` thủ công nữa. Rebuild image M5, stop/start job M4 để nạp code mới.
Đọc [contract hiện tại](serving-layer/contracts/M4_TO_M5.md) và dùng kiểm tra `CONTRACT_OK` ở mục 14.3.


## 4. M1 — Tải hoặc nhận CSV BTS

### 4.1. Nếu đã có 51 CSV

Copy CSV vào trực tiếp thư mục:

```text
F:\Project-BigData-Storage-and-Processing\batch-layer\BTS_ZIP\
```

Không lồng thêm một tầng `BTS_ZIP\BTS_ZIP`. Có thể giữ `manifest.json` của downloader cùng CSV. Giải nén archive trước khi nạp.

Nếu dữ liệu nằm ở project cũ, copy file qua folder mới; không phải tải lại chỉ vì clone code mới. Kiểm tra đủ tên ở mục 4.3 rồi chuyển mục 5.

### 4.2. Nếu chưa có CSV

Notebook của project là [batch_data_bureau.ipynb](batch_data_bureau.ipynb). Nguồn được notebook sử dụng là BTS; notebook tải archive theo tháng và chuẩn hóa CSV về bộ trường của project. Guide gốc cũng cung cấp bộ Kaggle tại [US BTS dataset](https://www.kaggle.com/datasets/anhdnghng/us-bts-2026).

Terminal A:

```powershell
Set-Location $AeroProject
if (-not (Test-Path .\batch-layer\.venv\Scripts\python.exe)) {
    py -3.12 -m venv .\batch-layer\.venv
}
.\batch-layer\.venv\Scripts\python.exe -m pip install jupyterlab ipykernel requests pandas tqdm
if ($LASTEXITCODE -ne 0) { throw 'Cai moi truong downloader that bai.' }
.\batch-layer\.venv\Scripts\python.exe -m ipykernel install --sys-prefix `
    --name aero-download --display-name 'AERO Download Windows'
.\batch-layer\.venv\Scripts\python.exe -m jupyterlab --port=8889
```

Giữ server chạy, mở URL có token trong log. Chọn notebook ở root và kernel **AERO Download Windows**. Các gói đã được cài; có thể bỏ qua cell `!pip` đầu tiên.

Trong cell downloader, **thay dòng `OUTPUT_DIR` đang có**, không chỉ thêm một dòng phía sau khi chương trình đã tải:

```python
OUTPUT_DIR = Path(
    r"F:\Project-BigData-Storage-and-Processing\batch-layer\BTS_ZIP"
)
```

Giữ phạm vi:

```python
START_YEAR, START_MONTH = 2022, 1
END_YEAR, END_MONTH = 2026, 3
```

Chạy cell và đợi SUMMARY. Cần `SUCCESS + SKIPPED = 51`, `FAILED = 0`, `NOT_AVAILABLE = 0`, `CSV count = 51`. `SKIPPED` nghĩa file đã có và vượt qua kiểm tra cơ bản của downloader.

Nếu trước đó giữ đường dẫn Kaggle, trong kernel đã tải chạy `print(OUTPUT_DIR.resolve())` để xác định thư mục thực. Nếu notebook chạy trên Kaggle, tải dữ liệu về Windows trước. Sau khi tải xong, tắt server downloader bằng `Ctrl+C`, xác nhận nếu Jupyter hỏi.

### 4.3. Kiểm tra đủ 51 tên file, không chỉ đếm

Terminal A:

```powershell
Set-Location $AeroProject
$AeroCsvDirectory = Join-Path $AeroBatch 'BTS_ZIP'
if (-not (Test-Path $AeroCsvDirectory)) { throw 'Chua co BTS_ZIP.' }

$AeroExpectedNames = @(
    foreach ($AeroYear in 2022..2026) {
        $AeroLastMonth = if ($AeroYear -eq 2026) { 3 } else { 12 }
        foreach ($AeroMonth in 1..$AeroLastMonth) {
            "On_Time_Reporting_${AeroYear}_${AeroMonth}.csv"
        }
    }
)
$AeroMissing = @($AeroExpectedNames | Where-Object {
    -not (Test-Path (Join-Path $AeroCsvDirectory $_))
})
if ($AeroMissing.Count -gt 0) {
    $AeroMissing
    throw 'Thieu CSV dung ten.'
}
$AeroCsvFiles = @(Get-ChildItem $AeroCsvDirectory -Filter '*.csv' -File)
if ($AeroCsvFiles.Count -ne 51) { throw 'Can dung 51 CSV; kiem tra file thua/thieu.' }
if (@($AeroCsvFiles | Where-Object Length -eq 0).Count -gt 0) { throw 'Co CSV rong.' }
$AeroCsvFiles | Measure-Object Length -Sum
Get-Content (Join-Path $AeroCsvDirectory 'On_Time_Reporting_2022_1.csv') -TotalCount 1
```

Tên input dùng tháng không có số 0 đầu: `On_Time_Reporting_2022_1.csv`. Header cần có `FL_DATE`, `ORIGIN`, `DEST`, các trường carrier/delay/flag do downloader chuẩn hóa. Không dùng ZIP thô hoặc CSV nguồn chưa chuẩn hóa rồi mặc định coi schema giống nhau.

## 5. M1 — Khởi động HDFS và nạp raw

### 5.1. Khởi động batch Compose

Terminal A:

```powershell
docker compose -f $AeroBatchCompose config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Batch Compose loi.' }
docker compose -f $AeroBatchCompose up -d
if ($LASTEXITCODE -ne 0) { throw 'Khoi dong batch that bai.' }
docker compose -f $AeroBatchCompose ps
```

Nếu vừa thêm mount M5 vào container đã tồn tại và mount chưa xuất hiện, chỉ khi không còn job chạy:

```powershell
docker compose -f $AeroBatchCompose up -d --no-deps --force-recreate spark
if ($LASTEXITCODE -ne 0) { throw 'Tao lai Spark that bai.' }
```

Thư viện cài trực tiếp trong container có thể mất sau khi tạo lại; mục 7 cài bộ cần dùng cho cả batch và streaming.

### 5.2. Kiểm tra HDFS và mount

```powershell
docker compose -f $AeroBatchCompose exec -u root namenode hdfs dfsadmin -report
docker compose -f $AeroBatchCompose exec -u root namenode hdfs dfsadmin -safemode get
docker compose -f $AeroBatchCompose exec namenode ls -lh /data/input/On_Time_Reporting_2022_1.csv
docker compose -f $AeroBatchCompose exec spark ls -l /opt/spark_jobs/eda_lite.ipynb /opt/serving-layer/m5/stream_writer.py
docker compose -f $AeroBatchCompose exec -u root spark /opt/spark/bin/spark-submit --version
```

Cần có 1 Live DataNode, safe mode `OFF`, nhìn thấy các file mount và Spark 3.5.3. Chờ HDFS sẵn sàng; nếu 0 DataNode, đọc log thay vì cưỡng bức tắt safe mode:

```powershell
docker compose -f $AeroBatchCompose logs --tail=100 namenode datanode
```

Giao diện HDFS: `http://localhost:9870`. Nếu có các container cùng tên từ project cũ, kiểm tra mount bằng `docker inspect aero-spark --format '{{json .Mounts}}'`; source phải trỏ folder mới. Không tự xóa volumes để xử lý xung đột.

### 5.3. Tạo thư mục và nạp raw lần đầu

```powershell
docker compose -f $AeroBatchCompose exec -u root namenode hdfs dfs -mkdir -p `
  /aero/raw/bts /aero/processed /aero/analytics /aero/warehouse /aero/checkpoints/m4
if ($LASTEXITCODE -ne 0) { throw 'Tao thu muc HDFS that bai.' }

docker compose -f $AeroBatchCompose exec -T -u root namenode bash -c `
  'hdfs dfs -put /data/input/On_Time_Reporting_*.csv /aero/raw/bts/'
if ($LASTEXITCODE -ne 0) { throw 'Nap raw that bai; doc loi truoc khi chay ETL.' }
```

Giữ **`bash -c`**, không đổi thành `bash -lc`: login shell có thể đặt lại `PATH`, gây `hdfs: command not found`. Mount `/data/input` chưa phải dữ liệu raw HDFS; lệnh `-put` mới thực hiện việc nạp.

Nếu HDFS đã có đủ raw từ trước, xác minh rồi bỏ qua `-put`; không tự thêm `-f`. Nếu lần trước chỉ nạp một phần, dùng đoạn bổ sung file chưa tồn tại **thay cho lệnh nạp toàn bộ**:

```powershell
foreach ($AeroCsvName in $AeroExpectedNames) {
    $AeroRawPath = '/aero/raw/bts/' + $AeroCsvName
    docker compose -f $AeroBatchCompose exec -T -u root namenode hdfs dfs -test -e $AeroRawPath
    if ($LASTEXITCODE -eq 0) {
        Write-Host ('SKIP existing: ' + $AeroCsvName)
    } else {
        docker compose -f $AeroBatchCompose exec -T -u root namenode hdfs dfs -put `
          ('/data/input/' + $AeroCsvName) /aero/raw/bts/
        if ($LASTEXITCODE -ne 0) { throw ('Nap that bai: ' + $AeroCsvName) }
    }
}
```

Kiểm tra kết quả:

```powershell
docker compose -f $AeroBatchCompose exec namenode hdfs dfs -ls /aero/raw/bts
docker compose -f $AeroBatchCompose exec namenode hdfs dfs -count /aero/raw/bts
```

`-count` có thứ tự `DIR_COUNT FILE_COUNT CONTENT_SIZE PATH`; cần 51 file raw. Bỏ qua file đã có không chứng minh nội dung file đó đầy đủ: nếu nghi lần nạp cũ bị gián đoạn, đối soát tên/kích thước trước khi dùng.

**Output M1:** bộ CSV đúng kỳ trên Windows, raw HDFS truy cập được; inventory/dictionary tham khảo nằm ở `batch-layer/doc_guide`.

## 6. M2 — ETL và xác minh 51 tháng

### 6.1. Chạy script ETL chính

```powershell
docker compose -f $AeroBatchCompose exec -T -u root spark /opt/spark/bin/spark-submit `
  --master 'local[2]' --driver-memory 2g `
  --conf spark.sql.shuffle.partitions=8 `
  --conf spark.hadoop.fs.defaultFS=hdfs://namenode:9000 `
  /opt/spark_jobs/06_batch_process_all.py 2>&1 |
  Tee-Object -FilePath (Join-Path $AeroBatchLogs '06_batch_process_all.log')
if ($LASTEXITCODE -ne 0) { throw 'ETL that bai; chua chay EDA.' }
```

Script xử lý từng tháng, lọc trường bắt buộc thiếu/rỗng, trim sân bay, loại trùng theo khóa sẵn có và ghi Parquet theo tháng. Cần summary `Successful: 51 / 51`, `Failed: 0 / 51`. Giữ input/output/removed counts trong log.

Output ví dụ: `/aero/processed/year=2022/month=01`. Tháng output có số 0 đầu là đúng, khác quy ước tên CSV input. ETL dùng overwrite từng tháng; chạy lại sẽ dựng lại output tháng đó.

Không cần chạy tuần tự script `02`–`05`; chúng là tiện ích/bản mẫu. `07_retry_2022_01.py` dùng khi đã xác định cần khôi phục tháng đó.

### 6.2. Chạy verifier toàn kỳ

```powershell
docker compose -f $AeroBatchCompose exec -T -u root spark /opt/spark/bin/spark-submit `
  --master 'local[2]' --driver-memory 2g `
  --conf spark.sql.shuffle.partitions=8 `
  --conf spark.hadoop.fs.defaultFS=hdfs://namenode:9000 `
  /opt/spark_jobs/08_verify_partition.py 2>&1 |
  Tee-Object -FilePath (Join-Path $AeroBatchLogs '08_verify_partition.log')
if ($LASTEXITCODE -ne 0) { throw 'Verifier that bai; doc log truoc khi tiep tuc.' }
```

Cần `Expected months: 51`, `Months with rows: 51`, ngày invalid/null = 0, lệch ngày/phân vùng = 0, không thiếu tháng và `RESULT: PASS`.

Số 29.328.846 dòng trong guide cũ là tham chiếu của một lần chạy. Dùng số thực của lần này; nếu khác thì đối chiếu nguồn và cleaning. `PASS` xác nhận các kiểm tra có trong verifier, chưa thay thế kiểm chứng mọi công thức hoặc đối soát từng record raw.

## 7. M2 — Chạy EDA, KPI và box

### 7.1. Cài đúng môi trường Python trong Spark

```powershell
docker compose -f $AeroBatchCompose exec -u root spark python3 -m pip --version
```

Chỉ khi thiếu pip:

```powershell
docker compose -f $AeroBatchCompose exec -u root spark bash -c `
  'apt-get update && apt-get install -y python3-pip'
if ($LASTEXITCODE -ne 0) { throw 'Cai pip trong Spark that bai.' }
```

Cài bộ thư viện:

```powershell
docker compose -f $AeroBatchCompose exec -u root spark python3 -m pip install `
  jupyterlab nbconvert ipykernel pandas pyarrow plotly pyspark==3.5.3 pymongo==4.10.1
if ($LASTEXITCODE -ne 0) { throw 'Cai thu vien Spark that bai.' }

docker compose -f $AeroBatchCompose exec -u root spark python3 -m ipykernel install `
  --sys-prefix --name aero-spark --display-name 'AERO Spark Docker'
if ($LASTEXITCODE -ne 0) { throw 'Dang ky kernel that bai.' }

docker compose -f $AeroBatchCompose exec -u root spark python3 -c `
  "import pyspark, pandas, pyarrow, plotly, pymongo; print('IMPORT_OK', pyspark.__version__)"
if ($LASTEXITCODE -ne 0) { throw 'Python trong Spark chua du dependency.' }
docker compose -f $AeroBatchCompose exec -u root spark python3 -m pip freeze |
  Out-File -Encoding utf8 (Join-Path $AeroBatchLogs 'spark_python_packages.txt')
```

Ghim PySpark 3.5.3 khớp image. Không cài nguyên requirements serving vào Spark: image Spark có thể dùng Python khác Python 3.12 của image dashboard. pip chọn phiên bản tương thích cho các gói không ghim.

Notebook hiện tại có **11 cell code**: 9 cell xử lý/phân tích chính, 1 cell xuất CSV nhanh và 1 cell Plotly. Plotly được cài ở đây để tránh lỗi cell cuối như lần trước. CSV nhanh không thay thế snapshot chuẩn ở mục 8.

### 7.2. Kiểm tra cấu hình notebook

Mở `batch-layer/spark_jobs/eda_lite.ipynb`, giữ `FORCE_REBUILD = False` cho lần mới và analytics root mặc định. Lệnh bên dưới truyền đủ 51 tháng qua `AERO_MONTHS`.

Chỉ dùng `eda_lite.ipynb` trong luồng này; `eda.ipynb` cũ có cấu trúc output khác. Nếu output đã được tạo bởi logic cũ hoặc tháng bị ghi dở, phải dựng lại tháng liên quan bằng `FORCE_REBUILD=True`, rồi đặt về `False`. Resume chỉ kiểm tra thư mục histogram, chưa chứng minh toàn vẹn mọi bảng tháng.

### 7.3. Chạy toàn bộ notebook bằng terminal

Đóng các kernel/job Spark khác trước khi chạy. Không cần mở server Jupyter cho nbconvert.

```powershell
docker compose -f $AeroBatchCompose exec -u root spark mkdir -p /opt/spark_jobs/evidence

docker compose -f $AeroBatchCompose exec -T -u root `
  -e AERO_MONTHS=2022-01:2026-03 `
  -e AERO_EVIDENCE=/opt/spark_jobs/evidence `
  spark bash -c 'cd /opt/spark_jobs && python3 -m jupyter nbconvert --to notebook --execute eda_lite.ipynb --ExecutePreprocessor.kernel_name=aero-spark --ExecutePreprocessor.timeout=-1 --output eda_lite.executed.ipynb --output-dir /opt/spark_jobs/evidence' 2>&1 |
  Tee-Object -FilePath (Join-Path $AeroBatchLogs 'eda_lite.log')
if ($LASTEXITCODE -ne 0) { throw 'EDA that bai; doc cell traceback truoc khi export.' }
```

Thư mục làm việc `/opt/spark_jobs` giúp cell Plotly đọc được `export/box__year_carrier.csv` do cell trước tạo. Nếu chưa có lần chạy thành công, không mặc định file executed cũ là output lần này.

### 7.4. Kiểm tra output

```powershell
docker compose -f $AeroBatchCompose exec namenode hdfs dfs -ls /aero/analytics/eda/base
docker compose -f $AeroBatchCompose exec namenode hdfs dfs -ls /aero/analytics/eda/kpi
docker compose -f $AeroBatchCompose exec namenode hdfs dfs -ls /aero/analytics/eda/box
Get-Content (Join-Path $AeroBatch 'spark_jobs\evidence\summary.txt') -Raw -Encoding UTF8
Get-Item (Join-Path $AeroBatch 'spark_jobs\evidence\eda_lite.executed.ipynb')
```

Cần 13 bảng KPI và 7 bảng box. Notebook đã chạy lưu trên Windows ở `batch-layer/spark_jobs/evidence/eda_lite.executed.ipynb`; mở để xem kết quả, không phải chạy lại chỉ để đọc.

Cell evidence bắt một số lỗi bằng `try/except`: kiểm tra log và summary cho pruning, joins, cache, bucketing, optimization; kiểm tra UDF đối chiếu và custom aggregation. Exit code 0 chưa chứng minh tất cả benchmark đều đạt.

## 8. M2 — Xuất snapshot và bảng hãng–tuyến

### 8.1. Xuất 20 bảng chuẩn

Chờ EDA kết thúc; không chạy job ghi nguồn đồng thời:

```powershell
docker compose -f $AeroBatchCompose exec -T -u root spark /opt/spark/bin/spark-submit `
  --master 'local[2]' --driver-memory 2g `
  --conf spark.hadoop.fs.defaultFS=hdfs://namenode:9000 `
  /opt/spark_jobs/09_export_m2_outputs.py 2>&1 |
  Tee-Object -FilePath (Join-Path $AeroBatchLogs '09_export_m2_outputs.log')
if ($LASTEXITCODE -ne 0) { throw 'Xuat snapshot M2 that bai.' }
```

Cần `EXPORT COMPLETE`. Chọn bộ hoàn tất mới nhất, không chép timestamp mẫu trong guide cũ:

```powershell
$AeroSnapshotFolder = Get-ChildItem (Join-Path $AeroBatch 'spark_jobs\export\m2_to_m5') -Directory |
    Where-Object { Test-Path (Join-Path $_.FullName 'manifest.json') } |
    Sort-Object Name -Descending | Select-Object -First 1
if ($null -eq $AeroSnapshotFolder) { throw 'Chua co snapshot hoan tat.' }
$AeroSnapshot = $AeroSnapshotFolder.FullName
$AeroManifest = Get-Content (Join-Path $AeroSnapshot 'manifest.json') -Raw -Encoding UTF8 |
    ConvertFrom-Json

if ($AeroManifest.coverage.month_count -ne 51 -or
    $AeroManifest.coverage.matches_project_period_2022_01_to_2026_03 -ne $true) {
    throw 'Snapshot chua du ky 51 thang.'
}
if (@($AeroManifest.tables).Count -ne 20) { throw 'Manifest chua du 20 bang.' }
if (@(Get-ChildItem $AeroSnapshot -Filter '*.csv').Count -ne 20) { throw 'Thieu CSV.' }
if (@(Get-ChildItem $AeroSnapshot -Filter '*.jsonl').Count -ne 20) { throw 'Thieu JSONL.' }
$AeroSnapshot
$AeroManifest.coverage
```

Bộ chuẩn có **41 file**: 20 CSV, 20 JSONL, 1 manifest. Mount `spark_jobs` làm file xuất xuất hiện trực tiếp trên Windows; không cần `docker cp`. Đối chiếu `coverage.total_flights` với tổng rows verifier M2. Bước loader sau sẽ kiểm tra đầy đủ file, schema và giá trị.

### 8.2. Xuất supplement hãng–tuyến

Supplement cung cấp số chuyến theo năm–hãng–origin–dest để dashboard có thông tin hãng trên tuyến/bản đồ. Script đọc Parquet sạch và đối soát với chính snapshot vừa chọn.

```powershell
$AeroContainerSnapshot = '/opt/spark_jobs/export/m2_to_m5/' + $AeroSnapshotFolder.Name
docker compose -f $AeroBatchCompose exec -T -u root spark /opt/spark/bin/spark-submit `
  --master 'local[2]' --driver-memory 2g `
  --conf spark.hadoop.fs.defaultFS=hdfs://namenode:9000 `
  /opt/spark_jobs/10_export_route_carriers.py `
  --base-snapshot $AeroContainerSnapshot 2>&1 |
  Tee-Object -FilePath (Join-Path $AeroBatchLogs '10_export_route_carriers.log')
if ($LASTEXITCODE -ne 0) { throw 'Xuat supplement that bai.' }

$AeroSupplementFolder = Get-ChildItem (Join-Path $AeroBatch 'spark_jobs\export\m2_route_carriers') -Directory |
    Where-Object { Test-Path (Join-Path $_.FullName 'manifest.json') } |
    Sort-Object Name -Descending | Select-Object -First 1
if ($null -eq $AeroSupplementFolder) { throw 'Chua co supplement hoan tat.' }
$AeroSupplement = $AeroSupplementFolder.FullName
if (-not (Test-Path (Join-Path $AeroSupplement 'route_carrier.jsonl'))) {
    throw 'Thieu route_carrier.jsonl.'
}
$AeroSupplement
```

Giữ `$AeroSnapshot` và `$AeroSupplement` để nạp đúng cặp. Nếu vừa tạo lại snapshot sau thay đổi dữ liệu, phải xuất lại supplement cho snapshot đó.

Lưu đường dẫn cho lần mở terminal sau:

```powershell
$AeroContextPath = Join-Path $AeroBatchLogs 'pipeline_context.json'
[pscustomobject]@{
    project = $AeroProject
    snapshot = $AeroSnapshot
    supplement = $AeroSupplement
    batch_logs = $AeroBatchLogs
} | ConvertTo-Json | Set-Content -Encoding UTF8 $AeroContextPath
$AeroContextPath
```

## 9. M5 — Khởi động, nạp và xác minh MongoDB

Các lệnh Docker trực tiếp dưới đây tương đương các script `serving-layer/scripts`, không cần đổi Execution Policy của PowerShell.

### 9.1. Dựng MongoDB và dashboard

```powershell
docker compose -f $AeroServingCompose config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Serving Compose loi.' }
docker compose -f $AeroServingCompose up -d --build --wait --wait-timeout 180 mongo dashboard
if ($LASTEXITCODE -ne 0) { throw 'M5 chua san sang; kiem tra log.' }
docker compose -f $AeroServingCompose ps
```

Hai service cần healthy. Nếu timeout, xem `docker compose -f $AeroServingCompose logs --tail=100 mongo dashboard`; không coi timeout là thành công. Mặc định database là `aero_m5`. Nếu đã đặt `M5_DATABASE` trong môi trường/`.env`, kiểm tra và thống nhất tên đó với các bước M4 live.

### 9.2. Kiểm tra snapshot trước khi ghi

```powershell
docker compose -f $AeroServingCompose run --rm -T --no-deps `
  --volume "${AeroSnapshot}:/data/snapshot:ro" `
  loader python -m m5.load_batch --snapshot /data/snapshot --check-only `
  --report /app/evidence/check_input_report.json 2>&1 |
  Tee-Object -FilePath (Join-Path $AeroServingLogs 'check_input.log')
if ($LASTEXITCODE -ne 0) { throw 'Snapshot khong hop le; chua nap MongoDB.' }
```

Chế độ này kiểm tra JSONL, schema, kiểu dữ liệu, khóa, coverage và digests; không ghi MongoDB. Giữ `${AeroSnapshot}` có ngoặc nhọn khi ghép với `:` trong tham số volume.

### 9.3. Nạp và verify

```powershell
docker compose -f $AeroServingCompose run --rm -T `
  --volume "${AeroSnapshot}:/data/snapshot:ro" `
  loader python -m m5.load_batch --snapshot /data/snapshot 2>&1 |
  Tee-Object -FilePath (Join-Path $AeroServingLogs 'load_m2.log')
if ($LASTEXITCODE -ne 0) { throw 'Nap M2 vao M5 that bai.' }

docker compose -f $AeroServingCompose run --rm -T loader python -m m5.verify_batch 2>&1 |
  Tee-Object -FilePath (Join-Path $AeroServingLogs 'verify_m5.log')
if ($LASTEXITCODE -ne 0) { throw 'Verify MongoDB that bai.' }
```

Cần verifier báo `ALL 20 COLLECTIONS CHECKED: PASS`. Số 74.921 documents trong guide gốc là số của snapshot mẫu; dùng số thực được kiểm tra với manifest của lần này. Collections metadata và các snapshot khác không nằm trong cách đếm 20 bảng của một snapshot.

Reports nằm ở `serving-layer/evidence/check_input_report.json`, `load_report.json`, `verify_report.json`. Nạp lại cùng nội dung được loader xử lý như bộ đã có, không mặc định nhân bản hoặc công bố lại bộ cũ.

### 9.4. Nạp supplement hãng–tuyến

```powershell
docker compose -f $AeroServingCompose run --rm -T --no-deps `
  --volume "${AeroSupplement}:/data/route-supplement:ro" `
  --volume "${AeroSnapshot}:/data/base-snapshot:ro" `
  loader python -m m5.route_carriers `
  --supplement /data/route-supplement --base-snapshot /data/base-snapshot 2>&1 |
  Tee-Object -FilePath (Join-Path $AeroServingLogs 'load_route_carriers.log')
if ($LASTEXITCODE -ne 0) { throw 'Nap supplement that bai; doi chieu dung snapshot.' }
```

Loader kiểm tra supplement khớp snapshot đang published, SHA-256, coverage và số chuyến. Report: `serving-layer/evidence/route_carrier_load.json`. Đây là phần bổ sung cho dashboard, không thay 20 bảng chuẩn.

## 10. M5 — Xem dashboard lịch sử

```powershell
Start-Process 'http://localhost:8501'
```

Nếu đổi cổng trong serving `.env`, dùng cổng thực từ `docker compose -f $AeroServingCompose ps`.

Nhấn **Làm mới dữ liệu** sau ingest. Kiểm tra các trang:

| Trang | Cần quan sát |
|---|---|
| Tổng quan | Coverage 2022-01 đến 2026-03, số chuyến và KPI |
| Thời gian & mùa vụ | Xu hướng theo kỳ, mùa vụ và giờ theo grain có sẵn |
| Hãng bay, Sân bay xuất phát | Bộ lọc và xếp hạng có dữ liệu |
| Tuyến bay | KPI tuyến theo năm, bản đồ và thông tin hãng từ supplement |
| Danh mục hãng bay & sân bay | Tra cứu và dữ liệu kết nối |
| Phân phối delay | Box-plot theo trường arr/dep và population |
| Dữ liệu & vận hành | Active snapshot, coverage, số dòng, thời điểm verify |
| Streaming | Lúc này có thể đang chờ M4; chưa phải lỗi lịch sử |

**Mốc hoàn thành dashboard M5 lịch sử:** input check đạt, MongoDB verifier đạt, supplement nạp được và các trang lịch sử có dữ liệu. Có thể chụp evidence trước khi tiếp tục M3.

Tỷ lệ lưu 0–1, delay tính phút. Năm 2026 chỉ có quý 1; khi so sánh với năm trước cần ghi rõ phạm vi. Đầu ra này là dữ liệu lịch sử BTS, không phải API live.

## 11. M3 — Dựng Kafka và topic

### 11.1. Xác định network batch thực tế

Terminal A, các job batch đã kết thúc:

```powershell
Set-Location $AeroProject
$AeroSparkNetworks = docker inspect aero-spark --format '{{json .NetworkSettings.Networks}}' |
    ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Khong doc duoc network Spark.' }
$AeroNetworkNames = @($AeroSparkNetworks.PSObject.Properties.Name)
$AeroNetworkNames
if ($AeroNetworkNames.Count -ne 1) {
    throw 'Spark co nhieu/khong co network; chon ro network batch truoc khi tiep tuc.'
}
$AeroBatchNetwork = $AeroNetworkNames[0]
$env:AERO_BATCH_NETWORK = $AeroBatchNetwork
$AeroBatchNetwork
```

Thông thường là `batch-layer_default`. Nếu Spark có nhiều network, kiểm tra `docker network inspect` rồi đặt thủ công `$AeroBatchNetwork` bằng network có Spark/NameNode, sau đó đặt `$env:AERO_BATCH_NETWORK = $AeroBatchNetwork`. Không mặc định chọn network serving.

### 11.2. Khởi động Kafka và đợi sẵn sàng

```powershell
docker compose -f $AeroStreamingCompose config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Kafka Compose loi.' }
docker compose -f $AeroStreamingCompose up -d kafka
if ($LASTEXITCODE -ne 0) { throw 'Khoi dong Kafka that bai.' }
docker compose -f $AeroStreamingCompose ps
docker compose -f $AeroStreamingCompose logs --tail=80 kafka
```

Compose dùng `apache/kafka:4.1.2`, KRaft và volume lưu dữ liệu. `up -d` chưa chứng minh broker đã sẵn sàng. Kiểm tra:

```powershell
docker compose -f $AeroStreamingCompose exec -T kafka `
  /opt/kafka/bin/kafka-broker-api-versions.sh --bootstrap-server kafka:9092
if ($LASTEXITCODE -ne 0) { throw 'Kafka chua san sang; xem log, doi va kiem tra lai.' }
```

### 11.3. Tạo topic và kiểm tra listener

```powershell
docker compose -f $AeroStreamingCompose exec -T kafka /opt/kafka/bin/kafka-topics.sh `
  --bootstrap-server kafka:9092 --create --if-not-exists `
  --topic flight-realtime --partitions 3 --replication-factor 1
if ($LASTEXITCODE -ne 0) { throw 'Tao topic that bai.' }
docker compose -f $AeroStreamingCompose exec -T kafka /opt/kafka/bin/kafka-topics.sh `
  --bootstrap-server kafka:9092 --describe --topic flight-realtime
Test-NetConnection 127.0.0.1 -Port 29092
```

Topic mới cần 3 partitions, replication factor 1. `--if-not-exists` không sửa cấu hình topic đã tồn tại. `TcpTestSucceeded` cần `True`, nhưng TCP thông chưa chứng minh advertised listeners/metadata đúng.

| Client | Bootstrap |
|---|---|
| Python Producer/Consumer trên Windows | `127.0.0.1:29092` |
| Spark trong network batch | `kafka:9092` |

Không đổi bootstrap Windows sang `kafka:9092`. Nếu lỗi metadata, kiểm tra `KAFKA_ADVERTISED_LISTENERS` trong YAML; không dán dòng YAML vào PowerShell.

## 12. M3 — Python, cấu hình và mock

### 12.1. Cài venv và chạy unit tests

```powershell
Set-Location $AeroStreaming
if (-not (Test-Path .\.venv\Scripts\python.exe)) {
    py -3.12 -m venv .venv
}
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if ($LASTEXITCODE -ne 0) { throw 'Cai dependency M3 that bai.' }
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
if ($LASTEXITCODE -ne 0) { throw 'Test schema M3 that bai.' }
```

Hiện có 5 unit tests schema. Cần `OK`; đây chưa phải kiểm thử API/Kafka end-to-end.

### 12.2. Tạo `.env` mà không ghi đè key đã có

```powershell
if (-not (Test-Path .\.env)) { Copy-Item .\.env.example .\.env }
notepad .\.env
```

Đối chiếu:

```dotenv
AVIATIONSTACK_API_KEY=replace_with_your_access_key
AVIATIONSTACK_URL=https://api.aviationstack.com/v1/flights
AVIATIONSTACK_DEP_IATA=JFK
AVIATIONSTACK_LIMIT=25
KAFKA_BOOTSTRAP_SERVERS=127.0.0.1:29092
KAFKA_TOPIC=flight-realtime
POLL_INTERVAL_SECONDS=43200
```

Mock chưa cần key. Key thật chỉ đặt trong `.env`, không đưa vào `.env.example` hay log chia sẻ. Kiểm tra file không bị lưu thành `.env.txt`. Biến network của Compose được đặt trực tiếp trong PowerShell ở mục 11; không dựa vào việc Python load `.env` để cấu hình Docker.

### 12.3. Kiểm tra metadata rồi gửi mock

```powershell
.\.venv\Scripts\python.exe -c "from kafka import KafkaClient; c=KafkaClient(bootstrap_servers='127.0.0.1:29092'); print(c.check_version(timeout=10)); c.close()"
if ($LASTEXITCODE -ne 0) { throw 'Python chua ket noi duoc Kafka.' }

.\.venv\Scripts\python.exe producer.py --mode mock 2>&1 |
  Tee-Object -FilePath (Join-Path $AeroStreamingLogs 'producer_mock.log')
if ($LASTEXITCODE -ne 0) { throw 'Producer mock that bai.' }
.\.venv\Scripts\python.exe consumer.py --max-messages 10 2>&1 |
  Tee-Object -FilePath (Join-Path $AeroStreamingLogs 'consumer_mock.log')
if ($LASTEXITCODE -ne 0) { throw 'Consumer that bai.' }
Set-Location $AeroProject
```

Với state mới, producer tạo hai chuyến AA100/JFK→LAX và DL200/LAX→SFO. Cần các dòng `SENT source=simulated ... partition=... offset=...` và `POLL ... published=2`. Consumer in JSON rồi `READ 2 message(s)` nếu chỉ có hai message. `--max-messages 10` là giới hạn tối đa, không yêu cầu tối thiểu 10.

State nằm ở `streaming-layer/state/producer_state.json`. Nếu snapshot không đổi, lần sau có thể `published=0 unchanged=2`: đó là dedup phía producer. Không xóa state/checkpoint/topic như thao tác restart thông thường. Mock `--loop` cũng không tự tạo thay đổi mới liên tục; để thử update, chỉnh dữ liệu fixture một cách có chủ đích rồi gửi lại hoặc chờ API có snapshot thay đổi.

## 13. Bàn giao output M3 cho M4

Output M3 là **message JSON UTF-8 trong Kafka**, không phải một bộ CSV/Parquet để copy. Consumer chỉ đọc kiểm tra; không chuyển dữ liệu sang M4 và không lấy mất message của M4.

| Nội dung | Giá trị/ý nghĩa |
|---|---|
| Topic | `flight-realtime` |
| Bootstrap M4 | `kafka:9092` trên network batch chung |
| Message key | `flight_key` được producer serialize thành bytes |
| Version/type | `schema_version=1`, `event_type=flight_status_observation` |
| Provenance | `source=simulated` hoặc `aviationstack`, đúng nguồn thực |
| Thời gian | `observed_at` UTC là lúc quan sát/poll, không phải ground truth thời điểm trạng thái đổi |
| Định danh | `flight_key`, `event_id`, `state_fingerprint` theo `flight_schema.py` |
| Fields M4 dùng thêm | `airline_iata`, `departure_iata`, `arrival_iata`, `flight_status`, `departure_scheduled`, `departure_delay` |

M4 parse subset các trường JSON; những trường M3 gửi thêm như arrival fields vẫn có thể nằm trong message. `null` không mặc định là 0. `flight_key` là identity nghiệp vụ best-effort, không phải cam kết mỗi message là một chuyến vật lý khác nhau.

M3 đợi broker ack rồi lưu state, nhưng crash giữa hai bước vẫn có thể phát lại. Không coi `acks=all` hoặc local state là bảo đảm exactly-once. Hợp đồng bàn giao nên giữ log topic, producer, consumer và unit tests của lần chạy thực tế.

## 14. M4 — Kết nối mạng, package và checkpoint

### 14.1. Nối MongoDB vào network batch

Terminal A, đã có `$AeroBatchNetwork` ở mục 11:

```powershell
Set-Location $AeroProject
$AeroMongoId = docker compose -f $AeroServingCompose ps -q mongo
if (-not $AeroMongoId) { throw 'MongoDB chua chay.' }
$AeroMongoNetworks = docker inspect $AeroMongoId --format '{{json .NetworkSettings.Networks}}' |
    ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Khong doc duoc network MongoDB.' }
if (@($AeroMongoNetworks.PSObject.Properties.Name) -notcontains $AeroBatchNetwork) {
    docker network connect --alias mongo $AeroBatchNetwork $AeroMongoId
    if ($LASTEXITCODE -ne 0) { throw 'Noi MongoDB vao network batch that bai.' }
}
docker exec aero-spark python3 -c "import socket; socket.create_connection(('kafka',9092),10).close(); print('KAFKA_TCP_OK'); socket.create_connection(('mongo',27017),10).close(); print('MONGO_TCP_OK')"
if ($LASTEXITCODE -ne 0) { throw 'Spark chua truy cap duoc Kafka/MongoDB.' }
```

Đây là kết nối bổ sung của container hiện tại. Nếu MongoDB bị recreate, làm lại bước này; ordinary stop/start giữ container thì không cần nối lại nếu network còn.

### 14.2. Kiểm tra import và MongoDB từ Spark

PyMongo đã cài ở mục 7. Nếu Spark bị recreate sau đó, cài lại `pymongo==4.10.1` trước khi chạy:

```powershell
docker exec -e PYTHONPATH=/opt/serving-layer `
  -e M5_MONGO_URI=mongodb://mongo:27017 -e M5_DATABASE=aero_m4_test `
  aero-spark python3 -c "from m5.mongo import connect; import m5.stream_writer as w; c, db=connect(); print('MONGO_OK',db.name); print('WRITER',w.__file__); c.close()"
if ($LASTEXITCODE -ne 0) { throw 'Import M5/ket noi MongoDB that bai.' }
```

### 14.3. Kiểm tra metric contract trước khi mở streaming

Khối sau chạy Python trong container, chỉ normalize record mẫu, **không ghi fixture vào MongoDB**:

```powershell
@'
from m5.stream_writer import normalize
record = {
    "pipeline_id": "m4-contract-check",
    "source": "simulated",
    "window_start": "2026-11-29T00:00:00Z",
    "window_end": "2026-11-29T00:05:00Z",
    "revision": 0,
    "dimensions": {},
    "metrics": {"flights": 2, "on_time": 2, "sum_dep_delay": 10.0},
}
normalize(record)
print("CONTRACT_OK")
'@ | docker exec -i -e PYTHONPATH=/opt/serving-layer aero-spark python3 -
if ($LASTEXITCODE -ne 0) { throw 'Contract chua khop; kiem tra source v2 va mount theo muc 3.2.' }
```

Nếu chưa thấy `CONTRACT_OK`, không chạy tiếp rồi coi lỗi sink là lỗi Kafka. Writer v2 ở mục 3.2 phải nằm trong đúng file đang mount.

### 14.4. Kiểm tra HDFS checkpoint root

```powershell
docker compose -f $AeroBatchCompose exec -u root namenode hdfs dfsadmin -safemode get
docker compose -f $AeroBatchCompose exec -u root namenode hdfs dfs -mkdir -p /aero/checkpoints/m4
if ($LASTEXITCODE -ne 0) { throw 'HDFS chua ghi duoc checkpoint.' }
```

## 15. M4 — Chạy thử với mock

### 15.1. Khai báo ở Terminal B mới

Thử mock vào database riêng để không trộn fixture với database dashboard lịch sử:

```powershell
$AeroProject = 'F:\Project-BigData-Storage-and-Processing'
Set-Location $AeroProject
$AeroM4Source = 'simulated'
$AeroM4Database = 'aero_m4_test'
$AeroM4Pipeline = 'm4-flight-status-mock-v1'
$AeroM4Checkpoint = 'hdfs://namenode:9000/aero/checkpoints/m4/flight-status-mock-v1'
```

### 15.2. Chạy foreground và giữ terminal mở

```powershell
docker exec -u root `
  -e PYTHONPATH=/opt/serving-layer `
  -e M5_MONGO_URI=mongodb://mongo:27017 `
  -e "M5_DATABASE=$AeroM4Database" `
  -e "M4_PIPELINE_ID=$AeroM4Pipeline" `
  -e "M4_ALLOWED_SOURCES=$AeroM4Source" `
  -e "M4_CHECKPOINT=$AeroM4Checkpoint" `
  -e M4_KAFKA_BOOTSTRAP=kafka:9092 `
  -e M4_KAFKA_TOPIC=flight-realtime `
  -e M4_STARTING_OFFSETS=earliest `
  aero-spark /opt/spark/bin/spark-submit `
    --master 'local[2]' --driver-memory 2g `
    --conf spark.jars.ivy=/tmp/.ivy2 `
    --packages org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.3 `
    /opt/spark_jobs/m4_flight_status.py
```

Lần đầu cần tải Kafka connector qua Maven; lỗi tải package phải xử lý trước khi kết luận query đã chạy. Lệnh không cần server Jupyter.

Log kỳ vọng: `M4_STARTED` với source `simulated`, topic `flight-realtime`; sau đó `M4_WINDOW ... result=inserted/updated/unchanged`. Query chạy liên tục, chưa trả prompt là bình thường.

### 15.3. M4 đang làm gì?

- Dùng `observed_at` làm event time, timezone UTC.
- Tumbling window 5 phút, watermark 10 phút, trigger 10 giây theo cấu hình mặc định.
- Mở rộng tối đa 8 grouping levels theo carrier, origin, dest.
- Trong mỗi source/window/group, giữ observation mới nhất theo `(event_time, event_id)` cho mỗi `flight_key`.
- Tính full aggregate: flights, cancelled, diverted, on_time, delayed15, delayed60, sum_dep_delay.
- Output mode `update`: có thể ghi window đang mở, không phải chờ đủ 5 phút.
- Checkpoint lưu offset/state; MongoDB revision tăng khi payload thay đổi, unchanged thì không tăng.

Với checkpoint mới, `earliest` cho phép đọc mock đã gửi ở mục 12. Với checkpoint đã tồn tại, Spark tiếp tục tiến độ đã lưu; đổi `startingOffsets` không ép đọc lại toàn bộ checkpoint cũ. Không xóa checkpoint chỉ để thấy lại dữ liệu trên UI.

## 16. M4 — Kiểm tra MongoDB và dashboard thử

### 16.1. Query database thử ở Terminal A

```powershell
Set-Location $AeroProject
docker compose -f $AeroServingCompose exec -T mongo mongosh aero_m4_test --quiet `
  --eval 'db.stream_window_kpi.countDocuments({})'
docker compose -f $AeroServingCompose exec -T mongo mongosh aero_m4_test --quiet `
  --eval 'db.stream_window_kpi.find().sort({date:-1,window_start:-1}).limit(10).forEach(printjson)'
```

Cần có document pipeline `m4-flight-status-mock-v1`, source `simulated`. M4 hiện lưu `_id` cùng các trường phẳng:

```text
pipeline_id, source, date, window_start, window_end, revision,
carrier, origin, dest,
flights, cancelled, diverted, on_time, delayed15, delayed60,
sum_dep_delay, ingested_at
```

`date` là ngày UTC; `window_start`/`window_end` là chuỗi giờ UTC `HH:MM:SS`; `ingested_at` là BSON datetime. Dimension không thuộc group hiện tại là `.`. Không áp dụng schema 7 trường nested của guide cũ cho document lưu thật này.

Với topic/checkpoint thử mới chỉ có hai mock mặc định trong cùng window, overall có flights=2, on_time=2, delayed15=0, delayed60=0, sum_dep_delay=10.0. Số document không bằng số message vì có nhiều cấp grouping; không cộng chồng các cấp này để tính tổng chuyến.

### 16.2. Dashboard thử trên cổng 8502

Dashboard chính dùng `aero_m5`, nên không hiện dữ liệu trong `aero_m4_test`. Mở Terminal C:

```powershell
$AeroProject = 'F:\Project-BigData-Storage-and-Processing'
Set-Location $AeroProject
docker compose -f .\serving-layer\compose.yml run --rm --no-deps `
  -p 127.0.0.1:8502:8501 -e M5_DATABASE=aero_m4_test dashboard
```

Giữ terminal mở, truy cập `http://localhost:8502`, chọn **Streaming**. Database thử chưa có historical snapshot là bình thường; trang Streaming đọc collection riêng. Không cần nạp lại 20 bảng vào database thử này.

UI refresh khoảng 10 giây. Với mock gửi một lần, cảnh báo không có cập nhật hơn 60 giây có thể xuất hiện đúng với thực tế; nó không tự chứng minh job đã lỗi. Producer mặc định ở chế độ changes nên bỏ qua snapshot không đổi. Profile snapshots trong runbook mới gọi API thật mỗi phút và phát observations mới; không phát response cache để giả cập nhật.

## 17. Chạy AviationStack thật qua M3 → M4

### 17.1. Chuẩn bị API key ở Terminal A

```powershell
Set-Location $AeroStreaming
notepad .\.env
```

Thay `AVIATIONSTACK_API_KEY` bằng key thật, kiểm tra quyền endpoint và hạn mức của tài khoản. Không mặc định con số quota trong log/guide cũ còn đúng với gói hiện tại. Client hiện lấy trang đầu, filter `dep_iata=JFK`, limit 25 theo `.env`; đây là mẫu quan sát, không phải toàn bộ chuyến bay Hoa Kỳ/thế giới.

### 17.2. Chuyển M4 sang source và checkpoint live

Dừng query mock tại Terminal B bằng `Ctrl+C`; kiểm tra không còn job M4 cũ trước khi chạy query mới. Nếu terminal đã đóng nhưng nghi job vẫn còn, dùng `docker top aero-spark` để xác minh; không mở nhiều writer cùng pipeline/checkpoint.

Trong Terminal B, đổi bốn biến:

```powershell
$AeroM4Source = 'aviationstack'
$AeroM4Database = 'aero_m5'
$AeroM4Pipeline = 'm4-flight-status-v1'
$AeroM4Checkpoint = 'hdfs://namenode:9000/aero/checkpoints/m4/flight-status-v1'
```

Nếu serving thực tế dùng database khác, đặt `$AeroM4Database` đúng tên dashboard đang dùng. **Chạy lại nguyên khối `docker exec ... spark-submit` mục 15.2** với các biến trên. Không chỉ đổi biến rồi chờ query cũ tự thay cấu hình: query phải được khởi động lại.

M4 live lọc `aviationstack`, bỏ qua mock cũ. Checkpoint/pipeline live riêng giúp không dùng tiến độ query mock cho query live.

### 17.3. Gọi API một lần rồi kiểm tra output M3

Sau khi query M4 live khởi động, Terminal A:

```powershell
Set-Location $AeroStreaming
.\.venv\Scripts\python.exe producer.py --mode api 2>&1 |
  Tee-Object -FilePath (Join-Path $AeroStreamingLogs 'producer_api.log')
if ($LASTEXITCODE -ne 0) { throw 'Producer API that bai; kiem tra API/Kafka.' }
.\.venv\Scripts\python.exe consumer.py --max-messages 100 2>&1 |
  Tee-Object -FilePath (Join-Path $AeroStreamingLogs 'consumer_api.log')
if ($LASTEXITCODE -ne 0) { throw 'Consumer that bai.' }
Set-Location $AeroProject
```

Tìm `SENT source=aviationstack` và JSON có `source: aviationstack`. Consumer đọc từ đầu topic, nên có thể gặp mock/record cũ trước; nếu backlog vượt giới hạn thì tăng số message để đến offset vừa gửi. Không coi 100 message đầu là toàn bộ đều từ API.

Nếu `published=0`, kiểm tra `returned`, `unchanged`, `invalid`: API có thể rỗng, identity thiếu hoặc snapshot chưa đổi. Mặc định producer chỉ poll một lần. API `--loop` cần `--max-requests` và dùng `POLL_INTERVAL_SECONDS` nếu không truyền `--interval-seconds`; mặc định 43200 giây = 12 giờ. Profile snapshot mỗi phút nằm trong runbook mới, tách khỏi chế độ changes mặc định. Cân đối quota trước khi bật loop; trigger Spark không làm API tự được gọi nhiều hơn.

### 17.4. Kiểm tra output M4 live và dashboard chính

```powershell
docker compose -f $AeroServingCompose exec -T mongo mongosh aero_m5 --quiet `
  --eval 'db.stream_window_kpi.find().sort({date:-1,window_start:-1}).limit(10).forEach(printjson)'
Start-Process 'http://localhost:8501'
```

Nếu đã đổi database/cổng, thay tương ứng. Chọn **Streaming**, kiểm tra source `aviationstack`, pipeline live và `ingested_at`. Cần quan sát cả producer log, `M4_WINDOW`, document MongoDB và UI; `M4_STARTED` một mình chưa đủ chứng minh sink hoạt động.

**Lưu ý schema/UI:** bản v2 có visualization Streaming và query UTC xuyên ngày. Dữ liệu cũ được đọc tương thích; writer mới giữ cùng logical ID. Không chạy hai query/writer khác nhau cho một pipeline/checkpoint. Xem runbook mới để dùng scripts khởi động/verify và xuất evidence.

## 18. Dừng và tiếp tục hôm sau

### 18.1. Dừng sau buổi chạy

Lưu notebook/evidence, dừng Jupyter, dừng query M4 và dashboard thử ở các terminal tương ứng. Sau khi không còn job cần giữ, Terminal A:

```powershell
docker compose -f $AeroStreamingCompose stop
docker compose -f $AeroServingCompose stop
docker compose -f $AeroBatchCompose stop
```

Không dùng `down -v` để dừng thông thường: nó có thể xóa dữ liệu HDFS, Kafka hoặc MongoDB. Giữ producer state và checkpoint nếu tiếp tục cùng pipeline.

### 18.2. Mở lại

Khai báo lại mục 2.3 trong Terminal A, rồi:

```powershell
docker compose -f $AeroBatchCompose up -d
docker compose -f $AeroServingCompose up -d mongo dashboard
```

Kiểm tra HDFS, mount và database. Chạy lại mục 11.1 để đặt đúng `$AeroBatchNetwork`/`$env:AERO_BATCH_NETWORK`, rồi `docker compose -f $AeroStreamingCompose up -d kafka`. Nếu MongoDB bị recreate, nối lại network ở mục 14.1. Nếu Spark bị recreate, cài lại thư viện cần thiết trước khi dùng.

Khi dữ liệu/volumes còn đúng và đã được verify, không cần tải CSV, nạp raw, chạy ETL/EDA hoặc load lại MongoDB chỉ để mở dashboard. Khởi chạy lại job M4 với đúng database, source, pipeline và checkpoint cũ. Chạy producer khi muốn thu thập thêm observations; M4 không tự gọi API.

Nếu cần xuất/nạp tiếp snapshot sau khi mở terminal mới, mở file `pipeline_context.json` đã lưu ở mục 8, lấy đúng đường dẫn snapshot/supplement; không chọn timestamp cũ chỉ vì nó xuất hiện trong ví dụ.

## 19. Lỗi thường gặp

| Triệu chứng | Cách kiểm tra và xử lý |
|---|---|
| Không có Docker Server / thiếu `dockerDesktopLinuxEngine` | Mở Docker Desktop, đợi engine, kiểm tra `docker version` |
| Container trùng tên hoặc vẫn mount project cũ | Kiểm tra Compose project/container và `.Mounts`; không xóa volume để đổi folder |
| Không thấy CSV trong container | Kiểm tra `batch-layer/BTS_ZIP`, đúng tên và đúng cấp thư mục |
| `hdfs: command not found` trong shell | Dùng `bash -c` như mục 5 hoặc gọi trực tiếp `namenode hdfs ...` |
| `File exists` khi nạp | Xác minh raw đã có; bổ sung file thiếu, không tự ghi đè toàn bộ |
| HDFS 0 DataNode / safe mode ON | Xem log NameNode/DataNode, chờ sẵn sàng; không bỏ qua lỗi bằng force |
| ETL/verifier FAIL | Sửa tháng/schema/ngày lỗi trước EDA; đọc log và summary |
| EDA `No module named plotly` | Cài Plotly trong container Spark, không chỉ trên Windows |
| EDA chạy nhầm Python Windows | Dùng nbconvert trong container hoặc chọn kernel Jupyter container |
| `RuntimeError: no running event loop` xuất hiện trước traceback nbconvert | Đọc lỗi cell cuối; trong tình huống cũ nguyên nhân thực là thiếu Plotly |
| WARN WindowExec/NativeCodeLoader/column already exists | Phân biệt cảnh báo với exception/exit code; WindowExec có thể ảnh hưởng hiệu năng |
| Thiếu KPI/box khi export | ETL chưa đủ; cần EDA build 13 KPI và 7 box, kiểm tra đúng analytics root |
| Snapshot/supplement không khớp | Chọn đúng cặp, xuất lại supplement từ snapshot đang published |
| Dashboard chưa có historical snapshot | Kiểm tra input check, loader, verifier và active snapshot; nhấn Làm mới dữ liệu |
| Network Kafka không tồn tại | Khởi động batch, lấy network Spark và đặt `$env:AERO_BATCH_NETWORK` |
| `NoBrokersAvailable` / timeout metadata | Kiểm tra readiness, topic, listener Windows 29092 và advertised host |
| `No module named m5` | Thêm mount mục 3.1, recreate Spark khi không có job, đặt PYTHONPATH |
| `No module named pymongo` | Cài vào chính Python Spark; container mới có thể chưa có package |
| `Unsupported streaming metric` / invalid sum_dep_delay | Kiểm tra writer v2/mount mục 3.2, chạy `CONTRACT_OK` mục 14.3 |
| Producer `published=0 unchanged=...` | Snapshot đã gửi; kiểm tra state, không phải mặc định Kafka lỗi |
| M4 source aviationstack nhưng chỉ có mock | Dùng source simulated với query thử, hoặc chạy API thật; source không tự đổi |
| `M4_STARTED` nhưng không có window | Kiểm tra message mới/retained, checkpoint offsets, source filter, schema và event time |
| UI chính trống nhưng MongoDB test có dữ liệu | Hai database khác nhau; dùng dashboard thử 8502 hoặc query đúng live DB |
| UI stale sau 60 giây | Đối chiếu nhịp polling và dedup; mock/API không đổi không tạo update mới |
| Consumer chỉ hiện mock cũ | Consumer đọc earliest; đối chiếu offset vừa gửi và tăng giới hạn đọc |
| Spark thiếu Kafka connector | Kiểm tra `--packages`, kết nối Maven và quyền ghi Ivy cache |
| Pipeline chậm/hết RAM | Dừng job Spark khác, kiểm tra Docker RAM; collect_list và chuyển state về driver có giới hạn quy mô |

## 20. Output, nghiệm thu và tài liệu gốc

### 20.1. Output nằm ở đâu?

| Output | Vị trí |
|---|---|
| CSV nguồn | `batch-layer/BTS_ZIP` |
| Raw và Parquet sạch | HDFS `/aero/raw/bts`, `/aero/processed` |
| KPI/box lịch sử | HDFS `/aero/analytics/eda/kpi`, `/aero/analytics/eda/box` |
| Notebook/evidence M2 | `batch-layer/spark_jobs/evidence` |
| Snapshot 41 file | `batch-layer/spark_jobs/export/m2_to_m5/<timestamp>` |
| Supplement | `batch-layer/spark_jobs/export/m2_route_carriers/<timestamp>` |
| Logs lần chạy | `batch-layer/logs/<tag>`, `serving-layer/logs/<tag>`, `streaming-layer/logs/<tag>` |
| Reports M5 | `serving-layer/evidence` |
| Dữ liệu lịch sử phục vụ | MongoDB `aero_m5`, 20 bảng KPI/box cùng metadata/supplement |
| Output M3 | Kafka topic `flight-realtime`; local producer state ở `streaming-layer/state` |
| Output M4 mock | MongoDB `aero_m4_test.stream_window_kpi` |
| Output M4 live | MongoDB `aero_m5.stream_window_kpi` theo cấu hình mặc định |
| Checkpoint M4 | HDFS `/aero/checkpoints/m4/flight-status-mock-v1` và `/aero/checkpoints/m4/flight-status-v1` |
| Dashboard | Lịch sử/live `http://localhost:8501`; mock thử `http://localhost:8502` khi đã mở Terminal C |

### 20.2. Các mốc cần xác nhận

- [ ] M1: đủ 51 tên CSV, không rỗng, raw HDFS đúng kỳ.
- [ ] M2: ETL 51/51, verifier PASS; số dòng được ghi nhận và đối chiếu.
- [ ] M2: EDA đủ 13 KPI + 7 box, executed notebook mới, evidence đã đọc và giải thích lỗi nếu có.
- [ ] Bàn giao: snapshot đủ coverage/41 file, supplement đúng snapshot.
- [ ] M5: input check PASS, load thành công, 20 bảng verify PASS, supplement nạp được.
- [ ] Dashboard lịch sử có dữ liệu, coverage/đơn vị hiển thị đúng.
- [ ] M3: unit tests OK; Kafka topic/listeners đúng; Producer và Consumer có evidence của lần chạy.
- [ ] M3 API: thực sự nhận source aviationstack khi cần nghiệm thu API thật; mock không thay bằng chứng này.
- [ ] M4: network/import/CONTRACT_OK đạt; query chạy và có M4_WINDOW, document MongoDB đúng source/schema.
- [ ] UI Streaming đọc đúng database và hiển thị dữ liệu tương ứng.
- [ ] Kiểm thử riêng late data, duplicate/replay, restart với checkpoint cũ, lỗi sink và revision trước khi nghiệm thu streaming.
- [ ] Bổ sung event HDFS sink nếu yêu cầu nghiệm thu M4 bao gồm sự kiện chuẩn hóa trên HDFS.

Lần chạy thành công theo guide chứng minh luồng local trong phạm vi đã kiểm tra. Không tự suy ra exactly-once toàn hệ thống, hoàn tất Kubernetes/Cloud, mọi benchmark Spark đều thành công hoặc có đầy đủ HDFS event output.

### 20.3. Guide và code đã đối chiếu

- [M1 — Hướng dẫn thành viên 1](batch-layer/doc_guide/AERO_Member1_End_to_End_Guide_vi.md)
- [M2 — Từ đầu đến output đầy đủ](batch-layer/doc_guide/HUONG_DAN_CHAY_TU_DAU_DEN_OUTPUT_M2.md)
- [M2 — EDA lite](batch-layer/doc_guide/HUONG_DAN_CHAY_EDA_LITE.md)
- [M2 → M5 — Bàn giao](batch-layer/doc_guide/HUONG_DAN_BAN_GIAO_M2_M5.md)
- [M5 — README](serving-layer/README.md)
- [M5 — Hướng dẫn đầy đủ](serving-layer/doc_guide/HUONG_DAN_CHAY_TU_DAU_DEN_OUTPUT_M5.md)
- [M5 — Hướng dẫn ngắn](serving-layer/doc_guide/HUONG_DAN_CHAY_M5.md)
- [M3 — README chạy nhanh](streaming-layer/README.md)
- [M3 — API/Kafka và bàn giao](streaming-layer/README_M3_API_KAFKA_HANDOFF.md)
- [M3 — Workflow đầy đủ](streaming-layer/README_M3_API_KAFKA_HANDOFF_FULL.md)
- [M4 — Guide hiện tại](batch-layer/doc_guide/M4_SUMMARY.md)
- [M4 — Source thực thi](batch-layer/spark_jobs/m4_flight_status.py)
- [M5 — Normalizer/writer](serving-layer/m5/stream_writer.py)
- [M4 → M5 — Contract cũ cần đồng bộ](serving-layer/contracts/M4_TO_M5.md)

Một số guide gốc còn dùng đường dẫn máy thành viên khác, trạng thái branch cũ hoặc schema cũ. Khi có khác biệt, đối chiếu source thực thi, Compose, manifest và kết quả lần chạy hiện tại; không lấy số liệu mẫu làm bằng chứng mới.
