'use strict';
// Kizárólag FIKTÍV, demonstrációs bejelentések. Nem valós lakossági hibák.
// A térképpontok szemléltető jellegű, közelítő budapesti koordináták.
const samples = [
  { id: 'H-MINTA-001', category: 'katyu', severity: 3, status: 'new',
    address: 'Budapest, Blaha Lujza tér (mintahelyszín)', lat: 47.4963, lng: 19.0700,
    description: 'MINTA – Mély kátyú az úttest szélén; a kerékpárosok számára balesetveszélyes lehet.' },
  { id: 'H-MINTA-002', category: 'lampa', severity: 2, status: 'progress',
    address: 'Budapest, Kossuth Lajos tér (mintahelyszín)', lat: 47.5075, lng: 19.0467,
    description: 'MINTA – A gyalogos-átkelőhely melletti közvilágítás nem működik, este sötét a környék.' },
  { id: 'H-MINTA-003', category: 'szemet', severity: 2, status: 'new',
    address: 'Budapest, Deák Ferenc tér (mintahelyszín)', lat: 47.4975, lng: 19.0557,
    description: 'MINTA – Több zsák háztartási hulladékot hagytak a járda mellett; elszállítás szükséges.' },
  { id: 'H-MINTA-004', category: 'kozterulet', severity: 2, status: 'new',
    address: 'Budapest, Széll Kálmán tér (mintahelyszín)', lat: 47.5066, lng: 19.0246,
    description: 'MINTA – Egy köztéri pad ülődeszkája eltört, a sérült felület balesetveszélyt jelenthet.' },
  { id: 'H-MINTA-005', category: 'katyu', severity: 2, status: 'progress',
    address: 'Budapest, Keleti pályaudvar környéke (mintahelyszín)', lat: 47.5003, lng: 19.0834,
    description: 'MINTA – Az útburkolat megrepedezett, kisebb gödrök nehezítik az autók haladását.' },
  { id: 'H-MINTA-006', category: 'lampa', severity: 1, status: 'new',
    address: 'Budapest, Oktogon (mintahelyszín)', lat: 47.5051, lng: 19.0632,
    description: 'MINTA – A járda fölötti egyik lámpa időszakosan kialszik, ellenőrzésre szorul.' },
  { id: 'H-MINTA-007', category: 'szemet', severity: 1, status: 'resolved',
    address: 'Budapest, Nyugati tér (mintahelyszín)', lat: 47.5104, lng: 19.0569,
    description: 'MINTA – A közterületi kuka mellett felhalmozódott szemetet el kellett takarítani.' },
  { id: 'H-MINTA-008', category: 'kozterulet', severity: 3, status: 'new',
    address: 'Budapest, Móricz Zsigmond körtér (mintahelyszín)', lat: 47.4774, lng: 19.0473,
    description: 'MINTA – A megálló melletti védőkorlát meglazult, sürgős rögzítésre lenne szükség.' },
  { id: 'H-MINTA-009', category: 'egyeb', severity: 2, status: 'progress',
    address: 'Budapest, Boráros tér (mintahelyszín)', lat: 47.4797, lng: 19.0679,
    description: 'MINTA – Az esővíz-elvezető rács körül megáll a víz, a gyalogosok kerülni kényszerülnek.' },
  { id: 'H-MINTA-010', category: 'egyeb', severity: 1, status: 'new',
    address: 'Budapest, Örs vezér tere (mintahelyszín)', lat: 47.5049, lng: 19.1363,
    description: 'MINTA – A tájékoztató tábla felirata lekopott, az útbaigazítás nehezen olvasható.' }
];
module.exports = Object.freeze(samples.map(item => Object.freeze(item)));
