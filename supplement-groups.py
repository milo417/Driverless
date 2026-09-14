import json
from pathlib import Path
p=Path('.mouselab-local/driver-downloads-20260910'); groups={}
for g in ('native-a','native-b','native-c'):
 d=json.loads((p/(g+'-targets.json')).read_text()); groups[g]={x['brand'] for x in d['brands']}
r=json.loads((p/'catalog/revised-targets.json').read_text())['groups']['B_oem_rank_le3']['records']; out={g:[] for g in groups}; out['unassigned']=[]
for x in r:
 hit=[g for g,s in groups.items() if x['brand'] in s]
 (out[hit[0]] if len(hit)==1 else out['unassigned']).append(x)
(p/'catalog/supplemental-targets-by-group.json').write_text(json.dumps({'schemaVersion':1,'basis':'OEM sensor_rank_v2<=3; directory rank is not hardware measurement','groups':{k:{'count':len(v),'records':v} for k,v in out.items()}},ensure_ascii=False,indent=2)+'\n');print({k:len(v) for k,v in out.items()})
