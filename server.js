'use strict';
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const { openDatabase } = require('./database.js');
const { analyzeWithAI } = require('./ai.js');
const { analyzeDemo } = require('./demo_analyzer.js');
const { createGeocoder } = require('./geocoding.js');
const C = require('./public/core.js');
const ROOT = path.join(__dirname, 'public');
const MIME = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml' };
const security = { 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'strict-origin-when-cross-origin',
  'X-Frame-Options':'DENY', 'Content-Security-Policy':"default-src 'self'; script-src 'self' https://unpkg.com; style-src 'self' 'unsafe-inline' https://unpkg.com https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https://*.tile.openstreetmap.org https://tile.openstreetmap.org; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'" };
const json = (res,code,obj) => {res.writeHead(code,{...security,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(obj));};
const failure = (message,status=400) => { const e = new Error(message);e.status=status;return e; };
async function readJson(req) {
  if (!String(req.headers['content-type']||'').startsWith('application/json')) throw failure('JSON formátum szükséges.',415);
  const chunks=[];let size=0;
  for await(const chunk of req){size+=chunk.length;if(size>5_000_000)throw failure('Túl nagy kérés (legfeljebb 5 MB).',413);chunks.push(chunk);}
  try {return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
  catch {throw failure('Érvénytelen JSON.');}
}
function validate(data) {
  if(!data || typeof data!=='object'||Array.isArray(data))throw failure('Hibás adatok.');
  const description = String(data.description||'').trim(), address=String(data.address||'').trim();
  if(description.length<12||description.length>1200)throw failure('A leírás 12–1200 karakter legyen.');
  if(address.length>200)throw failure('A cím legfeljebb 200 karakter lehet.');
  const lat=Number(data.lat),lng=Number(data.lng);
  if(data.lat==null||data.lng==null||!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)throw failure('Érvénytelen koordináták.');
  const image=typeof data.image==='string'?data.image:'';
  if(image.length>3_400_000)throw failure('Túl nagy fénykép.',413);
  let fileBuffer=null,extension='';
  if(image){
    const m=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image);
    if(!m)throw failure('Csak JPG, PNG vagy WEBP képet tölthetsz fel.');
    fileBuffer=Buffer.from(m[2],'base64');
    if(fileBuffer.length>2_500_000)throw failure('A kép legfeljebb 2,5 MB lehet.',413);
    const isJpeg=fileBuffer.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff]));
    const isPng=fileBuffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    const isWebp=fileBuffer.toString('ascii',0,4)==='RIFF'&&fileBuffer.toString('ascii',8,12)==='WEBP';
    if(!((m[1]==='jpeg'&&isJpeg)||(m[1]==='png'&&isPng)||(m[1]==='webp'&&isWebp)))throw failure('A kép fájlformátuma nem megfelelő.');
    extension=m[1]==='jpeg'?'jpg':m[1];
  }
  return {description,address,lat,lng,image,fileBuffer,extension};
}
function checkToken(req, token) {
  if(!token)return false;
  const supplied=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
  const a=crypto.createHash('sha256').update(supplied).digest();
  const b=crypto.createHash('sha256').update(token).digest();
  return crypto.timingSafeEqual(a,b);
}
function createApp({ dataDir=process.env.DATA_DIR||path.join(__dirname,'storage'),
  apiKey=process.env.OPENAI_API_KEY||'', adminToken=process.env.ADMIN_TOKEN||'',
  aiModel=process.env.OPENAI_MODEL||'gpt-4.1-mini', analyzer=analyzeWithAI,
  demoMode=process.env.DEMO_MODE==='true',
  seedSampleIssues=false,
  geocoder=createGeocoder(), dailyLimit=Number(process.env.MAX_AI_REQUESTS_PER_DAY||100) }={}) {
  if (demoMode && process.env.NODE_ENV === 'production') {
    throw new Error('DEMO_MODE nem engedélyezett éles (production) szerveren.');
  }
  const db=openDatabase(dataDir);
  if (seedSampleIssues && !demoMode) db.seedSamples();
  const uploads=path.join(dataDir,'uploads');
  const attempts=new Map();
  async function handler(req,res) {
    try{
      const url=new URL(req.url,'http://localhost');
      const pathname=url.pathname;
      if(req.method==='GET'&&pathname==='/api/health')return json(res,200,{ok:true,database:'sqlite'});
      if(req.method==='GET'&&pathname==='/api/config')return json(res,200,{aiAvailable:!!apiKey&&!demoMode,demoMode,adminConfigured:!!adminToken,storage:'sqlite',publicShared:true});
      if(req.method==='GET'&&pathname==='/api/issues')return json(res,200,{issues:db.list()});
      if(req.method==='GET'&&pathname==='/api/geocode'){
        const found=await geocoder.search(url.searchParams.get('q'));
        return found?json(res,200,found):json(res,404,{error:'Nem találtam ilyen címet. Add meg a várost és a házszámot is.'});
      }
      if(req.method==='GET'&&/^\/api\/images\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(pathname)){
        const file=path.join(uploads,pathname.split('/').pop());
        const image=await fs.readFile(file);
        res.writeHead(200,{...security,'Content-Type':MIME[path.extname(file)],'Cache-Control':'public, max-age=3600'});return res.end(image);
      }
      if(req.method==='POST'&&pathname==='/api/issues'){
        if(!demoMode&&!apiKey)throw failure('Az MI-elemzés még nincs beállítva a szerveren: OPENAI_API_KEY szükséges.',503);
        const ip=req.socket.remoteAddress||'unknown';
        const now=Date.now();
        if(attempts.size>10000)attempts.clear();
        const recent=(attempts.get(ip)||[]).filter(t=>now-t<15*60*1000);
        if(recent.length>=6)throw failure('Túl sok beküldés. Próbáld újra 15 perc múlva.',429);
        recent.push(now);attempts.set(ip,recent);
        const data=validate(await readJson(req));
        // A demó soha nem foglal MI-kvótát, és nem hív külső MI-szolgáltatást.
        if(!demoMode&&!db.reserveAiCall(Number.isFinite(dailyLimit)&&dailyLimit>0?dailyLimit:100))throw failure('A napi MI-elemzési keret elfogyott. Próbáld meg holnap.',429);
        const candidates=db.candidates(data.lat,data.lng).map(x=>({
          id:x.id,category:x.category,description:x.description,
          distance:C.distanceMeters({lat:data.lat,lng:data.lng},x)
        }));
        let result;
        try { result=demoMode
          ? analyzeDemo({description:data.description,candidates})
          : await analyzer({description:data.description,image:data.image,candidates},{apiKey,model:aiModel}); }
        catch(e){console.warn(demoMode?'Demóelemzés sikertelen:':'MI-elemzés sikertelen:',e.message);throw failure(demoMode?'A demóelemzés nem sikerült.':'A valódi MI-elemzés nem sikerült. A bejelentést nem mentettük; próbáld újra. '+(e.status===503?'Hiányzó MI-beállítás.':''),502);}
        if(!C.CATEGORIES[result?.category]||![1,2,3].includes(result?.severity))throw failure('A modell érvénytelen elemzést adott.',502);
        let filename='';
        if(data.fileBuffer){await fs.mkdir(uploads,{recursive:true,mode:0o700});filename=crypto.randomUUID()+'.'+data.extension;await fs.writeFile(path.join(uploads,filename),data.fileBuffer,{flag:'wx',mode:0o600});}
        try{
          const created=db.add({...data,category:result.category,severity:result.severity,
            explanation:String(result.explanation||'').slice(0,180),
            duplicateId:result.duplicateId,imageFilename:filename,analysisMode:demoMode?'demo':'ai'});
          return json(res,201,{...created,analysis:{mode:demoMode?'demo':'ai',explanation:result.explanation,category:result.category,severity:result.severity}});
        } catch(e){if(filename)await fs.unlink(path.join(uploads,filename)).catch(()=>{});throw e;}
      }
      const statusMatch=/^\/api\/issues\/(H-[A-Z0-9-]+)\/status$/.exec(pathname);
      if(req.method==='PATCH'&&statusMatch){
        if(!adminToken)throw failure('A szerveren az ADMIN_TOKEN nincs beállítva.',503);
        if(!checkToken(req,adminToken))throw failure('Adminisztrátori jelszó szükséges.',401);
        const body=await readJson(req);
        if(!['new','progress','resolved'].includes(body.status))throw failure('Érvénytelen állapot.');
        const issue=db.setStatus(statusMatch[1],body.status);
        return issue?json(res,200,{issue}):json(res,404,{error:'Nincs ilyen bejelentés.'});
      }
      if(req.method!=='GET'&&req.method!=='HEAD')return json(res,405,{error:'Nem támogatott metódus.'});
      if(pathname.startsWith('/api/'))return json(res,404,{error:'Nem található végpont.'});
      let decoded;
      try{decoded=decodeURIComponent(pathname);}catch{throw failure('Érvénytelen URL.');}
      const requested=decoded==='/'?'/index.html':decoded;
      const file=path.resolve(ROOT,'.'+requested);
      if(!file.startsWith(ROOT+path.sep))throw failure('Hozzáférés megtagadva.',403);
      const contents=await fs.readFile(file);
      res.writeHead(200,{...security,'Content-Type':MIME[path.extname(file)]||'application/octet-stream'});
      return res.end(req.method==='HEAD'?'':contents);
    }catch(e){
      if(e.code==='ENOENT')return json(res,404,{error:'Nem található.'});
      if(!e.status)console.error('Szerverhiba:',e);
      return json(res,e.status||500,{error:e.status?e.message:'Belső szerverhiba.'});
    }
  }
  const server=http.createServer(handler);
  return {server,db,close:()=>new Promise(resolve=>server.close(()=>{db.close();resolve();}))};
}
if(require.main===module){
  const port=Number(process.env.PORT)||3000;
  // Normál indításkor mintahibák kerülnek a közös SQLite-adatbázisba.
  // Kikapcsolás: SEED_SAMPLE_ISSUES=false. A külön DEMO_MODE adatbázis üresen indul.
  const app=createApp({seedSampleIssues: process.env.SEED_SAMPLE_ISSUES!=='false'});
  app.server.listen(port,'0.0.0.0',()=>console.log(`VárosFigyelő: http://localhost:${port} | SQLite | MI: ${process.env.DEMO_MODE==='true'?'DEMÓ, API-HÍVÁS NÉLKÜL':process.env.OPENAI_API_KEY?'beállítva':'NINCS BEÁLLÍTVA'}`));
}
module.exports={createApp,validate};
