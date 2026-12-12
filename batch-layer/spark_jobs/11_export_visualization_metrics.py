"""Supplementary read-only profiling for PDF visualizations; does not rewrite M1/M2.

Run with Spark 3.5: spark-submit --master local[2] --driver-memory 1g this_file.py
Writes aggregate artifacts; --advanced-flights also includes up to 250 recent flight records per year.
"""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import re
from pyspark.sql import SparkSession, functions as F

parser = argparse.ArgumentParser()
parser.add_argument('--output', default='/opt/spark_jobs/export/visualization_metrics.json')
parser.add_argument('--advanced-flights', action='store_true', help='Also export H37–H42 from clean flights; requires airport_timezones.csv')
args = parser.parse_args()
spark = (SparkSession.builder.appName('AERO-Visualization-Profiling').config('spark.sql.shuffle.partitions', '8')
         .config('spark.sql.adaptive.enabled', 'true').getOrCreate())
spark.sparkContext.setLogLevel('WARN')
root = 'hdfs://namenode:9000'
hist = spark.read.parquet(root+'/aero/analytics/eda/base/hist')
bins = (hist.withColumn('bucket', (F.floor(F.col('v')/5)*5).cast('int'))
        .groupBy('year', 'var', 'carrier', 'bucket').agg(F.sum('n').alias('n'))
        .orderBy('year', 'var', 'carrier', 'bucket'))
result = {'format_version': 1, 'created_at': datetime.now(timezone.utc).isoformat(),
          'histogram_source': '/aero/analytics/eda/base/hist', 'bin_width_minutes': 5,
          'histogram': [r.asDict() for r in bins.collect()]}
print('VIZ_EXPORT histogram rows', len(result['histogram']), flush=True)

clean = spark.read.parquet(root+'/aero/processed')
fields = ['FL_DATE', 'ORIGIN', 'DEST', 'OP_UNIQUE_CARRIER', 'DEP_DELAY', 'ARR_DELAY',
          'CANCELLED', 'DIVERTED', 'TAIL_NUM', 'DISTANCE']
quality = clean.groupBy('year').agg(F.count('*').alias('clean'),
          *[F.sum(F.when(F.col(c).isNull(), 1).otherwise(0)).alias(c) for c in fields])
result['quality'] = [r.asDict() for r in quality.orderBy('year').collect()]
result['coverage'] = [r.asDict() for r in clean.groupBy('year','month').count().orderBy('year','month').collect()]
print('VIZ_EXPORT clean rows', sum(r['clean'] for r in result['quality']), flush=True)

raw = spark.read.option('header', True).csv(root+'/aero/raw/bts/On_Time_Reporting_*.csv')
valid = (F.col('FL_DATE').isNotNull() & F.col('ORIGIN').isNotNull() & F.col('DEST').isNotNull()
         & (F.trim('ORIGIN') != '') & (F.trim('DEST') != ''))
raw = raw.withColumn('year', F.regexp_extract(F.input_file_name(), r'_(\d{4})_\d+\.csv$', 1).cast('int'))
result['raw'] = [r.asDict() for r in raw.groupBy('year').agg(F.count('*').alias('raw'),
                       F.sum(F.when(valid, 1).otherwise(0)).alias('valid_required')).orderBy('year').collect()]
print('VIZ_EXPORT raw counts', result['raw'], flush=True)

fs = spark._jvm.org.apache.hadoop.fs.FileSystem.get(spark._jvm.java.net.URI(root), spark._jsc.hadoopConfiguration())
PathJ = spark._jvm.org.apache.hadoop.fs.Path
storage = []
for year in sorted({r['year'] for r in result['quality']}):
    files = fs.globStatus(PathJ(root+f'/aero/raw/bts/On_Time_Reporting_{year}_*.csv'))
    storage.append({'year': year, 'csv_bytes': sum(f.getLen() for f in files),
                    'parquet_bytes': fs.getContentSummary(PathJ(root+f'/aero/processed/year={year}')).getLength()})
result['storage'] = storage
status = fs.getStatus()
result['hdfs'] = {'capacity': status.getCapacity(), 'used': status.getUsed(), 'remaining': status.getRemaining()}
result['fields'] = fields
if args.advanced_flights:
    from flight_analytics import build_flight_analytics
    result['flight_analytics'] = build_flight_analytics(spark, clean)
    print('VIZ_EXPORT advanced flights complete', flush=True)
target = Path(args.output)
target.parent.mkdir(parents=True, exist_ok=True)
temp = target.with_suffix('.tmp')
temp.write_text(json.dumps(result, ensure_ascii=False, separators=(',',':')), encoding='utf-8')
temp.replace(target)
print('VIZ_EXPORT_COMPLETE', str(target), flush=True)
spark.stop()
