// Seeds production master data: stations (FR-QUA-001-01 K3-K group), FR-MFG-001 r06 operations, a standard route.
const { api } = require('./dv');
const C = i => 313000000 + i;
async function upsert(set, idf, filter, body) {
  const r = await api('GET', `${set}?$select=${idf}&$filter=${encodeURIComponent(filter)}`);
  if (r.value.length) { await api('PATCH', `${set}(${r.value[0][idf]})`, body); return r.value[0][idf]; }
  const c = await api('POST', set, body); return c.id.match(/\(([^)]+)\)$/)[1];
}
// tur: 0 Pres 1 Otoklav 2 Fırın 3 Ply kesim 4 Serim 5 Trim/CNC 6 Yüzey/boyahane 7 Soğuk depo 8 DAQ/ölçüm 9 Kalite kontrol 10 Robot 11 Kalıp şartlandırıcı 12 Diğer
const ST = [
  ['K3-K-01', '100 ton pres', 0], ['K3-K-02', '50 ton pres', 0], ['K3-K-03', 'Kalıp şartlandırıcı-1', 11], ['K3-K-04', 'Kalıp şartlandırıcı-2', 11],
  ['K3-K-06', 'Veri toplama sistemi (DAQ)-1', 8], ['K3-K-07', 'Veri toplama sistemi (DAQ)-2', 8], ['K3-K-77', 'DAQ-1 16-Ch TC', 8], ['K3-K-78', 'DAQ-1 4-Ch', 8],
  ['K3-K-09', 'Boyahane-1', 6], ['K3-K-10', 'Boyahane-2', 6], ['K3-K-11', 'Zımpara kabini', 6], ['K3-K-40', 'Zımpara makinesi', 5],
  ['K3-K-12', 'Temiz oda (serim)', 4], ['K3-K-13', 'Kesim tezgahı (Ply cutter)', 3], ['K3-K-15', 'Soğuk konteyner-1 (-18°C)', 7], ['K3-K-16', 'Soğuk konteyner-2 (+4°C)', 7],
  ['K3-K-33', 'Etüv', 2], ['K3-K-61', 'Endüstriyel robot', 10], ['K3-K-34', 'Hassas terazi', 9], ['K3-K-71', 'Manuel mikrometre', 9], ['K3-K-72', 'Dijital mikrometre', 9], ['K3-K-73', 'Kumpas', 9],
];
// [ad, wi, istasyonturu, kkonay, kur, malzeme, opsiyonel]
const OPS = [
  ['Malzeme hazırlık', 'WI-MFG-001-01 r00', 3, 0, 0, 1], ['Kalıp hazırlık ve ayırıcı', 'WI-MFG-001-02 r00', 11, 0, 0, 1],
  ['Ön form (preform)', 'WI-MFG-001-03 r00', 4, 0, 0, 1], ['Kalıba yerleştirme / el serimi', 'WI-MFG-001-03 r00', 4, 1, 0, 1],
  ['Vakum torbalama', 'WI-MFG-001-04 r00', 4, 0, 0, 1], ['Kürleme / otoklav / pres / fırın', 'WI-MFG-001-05 r00 / WI-MFG-001-06 r00', 0, 1, 1, 0],
  ['Kalıptan çıkarma', 'WI-MFG-001-07 r00', 0, 0, 0, 0], ['Trimming / CNC', 'WI-MFG-001-07 r00', 5, 0, 0, 0],
  ['Yüzey hazırlığı', 'WI-MFG-001-09 r00', 6, 0, 0, 0], ['Yapısal yapıştırma', 'WI-MFG-001-08 r00', 4, 1, 0, 1, 1],
  ['Primer', 'WI-MFG-001-10 r00', 6, 0, 0, 1, 1], ['Boya / topcoat', 'WI-MFG-001-11 r00', 6, 1, 0, 1, 1],
  ['Boyutsal kontrol', 'Kontrol planı', 9, 1, 0, 0], ['Final muayene', 'Kontrol planı / FR-QMS-007', 9, 1, 0, 0],
  ['Markalama / ambalaj ve etiket', 'WI-MFG-001-12 r01', 12, 0, 0, 0], ['Sevkiyat / depo', 'WI-MFG-001-12 r01', 12, 0, 0, 0],
];
(async () => {
  for (const [kod, ad, t] of ST) await upsert('k3_istasyons', 'k3_istasyonid', `k3_kod eq '${kod}'`, { k3_kod: kod, k3_ad: ad, k3_tur: C(t), k3_aktif: true });
  console.log('istasyon', ST.length);
  const ids = [];
  for (const [i, [ad, wi, t, kk, kur, mz]] of OPS.entries())
    ids.push(await upsert('k3_operasyons', 'k3_operasyonid', `k3_ad eq '${ad}'`, { k3_ad: ad, k3_sira: (i + 1) * 10, k3_wi: wi, k3_istasyonturu: C(t), k3_kkonay: !!kk, k3_kur: !!kur, k3_malzeme: !!mz }));
  console.log('operasyon', ids.length);
  const rota = await upsert('k3_rotas', 'k3_rotaid', "k3_ad eq 'Standart prepreg kalıplama'", { k3_ad: 'Standart prepreg kalıplama', k3_aciklama: 'FR-MFG-001 r06 C bölümündeki 16 adım. Yapıştırma, primer ve boya uygulanıyorsa.', k3_aktif: true });
  for (const [i, o] of OPS.entries())
    await upsert('k3_rotaadimis', 'k3_rotaadimiid', `_k3_rota_value eq ${rota} and k3_sira eq ${(i + 1) * 10}`, { k3_ad: o[0], k3_sira: (i + 1) * 10, 'k3_rota@odata.bind': `/k3_rotas(${rota})`, 'k3_operasyon@odata.bind': `/k3_operasyons(${ids[i]})`, k3_opsiyonel: !!o[6] });
  console.log('rota', rota);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
