'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {createApp,validate}=require('../server.js');
const {analyzeWithAI}=require('../ai.js');
const {openDatabase}=require('../database.js');

function setup(opts={}) {
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'varos-'));
  const analyzer=async ({candidates})=>({category:'katyu',severity:3,duplicateId:candidates[0]?.id||'',explanation:'Balesetveszélyes útburkolati hiba.'});
  const app=createApp({dataDir,apiKey:'dummy-test-api-key',adminToken:'secret-admin-123',analyzer,...opts});
  return {dataDir,app};
}
async function open(app){await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));return 'http://127.0.0.1:'+app.server.address().port;}
async function request(url,method='GET',payload,headers={}){
  const response=await fetch(url,{method,headers:{...(payload?{'Content-Type':'application/json'}:{}),...headers},body:payload?JSON.stringify(payload):undefined});
  return {status:response.status,data:await response.json()};
}
const report=(description='Mély kátyú az úttesten, balesetveszélyes.')=>({description,lat:47.4979,lng:19.0402,address:'Budapest, Fő utca 1.'});

test('SQLite mentés, valódi elemző-útvonal, duplikátum, admin és újraindítás utáni megmaradás',async()=>{
  const {app,dataDir}=setup();let second;
  try {
    let base=await open(app);
    assert.deepEqual((await request(base+'/api/issues')).data.issues,[]);
    const created=await request(base+'/api/issues','POST',report());
    assert.equal(created.status,201);
    assert.equal(created.data.analysis.mode,'ai');
    assert.equal(created.data.issue.category,'katyu');
    assert.equal(created.data.issue.address,'Budapest, Fő utca 1.');
    const merged=await request(base+'/api/issues','POST',report('Nagyon mély kátyú az úttesten, balesetveszélyes.'));
    assert.equal(merged.status,201);assert.equal(merged.data.merged,true);
    let list=(await request(base+'/api/issues')).data.issues;
    assert.equal(list.length,1);assert.equal(list[0].count,2);
    assert.equal(list[0].analysisMode,'ai');
    assert.equal((await request(base+'/api/issues/'+list[0].id+'/status','PATCH',{status:'resolved'})).status,401);
    assert.equal((await request(base+'/api/issues/'+list[0].id+'/status','PATCH',{status:'resolved'},{Authorization:'Bearer secret-admin-123'})).status,200);
    await app.close();
    second=createApp({dataDir,apiKey:'test',adminToken:'secret-admin-123'});
    base=await open(second);
    list=(await request(base+'/api/issues')).data.issues;
    assert.equal(list.length,1);assert.equal(list[0].status,'resolved');assert.equal(list[0].count,2);
    assert.equal((await request(base+'/api/health')).status,200);
  }finally {if(app.server.listening)await app.close();if(second?.server.listening)await second.close();fs.rmSync(dataDir,{recursive:true,force:true});}
});

test('API-kulcs nélkül nincs ál-MI és nincs mentés',async()=>{
  const {app,dataDir}=setup({apiKey:''});
  try{
    const base=await open(app);
    assert.equal((await request(base+'/api/config')).data.aiAvailable,false);
    const res=await request(base+'/api/issues','POST',report());
    assert.equal(res.status,503);
    assert.equal((await request(base+'/api/issues')).data.issues.length,0);
  }finally{await app.close();fs.rmSync(dataDir,{recursive:true,force:true});}
});

test('Érvénytelen bejelentéseket, képeket és URL-t visszautasít',async()=>{
  assert.throws(()=>validate({...report(),lat:999}),/koordináták/);
  assert.throws(()=>validate({...report(),image:'data:image/png;base64,SGVsbG8='}),/fájlformátuma/);
  assert.throws(()=>validate({...report(),description:'rövid'}),/12/);
  const {app,dataDir}=setup();
  try{
    const base=await open(app);
    assert.equal((await request(base+'/api/issues','POST',{...report(),lat:999})).status,400);
    assert.equal((await request(base+'/api/private')).status,404);
  }finally{await app.close();fs.rmSync(dataDir,{recursive:true,force:true});}
});

test('Fotó fájlban tárolódik és az API-n keresztül elérhető',async()=>{
  const png=Buffer.from('89504e470d0a1a0a00000000000000','hex');
  const {app,dataDir}=setup();
  try{
    const base=await open(app);
    const created=await request(base+'/api/issues','POST',{...report(),image:'data:image/png;base64,'+png.toString('base64')});
    assert.equal(created.status,201);
    const imageUrl=created.data.issue.image;
    assert.match(imageUrl,/^\/api\/images\/[0-9a-f-]{36}\.png$/);
    const img=await fetch(base+imageUrl);
    assert.equal(img.status,200);assert.equal(img.headers.get('content-type'),'image/png');
    assert.deepEqual(Buffer.from(await img.arrayBuffer()),png);
  }finally{await app.close();fs.rmSync(dataDir,{recursive:true,force:true});}
});

test('OpenAI Responses API-val tényleges kérés, séma, képelemzés és válaszfeldolgozás',async()=>{
  let called;
  const fakeFetch=async (url,opts)=>{
    called={url,opts,payload:JSON.parse(opts.body)};
    return {ok:true,json:async()=>({output:[{content:[{type:'output_text',text:JSON.stringify({category:'szemet',severity:2,duplicateId:'H-EXIST',explanation:'Hulladék látható.'})}]}]})};
  };
  const result=await analyzeWithAI({description:'Illegális szemétlerakás a sarkon.',image:'data:image/png;base64,AAAA',candidates:[{id:'H-EXIST',category:'szemet',description:'Szemét a járdán.',distance:12}]},
    {apiKey:'test-key',model:'gpt-4.1-mini',fetchFn:fakeFetch});
  assert.equal(called.url,'https://api.openai.com/v1/responses');
  assert.equal(called.payload.input[0].content[1].type,'input_image');
  assert.equal(called.payload.text.format.type,'json_schema');
  assert.equal(called.payload.store,false);
  assert.equal(result.duplicateId,'H-EXIST');
  assert.equal(result.category,'szemet');
});


test('Költségmentes demó: nincs OpenAI API-hívás, mentés, összevonás és külön adatbázis',async()=>{
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'varos-demo-'));
  let analyzerCalls=0;
  const app=createApp({dataDir,apiKey:'',demoMode:true,adminToken:'demo-local',analyzer:async()=>{analyzerCalls++;throw new Error('Ezt soha nem szabad meghívni!');}});
  try {
    const base=await open(app);
    const config=(await request(base+'/api/config')).data;
    assert.equal(config.demoMode,true);
    assert.equal(config.aiAvailable,false);
    const first=await request(base+'/api/issues','POST',report('Mély kátyú az úton, balesetveszélyes állapotban.'));
    assert.equal(first.status,201);
    assert.equal(first.data.analysis.mode,'demo');
    assert.equal(first.data.issue.analysisMode,'demo');
    assert.equal(first.data.issue.category,'katyu');
    assert.match(first.data.issue.explanation,/nem valódi MI/);
    const second=await request(base+'/api/issues','POST',report('Mély kátyú az úton, balesetveszélyes állapotban.'));
    assert.equal(second.status,201);
    assert.equal(second.data.merged,true);
    assert.equal(second.data.issue.count,2);
    assert.equal(analyzerCalls,0);
    assert.equal((await request(base+'/api/issues')).data.issues.length,1);
    assert.ok(fs.existsSync(path.join(dataDir,'varosfigyelo.sqlite')));
  }finally{await app.close();fs.rmSync(dataDir,{recursive:true,force:true});}
});


test('Normál induláskor tíz fiktív bejelentés SQLite-ba kerül, OpenAI-hívás nélkül',async()=>{
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'varos-seed-'));
  let first, second;
  try {
    first=createApp({dataDir,apiKey:'',seedSampleIssues:true});
    let base=await open(first);
    let list=(await request(base+'/api/issues')).data.issues;
    assert.equal(list.length,10);
    assert.equal(new Set(list.map(x=>x.id)).size,10);
    assert.equal(new Set(list.map(x=>x.category)).size,5);
    assert.ok(list.every(x=>x.id.startsWith('H-MINTA-') && x.analysisMode==='sample' && x.count===1));
    assert.ok(list.some(x=>x.status==='resolved'));
    assert.equal((await request(base+'/api/config')).data.aiAvailable,false);
    assert.equal((await request(base+'/api/issues','POST',report())).status,503);
    assert.deepEqual(first.db.candidates(47.4963,19.0700),[],'a valódi bejelentések nem kapcsolhatók mintaadatokhoz');
    await first.close();
    second=createApp({dataDir,apiKey:'',seedSampleIssues:true});
    base=await open(second);
    list=(await request(base+'/api/issues')).data.issues;
    assert.equal(list.length,10,'újraindításkor nem duplikálódhatnak a minták');
    assert.ok(list.every(x=>x.count===1));
    const {DatabaseSync}=require('node:sqlite');
    const db=new DatabaseSync(path.join(dataDir,'varosfigyelo.sqlite'),{readOnly:true});
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM issues').get().n,10);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM submissions').get().n,10);
    db.close();
  }finally{
    if(first?.server.listening)await first.close();
    if(second?.server.listening)await second.close();
    fs.rmSync(dataDir,{recursive:true,force:true});
  }
});

test('Már létező valódi bejelentéseket nem töröl a minták betöltése', async()=>{
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'varos-seed-existing-'));
  let app, seeded;
  try {
    app=createApp({dataDir,apiKey:'',seedSampleIssues:false});
    const original=app.db.add({description:'Valódi bejelentés: eltört a buszmegálló melletti pad.',
      category:'kozterulet',severity:2,lat:47.60,lng:19.2,address:'Példa utca',imageFilename:'',
      explanation:'Tesztadat',analysisMode:'ai'}).issue;
    app.db.close();
    seeded=createApp({dataDir,apiKey:'',seedSampleIssues:true});
    const list=seeded.db.list();
    assert.equal(list.length,11);
    assert.ok(list.find(x=>x.id===original.id));
    assert.equal(list.filter(x=>x.analysisMode==='sample').length,10);
    seeded.db.close();
  }finally{
    // Nem indítottunk HTTP-szervert, csak az SQLite-kapcsolatot zárjuk le.
    fs.rmSync(dataDir,{recursive:true,force:true});
  }
});
