# VárosFigyelő K2 · 2.2 — Közös adatbázis, valódi MI, internetes üzemeltetés

Ez a projekt a korábbi, `localStorage`-alapú demó továbbfejlesztett változata. **A bejelentések SQLite-adatbázisba**, a fényképek a szerver tartós mappájába kerülnek. Az **OpenAI Responses API** elemzi a szöveget és a csatolt fotót, kategorizálja a problémát, súlyosságot becsül, és a közeli bejelentések között lehetséges egyezést javasol. Ha az MI nem érhető el, **nem állítjuk azt, hogy MI-elemzés történt: a mentés hibával leáll**.

## ÚJ: 10 előre betöltött, FIKTÍV mintabejelentés (normál program)

**A normál VárosFigyelőben az első indítás előtt is rendelkezésre áll egy előre feltöltött SQLite-fájl**, és a szerver induláskor ellenőrzi a 10 rögzített minta azonosítóját. Ha hiányoznak (például új GitHub/Render telepítéskor), automatikusan hozzáadja őket a `storage/varosfigyelo.sqlite` adatbázishoz. A minták helyszíne Budapesten van; a koordináták közelítőek, a hibaleírások **kitaláltak**, és **nem** valódi lakossági jelzések. Minden minta `analysis_mode='sample'` jelölést kap, és a weboldal külön is figyelmeztet erre. Képfájl nincs hozzájuk, és **semmilyen OpenAI API-hívás nem történik a feltöltésükkor**.

- A 10 mintát az `issues` és `submissions` táblákban, fix `H-MINTA-001` … `H-MINTA-010` azonosítókkal tároljuk; mindegyikhez egy eredeti mintabeküldés tartozik.
- Újraindításkor nem sokszorozódnak, a már létező **valódi** bejelentések megmaradnak, az adminisztrátori állapotmódosítás sem íródik felül.
- A rendszer **nem** vonja össze az új valódi hibabejelentéseket a fiktív mintákkal.
- A normál indítás: `npm run start:env`, vagy beállított környezettel `npm start`. Azonnal láthatók a térképen API-kulcs nélkül is, **új valódi bejelentés beküldéséhez viszont továbbra is működő OpenAI API-kulcs és egyenleg kell**.
- A külön `npm run start:demo` mód eltérő (`storage-demo`) adatbázist használ, és **nem** kapja meg ezt a tíz mintát.
- Ha később már nem szeretnéd, hogy hiányzó minták automatikusan betöltődjenek, állítsd be: `SEED_SAMPLE_ISSUES=false`. Ez a korábban mentett mintákat nem törli.

**Óvatosság:** a ZIP-et új mappába csomagold ki; meglévő `storage` mappát ne írj felül, különben elveszhetnek a valódi bejelentések. GitHubra ne tölts fel adatbázist vagy `storage` mappát. Ott a forráskódban található `sample_issues.js` alapján az alkalmazás induláskor önállóan elvégzi a feltöltést.

---

## Mi működik?

- Közös, szerveroldali, valódi SQLite-adatbázis: `storage/varosfigyelo.sqlite`.
- A bejelentések az `/api/issues` API-n keresztül minden látogatónál azonosak; 30 másodpercenként frissülnek.
- Fotófeltöltés: JPG / PNG / WebP, szerveroldali fájlmentés, méret- és fejléc-ellenőrzés. A fényképek nyilvánosan elérhetők az alkalmazáson belül.
- Térképes helymegadás, címkeresés (OpenStreetMap Nominatim) és koordináták.
- Valódi MI-elemzés és képértelmezés a **szerveren**; az API-kulcs nem kerül a klienshez.
- MI-által javasolt duplikátum és óvatos földrajzi/szöveges egyeztetés, a jelzések külön is megmaradnak a `submissions` táblában.
- Kategória, súlyosság és bejelentésszám alapján számolt prioritás.
- Adminisztrátori jelszóval védett állapotmódosítás.
- Szerveroldali validáció, 6 beküldés/15 perc/IP korlát és napi konfigurálható MI-híváslimit.
- Internetes publikáláshoz `render.yaml`, környezeti változók és egészségellenőrző végpont.

**Korlátok:** Nincs lakossági regisztráció, CAPTCHA, spammoderáció vagy önkormányzati integráció. Nyilvános éles használatnál szükséges jogi/adatvédelmi tájékoztató, tartalommoderáció, adatmentési stratégia és a címkereső/OSM felhasználási feltételeinek betartása. Az MI tévedhet, a duplikátum-javaslatot és a prioritást ember is ellenőrizze.


## API-kredit nélküli HELYI DEMÓ / teljes folyamat kipróbálása

A működés fizetős MI-hívás nélkül is végigpróbálható. **A tesztmód nem valódi MI**, és a fényképet nem értelmezi: csak kulcsszavas kategorizálást és egyszerű súlyossági szabályokat használ. A térkép, a szerver, a fájlfeltöltés, az összevonás, az adminisztráció és az SQLite viszont ugyanazt a kódot használja, mint az éles változat.

1. Telepíts Node.js 24 LTS-t, csomagold ki a projektet, nyiss CMD-t a `package.json` mappájában.
2. Futtasd: `npm run start:demo`
3. Nyisd meg: `http://localhost:3000`
4. Küldj be egy legalább 12 karakteres leírást és térképes helyszínt. A tesztbejelentés megjelenik az oldalon, és újraindítás után is megmarad.
5. Admin állapotmódosításhoz a helyi demójelszó: `demo-admin-123` (ezt kizárólag a helyi tesztmód használja).
6. Leállítás: `Ctrl+C`.

A demó külön adatbázist használ: `storage-demo/varosfigyelo.sqlite` és `storage-demo/uploads/`. **Semmilyen OpenAI-kérést nem küld, akkor sem, ha egy másik `.env` fájlban van API-kulcsod.** A demo környezeti változó a `.env.demo.example` fájlban található. Az éles verzió továbbra is `npm run start:env` paranccsal működik, saját OpenAI-fiókkal. `NODE_ENV=production` mellett a program letiltja a demó módot. A térképcsempék és az online címkeresés internetet igényelnek, de nem OpenAI-kreditet.

---

## 1. Helyi indítás Windows alatt

1. Telepíts **Node.js 24 LTS**-t a https://nodejs.org/ oldalról.
2. Csomagold ki a ZIP-et, majd lépj a `kozossegi_hibaterkep` mappába (ahol a `package.json` van).
3. A fájlkezelő címsorába írd be: `cmd` és Enter.
4. Készíts konfigurációt: `copy .env.example .env`
5. Jegyzettömbben nyisd meg a `.env` fájlt, és írd be a saját kulcsodat az `OPENAI_API_KEY=` sor mögé. Írj erős saját jelszót az `ADMIN_TOKEN=` mögé. Adj meg e-mailt a `PUBLIC_CONTACT_EMAIL=` értékeként.
6. Indítás: `npm run start:env`
7. Nyisd meg: **http://localhost:3000**

A Node.js 22.16+ verzió is képes működtetni a beépített SQLite-t (ott kísérleti figyelmeztetés lehet), de **24 LTS** ajánlott. Nincs szükség `npm install`-ra, mert a projekt nem használ külső Node.js csomagokat.

**Fontos:** A projekt **nem tölti be automatikusan** a `.env` fájlt a sima `npm start` paranccsal. Helyben használd a `npm run start:env` parancsot, vagy állíts be rendszer-szintű környezeti változókat. A `.env` fájlt **ne** töltsd fel a GitHubra (a `.gitignore` kizárja).

OpenAI API-kulcsot a https://platform.openai.com/api-keys oldalon lehet létrehozni. Az API használata **külön díjazású**, nem része automatikusan a ChatGPT-előfizetésnek. A tényleges hívások internetkapcsolatot és aktív API-egyenleget igényelnek.

## 2. Publikálás az internetre (Render)

**Nem elég csak egy HTML-fájlt feltölteni**, mert a rendszernek futó Node.js szerver, adatbázis, képtárhely és titkos API-kulcs kell.

1. Hozz létre egy **privát vagy nyilvános GitHub-repozitóriumot**, és töltsd fel a `kozossegi_hibaterkep` mappa fájljait; **ne töltsd fel a `.env` vagy `storage` mappát**. Legyen a `package.json` a repo gyökerében.
2. Regisztrálj a https://render.com/ oldalon, válaszd a **New → Blueprint** lehetőséget és csatlakoztasd a repót; ekkor a `render.yaml` konfigurálja a webszolgáltatást. Alternatíva: **New → Web Service**, Build command `npm install --omit=dev`, Start command `npm start`, Health check `/api/health`.
3. A `render.yaml` **Starter fizetős csomagot** használ, mert tartós diszket kapcsol a szerverhez. Ellenőrizd az aktuális díjakat a létrehozás előtt. Mount path: **`/var/data`**; környezeti változó: **`DATA_DIR=/var/data`**. A SQLite és a képek ugyanazon a diszken maradnak az új telepítések után is.
4. Add meg a Render **Environment** részen, titkosként: `OPENAI_API_KEY` és `ADMIN_TOKEN`; `PUBLIC_CONTACT_EMAIL` egy elérhető kapcsolatfelvételi e-mail; `OPENAI_MODEL=gpt-4.1-mini` (vagy az API-fiókodban engedélyezett képes/szöveges modell). **Soha ne add meg a kulcsot a weboldal kódjában.**
5. A telepítés végén a Render megad egy `https://<alkalmazás>.onrender.com` címet. Ezen más felhasználók ugyanazokat a bejelentéseket látják. HTTPS-t és saját domaint is használhatsz.

**Figyelem:** A Render ingyenes webszolgáltatásának helyi fájljai ideiglenesek; **perzisztens diszk nélkül az SQLite-adatbázis és a képek elveszhetnek a következő deploy során**. A `render.yaml` ezért fizetős, tartós lemezt kér. Rendszeres külső mentést is készíts a diszkről, különösen ha valódi lakossági bejelentéseket fogadsz.

## 3. Adatbázis és API

- `storage/varosfigyelo.sqlite` — a SQLite-fájl.
- `storage/uploads/` — a felhasználók fotói (nem a publikus forrásmappában).
- `issues` tábla — összevont hibahelyszínek, kategória, súlyosság, állapot, koordináták, cím.
- `submissions` tábla — minden eredeti beküldés külön sora; egy `issue_id` alá több jelzés tartozhat.
- `ai_usage` tábla — napi híváskvóta, újraindítás után is megmarad.
- `GET /api/issues` — mindenki által látható, megosztott bejelentések.
- `POST /api/issues` — validálás → MI-elemzés → összevonás → SQLite-mentés.
- `PATCH /api/issues/:id/status` — `Authorization: Bearer <ADMIN_TOKEN>` szükséges (a felület rákérdez a jelszóra).
- `GET /api/geocode?q=...` — Nominatim címkeresés legfeljebb 1 másodpercenként.
- `GET /api/health` — webszolgáltatás egészségellenőrzése.

**Az előző helyi adatok:** a böngésződ `localStorage` tárhelyében maradnak, **nem importálódnak automatikusan** a központi adatbázisba. A 2.2-es normál változatban tíz külön megjelölt fiktív minta automatikusan jelenik meg; a régi localStorage adatok viszont továbbra sem importálódnak.

## 4. Tesztelés

Futtasd: `npm test` (19 automata teszt). A tesztek mockolt MI-válasszal ellenőrzik a teljes feladás/mentés folyamatot; **nem indítanak valódi, fizetős OpenAI API-hívást**. A valódi API-t a saját kulcsoddal külön szükséges kipróbálni. A Nominatim elérhetősége éles internetkapcsolattal ellenőrizhető.

## 5. Dokumentációhoz használható műszaki összefoglaló

A korábbi helyi adattárolást központi SQLite-adatbázisra cseréltem. A Node.js kiszolgáló minden bejelentést és az azokhoz tartozó fényképeket menti. A böngészők egységes REST API-ról töltik le a térképen látható adatokat. A fejlesztés során külön megoldottam az adatellenőrzést, az állapotmódosítás jelszavas védelmét és a szerveroldali összevonást.

A valódi MI-elemzés az OpenAI Responses API-val működik, amely a bejelentés szövegét és feltöltött képét is értelmezheti. Az elemzés kategóriát, súlyosságot és esetleges duplikátumjavaslatot ad; a rendszer a prioritást a súlyosság és a jelzésszám alapján számolja. Az MI-kulcs a szerver környezeti változójában tárolódik.

Az alkalmazás a Render platformon önálló webszolgáltatásként is telepíthető. Az internetes üzemhez tartós tároló, HTTPS, titkosított konfiguráció és egy külön díjazású MI API-fiók szükséges. A telepítés tényleges végrehajtása a saját Render/GitHub-fiókban történik.
