'use strict';
// Kizárólag helyi TESZTMÓD. Nem MI, nem készít API-kérést és a fényképet nem elemzi.
const C = require('./public/core.js');
function analyzeDemo({description, candidates=[]}) {
  const category=C.categoryFromText(description);
  const severity=C.severityFromText(description);
  const sameCategory=(candidates||[]).filter(x=>x.category===category && x.distance<=80);
  const match=sameCategory.find(x=>C.similarity(description,x.description)>=.52);
  return {
    category,
    severity,
    duplicateId:match?.id || '',
    explanation:'Demó: kulcsszavas besorolás, nem valódi MI. A fényképet nem elemeztük.'
  };
}
module.exports={analyzeDemo};
