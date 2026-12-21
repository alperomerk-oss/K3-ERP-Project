// schema10 için mevcut choice kolonlarına seçenek ekler (dizinin SONUNA; araya ekleme yok). Tekrar çalıştırılabilir.
// teklif.durum: 7 = Onaylandı (iç onay tamam, müşteriye gönderilebilir)
// satinalma.durum: 6 = Onay bekliyor, 7 = Onaylandı (QP-PUR-002 §8: onay zinciri tamamlanmadan PO gönderilemez)
const { api } = require('./dv');
const SOL = 'K3Izlenebilirlik';
const C = i => 313000000 + i;
const L = (t, lang) => ({ LocalizedLabels: [{ Label: t, LanguageCode: lang }] });

const CHANGES = [
  ['k3_teklif', 'k3_durum', { 7: 'Onaylandı' }],
  ['k3_satinalma', 'k3_durum', { 6: 'Onay bekliyor', 7: 'Onaylandı' }],
];

(async () => {
  const lang = (await api('GET', 'organizations?$select=languagecode')).value[0].languagecode;
  for (const [ent, col, labels] of CHANGES) {
    const md = await api('GET', `EntityDefinitions(LogicalName='${ent}')/Attributes(LogicalName='${col}')/Microsoft.Dynamics.CRM.PicklistAttributeMetadata?$select=LogicalName&$expand=OptionSet($select=Options)`);
    const have = new Map(md.OptionSet.Options.map(o => [o.Value, o.Label?.UserLocalizedLabel?.Label]));
    for (const [i, text] of Object.entries(labels)) {
      const v = C(Number(i));
      if (have.has(v)) { console.log('= option', ent, col, v, have.get(v)); continue; }
      await api('POST', 'InsertOptionValue', { EntityLogicalName: ent, AttributeLogicalName: col, Value: v, Label: L(text, lang), SolutionUniqueName: SOL });
      console.log('+ option', ent, col, v, text);
    }
  }
  await api('POST', 'PublishAllXml', {});
  console.log('DONE');
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
