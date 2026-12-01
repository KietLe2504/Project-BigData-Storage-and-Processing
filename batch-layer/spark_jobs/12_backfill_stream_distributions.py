"""Profile retained Kafka observations WITHOUT API requests/checkpoint changes.

Only attaches a supplement when the complete deduplicated KPI equals the existing
M4 business payload. CAS prevents attachment to a concurrently revised document.
Does not insert windows, rewrite KPIs, change revisions, or advance Kafka groups.
Run with spark-submit and --apply; default is read-only reporting.
"""
import argparse
from datetime import datetime, timezone
import json
import os
from pyspark.sql import SparkSession, functions as F
import m4_flight_status as m4
from m5.mongo import connect
from m5.stream_data import normalize_record, same_business


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--max-events', type=int, default=200000)
    args = parser.parse_args()
    if not 1 <= args.max_events <= 1000000:
        raise ValueError('max-events must be 1..1000000')
    source = os.getenv('M4_ALLOWED_SOURCES', 'aviationstack')
    if source not in ('aviationstack','simulated'):
        raise ValueError('Select one explicit source')
    spark = SparkSession.builder.appName('AERO-Profile-Retained-Stream').config('spark.sql.session.timeZone','UTC').config('spark.sql.shuffle.partitions','3').getOrCreate()
    spark.sparkContext.setLogLevel('WARN')
    kafka = (spark.read.format('kafka').option('kafka.bootstrap.servers',os.getenv('M4_KAFKA_BOOTSTRAP','kafka:9092'))
             .option('subscribe',os.getenv('M4_KAFKA_TOPIC','flight-realtime')).option('startingOffsets','earliest')
             .option('endingOffsets','latest').load().cache())
    report = dict(pipeline=m4.PIPELINE_ID,source=source,aviationstack_requests=0,matched=0,attached=0,already_present=0,not_matching=0,concurrent_skips=0,apply=args.apply)
    try:
        report['retained_events'] = kafka.limit(args.max_events+1).count()
        if report['retained_events'] > args.max_events:
            raise ValueError('Retained topic exceeds max-events; refusing a partial profile')
        parsed = (kafka.select(F.from_json(F.col('value').cast('string'),m4.EVENT_SCHEMA).alias('event')).select('event.*')
                  .withColumn('event_time',F.to_timestamp('observed_at'))
                  .where((F.col('schema_version')==1)&(F.col('event_type')=='flight_status_observation')&
                         (F.col('source')==source)&F.col('flight_key').isNotNull()&
                         (F.length(F.trim('flight_key'))>0)&F.col('event_time').isNotNull()))
        client, db = connect()
        try:
            for row in m4.build_windowed_events(parsed).toLocalIterator():
                record = m4.make_record(row)
                if record is None:
                    continue
                candidate = normalize_record(record['_identity'])
                previous = db.stream_window_kpi.find_one({'_id':candidate['_id']})
                if previous is None or not same_business(previous,candidate):
                    report['not_matching'] += 1
                    continue
                report['matched'] += 1
                if previous.get('departure_distribution') is not None:
                    report['already_present'] += 1
                    continue
                if args.apply:
                    result = db.stream_window_kpi.update_one({'_id':candidate['_id'],'revision':previous['revision'],
                        'business_sha256':previous['business_sha256'],'departure_distribution':{'$exists':False}},
                        {'$set':{'departure_distribution':record['departure_distribution'],
                                 'distribution_provenance':'retained_kafka_kpi_reconciled',
                                 'distribution_profiled_at':datetime.now(timezone.utc)}})
                    report['attached' if result.modified_count else 'concurrent_skips'] += 1
        finally:
            client.close()
        print('STREAM_DISTRIBUTION_PROFILE '+json.dumps(report,sort_keys=True))
    finally:
        kafka.unpersist()
        spark.stop()


if __name__ == '__main__':
    main()
