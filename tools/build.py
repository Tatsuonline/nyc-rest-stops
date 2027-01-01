"""Turn the downloads in raw/ into the small files the app reads. Run by tools/refresh.sh."""
import datetime,json,re,sys,zoneinfo
from collections import defaultdict,Counter
from shapely.geometry import shape,LineString,MultiLineString
from shapely.ops import linemerge
R,A=sys.argv[1],sys.argv[2]
def enc(pts):
    out=[];pa=pb=0
    for lon,lat in pts:
        a,b=round(lat*1e5),round(lon*1e5)
        for d in(a-pa,b-pb):
            v=~(d<<1) if d<0 else d<<1
            while v>=32: out.append(chr((32|(v&31))+63)); v>>=5
            out.append(chr(v+63))
        pa,pb=a,b
    return ''.join(out)
def dump(n,rows):
    open(f'{A}/{n}','w').write('[\n'+',\n'.join(json.dumps(r,ensure_ascii=False,separators=(',',':')) for r in rows)+'\n]')
    print(n,len(rows))
load=lambda n:json.load(open(f'{R}/{n}'))
# --- streets
if '--nostreets' not in sys.argv:
    g=defaultdict(list)
    for f in load('streets.json')['features']:
        p=f['properties'];t=(p.get('rw_type') or '').strip()
        if not f['geometry'] or t not in('1','2','3','5','6','9','10'):continue
        lanes=int(float(p.get('number_travel_lanes') or 0));w=float(p.get('streetwidth') or 0)
        c=0 if t=='2' else 3 if t in('5','6','10') else 2 if t=='9' else 1 if(lanes>=4 or w>=60 or t=='3') else 2
        n=(p.get('stname_label') or p.get('full_street_name') or '').strip()
        if t=='9':n=''
        for ln in f['geometry']['coordinates']:
            g[(c,p['boroughcode'],n)].append(LineString([q[:2] for q in ln]))
    rows=[]
    for (c,b,n),ls in sorted(g.items()):
        m=linemerge(ls) if len(ls)>1 else ls[0]
        m=[m] if m.geom_type=='LineString' else list(m.geoms)
        rows.append([c,int(b),n,' '.join(enc(x.simplify(.00003 if c<3 else .00005).coords) for x in m)])
    dump('streets.json',rows)
def rings(geom,tol):
    s=shape(geom).simplify(tol)
    ps=[s] if s.geom_type=='Polygon' else list(s.geoms)
    return ' '.join(enc(r.coords) for p in ps if not p.is_empty for r in[p.exterior,*p.interiors])
# --- land, parks, place names
land=[rings(f['geometry'],.0001) for f in load('boro.json')['features']]
parks=[]
for f in load('parks.json')['features']:
    p=f['properties'];ac=float(p.get('acres') or 0)
    if not f['geometry'] or ac<.15 or p.get('typecategory') in('Strip',):continue
    c=shape(f['geometry']).representative_point()
    parks.append([p.get('signname') or '',round(ac,1),round(c.y,5),round(c.x,5),rings(f['geometry'],.00004)])
parks.sort(key=lambda r:-r[1])
hoods=[]
for f in load('nta.json')['features']:
    p=f['properties']
    if str(p['ntatype'])!='0':continue
    c=shape(f['geometry']).representative_point();hoods.append([p['ntaname'],p['boroname'],round(c.y,5),round(c.x,5)])
sub={}
for s in load('subway.json'):
    k=(s['complex_id'],s['stop_name']);e=sub.setdefault(k,[s['stop_name'],[],round(float(s['gtfs_latitude']),5),round(float(s['gtfs_longitude']),5)])
    e[1]+=[r for r in s['daytime_routes'].split() if r not in e[1]]
subs=[[a,' '.join(b),y,x] for a,b,y,x in sub.values()]
dump('base.json',[['land',l] for l in land]+[['park',*p] for p in parks]+[['hood',*h] for h in hoods]+[['sub',*s] for s in subs])
# --- hours: list of 7 (Mon..Sun) [open,close] minutes / 0 closed / None unknown; flag 1 = end time approximate or may run later
D=['mon','tue','wed','thu','fri','sat','sun']
DR=r'(mon|tue|wed|thu|fri|sat|sun)[a-z]*'
T=r'(\d{1,2}(?::\d\d)?|noon|midnight|dusk)\s*(a\.?m\.?|p\.?m\.?)?'
RNG=re.compile(T+r'\s*(?:-|–|to)\s*'+T)
def tm(n,ap,close=False):
    if n=='noon':return 720
    if n=='midnight':return 1440
    h,_,m=n.partition(':');h=int(h)%12;h+=12 if ap and ap[0]=='p' else 0
    t=h*60+int(m or 0)
    return t
def rng(t):
    m=RNG.search(t)
    if not m:return None
    a,ap,b,bp=m.groups()
    if a=='dusk':return None
    o=tm(a,ap or bp)
    if b=='dusk':return[o,-1]
    c=tm(b,bp or ap)
    if ap and bp and ap[0]=='p' and bp[0]=='p' and c<o and re.fullmatch(r'1[01](:30|:00)?',a):o-=720   # source typo "10:00 pm - 6:00 pm"
    if c<=o:c+=1440
    return[o,c]
def hours(t):
    if not t:return None,0
    s=t.lower().replace('\t',' ').replace('\xa0',' ')
    if '24 hours' in s or '24/7' in s:return[[0,1440]]*7,0
    if s.startswith('8am-4pm, open later'):return[[480,960]]*7,1
    if s.startswith('bathrooms are open from 7 a.m.'):return[[420,1140]]*7,0
    if any(k in s for k in('season','march','january','winter','permit','program','temp','http','except','shakespeare')) or s.count(',') and RNG.sub('',s,1)!=s and len(RNG.findall(s))==2 and not re.search(DR,s):return None,0
    s=re.sub(r'week(?!end)[a-z]*days?|weedays','mon-fri',s);s=s.replace('weekdays','mon-fri').replace('weekends','sat-sun').replace('on weekends','')
    if not re.search(DR,s):
        if len(RNG.findall(s))!=1 or re.search(r'\bm-|midnight on',s):return None,0
        r=rng(s);return([r]*7,0) if r else(None,0)
    out=[None]*7
    # walk: day tokens accumulate until a time range or "closed"
    s=re.sub(r'everyday|daily','',s)
    tok=re.compile(DR+r'(?:\s*(?:-|–|to)\s*'+DR+r')?|'+RNG.pattern+r'|closed')
    cur=[];used=False;days=None
    for m in tok.finditer(s):
        x=m.group(0)
        if m.group(1):
            if used:cur=[];used=False
            a=D.index(m.group(1));b=D.index(m.group(2)) if m.group(2) else a
            i=a
            while 1:
                cur.append(i)
                if i==b:break
                i=(i+1)%7
        else:
            v=0 if x=='closed' else rng(x)
            for i in cur:out[i]=v
            used=True
    if all(o is None for o in out):return None,0
    # days the text leaves out are closed
    return[0 if o is None else o for o in out],0
ACC={'Fully Accessible':2,'Partially Accessible':1,'Limited Accessibility':1,'Not Accessible':0}
rest=[];un=Counter()
for r in load('restrooms.json'):
    if r.get('status')!='Operational' or r.get('open')=='Future':continue
    t=r.get('hours_of_operation');h,f=hours(t)
    if t and not h:un[t]+=1
    if t and t.strip() in('0',) :t=None
    if t and t.startswith('http'):t=None
    if t:t=re.sub(r'[ \t]+',' ',t).strip()
    c=r.get('changing_stations') or ''
    rest.append([r.get('facility_name','').strip(),r.get('location_type',''),r.get('operator',''),round(float(r['latitude']),5),round(float(r['longitude']),5),h,f,1 if r.get('open')=='Seasonal' else 0,ACC.get(r.get('accessibility'),-1),1 if c.strip('"').startswith('Yes') else 0,(re.search(r'in (.*?) only',c) or[None,''])[1] if 'only' in c else '',r.get('restroom_type','').replace(' -Stall','-Stall'),t or '',(r.get('additional_notes') or '').strip()])
dump('restrooms.json',rest)
print('hours not understood:',sum(un.values()),dict(un))
seats=[]
for s in load('seats.json'):
    k=s.get('asset_subtype','')
    ty='L' if 'LEAN' in k else 'B' if k.startswith('BACKED') else 'N' if k.startswith('BACKLESS') else 'W' if 'WORLDS' in k else 'U'
    seats.append([ty,round(float(s['latitude']),5),round(float(s['longitude']),5),(s.get('nearest_add') or '').strip(),(s.get('on_street') or '').strip(),(s.get('from_street') or '').strip()])
dump('seats.json',seats);print(Counter(s[0] for s in seats))
pops=[]
for p in load('pops.json'):
    if 'SEATING' not in (p.get('amenities_required') or '').upper():continue
    pops.append([p.get('building_name') or p.get('building_address_with_zip',''),p.get('building_address_with_zip',''),p.get('public_space_type',''),p.get('hour_of_access_required',''),p.get('amenities_required',''),round(float(p['latitude']),5),round(float(p['longitude']),5)])
dump('pops.json',pops)
json.dump({'date':datetime.datetime.now(zoneinfo.ZoneInfo('America/New_York')).date().isoformat()},open(f'{A}/date.json','w'))
