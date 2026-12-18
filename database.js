'use strict';
// Valódi, fájlalapú SQLite-adatbázis (Node.js >= 22.16, ajánlott 24 LTS).
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const C = require('./public/core.js');
const sampleIssues = require('./sample_issues.js');

function openDatabase(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(dir, 'varosfigyelo.sqlite'), { timeout: 5000 });
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS issues (
      id TEXT PRIMARY KEY, description TEXT NOT NULL, category TEXT NOT NULL,
      severity INTEGER NOT NULL CHECK (severity BETWEEN 1 AND 3),
      lat REAL NOT NULL, lng REAL NOT NULL, address TEXT NOT NULL DEFAULT '',
      image_filename TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'new',
      analysis_mode TEXT NOT NULL, explanation TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY, issue_id TEXT NOT NULL REFERENCES issues(id),
      description TEXT NOT NULL, address TEXT NOT NULL DEFAULT '',
      lat REAL NOT NULL, lng REAL NOT NULL, image_filename TEXT NOT NULL DEFAULT '',
      analysis_mode TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_issues_location ON issues(lat,lng,status);
    CREATE INDEX IF NOT EXISTS idx_submissions_issue ON submissions(issue_id);
    CREATE INDEX IF NOT EXISTS idx_submissions_created ON submissions(created_at);
    CREATE TABLE IF NOT EXISTS ai_usage (day TEXT PRIMARY KEY, requests INTEGER NOT NULL DEFAULT 0);
  `);
  const getAll = db.prepare(`SELECT i.*, (SELECT COUNT(*) FROM submissions s WHERE s.issue_id=i.id) AS count
    FROM issues i ORDER BY i.created_at DESC`);
  const getOne = db.prepare(`SELECT i.*, (SELECT COUNT(*) FROM submissions s WHERE s.issue_id=i.id) AS count
    FROM issues i WHERE i.id=?`);
  const nearby = db.prepare(`SELECT i.*, (SELECT COUNT(*) FROM submissions s WHERE s.issue_id=i.id) AS count
    FROM issues i WHERE i.status!='resolved' AND i.analysis_mode!='sample' AND i.lat BETWEEN ? AND ? AND i.lng BETWEEN ? AND ?
    ORDER BY i.created_at DESC LIMIT 150`);
  const insertIssue = db.prepare(`INSERT INTO issues
    (id,description,category,severity,lat,lng,address,image_filename,status,analysis_mode,explanation,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insertSubmission = db.prepare(`INSERT INTO submissions
    (id,issue_id,description,address,lat,lng,image_filename,analysis_mode,created_at)
    VALUES (?,?,?,?,?,?,?,?,?)`);
  const updateDuplicate = db.prepare(`UPDATE issues SET severity=MAX(severity,?),
    image_filename=CASE WHEN image_filename='' THEN ? ELSE image_filename END,
    address=CASE WHEN address='' THEN ? ELSE address END,
    analysis_mode=CASE WHEN ?='ai' THEN 'ai' ELSE analysis_mode END,
    updated_at=? WHERE id=?`);
  const updateStatus = db.prepare(`UPDATE issues SET status=?, updated_at=? WHERE id=?`);
  const aiUsage = db.prepare('SELECT requests FROM ai_usage WHERE day=?');
  const aiIncrement = db.prepare(`INSERT INTO ai_usage(day,requests) VALUES(?,1)
    ON CONFLICT(day) DO UPDATE SET requests=requests+1`);
  function reserveAiCall(limit) {
    const day=new Date().toISOString().slice(0,10);
    db.exec('BEGIN IMMEDIATE');
    try {
      const used=aiUsage.get(day)?.requests||0;
      if(used>=limit){db.exec('COMMIT');return false;}
      aiIncrement.run(day);db.exec('COMMIT');return true;
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  function toPublic(row) {
    if (!row) return null;
    return {
      id: row.id, description: row.description, category: row.category,
      severity: row.severity, lat: row.lat, lng: row.lng, address: row.address,
      image: row.image_filename ? '/api/images/' + row.image_filename : '',
      count: row.count, status: row.status, analysisMode: row.analysis_mode,
      explanation: row.explanation, createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
  function candidates(lat, lng) {
    const latPad = 300 / 111000;
    const lngPad = 300 / (111000 * Math.max(.2, Math.cos(lat * Math.PI / 180)));
    return nearby.all(lat-latPad, lat+latPad, lng-lngPad, lng+lngPad)
      .filter(x => C.distanceMeters({lat,lng}, x) <= 250);
  }
  function add({ description, category, severity, lat, lng, address, imageFilename, explanation, duplicateId, analysisMode='ai' }) {
    const now = new Date().toISOString();
    const newId = 'H-' + require('node:crypto').randomUUID().slice(0, 10).toUpperCase();
    const subId = require('node:crypto').randomUUID();
    const neighbors = candidates(lat,lng);
    // Az MI csak a valóban közeli, ugyanabba a kategóriába tartozó, nyitott ügyeket vonhatja össze.
    let chosen = neighbors.find(x => x.id === duplicateId && x.category === category) || null;
    // Óvatos biztonsági tartalék: nagyon közel lévő és kifejezetten hasonló leírás kell.
    if (!chosen) chosen = neighbors.find(x => x.category === category &&
      C.distanceMeters({lat,lng},x) <= 80 && C.similarity(description,x.description) >= .52) || null;
    const targetId = chosen?.id || newId;
    db.exec('BEGIN IMMEDIATE');
    try {
      if (!chosen) {
        insertIssue.run(targetId,description,category,severity,lat,lng,address,imageFilename,'new',analysisMode,explanation,now,now);
      } else {
        updateDuplicate.run(severity,imageFilename,address,analysisMode,now,targetId);
      }
      insertSubmission.run(subId,targetId,description,address,lat,lng,imageFilename,analysisMode,now);
      db.exec('COMMIT');
    } catch(e) { db.exec('ROLLBACK'); throw e; }
    return { merged: !!chosen, issue: toPublic(getOne.get(targetId)) };
  }
  // Az előre betöltött mintaadatok egyszer, tranzakcióban kerülnek SQLite-ba.
  // Fix azonosítók és INSERT OR IGNORE miatt újraindításkor nem duplikálódnak.
  function seedSamples() {
    const seedIssue = db.prepare(`INSERT OR IGNORE INTO issues
      (id,description,category,severity,lat,lng,address,image_filename,status,analysis_mode,explanation,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const seedSubmission = db.prepare(`INSERT OR IGNORE INTO submissions
      (id,issue_id,description,address,lat,lng,image_filename,analysis_mode,created_at)
      VALUES (?,?,?,?,?,?,?,?,?)`);
    let inserted = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (let index = 0; index < sampleIssues.length; index++) {
        const sample = sampleIssues[index];
        const createdAt = new Date(Date.UTC(2026, 11, 1 + index, 10, 0, 0)).toISOString();
        const result = seedIssue.run(sample.id, sample.description, sample.category,
          sample.severity, sample.lat, sample.lng, sample.address, '', sample.status,
          'sample', 'Fiktív mintabejelentés. Nem valódi MI-elemzés, nem ellenőrzött helyszíni hiba.',
          createdAt, createdAt);
        inserted += Number(result.changes || 0);
        // Ha a mintahiba már szerepelt az adatbázisban, a hozzá tartozó beküldést
        // is csak egyszer rögzítjük, az adminisztrátori állapotmódosítást nem írjuk felül.
        seedSubmission.run('sample-submission-' + String(index + 1).padStart(3, '0'),
          sample.id, sample.description, sample.address, sample.lat, sample.lng, '',
          'sample', createdAt);
      }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return inserted;
  }
  function setStatus(id, status) {
    const result = updateStatus.run(status,new Date().toISOString(),id);
    return result.changes ? toPublic(getOne.get(id)) : null;
  }
  return {
    list: () => getAll.all().map(toPublic), add, setStatus, candidates,
    reserveAiCall, seedSamples,
    close: () => db.close(), file: path.join(dir,'varosfigyelo.sqlite')
  };
}
module.exports = { openDatabase };
