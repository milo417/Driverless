import json,re
from pathlib import Path
p=Path('.mouselab-local/driver-downloads-20260910'); c=json.loads((p/'catalog/refresh-20260910/catalog.json').read_text()); t=re.compile(r'(?<!\d)(3395|3398|3399|3950|3955)(?!\d)',re.I)
def st(r):
 s=r['specs']; return ' '.join(str(s.get(k) or '') for k in ('sensor_model','sensor_variant','sensor_handle','sensor_brand_names','sensor_used_by'))
numeric=[];oem=[];low=[];unknown=[]
for r in c['records']:
 z=st(r); rank=r['specs'].get('sensor_rank_v2',r['specs'].get('sensor_rank'))
 if t.search(z) and '3395 SE' not in z: numeric.append(r)
 elif rank is not None and rank<=3 and not t.search(z): oem.append(r)
 elif rank is not None: low.append(r)
 else: unknown.append(r)
out=p/'catalog';
(out/'revised-targets.json').write_text(json.dumps({'schemaVersion':1,'sourceCatalog':str((out/'refresh-20260910/catalog.json').resolve()),'originalNumericTargetCount':881,'revisedReason':'Exclude 7 PAW3395 SE rows because EloShapes sensor_rank_v2=8 versus standard PAW3395 rank=3; add OEM aliases with sensor_rank_v2<=3 as candidates. Rank is directory metadata, not independent hardware measurement.','groups':{'A_explicit_nonSE_numeric':{'count':len(numeric),'records':numeric},'B_oem_rank_le3':{'count':len(oem),'records':oem}}},ensure_ascii=False,indent=2)+'\n')
(out/'below-range.json').write_text(json.dumps({'count':len(low),'records':low},ensure_ascii=False,indent=2)+'\n')
(out/'needs-verification-oem-unknown.json').write_text(json.dumps({'count':len(unknown),'records':unknown},ensure_ascii=False,indent=2)+'\n')
print({'A':len(numeric),'B':len(oem),'total':len(numeric)+len(oem),'below':len(low),'unknown':len(unknown)})
