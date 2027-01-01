// Checks the list, search, location, and offline use with the server stopped. Needs playwright.
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert');
const root=path.resolve(__dirname,'../site'),type={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',webmanifest:'application/manifest+json',png:'image/png',woff2:'font/woff2'};
const srv=http.createServer((q,r)=>{const u=q.url.split('?')[0],f=path.join(root,u==='/'?'index.html':u);fs.readFile(f,(e,b)=>{r.writeHead(e?404:200,{'content-type':type[f.split('.').pop()]||'text/plain'});r.end(b)})});
(async()=>{
  const port=await new Promise(r=>srv.listen(0,'127.0.0.1',()=>r(srv.address().port))),u=`http://127.0.0.1:${port}/`,b=await chromium.launch(),err=[];
  const ready=p=>p.waitForFunction(()=>document.querySelector('.item')&&document.getElementById('msg').textContent==='',null,{timeout:15000});
  const open=async(c)=>{const p=await c.newPage();p.on('pageerror',e=>err.push(e.message));p.on('request',r=>{if(!r.url().startsWith(u)&&!/^(data|blob):/.test(r.url()))err.push('outside request '+r.url())});await p.goto(u);await ready(p);return p};
  try{
    const c=await b.newContext({viewport:{width:390,height:844},permissions:['geolocation'],geolocation:{latitude:40.7527,longitude:-73.9772}});
    const p=await open(c);
    await p.click('#gps');await p.waitForFunction(()=>document.getElementById('from').textContent.startsWith('From your location'));
    await p.click('.item.r >> nth=0');assert.match(await p.innerText('#picked'),/Listed hours/);assert.match(await p.getAttribute('.go','href'),/^https:\/\/www\.google\.com\/maps\/dir/);
    await p.waitForTimeout(400);await p.screenshot({path:path.join(__dirname,'phone.png')});
    await c.setGeolocation({latitude:34.05,longitude:-118.24});await p.click('#gps');await p.waitForFunction(()=>/outside New York/.test(document.getElementById('msg').textContent));
    await p.waitForFunction(()=>/^Saved on this device/.test(document.getElementById('off').textContent));
    assert.match(await p.textContent('#date'),/20\d\d/);
    await new Promise(r=>{srv.close(r);srv.closeAllConnections()});await p.close();
    const q=await open(c);
    assert.match(await q.innerText('#from'),/your last location/);
    await q.fill('#q','broadway & w 72 st');await q.press('#q','Enter');assert.match(await q.innerText('#from'),/Broadway & W 72 St/);
    assert(await q.evaluate(()=>document.fonts.check('16px Figtree')&&[...document.fonts].some(f=>f.status==='loaded')));
    assert.equal(await q.evaluate(()=>document.documentElement.scrollWidth),390);
    await q.screenshot({path:path.join(__dirname,'offline.png')});
    assert.deepEqual(err,[]);console.log('ok: location, search and offline use');
  }finally{await b.close();srv.close()}
})().catch(e=>{console.error(e);process.exit(1)});
