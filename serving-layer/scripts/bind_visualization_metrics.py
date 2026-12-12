"""Validate the Spark profiling supplement against the published M2 snapshot.

Read-only MongoDB access. Writes an API asset, not a serving collection.
"""
import argparse
import hashlib
import json
from pathlib import Path
import sys
from pymongo import MongoClient

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from m5.queries import active_run

def bind(payload,run,year_totals):
    coverage=run['manifest']['coverage']
    if payload.get('format_version')!=1 or payload.get('bin_width_minutes')!=5:
        raise ValueError('Unsupported visualization artifact')
    if sum(r['clean'] for r in payload['quality']) != coverage['total_flights']:
        raise ValueError('Clean count differs from the published snapshot')
    if sorted(f"{r['year']:04d}-{r['month']:02d}" for r in payload['coverage']) != sorted(coverage['months']):
        raise ValueError('Coverage differs from the published snapshot')
    for y in year_totals:
        for variable,key in [('arr','arr_n'),('dep','dep_n')]:
            count=sum(r['n'] for r in payload['histogram'] if r['year']==y['year'] and r['var']==variable)
            if count != y[key]:
                raise ValueError(f"Histogram count mismatch for {y['year']} {variable}: {count} != {y[key]}")
    raw={r['year']:r for r in payload['raw']}
    for row in payload['quality']:
        q=raw[row['year']]
        if not q['raw']>=q['valid_required']>=row['clean']>=0:
            raise ValueError('ETL counts do not reconcile')
    if 'flight_analytics' in payload:
        expected = {r['year']: r['clean'] for r in payload['quality']}
        actual = {r['year']: r['flights'] for r in payload['flight_analytics']['coverage']}
        if expected != actual:
            raise ValueError('Advanced flight counts differ from the snapshot')
    return {**payload,'snapshot_id':run['_id']}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--input',type=Path,default=ROOT.parent/'batch-layer/spark_jobs/export/visualization_metrics.json')
    parser.add_argument('--output',type=Path,default=ROOT/'assets/visualization_metrics.json')
    parser.add_argument('--mongo-uri',default='mongodb://127.0.0.1:27017')
    parser.add_argument('--database',default='aero_m5')
    args=parser.parse_args()
    with MongoClient(args.mongo_uri,serverSelectionTimeoutMS=5000) as client:
        db=client[args.database];run=active_run(db)
        if not run:raise ValueError('No published M2 snapshot')
        years=list(db.kpi_year_overall.find({'snapshot_id':run['_id']},{'_id':0,'year':1,'arr_n':1,'dep_n':1}))
        payload=bind(json.loads(args.input.read_text(encoding='utf-8')),run,years)
    args.output.parent.mkdir(parents=True,exist_ok=True)
    temp=args.output.with_suffix('.tmp')
    temp.write_text(json.dumps(payload,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    temp.replace(args.output)
    args.output.with_suffix('.source.json').write_text(json.dumps({'format_version':1,'source':'HDFS read-only Spark profiling',
        'snapshot_id':payload['snapshot_id'],'created_at':payload['created_at'],'bin_width_minutes':5,
        'clean_rows':sum(r['clean'] for r in payload['quality']),'histogram_rows':len(payload['histogram']),
        'validation':'Coverage, clean count, yearly arrival/departure histogram counts and ETL conservation checked against published snapshot.',
        'sha256':hashlib.sha256(args.output.read_bytes()).hexdigest()},indent=2),encoding='utf-8')
    print(json.dumps({'validated':True,'clean_rows':sum(r['clean'] for r in payload['quality']),'bins':len(payload['histogram'])}))

if __name__=='__main__':main()
