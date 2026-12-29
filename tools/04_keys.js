// Alternate (unique) keys on business numbers, so duplicates are rejected by Dataverse.
const { api } = require('./dv');
const KEYS = [
  ['k3_musteri', 'k3_key_musterikod', 'Müşteri kodu', ['k3_kod']],
  ['k3_tedarikci', 'k3_key_tedarikcikod', 'Tedarikçi kodu', ['k3_kod']],
  ['k3_teklif', 'k3_key_teklifno', 'Teklif no', ['k3_teklifno']],
  ['k3_siparis', 'k3_key_siparisno', 'Sipariş no', ['k3_siparisno']],
  ['k3_urun', 'k3_key_urunkodu', 'Ürün ID', ['k3_urunkodu']],
  ['k3_sayac', 'k3_key_sayac', 'Sayaç', ['k3_ad']],
  ['k3_bom', 'k3_key_bomanahtar', 'BOM anahtarı', ['k3_anahtar']],
  ['k3_kalip', 'k3_key_kalipno', 'Kalıp no', ['k3_kalipno']],
];
(async () => {
  const LANG = (await api('GET', 'organizations?$select=languagecode')).value[0].languagecode;
  for (const [ent, sn, disp, attrs] of KEYS) {
    const have = (await api('GET', `EntityDefinitions(LogicalName='${ent}')/Keys?$select=LogicalName`)).value.map(k => k.LogicalName);
    if (have.includes(sn)) { console.log('= key', sn); continue; }
    await api('POST', `EntityDefinitions(LogicalName='${ent}')/Keys`, {
      SchemaName: sn, KeyAttributes: attrs,
      DisplayName: { LocalizedLabels: [{ Label: disp, LanguageCode: LANG }] },
    }, { 'MSCRM.SolutionUniqueName': 'K3Izlenebilirlik' });
    console.log('+ key', sn);
  }
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
