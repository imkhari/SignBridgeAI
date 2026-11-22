import json,sys,argparse
from pathlib import Path
from collections import defaultdict
import torch,numpy as np
root=Path(__file__).resolve().parents[1];sys.path.insert(0,str(root/'backend'));sys.path.insert(0,str(root/'evaluation'))
from ai_engine import ai_engine as e
from evaluate_trials import normalize
torch.set_num_threads(3)
parser=argparse.ArgumentParser(description='Replay three demo sentences on public VSL-GH landmarks')
parser.add_argument('data',type=Path)
data=parser.parse_args().data
report=defaultdict(list)
for row in json.loads((data/'dataset.json').read_text()):
 sid=row['id'].split('_')[0]
 if sid not in ['SENT001','SENT102','SENT110']:continue
 raw=np.load(data/'keypoints'/(row['id']+'.npy'),allow_pickle=False)
 result=e.predict_keypoints(raw)
 report[sid].append(dict(clip_id=row['id'],split=row['split'],reference=row['translation'],
                        predicted=result['translation'],glosses=result['gloss_sequence'],
                        accepted=result['is_recognized'],status=result['recognition_status'],
                        exact=bool(result['is_recognized'] and normalize(result['translation'])==normalize(row['translation']))))
summary={k:dict(attempts=len(v),accepted=sum(x['accepted'] for x in v),exact=sum(x['exact'] for x in v),rejected=sum(not x['accepted'] for x in v)) for k,v in report.items()}
out=dict(source='VSL-GH public extracted landmarks, 14 clips per sentence',
         webcam_evidence=False,summary=summary,predictions=dict(report))
(root/'evaluation/demo_landmark_replay.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
print(summary)
