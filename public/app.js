(() => {
  'use strict';
  const C = window.VarosCore;
  const $ = id => document.getElementById(id);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
  let issues = [], map = null, markers = new Map(), selectedMarker = null, photoData = '';
  let aiAvailable = false, demoMode = false, adminConfigured = false, adminToken = '', toastTimer;
  let resolvedAddress = '', geocodeVersion = 0, initialMapFitted = false;
  async function refreshIssues() {
    const res = await fetch('/api/issues', {cache:'no-store'});
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Nem sikerült lekérni a bejelentéseket.');
    issues = data.issues;
    $('sample-notice').hidden = !issues.some(x=>x.analysisMode==='sample');
    render();
    if (!initialMapFitted && map && issues.length) {
      initialMapFitted = true;
      map.fitBounds(L.latLngBounds(issues.map(x=>[x.lat,x.lng])), {padding:[28,28],maxZoom:13});
    }
  }
  function notify(message) { const el = $('toast'); el.textContent=message; el.classList.add('visible'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove('visible'),4500); }
  function mapInit() {
    if (typeof L === 'undefined') { $('offline-map').hidden = false; document.querySelector('.map-hint').textContent = 'A helyet a koordinátamezőkkel adhatod meg'; return; }
    map = L.map('map', { scrollWheelZoom: false }).setView([47.4992,19.0606], 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19 }).addTo(map);
    map.on('click', e => selectCoords(e.latlng.lat, e.latlng.lng, true, { clearAddress: true }));
    setTimeout(() => map.invalidateSize(), 100);
  }
  function selectCoords(lat,lng,addMarker=false, options={}) {
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng)) || Math.abs(lat)>90 || Math.abs(lng)>180) return;
    if (options.clearAddress) {
      geocodeVersion++;
      resolvedAddress = '';
      $('address').value = '';
    }
    $('lat').value = Number(lat).toFixed(6);
    $('lng').value = Number(lng).toFixed(6);
    if (map && addMarker) {
      if (selectedMarker) map.removeLayer(selectedMarker);
      selectedMarker = L.circleMarker([lat,lng], {color:'#138f7f', fillColor:'#69d8bd', fillOpacity:.8, radius:11, weight:3, dashArray:'3 4'}).addTo(map);
    }
    if (map && options.moveMap) map.setView([lat,lng], options.zoom || 17);
    $('form-feedback').textContent = options.address
      ? '📍 Cím megtalálva: ' + options.address + ' — ellenőrizd a térképen a pontos helyet!'
      : '📍 Helyszín kiválasztva: ' + Number(lat).toFixed(5) + ', ' + Number(lng).toFixed(5);
    $('form-feedback').classList.remove('error');
  }
  async function geocodeAddress() {
    const address = $('address').value.trim();
    const feedback = $('form-feedback');
    if (address.length < 4) {
      feedback.textContent='Adj meg legalább 4 karakter hosszú címet, például: Budapest, Kossuth Lajos utca 1.';
      feedback.classList.add('error');
      $('address').focus();
      return false;
    }
    const currentRequest = ++geocodeVersion;
    const button = $('search-address');
    button.disabled = true;
    button.textContent = 'Keresés…';
    feedback.classList.remove('error');
    feedback.textContent='A cím megkeresése folyamatban…';
    try {
      const response = await fetch('/api/geocode?q=' + encodeURIComponent(address));
      const data = await response.json();
      if (currentRequest !== geocodeVersion) return false;
      if (!response.ok) throw new Error(data.error || 'A címet nem sikerült megkeresni.');
      if (!Number.isFinite(data.lat) || !Number.isFinite(data.lng)) throw new Error('A címhez nem érkeztek érvényes koordináták.');
      resolvedAddress = address;
      selectCoords(data.lat, data.lng, true, { moveMap: true, zoom: 17, address: data.address });
      notify('Cím megtalálva! A térkép a megadott helyre ugrott.');
      return true;
    } catch (error) {
      if (currentRequest !== geocodeVersion) return false;
      resolvedAddress = '';
      // Régi, másik helyszín koordinátáit ne lehessen véletlenül elmenteni.
      $('lat').value = '';
      $('lng').value = '';
      if (map && selectedMarker) { map.removeLayer(selectedMarker); selectedMarker = null; }
      feedback.textContent = error.message || 'A címkeresés sikertelen.';
      feedback.classList.add('error');
      return false;
    } finally {
      button.disabled = false;
      button.textContent = '⌕ Cím keresése';
    }
  }
  function getSortedFiltered() {
    const category = $('category-filter').value, status = $('status-filter').value, search = C.normalize($('search').value);
    return issues.filter(x => (category === 'all' || x.category === category) && (status === 'all' || x.status === status)
      && (!search || C.normalize(x.description + ' ' + (x.address || '') + ' ' + C.CATEGORIES[x.category].label).includes(search)))
      .sort((a,b) => C.priorityScore(b)-C.priorityScore(a) || b.createdAt.localeCompare(a.createdAt));
  }
  function makeMarker(category) {
    const x=C.CATEGORIES[category]||C.CATEGORIES.egyeb;
    return L.divIcon({html:`<div class="marker-pin" style="background:${x.color}"><span>${x.icon}</span></div>`,className:'',iconSize:[35,35],iconAnchor:[17,35],popupAnchor:[0,-30]});
  }
  function renderMap() {
    $('map-counter').textContent = issues.length + ' helyszín';
    if (!map) return;
    markers.forEach(marker=>map.removeLayer(marker)); markers.clear();
    for (const issue of getSortedFiltered()) {
      if (!Number.isFinite(issue.lat) || !Number.isFinite(issue.lng)) continue;
      const score=C.priorityScore(issue);
      const marker=L.marker([issue.lat,issue.lng],{icon:makeMarker(issue.category)})
        .addTo(map).bindPopup(`<strong>${escape(C.CATEGORIES[issue.category].label)}</strong>${issue.analysisMode==='sample'?'<br><strong>⚠ FIKTÍV MINTAHELYSZÍN</strong>':''}<br>${escape(issue.description.slice(0,120))}${issue.address?`<br><small>📍 ${escape(issue.address)}</small>`:''}<br><small>Prioritás: ${score}/100 · ${issue.count} jelzés</small>`);
      markers.set(issue.id,marker);
    }
  }
  function issueTitle(issue) {
    const words=issue.description.trim().split(/\s+/);
    return words.slice(0,8).join(' ') + (words.length>8?'…':'');
  }
  function renderFeed() {
    const feed=$('feed'); const data=getSortedFiltered();
    if (!data.length) { feed.innerHTML='<div class="empty-state">Nincs a szűrésnek megfelelő bejelentés. Próbálj más feltételeket!</div>'; return; }
    feed.innerHTML=data.map(issue => {
      const cat=C.CATEGORIES[issue.category] || C.CATEGORIES.egyeb,score=C.priorityScore(issue),pri=C.priorityLabel(score);
      const date=new Date(issue.createdAt).toLocaleDateString('hu-HU',{year:'numeric',month:'short',day:'numeric'});
      const statuses={new:'Új',progress:'Folyamatban',resolved:'Megoldva'};
      const opts=Object.entries(statuses).map(([v,s])=>`<option value="${v}" ${issue.status===v?'selected':''}>${s}</option>`).join('');
      return `<article class="issue-card">
        <div class="issue-top"><span class="cat-tag">${cat.icon} ${escape(cat.label)}</span><span class="priority ${pri.kind}">${pri.label} · ${score}</span></div>
        ${issue.analysisMode==='sample'?'<div class="sample-tag">⚠ Fiktív mintabejelentés</div>':''}
        <h3 title="${escape(issue.description)}">${escape(issueTitle(issue))}</h3>
        <p class="issue-desc">${escape(issue.description)}</p>
        ${issue.address?`<div class="issue-address">📍 ${escape(issue.address)}</div>`:''}
        ${issue.image && /^\/api\/images\/[a-f0-9-]{36}\.(jpg|png|webp)$/.test(issue.image)?`<img class="issue-image" src="${issue.image}" alt="A bejelentéshez csatolt fotó" loading="lazy" />`:''}
        <div class="issue-bottom"><div class="issue-meta"><span>${date}</span><span class="dup-tag">⇄ ${issue.count} jelzés</span></div><select class="status-select" ${adminConfigured?'':'disabled title="Az adminfelület nincs konfigurálva"'} data-status="${escape(issue.id)}" aria-label="Állapot módosítása: ${escape(issue.id)}">${opts}</select></div>
        <div class="card-actions"><button class="pin-link" data-pin="${escape(issue.id)}">◎ Megtekintés a térképen</button><span class="score-line">${issue.analysisMode==='ai'?'MI-elemzés':issue.analysisMode==='demo'?'Demóelemzés (nem MI)':issue.analysisMode==='sample'?'Előre rögzített minta · nem MI':'Korábbi elemzés'}</span></div>
      </article>`;
    }).join('');
    feed.querySelectorAll('[data-pin]').forEach(btn => btn.addEventListener('click', () => {
      const issue=issues.find(x=>x.id===btn.dataset.pin); if (!issue) return;
      $('map').scrollIntoView({behavior:'smooth',block:'center'});
      if (map) { map.setView([issue.lat,issue.lng],15); markers.get(issue.id)?.openPopup(); }
      else notify('A térképtárhely nem érhető el. Koordináták: '+issue.lat+', '+issue.lng);
    }));
    feed.querySelectorAll('[data-status]').forEach(sel=>sel.addEventListener('change', async () => {
      const issue=issues.find(x=>x.id===sel.dataset.status); if (!issue) return;
      if (!adminToken) adminToken = prompt('Adminisztrátori jelszó (ADMIN_TOKEN):') || '';
      if (!adminToken) {sel.value=issue.status;return;}
      sel.disabled=true;
      try {
        const res=await fetch('/api/issues/'+encodeURIComponent(issue.id)+'/status', {
          method:'PATCH',headers:{'Content-Type':'application/json','Authorization':'Bearer '+adminToken},
          body:JSON.stringify({status:sel.value})
        });
        const data=await res.json();
        if(!res.ok){if(res.status===401)adminToken='';throw new Error(data.error||'Módosítás sikertelen.');}
        await refreshIssues();notify('A bejelentés állapotát a közös adatbázisban módosítottuk.');
      } catch(e){sel.value=issue.status;notify(e.message);}finally{sel.disabled=false;}
    }));
  }
  function renderStats() {
    $('stat-reports').textContent=issues.reduce((total,x)=>total+x.count,0);
    $('stat-active').textContent=issues.filter(x=>x.status!=='resolved').length;
    $('stat-urgent').textContent=issues.filter(x=>x.status!=='resolved' && C.priorityScore(x)>=65).length;
    $('stat-merged').textContent=issues.reduce((total,x)=>total+Math.max(0,x.count-1),0);
  }
  function render() {renderStats();renderMap();renderFeed();}
  async function handleFile(file) {
    if (!file) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type)) {notify('Csak JPG, PNG vagy WEBP kép tölthető fel.');return;}
    if (file.size>4_000_000) {notify('A kép maximális mérete 4 MB.');return;}
    const image=await createImageBitmap(file);
    const max=900,scale=Math.min(1,max/Math.max(image.width,image.height));
    const canvas=document.createElement('canvas');canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);image.close();
    photoData=canvas.toDataURL('image/jpeg',.68);
    $('preview-img').src=photoData;$('photo-preview').hidden=false;
    notify('Kép hozzáadva: '+file.name);
  }
  function bindEvents() {
    for(const id of ['search','category-filter','status-filter']) $(id).addEventListener(id==='search'?'input':'change',render);
    $('photo').addEventListener('change',e=>handleFile(e.target.files[0]).catch(()=>notify('A kép nem volt feldolgozható.')));
    $('remove-photo').addEventListener('click',()=>{photoData='';$('photo').value='';$('photo-preview').hidden=true;});
    $('search-address').addEventListener('click', () => { geocodeAddress(); });
    $('address').addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); geocodeAddress(); }
    });
    $('address').addEventListener('input', () => { geocodeVersion++; resolvedAddress = ''; });
    for (const id of ['lat','lng']) $(id).addEventListener('change', () => {
      const lat=Number($('lat').value),lng=Number($('lng').value);
      if (!$('lat').value || !$('lng').value || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat)>90 || Math.abs(lng)>180) return;
      selectCoords(lat,lng,true,{clearAddress:true,moveMap:true,zoom:16});
    });
    $('locate').addEventListener('click', () => {
      if (!navigator.geolocation) return notify('A böngésző nem támogatja a helymeghatározást.');
      navigator.geolocation.getCurrentPosition(pos=>{
        selectCoords(pos.coords.latitude,pos.coords.longitude,true,{clearAddress:true,moveMap:true,zoom:15});
        notify('Aktuális helyzet beállítva.');
      },()=>notify('A helymeghatározás nem sikerült. Add meg kézzel a koordinátákat.'),{timeout:8000,enableHighAccuracy:false});
    });
    $('report-form').addEventListener('submit',async e=>{
      e.preventDefault();
      const description=$('description').value.trim(),feedback=$('form-feedback');
      const enteredAddress = $('address').value.trim();
      // A felhasználó mentéskor is megadhat címet: ilyenkor automatikusan feloldjuk.
      if (enteredAddress && enteredAddress !== resolvedAddress) {
        const found = await geocodeAddress();
        if (!found) return;
      }
      const lat=Number($('lat').value),lng=Number($('lng').value);
      if (description.length<12 || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat)>90 || Math.abs(lng)>180 || $('lat').value==='' || $('lng').value==='') {
        feedback.textContent='Adj meg legalább 12 karaktert és érvényes koordinátákat.';feedback.classList.add('error');return;
      }
      $('submit-btn').disabled=true;$('submit-btn').querySelector('span').textContent='Elemzés folyamatban…';
      feedback.classList.remove('error');feedback.textContent='A rendszer elemzi a bejelentést…';
      try {
        const payload={description,lat,lng,address:resolvedAddress ? $('address').value.trim() : '',image:photoData};
        const res = await fetch('/api/issues', {
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Nem sikerült menteni a bejelentést.');
        await refreshIssues();
        feedback.textContent=(data.merged?'A bejelentést meglévő hibához kapcsoltuk. ':'Új hibabejelentés rögzítve. ')+
          (data.analysis?.mode==='demo'?'Demóelemzés (nem valódi MI): ':'Valódi MI-elemzés: ')+(data.analysis?.explanation||'Sikeres.');
        notify(data.merged?'Sikeres bejelentés-összevonás!':'Sikeresen mentettük az adatbázisba!');
        $('description').value='';$('photo').value='';photoData='';$('photo-preview').hidden=true;
        $('address').value='';$('lat').value='';$('lng').value='';resolvedAddress='';geocodeVersion++;
        if(selectedMarker&&map){map.removeLayer(selectedMarker);selectedMarker=null;}
      } catch(err) {feedback.textContent='Hiba történt: '+err.message;feedback.classList.add('error');}
      finally {$('submit-btn').disabled=false;$('submit-btn').querySelector('span').textContent=demoMode?'Demóbejelentés mentése':'Bejelentés elemzése és mentése';}
    });
  }
  async function init() {
    mapInit();bindEvents();render();
    try {
      const response=await fetch('/api/config');
      if (!response.ok) throw new Error('A szerver konfigurációja nem elérhető.');
      const cfg=await response.json();
      aiAvailable=!!cfg.aiAvailable;demoMode=!!cfg.demoMode;adminConfigured=!!cfg.adminConfigured;
      if(demoMode){
        $('ai-state').textContent='DEMÓ – nincs valódi MI / nincs API-díj';
        $('form-feedback').textContent='TESZTMÓD: a bejelentéseket SQLite-ba mentjük, a kategória és súlyosság kulcsszavakból képződik. A képeket nem elemezzük MI-vel.';
        $('submit-btn').querySelector('span').textContent='Demóbejelentés mentése';
      } else if(aiAvailable){$('ai-state').classList.add('real');$('ai-state').innerHTML='<span class="state-dot"></span> MI-kapcsolat beállítva';}
      else{$('ai-state').textContent='⚠ MI API-kulcs hiányzik';$('form-feedback').textContent='A beküldéshez a szerveren OPENAI_API_KEY szükséges.';}
      await refreshIssues();
      // Több felhasználó változásai automatikusan frissülnek, ha a lap nyitva marad.
      setInterval(()=>refreshIssues().catch(()=>{}),30000);
    } catch(error) {notify('Nem érhető el a szerver: '+error.message);}
  }
  init();
})();
