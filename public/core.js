/* K2 – közös, böngészőben és Node.js-ben futtatható üzleti logika. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.VarosCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const CATEGORIES = {
    katyu: { label: 'Kátyú / útburkolat', icon: '🕳️', color: '#ea8057', base: 54 },
    lampa: { label: 'Közvilágítás', icon: '💡', color: '#e4a342', base: 45 },
    szemet: { label: 'Szemét / hulladék', icon: '🗑️', color: '#4bb897', base: 27 },
    kozterulet: { label: 'Közterületi eszköz', icon: '🪑', color: '#718bd9', base: 39 },
    egyeb: { label: 'Egyéb', icon: '📍', color: '#a184d7', base: 24 }
  };
  function normalize(text) {
    return String(text || '').toLocaleLowerCase('hu-HU').normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function categoryFromText(text) {
    const t = normalize(text);
    const rules = [
      ['katyu', ['katyu', 'godor', 'aszfalt', 'utburkolat', 'repedes', 'uttesten', 'burkolat']],
      ['lampa', ['lampa', 'kozvilagitas', 'vilagitas', 'sotet utca', 'villanyoszlop', 'fenyforras']],
      ['szemet', ['szemet', 'hulladek', 'kuka', 'szemetlerako', 'lerakott', 'lomtalanitas']],
      ['kozterulet', ['pad', 'korlat', 'jatszoter', 'kozteruleti elem', 'jarda szegely', 'tabla', 'buszmegallo', 'megrongalt']]
    ];
    const scores = rules.map(([category, keywords]) => ({ category, score: keywords.filter(w => t.includes(w)).length }));
    scores.sort((a, b) => b.score - a.score);
    return scores[0]?.score > 0 ? scores[0].category : 'egyeb';
  }
  function severityFromText(text) {
    const t = normalize(text);
    if (['balesetveszely', 'eletveszely', 'sulyos serules', 'nyitott akna', 'leszakadt kabel', 'aramutes', 'azonnal'].some(k => t.includes(k))) return 3;
    if (['veszelyes', 'mely', 'nagy katyu', 'nem mukodik', 'tobb napja', 'eles', 'el van torve'].some(k => t.includes(k))) return 2;
    return 1;
  }
  function distanceMeters(a, b) {
    const r = Math.PI / 180, R = 6371000;
    const dLat = (Number(b.lat) - Number(a.lat)) * r;
    const dLon = (Number(b.lng) - Number(a.lng)) * r;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(Number(a.lat) * r) * Math.cos(Number(b.lat) * r) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  }
  const stop = new Set('a az es hogy van itt ott egy ezt ezen mellett el is meg nem nagy nagyon utca utcaban ter teren kozeleben levo tobb azzal'.split(' '));
  function tokens(text) {
    return new Set(normalize(text).split(' ').filter(w => w.length > 2 && !stop.has(w)));
  }
  function similarity(a, b) {
    const x = tokens(a), y = tokens(b);
    if (!x.size || !y.size) return 0;
    const intersection = [...x].filter(w => y.has(w)).length;
    return intersection / (x.size + y.size - intersection);
  }
  function findDuplicate(report, issues) {
    let best = null, bestValue = -1;
    for (const issue of issues) {
      if (issue.status === 'resolved' || issue.category !== report.category) continue;
      const distance = distanceMeters(report, issue);
      if (distance > 250) continue;
      const sim = Math.max(similarity(report.description, issue.description),
        ...(issue.reports || []).map(r => similarity(report.description, r.description)));
      const isMatch = distance <= 70 || (distance <= 250 && sim >= 0.32);
      const value = (250 - distance) / 250 + sim * 1.4;
      if (isMatch && value > bestValue) { best = issue; bestValue = value; }
    }
    return best;
  }
  function priorityScore(issue) {
    const base = CATEGORIES[issue.category]?.base ?? 24;
    const count = Math.max(1, Number(issue.count) || 1);
    const severity = Math.max(1, Math.min(3, Number(issue.severity) || 1));
    return Math.min(100, base + (severity - 1) * 13 + Math.min(20, (count - 1) * 7));
  }
  function priorityLabel(score) {
    return score >= 83 ? { label: 'Kritikus', kind: 'critical' }
      : score >= 65 ? { label: 'Magas', kind: 'high' }
      : score >= 42 ? { label: 'Közepes', kind: 'medium' }
      : { label: 'Alacsony', kind: 'low' };
  }
  function createIssue(payload, category, severity, mode) {
    return {
      id: 'H-' + Date.now().toString(36).toUpperCase().slice(-6) + Math.random().toString(36).slice(2, 4).toUpperCase(),
      description: payload.description.trim(), category, severity, lat: Number(payload.lat), lng: Number(payload.lng),
      address: String(payload.address || '').trim().slice(0, 200),
      image: payload.image || '', count: 1, status: 'new', analysisMode: mode,
      createdAt: new Date().toISOString(), reports: [{ description: payload.description.trim(), address: String(payload.address || '').trim().slice(0, 200), createdAt: new Date().toISOString() }]
    };
  }
  function addOrMerge(issues, newIssue, preferredId) {
    let duplicate = null;
    if (preferredId) {
      duplicate = issues.find(issue => issue.id === preferredId && issue.category === newIssue.category && issue.status !== 'resolved' && distanceMeters(issue, newIssue) <= 250);
    }
    if (!duplicate) duplicate = findDuplicate(newIssue, issues);
    if (duplicate) {
      duplicate.count = (Number(duplicate.count) || 1) + 1;
      duplicate.severity = Math.max(Number(duplicate.severity) || 1, newIssue.severity);
      duplicate.reports = [...(duplicate.reports || []), ...(newIssue.reports || [])];
      if (!duplicate.address && newIssue.address) duplicate.address = newIssue.address;
      if (!duplicate.image && newIssue.image) duplicate.image = newIssue.image;
      if (newIssue.analysisMode === 'ai') duplicate.analysisMode = 'ai';
      return { merged: true, issue: duplicate };
    }
    issues.unshift(newIssue);
    return { merged: false, issue: newIssue };
  }
  return { CATEGORIES, normalize, categoryFromText, severityFromText, distanceMeters, similarity,
    findDuplicate, priorityScore, priorityLabel, createIssue, addOrMerge };
});
