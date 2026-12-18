const test = require('node:test');
const assert = require('node:assert/strict');
const { createGeocoder, validateAddress } = require('../geocoding.js');

test('címkereső csak nem üres, reális hosszúságú címet fogad el', () => {
  assert.throws(() => validateAddress('a'), /legalább 4/);
  assert.throws(() => validateAddress('a'.repeat(201)), /legfeljebb 200/);
  assert.equal(validateAddress(' Budapest,   Fő utca 1. '), 'Budapest, Fő utca 1.');
});

test('cím alapján lekéri a földrajzi koordinátákat, és gyorsítótárazza a választ', async () => {
  const calls = [];
  const geocoder = createGeocoder({ fetchFn: async (uri, params) => {
    calls.push({ uri, params });
    return { ok: true, json: async () => [{ lat: '47.497912', lon: '19.040235', display_name: 'Kossuth Lajos utca 1., Budapest' }] };
  }});
  const first = await geocoder.search('Budapest, Kossuth Lajos utca 1.');
  assert.deepEqual(first, { lat: 47.497912, lng: 19.040235, address: 'Kossuth Lajos utca 1., Budapest' });
  const second = await geocoder.search('budapest, kossuth lajos utca 1.');
  assert.deepEqual(second, first);
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].uri).hostname, 'nominatim.openstreetmap.org');
  assert.match(calls[0].params.headers['User-Agent'], /VarosFigyelo/);
});

test('nem található cím esetén null, nem érvényes koordinátánál szintén null', async () => {
  const empty = createGeocoder({ fetchFn: async () => ({ ok: true, json: async () => [] }) });
  assert.equal(await empty.search('Szándékosan lehetetlen utca'), null);
  const invalid = createGeocoder({ fetchFn: async () => ({ ok: true, json: async () => [{ lat: 'NaN', lon: '19' }] }) });
  assert.equal(await invalid.search('Érvénytelen koordináta'), null);
});

test('külső szolgáltatás hibáját érthető üzenetként kezeli', async () => {
  const unavailable = createGeocoder({ fetchFn: async () => { throw new Error('offline'); } });
  await assert.rejects(unavailable.search('Budapest, Kossuth Lajos utca 1.'), /nem elérhető/);
});

test('cím és koordináták együtt megőrződnek a létrehozott bejelentésben', () => {
  const C = require('../public/core.js');
  const issue = C.createIssue({description:'Eltört a pad a parkban',lat:47.49,lng:19.04,address:'Budapest, Példa utca 7.'}, 'kozterulet', 2, 'demo');
  assert.equal(issue.address, 'Budapest, Példa utca 7.');
  assert.equal(issue.reports[0].address, issue.address);
  assert.equal(issue.lat, 47.49);
});

test('a szerver geocode API-ja a megtalált koordinátákat adja vissza', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'vf-geo-'));
  const {createApp} = require('../server.js');
  const app = createApp({dataDir:dir,geocoder:{search:async q=>{
    if(q.length<4){const err=new Error('Rövid cím.');err.status=400;throw err;}
    return {lat:47.5,lng:19.06,address:'Budapest, Magyarország'};
  }}});
  try {
    await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
    const base='http://127.0.0.1:'+app.server.address().port;
    const response=await fetch(base+'/api/geocode?q=Budapest');
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{lat:47.5,lng:19.06,address:'Budapest, Magyarország'});
    assert.equal((await fetch(base+'/api/geocode?q=x')).status,400);
  }finally {await app.close();fs.rmSync(dir,{recursive:true,force:true});}
});
