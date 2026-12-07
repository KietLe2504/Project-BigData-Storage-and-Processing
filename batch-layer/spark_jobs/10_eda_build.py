# 10_eda_build.py
# Build bảng KPI và box-plot từ /aero/processed (nội dung = 6 cell code đầu của eda_lite.ipynb), để chạy bằng spark-submit.
# Cấu hình bằng biến môi trường: AERO_MONTHS (ví dụ "2022-01:2022-12"; bỏ trống = toàn bộ 2022-01 đến 2026-03),
# AERO_PROCESSED, AERO_ANALYTICS, AERO_HDFS. Tháng đã build sẽ được bỏ qua (FORCE_REBUILD = False).

# ======== cell 1: môi trường và cấu hình ========
import os, sys, glob, re, time, json, io, contextlib, datetime as dt
if os.path.isdir("/opt/spark"):
    os.environ.setdefault("SPARK_HOME", "/opt/spark")
try:
    import pyspark
except ModuleNotFoundError:
    sys.path.insert(0, "/opt/spark/python")
    sys.path.extend(glob.glob("/opt/spark/python/lib/py4j-*-src.zip"))
    import pyspark
from pyspark.sql import SparkSession, Window, functions as F, types as T
from pyspark import StorageLevel

# ── Đường dẫn ──
PROCESSED    = os.environ.get("AERO_PROCESSED", "/aero/processed")       # đầu ra của 06_batch_process_all.py
ANALYTICS    = os.environ.get("AERO_ANALYTICS", "/aero/analytics/eda")   # nơi ghi kết quả phân tích
HDFS_URI     = os.environ.get("AERO_HDFS", "hdfs://namenode:9000")
WAREHOUSE    = os.environ.get("AERO_WAREHOUSE", (HDFS_URI + "/aero/warehouse") if HDFS_URI else "/tmp/aero_warehouse")
EVIDENCE_DIR = os.environ.get("AERO_EVIDENCE", "./evidence")

def month_range(start, end):
    (y, m), (ey, em), out = start, end, []
    while (y, m) <= (ey, em):
        out.append((y, m)); m += 1
        if m > 12: y, m = y + 1, 1
    return out

MONTHS = month_range((2022, 1), (2026, 3))       # toàn bộ 51 tháng. Muốn chạy thử: month_range((2022, 1), (2022, 3))
_env = os.environ.get("AERO_MONTHS")
if _env:
    _ym = lambda s: tuple(int(x) for x in s.split("-"))
    MONTHS = [_ym(s) for s in _env.split(",")] if "," in _env else month_range(*[_ym(s) for s in _env.split(":")])
FORCE_REBUILD = False                            # False: tháng nào đã build rồi thì bỏ qua (chạy lại được sau khi bị ngắt)

# ── Quy ước chỉ số (định nghĩa ở MỘT chỗ) ──
LATE_MIN    = 15      # chuyến "trễ" khi ARR_DELAY >= 15 phút (chuẩn DOT/BTS)
MIN_FLIGHTS = 200     # nhóm nhỏ hơn bị loại khi xếp hạng
MIN_BOX_N   = 30      # box-plot của nhóm nhỏ hơn được gắn reliable=False
W_DELAY, W_SEVERE, W_CANCEL, W_DIVERT = 0.50, 0.20, 0.25, 0.05   # trọng số reliability_score (chỉ số tự định nghĩa)

spark = (SparkSession.builder.master("local[2]").appName("usaero-eda")
         .config("spark.driver.memory", "2g")
         .config("spark.sql.shuffle.partitions", os.environ.get("AERO_SHUFFLE", "8"))
         .config("spark.sql.adaptive.enabled", "true").config("spark.sql.session.timeZone", "UTC")
         .config("spark.sql.sources.partitionOverwriteMode", "dynamic").config("spark.sql.warehouse.dir", WAREHOUSE))
if HDFS_URI:
    spark = spark.config("spark.hadoop.fs.defaultFS", HDFS_URI)
spark = spark.getOrCreate()
spark.sparkContext.setLogLevel("WARN")
print("pyspark", pyspark.__version__, "| Spark", spark.version, "| python", sys.version.split()[0],
      f"| {len(MONTHS)} tháng: {MONTHS[0][0]}-{MONTHS[0][1]:02d} → {MONTHS[-1][0]}-{MONTHS[-1][1]:02d}")

# ======== cell 2: nạp và chuẩn hóa ========
# ── Nạp dữ liệu theo tháng: chỉ đọc đúng thư mục year=/month= cần (partition pruning) ──
def _hpath(p):
    path = spark._jvm.org.apache.hadoop.fs.Path(p)
    return path, path.getFileSystem(spark._jsc.hadoopConfiguration())

def month_dir(y, m):
    for name in (f"month={m:02d}", f"month={m}"):
        p = f"{PROCESSED}/year={y}/{name}"
        path, fs = _hpath(p)
        if fs.exists(path): return p
    return None

def load_months(months, verbose=True):
    found = [p for p in (month_dir(y, m) for y, m in months) if p]
    miss = [f"{y}-{m:02d}" for y, m in months if not month_dir(y, m)]
    if miss and verbose: print(f"⚠ Thiếu {len(miss)} tháng (bỏ qua): {', '.join(miss)}")
    if not found: raise FileNotFoundError(f"Không có partition nào dưới {PROCESSED}")
    return spark.read.option("basePath", PROCESSED).parquet(*found)

# ── Tên cột có thể khác nhau: khai báo các tên ứng viên cho mỗi trường logic ──
COLS = {"fl_date": ["FL_DATE", "FlightDate"], "carrier": ["OP_UNIQUE_CARRIER", "OP_CARRIER", "REPORTING_AIRLINE", "CARRIER"],
        "origin": ["ORIGIN"], "dest": ["DEST"], "tail": ["TAIL_NUM"], "crs_dep_time": ["CRS_DEP_TIME"],
        "dep_delay": ["DEP_DELAY"], "arr_delay": ["ARR_DELAY"], "cancelled": ["CANCELLED"], "diverted": ["DIVERTED"],
        "cancel_code": ["CANCELLATION_CODE"], "d_carrier": ["CARRIER_DELAY"], "d_weather": ["WEATHER_DELAY"],
        "d_nas": ["NAS_DELAY"], "d_security": ["SECURITY_DELAY"], "d_late_aircraft": ["LATE_AIRCRAFT_DELAY"]}
REQUIRED = ["fl_date", "carrier", "origin", "dest", "dep_delay", "arr_delay", "cancelled"]
CAUSES = ["carrier", "weather", "nas", "security", "late_aircraft"]
COLMAP = {}

def prepare(raw):
    """Chuẩn hóa MỘT lần ở MỘT chỗ. Hai quy tắc null quan trọng nhất:
       • ARR_DELAY/DEP_DELAY null = chuyến hủy/chuyển hướng → KHÔNG điền 0 (nếu điền, chuyến hủy bị tính là đúng giờ).
       • Cột nguyên nhân trễ null = chuyến không trễ ≥15' → điền 0."""
    global COLMAP
    low = {c.lower(): c for c in raw.columns}
    m = {k: next((low[c.lower()] for c in cands if c.lower() in low), None) for k, cands in COLS.items()}
    miss = [k for k in REQUIRED if m[k] is None]
    if miss: raise ValueError(f"Thiếu cột bắt buộc {miss}. Cột hiện có: {raw.columns}")
    COLMAP = m
    col = lambda k, t="double": F.col(f"`{m[k]}`").cast(t) if m[k] else F.lit(None).cast(t)
    d = raw.select(
        F.to_date(F.col(f"`{m['fl_date']}`")).alias("fl_date"),
        *[F.col(f"`{m[k]}`").cast("string").alias(k) for k in ("carrier", "origin", "dest")],
        col("tail", "string").alias("tail"), col("crs_dep_time", "int").alias("crs_dep_time"),
        col("dep_delay").alias("dep_delay"), col("arr_delay").alias("arr_delay"),
        F.coalesce(col("cancelled", "int"), F.lit(0)).alias("cancelled"),
        F.coalesce(col("diverted", "int"), F.lit(0)).alias("diverted"),
        col("cancel_code", "string").alias("cancel_code"),
        *[F.coalesce(col(f"d_{k}"), F.lit(0.0)).alias(f"d_{k}") for k in CAUSES],
    ).where(F.col("fl_date").isNotNull())
    return (d.withColumn("year", F.year("fl_date")).withColumn("month", F.month("fl_date")).withColumn("day", F.dayofmonth("fl_date"))
             .withColumn("dep_hour", (F.floor(F.col("crs_dep_time") / 100) % 24).cast("int"))
             .withColumn("dep_min", (F.col("crs_dep_time") % 100).cast("int"))
             .withColumn("operated", ((F.col("cancelled") == 0) & (F.col("diverted") == 0)).cast("int"))
             .withColumn("arr_delay_ok", F.when(F.col("operated") == 1, F.col("arr_delay")))     # null nếu hủy/chuyển hướng
             .withColumn("dep_delay_ok", F.when(F.col("cancelled") == 0, F.col("dep_delay")))
             .withColumn("air_gain", F.when(F.col("arr_delay_ok").isNotNull() & F.col("dep_delay_ok").isNotNull(),
                                            F.col("dep_delay_ok") - F.col("arr_delay_ok"))))     # >0: bù được giờ trên không

# ── Bảng tra nhỏ (dùng cho broadcast join) ──
CARRIERS = {"AA": "American", "DL": "Delta", "UA": "United", "WN": "Southwest", "B6": "JetBlue", "AS": "Alaska", "NK": "Spirit",
            "F9": "Frontier", "G4": "Allegiant", "HA": "Hawaiian", "YX": "Republic", "OO": "SkyWest", "MQ": "Envoy", "9E": "Endeavor",
            "OH": "PSA", "YV": "Mesa", "QX": "Horizon", "ZW": "Air Wisconsin", "C5": "CommutAir", "G7": "GoJet", "CP": "Compass",
            "SY": "Sun Country", "MX": "Breeze", "9K": "Cape Air"}
def carrier_lookup(): return spark.createDataFrame(list(CARRIERS.items()), ["carrier", "carrier_name"])

def _nth_weekday(y, m, weekday, n):                 # weekday 0=Thứ hai; n>0: thứ n; n=-1: thứ cuối cùng
    if n > 0:
        d = dt.date(y, m, 1); return d + dt.timedelta(days=(weekday - d.weekday()) % 7 + 7 * (n - 1))
    d = dt.date(y + (m == 12), (m % 12) + 1, 1) - dt.timedelta(days=1)
    return d - dt.timedelta(days=(d.weekday() - weekday) % 7)

def holiday_df(years=range(2021, 2028), window=3):
    """Ngày trong ±3 ngày quanh 6 kỳ nghỉ lớn của Mỹ."""
    best = {}
    for y in years:
        hol = {"new_year": dt.date(y, 1, 1), "memorial": _nth_weekday(y, 5, 0, -1), "july4": dt.date(y, 7, 4),
               "labor": _nth_weekday(y, 9, 0, 1), "thanksgiving": _nth_weekday(y, 11, 3, 4), "christmas": dt.date(y, 12, 25)}
        for name, d0 in hol.items():
            for off in range(-window, window + 1):
                d = d0 + dt.timedelta(days=off)
                if d not in best or abs(off) < abs(best[d][1]): best[d] = (name, off)
    sch = T.StructType([T.StructField("fl_date", T.DateType()), T.StructField("holiday", T.StringType()), T.StructField("holiday_offset", T.IntegerType())])
    return spark.createDataFrame([(d, n, o) for d, (n, o) in best.items()], sch)

def peek(df, n=15):
    try:
        pdf = df.limit(n).toPandas()
        try: display(pdf)
        except NameError: print(pdf.to_string())
    except Exception:
        df.show(n, truncate=False)

def timed(fn):
    t = time.time(); r = fn(); return r, round(time.time() - t, 2)

# ======== cell 3: lõi KPI ========
# ── Ý TƯỞNG 1: chỉ tính các cột CỘNG ĐƯỢC (đếm, tổng) một lần cho mỗi tháng. Mọi mức ngày/tháng/năm là phép CỘNG lại;
#    tỷ lệ luôn tính từ tổng (không lấy trung bình của các tỷ lệ). Nhờ vậy các mức khớp nhau và thêm 1 tháng chỉ tốn 1 tháng. ──
def _add_exprs():
    a, dp = F.col("arr_delay_ok"), F.col("dep_delay_ok")
    cnt = lambda cond: F.sum(F.when(cond, 1).otherwise(0))
    E = [("flights", F.count(F.lit(1))), ("cancelled", F.sum("cancelled")), ("diverted", F.sum("diverted")),
         ("arr_n", F.count(a)), ("on_time", cnt(a < LATE_MIN)),
         ("delayed15", cnt(a >= 15)), ("delayed60", cnt(a >= 60)),
         ("sum_arr_delay", F.sum(a)), ("sum_arr_delay_pos", F.sum(F.when(a > 0, a).otherwise(0.0))),
         ("sum_arr_delay_late", F.sum(F.when(a >= LATE_MIN, a).otherwise(0.0))),
         ("dep_n", F.count(dp)), ("dep_delayed15", cnt(dp >= 15)), ("sum_dep_delay_pos", F.sum(F.when(dp > 0, dp).otherwise(0.0))),
         ("gain_n", F.count("air_gain")), ("sum_air_gain", F.sum("air_gain"))]
    E += [(f"cause_{k}", F.sum(f"d_{k}")) for k in CAUSES]
    E += [(f"cancel_{k}", cnt(F.col("cancel_code") == k.upper())) for k in "abcd"]       # A=hãng, B=thời tiết, C=NAS, D=an ninh
    return E

ADD_COLS = [n for n, _ in _add_exprs()]

def kpi_base(df, keys):
    return df.groupBy(*keys).agg(*[e.alias(n) for n, e in _add_exprs()])

def rollup(base, keys):
    """Cộng các cột cộng được theo khóa thô hơn. n_days = số ngày có dữ liệu (để tính chuyến/ngày, nhận biết năm chưa đủ)."""
    cols = set(base.columns)
    if "n_days" in cols: nd = [F.sum("n_days").alias("n_days")]
    elif {"year", "month", "day"} <= cols: nd = [F.countDistinct("year", "month", "day").alias("n_days")]
    else: nd = []
    return base.groupBy(*keys).agg(*nd, *[F.sum(c).alias(c) for c in ADD_COLS])

def _r(num, den):
    return F.when(F.col(den) > 0, F.col(num) / F.col(den))

def finalize(df):
    rates = {"cancel_rate": _r("cancelled", "flights"), "divert_rate": _r("diverted", "flights"),
             "otp_operated": _r("on_time", "arr_n"),       # đúng giờ trên các chuyến đã đo được giờ đến
             "otp_scheduled": _r("on_time", "flights"),    # đúng giờ trên TẤT CẢ chuyến lên lịch (hủy/chuyển hướng = không đúng giờ)
             "delay15_rate": _r("delayed15", "arr_n"), "severe60_rate": _r("delayed60", "arr_n"),
             "avg_arr_delay_net": _r("sum_arr_delay", "arr_n"),        # giữ số âm (đến sớm bù trừ)
             "avg_arr_delay_pos": _r("sum_arr_delay_pos", "arr_n"),    # chỉ tính phần trễ
             "avg_delay_when_late": _r("sum_arr_delay_late", "delayed15"),
             "dep_delay15_rate": _r("dep_delayed15", "dep_n"), "avg_dep_delay_pos": _r("sum_dep_delay_pos", "dep_n"),
             "avg_air_gain": _r("sum_air_gain", "gain_n"),
             **{f"cancel_share_{n}": _r(f"cancel_{k}", "cancelled") for k, n in zip("abcd", ("carrier", "weather", "nas", "security"))}}
    out = df.select("*", *[v.alias(k) for k, v in rates.items()])
    cc = [f"cause_{k}" for k in CAUSES]
    out = out.withColumn("cause_total", sum(F.coalesce(F.col(c), F.lit(0.0)) for c in cc))
    out = out.select("*", *[F.when(F.col("cause_total") > 0, F.col(c) / F.col("cause_total")).alias(c + "_share") for c in cc])
    z = lambda c: F.coalesce(F.col(c), F.lit(0.0))
    pen = W_DELAY * z("delay15_rate") + W_SEVERE * z("severe60_rate") + W_CANCEL * z("cancel_rate") + W_DIVERT * z("divert_rate")
    return out.withColumn("reliability_score", F.greatest(F.lit(0.0), F.least(F.lit(100.0), 100 * (1 - pen))))   # chỉ số tự định nghĩa 0-100

# ======== cell 4: box-plot ========
# ── Ý TƯỞNG 2: box-plot CHÍNH XÁC từ biểu đồ tần suất cộng được. ──
# Phân vị không cộng được, nhưng "số chuyến có delay = v phút" thì cộng được. BTS ghi delay là số phút nguyên nên biểu đồ tần suất
# (mỗi giá trị v một dòng) giữ nguyên thông tin: tính một lần mỗi tháng, mọi mức ngày/tháng/năm chỉ cần cộng lại rồi đọc phân vị.
def build_hist(df):
    one = lambda var, c: df.select("year", "month", "day", "carrier", F.lit(var).alias("var"), F.round(c).cast("int").alias("v"))
    return (one("arr", "arr_delay_ok").unionByName(one("dep", "dep_delay_ok")).where(F.col("v").isNotNull())
            .groupBy("year", "month", "day", "carrier", "var", "v").agg(F.count(F.lit(1)).alias("n")))

def box_from_hist(hist, keys, population):
    """Thống kê box-plot theo `keys`: population 'all' (mọi chuyến đã bay) hoặc 'late' (chỉ chuyến trễ ≥15 phút)."""
    g = keys + ["var"]
    h = hist if population == "all" else hist.where(F.col("v") >= LATE_MIN)
    d = h.groupBy(*g, "v").agg(F.sum("n").alias("n"))
    d = (d.withColumn("cum", F.sum("n").over(Window.partitionBy(*g).orderBy("v")))       # tần suất tích lũy
          .withColumn("total", F.sum("n").over(Window.partitionBy(*g))))
    q = lambda p: F.min(F.when(F.col("cum") >= F.greatest(F.lit(1), F.ceil(F.col("total") * p - 1e-9)), F.col("v")))   # phân vị theo hạng gần nhất
    st = (d.groupBy(*g).agg(F.max("total").alias("n"), F.min("v").alias("min"), F.max("v").alias("max"),
                            F.sum(F.col("v") * F.col("n")).alias("_s1"), F.sum(F.col("v") * F.col("v") * F.col("n")).alias("_s2"),
                            q(0.05).alias("p05"), q(0.25).alias("q1"), q(0.50).alias("median"), q(0.75).alias("q3"),
                            q(0.90).alias("p90"), q(0.95).alias("p95"), q(0.99).alias("p99"))
            .withColumn("mean", F.col("_s1") / F.col("n"))
            .withColumn("std", F.sqrt(F.greatest(F.lit(0.0), F.col("_s2") / F.col("n") - F.col("mean") ** 2))).drop("_s1", "_s2")
            .withColumn("iqr", F.col("q3") - F.col("q1"))
            .withColumn("fence_low", F.col("q1") - 1.5 * F.col("iqr")).withColumn("fence_high", F.col("q3") + 1.5 * F.col("iqr")))
    # Lượt 2: broadcast join hàng rào Tukey (bảng rất nhỏ) ngược vào biểu đồ → đầu râu thật + số ngoại lệ
    w = (d.join(F.broadcast(st.select(*g, "fence_low", "fence_high")), g).groupBy(*g).agg(
            F.min(F.when(F.col("v") >= F.col("fence_low"), F.col("v"))).alias("whisker_low"),
            F.max(F.when(F.col("v") <= F.col("fence_high"), F.col("v"))).alias("whisker_high"),
            F.sum(F.when(F.col("v") < F.col("fence_low"), F.col("n")).otherwise(0)).alias("n_out_low"),
            F.sum(F.when(F.col("v") > F.col("fence_high"), F.col("n")).otherwise(0)).alias("n_out_high")))
    return (st.join(w, g).withColumn("population", F.lit(population))
              .withColumn("out_high_rate", F.col("n_out_high") / F.col("n")).withColumn("reliable", F.col("n") >= MIN_BOX_N))

# ======== cell 5: pipeline ========
# ── Pipeline: mỗi tháng đọc dữ liệu thô MỘT lần → 5 bảng KPI cơ sở + 1 biểu đồ tần suất. Mọi thứ còn lại chỉ cộng bảng nhỏ. ──
GRAINS = {"day": ["year", "month", "day"],        # chuỗi ngày: xem 1 tháng (hướng A) hoặc cả năm (hướng B)
          "calendar_day": ["month", "day"],       # cùng ngày lịch qua các năm (25/12 của mọi năm)
          "month": ["year", "month"],             # các tháng trong 1 năm / chuỗi tháng
          "month_of_year": ["month"],             # cùng một tháng qua các năm → mùa vụ
          "year": ["year"]}
BASE_SPECS = {"day_carrier": ["year", "month", "day", "carrier"], "day_origin": ["year", "month", "day", "origin"],
              "month_carrier_origin": ["year", "month", "carrier", "origin"], "month_route": ["year", "month", "origin", "dest"],
              "prof_hour": ["year", "month", "dep_hour"]}

def write_part(df, sub):
    df.coalesce(1).write.mode("overwrite").partitionBy("year", "month").parquet(f"{ANALYTICS}/{sub}")

def month_built(y, m):
    path, fs = _hpath(f"{ANALYTICS}/base/hist/year={y}/month={m}")       # hist được ghi cuối cùng → có nghĩa là tháng đã xong
    return fs.exists(path)

def build_month(y, m):
    t0 = time.time()
    df = prepare(load_months([(y, m)], verbose=False)).persist(StorageLevel.MEMORY_AND_DISK)
    n = df.count()
    for name, keys in BASE_SPECS.items():
        write_part(kpi_base(df, keys), f"base/{name}")
    write_part(build_hist(df), "base/hist")
    df.unpersist()
    return n, round(time.time() - t0, 1)

def build_months(months):
    todo = [(y, m) for y, m in months if month_dir(y, m) and (FORCE_REBUILD or not month_built(y, m))]
    skip = [f"{y}-{m:02d}" for y, m in months if month_dir(y, m) and (y, m) not in todo]
    gone = [f"{y}-{m:02d}" for y, m in months if not month_dir(y, m)]
    if gone: print(f"⚠ Không có dữ liệu: {', '.join(gone)}")
    if skip: print(f"↷ Đã build trước đó (bỏ qua {len(skip)} tháng; đặt FORCE_REBUILD=True để tính lại)")
    for y, m in todo:
        n, sec = build_month(y, m)
        print(f"  {y}-{m:02d}: {n:>9,} dòng | {sec:>6}s", flush=True)

# Cuộn lên: (tên bảng, bảng cơ sở, khóa nhóm)
KPI_PLAN = [("day_overall", "day_carrier", GRAINS["day"]), ("calendar_day_overall", "day_carrier", GRAINS["calendar_day"]),
            ("month_overall", "day_carrier", GRAINS["month"]), ("month_of_year_overall", "day_carrier", GRAINS["month_of_year"]),
            ("year_overall", "day_carrier", GRAINS["year"]),
            ("month_carrier", "day_carrier", GRAINS["month"] + ["carrier"]), ("month_of_year_carrier", "day_carrier", GRAINS["month_of_year"] + ["carrier"]),
            ("year_carrier", "day_carrier", GRAINS["year"] + ["carrier"]),
            ("month_origin", "day_origin", GRAINS["month"] + ["origin"]), ("year_origin", "day_origin", GRAINS["year"] + ["origin"]),
            ("year_route", "month_route", GRAINS["year"] + ["origin", "dest"]),
            ("year_carrier_origin", "month_carrier_origin", GRAINS["year"] + ["carrier", "origin"]),
            ("hour_overall", "prof_hour", ["dep_hour"])]
BOX_PLAN = [("day", []), ("month", []), ("month", ["carrier"]), ("month_of_year", []), ("month_of_year", ["carrier"]), ("year", []), ("year", ["carrier"])]

def build_kpis():
    for name, base, keys in KPI_PLAN:
        b = spark.read.parquet(f"{ANALYTICS}/base/{base}")
        finalize(rollup(b, keys)).coalesce(1).write.mode("overwrite").parquet(f"{ANALYTICS}/kpi/{name}")

def build_boxes():
    hist = spark.read.parquet(f"{ANALYTICS}/base/hist")
    for grain, extra in BOX_PLAN:
        keys = GRAINS[grain] + extra
        out = box_from_hist(hist, keys, "all").unionByName(box_from_hist(hist, keys, "late"))
        out.coalesce(1).write.mode("overwrite").parquet(f"{ANALYTICS}/box/{grain}_{'carrier' if extra else 'overall'}")

def kpi(name):      return spark.read.parquet(f"{ANALYTICS}/kpi/{name}")
def box(name):      return spark.read.parquet(f"{ANALYTICS}/box/{name}")
def base_tbl(name): return spark.read.parquet(f"{ANALYTICS}/base/{name}")

# ======== cell 6: chạy ========
# ═══════════ CHẠY PIPELINE ═══════════
t0 = time.time()
print("Bước 1/3 – từng tháng (đọc dữ liệu thô một lần):");  build_months(MONTHS)
print("Bước 2/3 – cuộn lên các mức KPI…");                  build_kpis()
print("Bước 3/3 – box-plot từ biểu đồ tần suất…");           build_boxes()
print(f"Hoàn tất sau {round(time.time() - t0, 1)}s → {ANALYTICS}")
