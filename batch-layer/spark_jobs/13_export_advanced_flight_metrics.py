"""Extend an existing profiling artifact; does not write HDFS or MongoDB."""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
from pyspark.sql import SparkSession
from flight_analytics import build_flight_analytics

parser = argparse.ArgumentParser()
parser.add_argument('--input', default='/opt/spark_jobs/export/visualization_metrics.json')
parser.add_argument('--output', default='/opt/spark_jobs/export/visualization_metrics_advanced.json')
parser.add_argument('--transitions-only', action='store_true')
args = parser.parse_args()
spark = SparkSession.builder.appName('AERODATA-Advanced-Flight-Analytics').config('spark.sql.shuffle.partitions', '8').getOrCreate()
spark.sparkContext.setLogLevel('WARN')
payload = json.loads(Path(args.input).read_text(encoding='utf-8'))
clean = spark.read.parquet('hdfs://namenode:9000/aero/processed')
if args.transitions_only:
    advanced = payload['flight_analytics']
    advanced['transitions'] = build_flight_analytics(spark, clean, transitions_only=True)
else:
    advanced = build_flight_analytics(spark, clean)
expected = {r['year']: r['clean'] for r in payload['quality']}
actual = {r['year']: r['flights'] for r in advanced['coverage']}
if expected != actual:
    raise ValueError('Advanced counts differ from profiling artifact; refresh the base artifact first')
payload.update(flight_analytics=advanced, advanced_created_at=datetime.now(timezone.utc).isoformat())
target = Path(args.output)
temp = target.with_suffix('.tmp')
temp.write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
temp.replace(target)
print('ADVANCED_FLIGHTS_COMPLETE', json.dumps(advanced['coverage']), flush=True)
spark.stop()
