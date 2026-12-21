// Seeds master data (customers from MK.xlsx) and clearly-labelled TEST supplier/material/PO records. Idempotent.
const { api } = require('./dv');
const MK = `TCI|001,Baykar|002,Roketsan|003,TAI|004,Aselsan|005,Recaro|006,Altınay|007,DASAL|008,Havelsan|009,STM|010,CET|011,MKE|012,Omnitech|013,TÜBİTAK|014,Boeing|015,Airbus|016,Geven|017,Airbus Atlantic|018,Expliseat|019,Mercedes Benz|020,Ford Otosan|021,TEMSA|022,TOGG|023,Otokar|024,DEARSAN|025,BMC|026,Avio Interiors|027,Beyondtech|028,Radarsan|029,Milmast|030,CALIDUS|031,BAE Systems|032,FNSS|033,KALE Aero|034,METEKSAN|035,CTECH|036,MESAN|037,Metyx|038,BPREG|039`.split(',').map(s => s.split('|'));
const one = async (set, filter) => (await api('GET', `${set}?$filter=${encodeURIComponent(filter)}&$top=1`)).value[0];
async function upsert(set, idf, filter, body) {
  const ex = await one(set, filter); if (ex) return ex[idf];
  await api('POST', set, body); return (await one(set, filter))[idf];
}
(async () => {
  for (const [ad, kod] of MK) await upsert('k3_musteris', 'k3_musteriid', `k3_kod eq '${kod}'`, { k3_ad: ad, k3_kod: kod, k3_sonlot: 0 });
  console.log('customers', MK.length);
  const t1 = await upsert('k3_tedarikcis', 'k3_tedarikciid', "k3_kod eq 'TEST-T01'", { k3_ad: 'TEST Prepreg Tedarikçisi', k3_kod: 'TEST-T01', k3_onaydurumu: 313000000, k3_kapsam: 'Karbon/epoksi prepreg (test kaydı)' });
  const t2 = await upsert('k3_tedarikcis', 'k3_tedarikciid', "k3_kod eq 'TEST-T02'", { k3_ad: 'TEST Sarf Malzeme Tedarikçisi', k3_kod: 'TEST-T02', k3_onaydurumu: 313000000 });
  const m = {};
  for (const [key, b] of Object.entries({
    prepreg: { k3_ad: 'TEST Karbon/epoksi prepreg 200 g/m²', k3_uretici: 'TEST Üretici', k3_ureticiurunkodu: 'CF-EP-200', k3_birim: 313000000, k3_depolamasarti: 313000000, k3_rafomruzorunlu: true, k3_outtimelimitsaat: 720 },
    recine: { k3_ad: 'TEST Epoksi reçine sistemi', k3_uretici: 'TEST Üretici', k3_ureticiurunkodu: 'EP-R1', k3_birim: 313000001, k3_depolamasarti: 313000001, k3_rafomruzorunlu: true },
    film: { k3_ad: 'TEST Vakum torbası filmi', k3_uretici: 'TEST Üretici', k3_ureticiurunkodu: 'VB-50', k3_birim: 313000003, k3_depolamasarti: 313000002, k3_rafomruzorunlu: false },
  })) m[key] = await upsert('k3_malzemes', 'k3_malzemeid', `k3_ad eq '${b.k3_ad.replace(/'/g, "''")}'`, b);
  let sa = await one('k3_satinalmas', `_k3_tedarikci_value eq ${t1}`);
  if (!sa) {
    await api('POST', 'k3_satinalmas', { 'k3_tedarikci@odata.bind': `/k3_tedarikcis(${t1})`, k3_tarih: '2026-12-10', k3_tedarikcisiparisno: 'TEST-SO-615', k3_durum: 313000002, k3_eslesme: 313000000, k3_sartlar: 'CoC + CoA zorunlu; raf ömrü teslimde en az %80; -18°C sevkiyat.' });
    sa = await one('k3_satinalmas', `_k3_tedarikci_value eq ${t1}`);
    let i = 10;
    for (const [mk, miktar, fiyat] of [['prepreg', 50, 95], ['recine', 10, 60]])
      await api('POST', 'k3_satinalmakalemis', { k3_ad: `${sa.k3_sano} / ${i}`, 'k3_satinalma@odata.bind': `/k3_satinalmas(${sa.k3_satinalmaid})`, k3_satir: (i += 0), 'k3_malzeme@odata.bind': `/k3_malzemes(${m[mk]})`, k3_miktar: miktar, k3_birimfiyat: fiyat, k3_termin: '2026-12-20', k3_teslimalinan: 0 }), i += 10;
  }
  const sa2 = await one('k3_satinalmas', `_k3_tedarikci_value eq ${t2}`);
  if (!sa2) {
    await api('POST', 'k3_satinalmas', { 'k3_tedarikci@odata.bind': `/k3_tedarikcis(${t2})`, k3_tarih: '2026-12-11', k3_durum: 313000001, k3_eslesme: 313000000 });
    const s = await one('k3_satinalmas', `_k3_tedarikci_value eq ${t2}`);
    await api('POST', 'k3_satinalmakalemis', { k3_ad: `${s.k3_sano} / 10`, 'k3_satinalma@odata.bind': `/k3_satinalmas(${s.k3_satinalmaid})`, k3_satir: 10, 'k3_malzeme@odata.bind': `/k3_malzemes(${m.film})`, k3_miktar: 200, k3_birimfiyat: 2.5, k3_termin: '2026-12-18', k3_teslimalinan: 0 });
  }
  const all = (await api('GET', 'k3_satinalmas?$select=k3_sano')).value.map(x => x.k3_sano);
  console.log('purchase orders', all.join(', '));
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
