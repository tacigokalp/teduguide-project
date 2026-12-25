"""Three floors in one page: floor f is drawn f*OFF metres above floor 0, so one map, one graph and one filter do all.

python test-app/build.py <repo folder> <survey CSV folder>   ->  test-app/assets/index.html (live, for the APK)
and test-app/web.html (simulation). Both hold the radio map: never commit them."""
import sys,json,base64,io,hashlib,numpy as np
import re
from pathlib import Path
HERE=Path(__file__).resolve().parent;sys.path.insert(0,str(HERE))
from positioning import Survey,CELLS as GG
from collections import Counter,defaultdict
from PIL import Image
OFF=200.;H=lambda b:hashlib.sha256(('tedu-guide-d0:'+b.strip().upper()).encode()).hexdigest()[:10]
R=str(Path(sys.argv[1]).resolve())+'/';S=Survey(Path(sys.argv[2]).resolve())
SHORT={'samsung SM-S931B':'S25','samsung SM-S942B':'S26'};D={(k[0],k[1],k[2].split(':')[1],SHORT.get(k[3],'S24')):v for k,v in S.scans.items()};X={(int(p.split(':')[0]),p.split(':')[1]):v for p,v in S.xy.items()}
seed=json.load(open(R+'data/seed/d_block.json',encoding='utf-8'))
sh=lambda x,y,f:[round(float(x),2),round(float(y)+OFF*f,2)]
c=Counter(b for v in D.values() for b in v);FL=[0,-1,1];per={f:Counter(b for k,v in D.items() if k[1]==f for b,r in v.items() if r>=-90) for f in FL};nf=Counter(k[1] for k in D)
aps=sorted([b for b in c if any(per[f][b]>=.01*nf[f] for f in FL)],key=H);ix={b:i for i,b in enumerate(aps)}
tot=Counter((k[1],k[2],k[3]) for k in D);n=Counter();sc=[]
for k in sorted(D):
  g=k[1:];half=int(n[g]>=tot[g]//2);n[g]+=1
  sc.append([f'{k[1]}:{k[2]}',half,k[3],' '.join(f'{ix[b]}:{-r}' for b,r in D[k].items() if b in ix and r>=-90)])
key=lambda t:(FL.index(t[0]),t[1]);P={f'{f}:{l}':sh(*X[(f,l)],f) for f,l in sorted({(k[1],k[2]) for k in D},key=key)}
nd=[x for x in seed['nodes'] if x['level'] in(0,-1,1)];ni={x['ref']:i for i,x in enumerate(nd)}
ed=[[ni[e['a']],ni[e['b']],e['weight_m'],e['kind'] if e['kind'] in('stairs','elevator') else ''] for e in seed['edges'] if e['a'] in ni and e['b'] in ni and e['a']!='D-1-sta-52']  # that stair is inside the laboratory
locs=[l for l in seed['locations'] if l['level'] in(0,-1,1) and l.get('door') in ni and not l['name'].startswith('Electrical')]
sfx=lambda l:'' if not l['code'].startswith('D-') and not l['code'].startswith(('D0-','D1-')) else f" ({l['level']})".replace('-','−')
rooms=[dict(tr=l['name_tr']+sfx(l),en=l['name']+sfx(l),door=ni[l['door']]) for l in sorted(locs,key=lambda l:('-' in l['code'],l['code']))]
img0='data:image/webp;base64,'+base64.b64encode((HERE/'plan_0.webp').read_bytes()).decode()
M=[23.6542,0.0001,-0.0006,-23.646,-35.474,796.4994]  # floor metres -> picture pixels of plan_0.webp
def plan(f,top,wm):
  im=Image.open(R+f'data/floorplans/D/{f}.png').convert('RGB');w=round(wm*M[0]);im=im.resize((w,round(w*im.height/im.width)),Image.LANCZOS);b=io.BytesIO();im.save(b,'WEBP',quality=80)
  px=lambda x,y:[M[0]*x+M[2]*y+M[4],M[1]*x+M[3]*y+M[5]];o=px(*top);return dict(x=round(o[0],1),y=round(o[1],1),w=w,h=im.height,img='data:image/webp;base64,'+base64.b64encode(b.getvalue()).decode())
boxes=[dict(x=0,y=0,w=2181,h=729,img=img0),plan(-1,(0,28.63-OFF),103.95),plan(1,(7.18,26.48+OFF),88.45)]
cells=[];W=[];var=[];names=list(P)
for f in FL:
  G=GG[f]
  idx=[j for j,q in enumerate(names) if q.startswith(f'{f}:')];Q=np.array([X[(f,names[j].split(':')[1])] for j in idx])
  kf=lambda a,b:100*np.exp(-np.hypot(*(a[:,None]-b[None]).transpose(2,0,1))/20.)
  K=kf(G,Q)@np.linalg.inv(kf(Q,Q)+16*np.eye(len(Q)));var+=(136-(K*kf(G,Q)).sum(1)).round(2).tolist()
  cells+=[sh(x,y,f) for x,y in G];W+=[[idx[0],*r] for r in K.round(4).tolist()]
data=dict(points=P,aps=[H(b) for b in aps],scans=sc,nodes=[sh(x['x'],x['y'],x['level']) for x in nd],edges=ed,rooms=rooms,M=M,boxes=boxes,far=11.5,off=OFF,use=[[i for i,b in enumerate(aps) if per[f][b]>=.01*nf[f]] for f in FL],cells=cells,W=W,var=var)
tpl=open(HERE/'template.html',encoding='utf-8').read();dump=lambda d:tpl.replace('/*DATA*/',json.dumps(d,separators=(',',':'),ensure_ascii=False))
import os;os.chdir(HERE);os.makedirs('assets',exist_ok=True);out=dump(data);open('assets/index.html','w',encoding='utf-8').write(out);open('web.html','w',encoding='utf-8').write(dump({**data,'aps':[str(k) for k in range(len(aps))]}))
assert not any(b in out for b in c);print(len(out)//1024,'KB',len(aps),'aps',len(sc),'scans',len(rooms),'rooms',len(cells),'cells')
