"""TEST ONLY. Read local M2 exports; simulate isolated M4 windows. No database or upstream calls."""
import json,sys
from collections import defaultdict
from pathlib import Path
from unittest.mock import patch
root=Path.cwd();sys.path.insert(0,str(root/'serving-layer'))
from api.service import historical,metadata,streaming
from api.visualizations import visualizations
from api.models import Filters, StreamFilters
from m5.stream_distribution import departure_distribution
from m5.stream_data import normalize_record
from m5.contracts import inspect_snapshot
folder=root/'batch-layer/spark_jobs/export/m2_to_m5/20261129T042908880501Z'
manifest=json.loads((folder/'manifest.json').read_text());sid=inspect_snapshot(folder)[2]
class Cursor(list):
 def sort(self,keys):
  super().sort(key=lambda r:tuple(r.get(k,'') for k,_ in keys));return self
 def limit(self,n):return Cursor(self[:n])
class Collection:
 def __init__(self,rows):self.rows=rows
 def find(self,q,projection=None):
  def match(row):return all((row.get(k) in v['$in'] if isinstance(v,dict) and '$in' in v else row.get(k)==v) for k,v in q.items())
  return Cursor([{k:v for k,v in r.items() if not projection or projection.get(k,1)!=0} for r in self.rows if match(r)])
 def find_one(self,q):return next(iter(self.find(q)),None)
class DB:
 name='command_test_exports'
 def __init__(self):
  self.tables={}
  for t in manifest['tables']:
   self.tables[t['suggested_collection']]=Collection([dict(json.loads(line),snapshot_id=sid) for line in (folder/t['jsonl']).read_text().splitlines()])
  self.tables['serving_state']=Collection([{'_id':'historical','snapshot_id':sid}])
  self.tables['batch_runs']=Collection([{'_id':sid,'status':'published','manifest':manifest}])
 def __getitem__(self,k):return self.tables.get(k,Collection([]))
 def __getattr__(self,k):return self[k]
db=DB();out=root/'serving-layer/evidence/command_center/fixtures';out.mkdir(parents=True,exist_ok=True)
def save(name,result): (out/(name+'.json')).write_text(result.model_dump_json(),encoding='utf-8')
with patch('api.visualizations.monitoring',lambda *a:[]),patch('api.service.stream_catalog',lambda *a:[]):
 # The artifact must match the actual validated export fingerprint.
 save('metadata',metadata(db))
 for page in ['overview','airlines','airports','routes','distributions','status','time']:
  save(page,historical(db,page,Filters(years='2025')))
 save('visualizations',visualizations(db,2025))
rows=[]
for stamp in ['2026-11-29T08:00:00Z','2026-11-29T08:01:00Z','2026-11-29T20:01:00Z']:
 flights=[dict(carrier=['AA','DL','UA'][i%3],origin=['JFK','ORD','LAX'][i%3],dest=['ATL','DFW','SFO'][i%3],delay=[-5,0,4,10,15,30,70][i%7]) for i in range(72)]
 scopes=[[],['carrier'],['origin'],['dest'],['carrier','origin'],['carrier','dest'],['origin','dest'],['carrier','origin','dest']]
 for dims in scopes:
  groups=defaultdict(list)
  for f in flights:groups[tuple(f[d] for d in dims)].append(f['delay'])
  for key,ds in groups.items():
   end=stamp[:14]+f'{int(stamp[14:16])+1:02d}'+stamp[16:]
   row=normalize_record(dict(source='simulated',pipeline_id='command-browser-fixture',revision=0,window_start=stamp,window_end=end,dimensions=dict(zip(dims,key)),metrics=dict(flights=len(ds),dep_n=len(ds),on_time=sum(d<15 for d in ds),delayed15=sum(d>=15 for d in ds),delayed60=sum(d>=60 for d in ds),cancelled=0,diverted=0,sum_dep_delay=sum(max(0,d) for d in ds))))
   row.update(departure_distribution=departure_distribution(ds),distribution_provenance='m4_window_state',ingested_at=row['window_end_utc'],legacy=False)
   rows.append(row)
with patch('api.service.fetch_windows',lambda *a:(rows,{'invalid':0,'read':len(rows),'truncated':False})),patch('api.service.stream_catalog',lambda *a:[]):
 for scope in ['all','origin','dest','carrier','origin_dest']:
  save('stream-'+scope,streaming(db,StreamFilters(source='simulated',pipeline='command-browser-fixture',hours=0,scope=scope)))
m=json.loads((out/'metadata.json').read_text());m['data']['catalog']=[{'source':'simulated','pipeline':'command-browser-fixture','documents':len(rows)}];(out/'metadata.json').write_text(json.dumps(m),encoding='utf-8')
print('Offline browser fixtures:',out,'M2 export + simulated M4 only; upstream calls: 0')
