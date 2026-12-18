const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../public/core.js');

test('kategória felismerése ékezetekkel', () => {
  assert.equal(C.categoryFromText('Nagy kátyú található az aszfalton'), 'katyu');
  assert.equal(C.categoryFromText('A közvilágítás és a lámpa nem működik'), 'lampa');
  assert.equal(C.categoryFromText('Illegálisan lerakott szemét és hulladék'), 'szemet');
  assert.equal(C.categoryFromText('Eltört a pad a játszótéren'), 'kozterulet');
});
test('helyszínek földrajzi távolsága', () => {
  assert.equal(C.distanceMeters({lat:47.5,lng:19.05},{lat:47.5,lng:19.05}),0);
  assert.ok(C.distanceMeters({lat:47.5,lng:19.05},{lat:47.5,lng:19.06})>700);
});
test('ismételt közeli bejelentések felismerése és összevonása', () => {
  const existing=C.createIssue({description:'Mély kátyú a kereszteződésben',lat:47.5,lng:19.05},'katyu',2,'demo');
  const next=C.createIssue({description:'Nagy kátyú a kereszteződésben',lat:47.5001,lng:19.0501},'katyu',3,'demo');
  const issues=[existing];
  const merged=C.addOrMerge(issues,next);
  assert.equal(merged.merged,true);
  assert.equal(issues.length,1);
  assert.equal(issues[0].count,2);
  assert.equal(issues[0].severity,3);
});
test('távoli hiba vagy eltérő kategória nem vonódik össze', () => {
  const original=C.createIssue({description:'Nagy kátyú',lat:47.5,lng:19.05},'katyu',2,'demo');
  const distant=C.createIssue({description:'Nagy kátyú',lat:47.51,lng:19.05},'katyu',2,'demo');
  const other=C.createIssue({description:'Nem ég a lámpa',lat:47.5,lng:19.05},'lampa',2,'demo');
  assert.equal(C.findDuplicate(distant,[original]),null);
  assert.equal(C.findDuplicate(other,[original]),null);
});
test('prioritás növekszik súlyossággal és jelzésszámmal', () => {
  const i={category:'katyu',severity:1,count:1};
  const base=C.priorityScore(i);
  assert.ok(C.priorityScore({...i,severity:3})>base);
  assert.ok(C.priorityScore({...i,count:4})>base);
  assert.equal(C.priorityLabel(90).kind,'critical');
});
