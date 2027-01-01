{
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const KEY='nyc-rest-stops-v1';
const START={lat:40.7359,lng:-73.9906,label:'Union Square',example:true};
const state={kind:'b',open:false,acc:false,chg:false,back:false,at:START};
let places=[],picked=null,shown={r:8,s:8},streets=[],base=[],index=[],cityBase=false;
const still=matchMedia('(prefers-reduced-motion:reduce)').matches;

/* ---------- saved choices: this browser only ---------- */
function restore(d){
  if(!d)return;
  if(['b','r','s'].includes(d.kind))state.kind=d.kind;
  for(const k of['open','acc','chg','back'])if(typeof d[k]==='boolean')state[k]=d[k];
  if(d.at&&isFinite(d.at.lat)&&isFinite(d.at.lng))state.at={lat:+d.at.lat,lng:+d.at.lng,label:d.at.label==='your location'?'your last location':String(d.at.label||'Your spot'),example:!!d.at.example};
}
function save(){try{localStorage.setItem(KEY,JSON.stringify(state))}catch{}}
try{restore(JSON.parse(localStorage.getItem(KEY)))}catch{}

/* ---------- opening hours, always in New York time ---------- */
const DAY=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const DUSK=[1015,1050,1125,1175,1205,1228,1225,1190,1140,1090,1000,990]; // rough sunset by month, minutes after midnight
function nyNow(date=new Date()){
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',month:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(x=>[x.type,x.value]));
  return{day:DAY.indexOf(p.weekday),month:+p.month,min:+p.hour*60+ +p.minute};
}
function clock(m){m=((m%1440)+1440)%1440;if(m===0)return'midnight';if(m===720)return'noon';const h=Math.floor(m/60),n=m%60;return(h%12||12)+(n?':'+String(n).padStart(2,'0'):'')+(h<12?' am':' pm')}
function status(p,now){
  if(p.k!=='r')return p.always?{k:'open',t:p.t==='pop'?'Open 24 hours':'Always there'}:{k:'unknown',t:'Limited hours, check the sign'};
  if(!p.hours)return p.seasonal?{k:'unknown',t:'Seasonal, hours not clear'}:{k:'unknown',t:'Hours not clear'};
  const dusk=DUSK[now.month-1];
  const inRange=(r,m)=>r&&m>=r[0]&&m<(r[1]<0?dusk+30:r[1]);
  const today=p.hours[now.day],prev=p.hours[(now.day+6)%7];
  const hit=inRange(today,now.min)?[today,now.min]:inRange(prev,now.min+1440)?[prev,now.min+1440]:null;
  if(hit){
    const[r,m]=hit;
    if(p.seasonal)return{k:'maybe',t:'Seasonal, may be shut this time of year'};
    if(r[1]<0)return m>dusk-30?{k:'maybe',t:'Closes around dusk'}:{k:'open',t:'Likely open until dusk'};
    if(r[0]===0&&r[1]===1440)return{k:'open',t:'Open 24 hours'};
    return{k:'open',t:'Likely open until '+clock(r[1])};
  }
  // "8am-4pm, open later seasonally": in the warmer months it may run past 4 pm
  if(p.later&&now.month>=4&&now.month<=10&&now.min>=today[1]&&now.min<1260)return{k:'maybe',t:'May be open late this season'};
  if(today&&now.min<today[0])return{k:'closed',t:'Closed, opens '+clock(today[0])};
  for(let i=1;i<8;i++){const r=p.hours[(now.day+i)%7];if(r)return{k:'closed',t:'Closed, opens '+(i===1?'tomorrow':DAY[(now.day+i)%7])+' '+clock(r[0])}}
  return{k:'closed',t:'Closed'};
}

/* ---------- distance ---------- */
const R=Math.PI/180;
function miles(a,b){const x=(b.lng-a.lng)*R*Math.cos((a.lat+b.lat)/2*R),y=(b.lat-a.lat)*R;return Math.sqrt(x*x+y*y)*3958.8}
const dist=m=>m<.1?Math.max(10,Math.round(m*528)*10)+' ft':m.toFixed(m<10?1:0)+' mi';
const walk=m=>{const t=Math.max(1,Math.round(m*1.25*20));return t>90?'':t+' min walk'}; // streets add about a quarter; 3 mph

/* ---------- map ---------- */
const NYC=L.latLngBounds([40.46,-74.30],[40.95,-73.66]);
const map=L.map('map',{minZoom:10,maxZoom:18,maxBounds:NYC.pad(.15),zoomControl:false,attributionControl:false,preferCanvas:true,zoomAnimation:!still,fadeAnimation:false}).setView([state.at.lat,state.at.lng],15);
L.control.zoom({position:'bottomright'}).addTo(map);
const dots=L.canvas({padding:.3,tolerance:7});
const world=(lat,lng)=>{const s=Math.sin(lat*R);return[lng/360+.5,.5-Math.log((1+s)/(1-s))/(4*Math.PI)]};
function decode(s){
  const o=[];let i=0,a=0,b=0;
  const n=()=>{let v=0,k=0,c;do{c=s.charCodeAt(i++)-63;v|=(c&31)<<k;k+=5}while(c>=32);return v&1?~(v>>1):v>>1};
  while(i<s.length){a+=n();b+=n();o.push([a/1e5,b/1e5])}
  return o;
}
function shapeOf(s){const pts=decode(s).map(p=>world(p[0],p[1]));return{pts,box:boxOf(pts)}}
function boxOf(pts){let a=9,b=9,c=-9,d=-9;for(const[x,y]of pts){if(x<a)a=x;if(x>c)c=x;if(y<b)b=y;if(y>d)d=y}return[a,b,c,d]}
const CELL=1/32768,cells=new Map();
let land=[],parks=[];
const css=n=>{const e=document.createElement('i');e.style.color=`var(${n})`;document.body.append(e);const c=getComputedStyle(e).color;e.remove();return c};
let ink={};
const readInk=()=>{for(const n of['land','park','st','big','hwy','path','lab','halo','rest','seat','bg','dim'])ink[n]=css('--'+n)};
readInk();
const nice=s=>s.toLowerCase().replace(/(^|[\s\-\/(.])([a-z])/g,(m,a,b)=>a+b.toUpperCase());

const Streets=L.GridLayer.extend({createTile(c){
  const S=this.getTileSize().x,q=devicePixelRatio>1?2:1,t=document.createElement('canvas');t.width=t.height=S*q;
  const g=t.getContext('2d');g.scale(q,q);g.lineJoin=g.lineCap='round';
  const z=c.z,N=256*2**z,ox=c.x*S,oy=c.y*S,pad=12/N,x0=ox/N-pad,y0=oy/N-pad,x1=(ox+S)/N+pad,y1=(oy+S)/N+pad;
  const hit=b=>b[0]<x1&&b[2]>x0&&b[1]<y1&&b[3]>y0;
  const trace=(pts)=>{for(let i=0;i<pts.length;i++){const x=pts[i][0]*N-ox,y=pts[i][1]*N-oy;i?g.lineTo(x,y):g.moveTo(x,y)}};
  const area=(list,color)=>{g.fillStyle=color;for(const a of list){if(!hit(a.box))continue;g.beginPath();for(const r of a.rings)trace(r.pts);g.fill('evenodd')}};
  area(land,ink.land);area(parks,ink.park);
  const got=new Set();
  for(let x=Math.floor(x0/CELL);x<=x1/CELL;x++)for(let y=Math.floor(y0/CELL);y<=y1/CELL;y++)for(const l of cells.get(x*1e6+y)||[])if(hit(l.box))got.add(l);
  const by=[[],[],[],[]];for(const l of got)by[l.c].push(l);
  const k=2**(z-15);
  for(const[c,min,col,w]of[[3,15,ink.path,1.2],[2,14,ink.st,5*k],[1,12,ink.big,8*k],[0,10,ink.hwy,8*k]]){
    if(z<min)continue;g.beginPath();for(const l of by[c])trace(l.pts);
    g.strokeStyle=col;g.lineWidth=Math.max(c?1:1.6,Math.min(w,26));g.setLineDash(c===3?[3,4]:[]);g.stroke()}
  g.setLineDash([]);
  if(z>=14){ // a name is drawn only where it fits inside this tile, so none is cut at an edge
    g.font='600 '+(z>16?14:13)+'px Figtree,system-ui,sans-serif';g.textAlign='center';g.textBaseline='middle';g.lineWidth=3;
    const used=[],names=new Map();
    for(const l of[...by[1],...(z>=16?by[2]:[])]){
      if(!l.n)continue;
      for(let i=1;i<l.pts.length;i++){
        let ax=l.pts[i-1][0]*N-ox,ay=l.pts[i-1][1]*N-oy,bx=l.pts[i][0]*N-ox,by_=l.pts[i][1]*N-oy;
        const dx=bx-ax,dy=by_-ay;let a=0,b=1;
        for(const[p,d]of[[ax,dx],[ay,dy]]){if(Math.abs(d)<1e-6){if(p<8||p>S-8)b=-1;continue}let u=(8-p)/d,v=(S-8-p)/d;if(u>v)[u,v]=[v,u];a=Math.max(a,u);b=Math.min(b,v)}
        if(b<=a)continue;
        const len=Math.hypot(dx,dy)*(b-a),old=names.get(l.n);
        if(!old||len>old.len)names.set(l.n,{len,x:ax+dx*(a+b)/2,y:ay+dy*(a+b)/2,r:Math.atan2(dy,dx)});
      }}
    for(const[n,o]of names){
      const s=nice(n),w=g.measureText(s).width;if(o.len<w+12)continue;
      let r=o.r;if(r>Math.PI/2)r-=Math.PI;if(r<=-Math.PI/2)r+=Math.PI;
      const hw=Math.abs(Math.cos(r))*w/2+9,hh=Math.abs(Math.sin(r))*w/2+9;
      if(o.x<hw||o.x>S-hw||o.y<hh||o.y>S-hh)continue;
      if(used.some(u=>Math.abs(u[0]-o.x)<u[2]+hw&&Math.abs(u[1]-o.y)<u[3]+hh))continue;
      used.push([o.x,o.y,hw,hh]);g.save();g.translate(o.x,o.y);g.rotate(r);g.strokeStyle=ink.halo;g.strokeText(s,0,0);g.fillStyle=ink.lab;g.fillText(s,0,0);g.restore();
    }}
  return t;
}});
const tiles=new Streets({tileSize:512,zoomOffset:0,updateWhenIdle:false,keepBuffer:1}).addTo(map);

const labels=L.layerGroup().addTo(map);
function drawLabels(){
  labels.clearLayers();const z=map.getZoom(),b=map.getBounds().pad(.1),used=[];
  const put=(lat,lng,cls,html,w)=>{const p=map.latLngToContainerPoint([lat,lng]);if(used.some(u=>Math.abs(u.x-p.x)<(u.w+w)/2&&Math.abs(u.y-p.y)<(cls==='hood'?44:20)))return;used.push({x:p.x,y:p.y,w});
    L.marker([lat,lng],{interactive:false,keyboard:false,icon:L.divIcon({className:'lab '+cls,html,iconSize:[0,0]})}).addTo(labels)};
  for(const r of base){
    if(r[0]==='sub'&&z>=15&&b.contains([r[3],r[4]]))put(r[3],r[4],'sub','<i></i>'+(z>=16?`<span>${esc(r[1])}</span>`:''),z>=16?150:14);
    if(r[0]==='hood'&&z>=12&&z<=14&&b.contains([r[3],r[4]]))put(r[3],r[4],'hood',`<span>${esc(r[1])}</span>`,125);
    if(r[0]==='park'&&z>=14&&r[2]>(z>15?3:25)&&b.contains([r[3],r[4]]))put(r[3],r[4],'park',`<span>${esc(r[1])}</span>`,150);
  }
}

/* ---------- places ---------- */
const SEAT={B:'Bench with a backrest',N:'Bench without a backrest',L:'Leaning bar',W:"World's Fair bench",U:'Bench'};
const ACC={2:'Fully accessible',1:'Partly accessible',0:'Not accessible','-1':'Not listed'};
const json=async(u,on)=>{const r=await fetch('data/'+u);if(!r.ok)throw Error(u+' '+r.status);if(!on||!r.body)return r.json();
  const rd=r.body.getReader(),parts=[];let n=0;for(;;){const{done,value}=await rd.read();if(done)break;parts.push(value);n+=value.length;on(n)}return JSON.parse(await new Blob(parts).text())};
const layer=L.layerGroup().addTo(map);
let line=null,me=null;

function passes(p,now){
  if(state.kind!=='b'&&state.kind!==p.k)return false;
  if(p.k==='r'){if(state.acc&&p.acc!==2)return false;if(state.chg&&!p.chg)return false;if(state.open){const s=status(p,now).k;if(s!=='open'&&s!=='maybe')return false}}
  else if(state.back&&p.st!=='B')return false;
  return true;
}
function dotStyle(p,now){
  const z=map.getZoom(),on=p===picked,shut=p.k==='r'&&status(p,now).k==='closed';
  const r=p.k==='r'?(z<12?3:z<14?5:8):(z<12?1.2:z<14?2:z<16?4:6);
  return{radius:on?r+4:r,weight:on?4:z<14?.5:1.5,color:on?css('--ink'):shut?ink.rest:ink.bg,fillColor:shut?ink.bg:p.k==='r'?ink.rest:ink.seat,fillOpacity:1};
}
function drawDots(){
  const now=nyNow();layer.clearLayers();
  // seats first so restrooms sit on top
  for(const k of['s','r'])for(const p of places)if(p.k===k&&(p===picked||passes(p,now))){
    p.m??=L.circleMarker([p.lat,p.lng],{renderer:dots,bubblingMouseEvents:false}).on('click',()=>pick(p,false));
    p.m.setStyle(dotStyle(p,now));p.m.setRadius(dotStyle(p,now).radius);layer.addLayer(p.m)}
}
const ICON={r:'<svg viewBox="0 0 28 28" aria-hidden="true"><g fill="currentColor"><circle cx="9" cy="6.5" r="2.3"/><path d="M6 10h6l2 7h-2.4v6H6.4v-6H4z"/><circle cx="20" cy="6.5" r="2.3"/><path d="M17 10h6v7.500h-1V23h-4v-5.500h-1z"/></g></svg>',
 s:'<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M5 8h18M5 11.500h18M4 16h20M7 16v6M21 16v6M6 8v8M22 8v8" stroke="currentColor" stroke-width="2.200" fill="none" stroke-linecap="round"/></svg>'};
function sub(p,now){const s=status(p,now);if(p.k==='r')return`<span class="${s.k}">${esc(s.t)}</span>`;return`<span>${esc(p.sub)}</span>`}
function row(p,i,now){const w=walk(p.d);return`<button class="item ${p.k}" data-i="${i}">${ICON[p.k]}<div><b>${esc(p.name)}</b>${sub(p,now)}</div><span class="d">${dist(p.d)}<small>${w}</small></span></button>`}
function render(){
  const now=nyNow();
  for(const b of document.querySelectorAll('[data-kind]'))b.setAttribute('aria-pressed',b.dataset.kind===state.kind);
  $('from').innerHTML=`From ${esc(state.at.label)}<small>${state.at.example?'An example start. ':''}Tap the map or search to set where you are.</small>`;
  const chips=[...(state.kind!=='s'?[['open','Likely open now'],['acc','Wheelchair accessible'],['chg','Changing table']]:[]),...(state.kind!=='r'?[['back',state.kind==='b'?'Seats with a backrest':'Has a backrest']]:[])];
  $('chips').innerHTML=chips.map(([k,t])=>`<button data-chip="${k}" aria-pressed="${state[k]}">${t}</button>`).join('');
  if(!places.length)return;
  for(const p of places)p.d=miles(state.at,p);
  const ok=places.map((p,i)=>[p,i]).filter(([p])=>passes(p,now)).sort((a,b)=>a[0].d-b[0].d);
  let h='';
  for(const[k,t]of[['r','Nearest restrooms'],['s','Nearest seating']]){
    if(state.kind!=='b'&&state.kind!==k)continue;
    const l=ok.filter(([p])=>p.k===k);
    h+=`<h2 class="${k}">${t}</h2>`+(l.length?l.slice(0,shown[k]).map(([p,i])=>row(p,i,now)).join(''):'<p>Nothing matches these filters. Turn one off to see more.</p>');
    if(l.length>shown[k])h+=`<button class="more" data-more="${k}">Show more</button>`;
  }
  $('lists').innerHTML=h;renderPicked(now);
}
function renderPicked(now=nyNow()){
  if(line){line.remove();line=null}
  const p=picked;if(!p){$('picked').innerHTML='';return}
  p.d=miles(state.at,p);const s=status(p,now),w=walk(p.d);
  const facts=p.k==='r'?[['Listed hours',p.text],['Wheelchair',ACC[p.acc]],['Changing table',p.chg?'Yes'+(p.chgNote?', in '+p.chgNote+' only':''):'None listed'],['Type',p.rtype],['Run by',p.op],['Note',p.note]]:p.facts;
  $('picked').innerHTML=`<article class="${p.k}"><div class="h">${ICON[p.k]}<div><h3>${esc(p.name)}</h3></div><button class="x" id="unpick" aria-label="Close details">×</button></div>
   <p class="${s.k}"><b>${esc(s.t)}</b></p><p>${dist(p.d)} away${w?', about '+w.replace(' walk','')+' on foot':''}</p>
   <dl>${facts.filter(f=>f[1]).map(f=>`<dt>${f[0]}</dt><dd>${esc(f[1])}</dd>`).join('')}</dl>
   <a class="go" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${p.lat},${p.lng}">Walking directions in Google Maps</a></article>`;
  line=L.polyline([[state.at.lat,state.at.lng],[p.lat,p.lng]],{color:'#d6153b',weight:3,dashArray:'4 7',interactive:false}).addTo(map);
}
function pick(p,fly=true){
  picked=p;renderPicked();drawDots();$('panel').scrollTop=0;
  if(fly&&p)map.fitBounds(L.latLngBounds([[state.at.lat,state.at.lng],[p.lat,p.lng]]).pad(.3),{maxZoom:17,animate:!still});
}
function moveMe(pan=true){
  const at=[state.at.lat,state.at.lng];
  if(!me){me=L.marker(at,{draggable:true,zIndexOffset:1000,title:'Your spot, drag to move',icon:L.divIcon({className:'me'})}).addTo(map);
    me.on('dragend',()=>{const l=me.getLatLng();setAt(l.lat,l.lng,'your spot on the map',false)})}
  me.setLatLng(at);if(pan)map.setView(at,Math.max(15,map.getZoom()),{animate:!still});
  render();
}
function setAt(lat,lng,label,pan){state.at={lat,lng,label};shown={r:8,s:8};save();moveMe(pan)}
map.on('click',e=>{if($('hits').hidden)setAt(e.latlng.lat,e.latlng.lng,'your spot on the map',false);else $('hits').hidden=true});
map.on('zoomend',drawDots);map.on('moveend',drawLabels);
new ResizeObserver(()=>map.invalidateSize({pan:false})).observe($('map'));

/* ---------- search ---------- */
const WORD={street:'st',avenue:'ave',av:'ave',road:'rd',boulevard:'blvd',place:'pl',square:'sq',drive:'dr',parkway:'pkwy',lane:'ln',court:'ct',west:'w',east:'e',north:'n',south:'s',first:'1',second:'2',third:'3',fourth:'4',fifth:'5',sixth:'6',seventh:'7',eighth:'8',ninth:'9',tenth:'10',eleventh:'11',twelfth:'12',saint:'st'};
const words=s=>s.toLowerCase().replace(/['’.]/g,'').split(/[^a-z0-9]+/).filter(Boolean).map(w=>WORD[w]||w.replace(/^(\d+)(st|nd|rd|th)$/,'$1'));
const fits=(q,n)=>q.every((w,i)=>n.some(x=>x===w||(i===q.length-1&&!/^\d+$/.test(w)&&x.startsWith(w))));
const BORO=['','Manhattan','Bronx','Brooklyn','Queens','Staten Island'];
function streetsLike(q){
  if(q.join(' ')==='6 ave')return streets.filter(s=>s.w.join(' ')==='6 ave'||/^ave(nue)? of the amer/.test(s.w.join(' ')));
  return streets.filter(s=>fits(q,s.w)).sort((a,b)=>a.w.length-b.w.length).slice(0,24);
}
function cross(a,b){ // first place where two streets' lines meet
  for(const l of a.lines)for(const m of b.lines){
    const e=2e-7,p=l.box,q=m.box;if(p[0]>q[2]+e||q[0]>p[2]+e||p[1]>q[3]+e||q[1]>p[3]+e)continue;
    for(let i=1;i<l.pts.length;i++)for(let j=1;j<m.pts.length;j++){
      const[x1,y1]=l.pts[i-1],[x2,y2]=l.pts[i],[x3,y3]=m.pts[j-1],[x4,y4]=m.pts[j],d=(x2-x1)*(y4-y3)-(y2-y1)*(x4-x3);
      if(Math.abs(d)<1e-18)continue;
      const t=((x3-x1)*(y4-y3)-(y3-y1)*(x4-x3))/d,u=((x3-x1)*(y2-y1)-(y3-y1)*(x2-x1))/d;
      const s1=e/Math.hypot(x2-x1,y2-y1),s2=e/Math.hypot(x4-x3,y4-y3); // allow a few meters of slack at ends
      if(t>=-s1&&t<=1+s1&&u>=-s2&&u<=1+s2)return[x1+t*(x2-x1),y1+t*(y2-y1)];
    }}
}
const unworld=([x,y])=>({lng:(x-.5)*360,lat:(2*Math.atan(Math.exp((.5-y)*2*Math.PI))-Math.PI/2)/R});
let found=[];
function search(){
  const v=$('q').value.trim(),box=$('hits');found=[];
  if(v.length<2){box.hidden=true;return}
  const two=v.split(/\s*(?:&|\+|\/|@|\band\b|\bat\b)\s*/i).filter(Boolean);let hint='';
  if(two.length===2){
    if(!streets.length)hint='Streets are still loading. Try again in a moment.';
    else for(const a of streetsLike(words(two[0]))){for(const b of streetsLike(words(two[1]))){
      if(found.length>7||a.b!==b.b||a===b)continue;const x=cross(a,b);
      if(x){const p=unworld(x);if(!found.some(f=>miles(f,p)<.03))found.push({...p,label:nice(a.n)+' & '+nice(b.n),sub:BORO[a.b]})}}}
  }
  const w=words(v),rank=['Neighborhood','Subway station','Park','Restroom','Seating'];
  found.push(...index.filter(x=>fits(w,x.w)).sort((a,b)=>rank.indexOf(a.g)-rank.indexOf(b.g)||a.w.length-b.w.length).slice(0,10-Math.min(found.length,6)));
  if(!found.length)hint=hint||'No match. Try a station, a park, or two cross streets such as Broadway & W 72 St.';
  box.innerHTML=found.map((f,i)=>`<button data-hit="${i}">${esc(f.label)}<small>${esc(f.sub)}</small></button>`).join('')+(hint?`<p>${hint}</p>`:'');box.hidden=false;
}
let timer;$('q').addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(search,120)});
$('q').addEventListener('focus',search);
$('q').addEventListener('keydown',e=>{if(e.key==='Enter'){clearTimeout(timer);search();if(found[0])choose(found[0])}if(e.key==='Escape')$('hits').hidden=true;if(e.key==='ArrowDown'){e.preventDefault();$('hits').querySelector('button')?.focus()}});
$('hits').addEventListener('keydown',e=>{const n=e.key==='ArrowDown'?'nextElementSibling':e.key==='ArrowUp'?'previousElementSibling':'';if(n){e.preventDefault();(document.activeElement[n]||$('q')).focus()}if(e.key==='Escape'){$('hits').hidden=true;$('q').focus()}});
function choose(f){$('hits').hidden=true;$('q').value='';$('q').blur();picked=null;setAt(f.lat,f.lng,f.label,true);drawDots()}

/* ---------- buttons ---------- */
document.addEventListener('click',e=>{
  const t=e.target.closest('button');if(!e.target.closest('.find'))$('hits').hidden=true;if(!t)return;const d=t.dataset;
  if(d.hit)choose(found[+d.hit]);
  else if(d.kind){state.kind=d.kind;if(picked&&d.kind!=='b'&&picked.k!==d.kind)picked=null;save();render();drawDots()}
  else if(d.chip){state[d.chip]=!state[d.chip];save();render();drawDots();document.querySelector(`[data-chip=${d.chip}]`)?.focus()}
  else if(d.more){shown[d.more]+=15;render()}
  else if(d.i)pick(places[+d.i]);
  else if(t.id==='unpick')pick(null);
});
if(navigator.geolocation){$('gps').hidden=false;
  $('gps').onclick=()=>{$('msg').textContent='Finding you…';navigator.geolocation.getCurrentPosition(p=>{$('msg').textContent='';const c=p.coords;
    if(!NYC.contains([c.latitude,c.longitude])){$('msg').textContent="You're outside New York City. Search for a place in the city instead.";return}setAt(c.latitude,c.longitude,'your location',true)},()=>{$('msg').textContent="Couldn't get your location. Tap the map instead."},{enableHighAccuracy:true,timeout:10000})}}

function recolor(){readInk();tiles.redraw();drawDots()}
new MutationObserver(recolor).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
matchMedia('(prefers-color-scheme:dark)').addEventListener('change',recolor);
setInterval(()=>{if(!document.hidden&&places.length&&!$('lists').contains(document.activeElement)){render();drawDots()}},60000);

/* ---------- offline copy ---------- */
if('serviceWorker'in navigator){
  const say=t=>$('off').textContent=t;
  navigator.serviceWorker.register('sw.js').catch(()=>say('Offline use is not available here.'));
  navigator.serviceWorker.ready.then(()=>{say('Saved on this device, so it works without a signal. Directions still need one.');navigator.storage?.persist?.()});
}

/* ---------- load ---------- */
json('date.json').then(({date})=>{$('date').textContent=' taken '+new Date(date+'T12:00').toLocaleDateString('en-US',{dateStyle:'long'})}).catch(()=>{});
moveMe(false);
(async()=>{
  try{
    const[rest,seats,pops]=await Promise.all([json('restrooms.json'),json('seats.json'),json('pops.json')]);
    for(const[name,type,op,lat,lng,hours,later,seasonal,acc,chg,chgNote,rtype,text,note]of rest)places.push({k:'r',name,type,op,lat,lng,hours,later,seasonal,acc,chg,chgNote,rtype,text,note});
    for(const[st,lat,lng,near,on,from]of seats)places.push({k:'s',t:'seat',st,lat,lng,always:true,name:SEAT[st],sub:near||[on,from].filter(Boolean).join(' at '),facts:[['Near',near],['Street',on],['Cross street',from]]});
    for(const[name,addr,type,hrs,am,lat,lng]of pops)places.push({k:'s',t:'pop',lat,lng,always:hrs==='24 Hours',name,sub:'Public seating, '+type.replace(/; /g,', ').toLowerCase(),facts:[['Address',addr],['Space',type],['Hours',hrs],['Required amenities',am]]});
    index.push(...places.filter(p=>p.k==='r'||p.t==='pop').map(p=>({label:p.name,sub:p.k==='r'?'Restroom':'Public seating',g:p.k==='r'?'Restroom':'Seating',lat:p.lat,lng:p.lng,w:words(p.name)})));
    $('msg').textContent='';render();drawDots();
  }catch(e){console.error(e);$('msg').textContent="The restroom and seating list didn't load. Reload the page to try again.";return}
  try{
    base=await json('base.json');
    const poly=s=>{const rings=s.split(' ').map(shapeOf);return{rings,box:boxOf(rings.flatMap(r=>[[r.box[0],r.box[1]],[r.box[2],r.box[3]]]))}};
    land=base.filter(r=>r[0]==='land').map(r=>poly(r[1]));parks=base.filter(r=>r[0]==='park').map(r=>poly(r[5]));
    for(const[t,a,b,lat,lng]of base)if(t!=='land')index.push({label:a,sub:t==='sub'?'Subway station, '+b:t==='hood'?'Neighborhood, '+b:'Park',g:t==='sub'?'Subway station':t==='hood'?'Neighborhood':'Park',lat,lng,w:words(a)});
    tiles.redraw();drawLabels();
    const raw=await json('streets.json',n=>{$('msg').textContent='Drawing streets, '+Math.round(n/1024)+' KB loaded'});
    for(const[c,b,n,s]of raw){
      const lines=s.split(' ').map(shapeOf);
      if(n&&(c===1||c===2))streets.push({n,b,lines,w:words(n)});
      for(const l of lines)for(let i=0;i<l.pts.length-1;i+=6){ // short pieces keep each tile's work small
        const pts=l.pts.slice(i,i+7),o={c,n,pts,box:boxOf(pts)};
        for(let x=Math.floor(o.box[0]/CELL);x<=o.box[2]/CELL;x++)for(let y=Math.floor(o.box[1]/CELL);y<=o.box[3]/CELL;y++){const k=x*1e6+y;cells.has(k)?cells.get(k).push(o):cells.set(k,[o])}}
    }
    $('msg').textContent='';await document.fonts?.ready;tiles.redraw();
  }catch(e){console.error(e);$('msg').textContent="The street map didn't load, but the list still works. Reload to try again."}
})();
}
