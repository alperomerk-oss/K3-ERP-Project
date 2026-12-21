// Verifies every table/column from schema.js exists, then publishes all customizations.
const { api } = require('./dv'); const schema = require('./schema');
(async () => {
  let missing = 0, total = 0;
  for (const t of schema) {
    const ln = 'k3_' + t.name;
    const have = new Set((await api('GET', `EntityDefinitions(LogicalName='${ln}')/Attributes?$select=LogicalName`)).value.map(a => a.LogicalName));
    for (const c of [t.primary, ...t.cols]) { total++; const n = 'k3_' + c[0].toLowerCase(); if (!have.has(n)) { missing++; console.log('MISSING', ln, n); } }
  }
  console.log(`tables ${schema.length}, columns checked ${total}, missing ${missing}`);
  await api('POST', 'PublishAllXml', {});
  console.log('published');
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
