// Adds / relabels choice options so they match the company's forms (FR-QMS-002, FR-QMS-007, FR-QMS-009). Idempotent.
const { api } = require('./dv');
const SOL = 'K3Izlenebilirlik';
const C = i => 313000000 + i;
const L = (t, lang) => ({ LocalizedLabels: [{ Label: t, LanguageCode: lang }] });

// [table, column, { index: label }]
const CHANGES = [
  ['k3_ncr', 'k3_kaynak', { 0: 'Giriş KK (IQC)', 1: 'Proses içi', 2: 'Final muayene', 4: 'Müşteri iadesi / şikâyeti', 5: 'Tedarikçi kaynaklı', 6: 'İç denetim bulgusu', 8: 'Dış denetim bulgusu', 9: 'FOD bulgusu' }],
  ['k3_ncr', 'k3_karar', { 0: 'Kabul (use-as-is)', 1: 'Tamir (repair)', 2: 'Yeniden işleme (rework)', 3: 'Hurda (scrap)', 4: 'İade (return to supplier)' }],
  ['k3_ncr', 'k3_durum', { 3: 'Karar uygulanıyor / yeniden muayene', 4: 'Kapanış onayı bekliyor' }],
  ['k3_muayene', 'k3_sonuc', { 0: 'Kabul — sevkiyata uygun', 1: 'Red — karantina / yeniden işleme', 2: 'Şartlı kabul — müşteri onayı' }],
  ['k3_fai', 'k3_sonuc', { 0: 'Onaylandı', 1: 'Reddedildi', 2: 'Koşullu onay — takip gerekli' }],
  ['k3_fai', 'k3_neden', { 0: 'İlk FAI (yeni P/N)', 1: 'Revizyon FAI', 2: 'Proses değişim FAI', 3: 'Malzeme değişim FAI', 5: 'Tekrar FAI (2 yıldan uzun ara)', 6: 'Müşteri şikâyeti (kök neden proses / tasarım)', 7: 'Tekrar FAI (önceki FAI reddi)' }],
];

(async () => {
  const lang = (await api('GET', 'organizations?$select=languagecode')).value[0].languagecode;
  for (const [ent, col, labels] of CHANGES) {
    const md = await api('GET', `EntityDefinitions(LogicalName='${ent}')/Attributes(LogicalName='${col}')/Microsoft.Dynamics.CRM.PicklistAttributeMetadata?$select=LogicalName&$expand=OptionSet($select=Options)`);
    const have = new Map(md.OptionSet.Options.map(o => [o.Value, o.Label?.UserLocalizedLabel?.Label]));
    for (const [i, text] of Object.entries(labels)) {
      const v = C(Number(i));
      if (!have.has(v)) {
        await api('POST', 'InsertOptionValue', { EntityLogicalName: ent, AttributeLogicalName: col, Value: v, Label: L(text, lang), SolutionUniqueName: SOL });
        console.log('+ option', ent, col, v, text);
      } else if (have.get(v) !== text) {
        await api('POST', 'UpdateOptionValue', { EntityLogicalName: ent, AttributeLogicalName: col, Value: v, Label: L(text, lang), MergeLabels: true, SolutionUniqueName: SOL });
        console.log('~ option', ent, col, v, have.get(v), '->', text);
      }
    }
  }
  await api('POST', 'PublishAllXml', {});
  console.log('DONE');
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
