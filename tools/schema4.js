// Sprint 3b: quality fields aligned with the company's own forms:
// FR-QMS-002-F01 NCR (+ QP-QMS-005), FR-QMS-007 final muayene / sevkiyat onayı (+ QP-QUA-003), FR-QMS-009 FAI (+ QP-QUA-005 §7).
const ch = (...labels) => labels.map((l, i) => [313000000 + i, l]);

module.exports = [
  { name: 'ncr', display: 'Uygunsuzluk (NCR)', plural: 'Uygunsuzluklar (NCR)', primary: ['ncrno', 'NCR no', 30], cols: [
    ['kategori', 'Uygunsuzluk kategorisi', 'choice', { options: ch('Boyutsal', 'Görsel / yüzey', 'Malzeme', 'Belge / CoC', 'NDT', 'FOD', 'Diğer') }],
    ['kapsam', 'Etkilenen miktar kapsamı', 'choice', { options: ch('Tek parça', 'Kısmi lot', 'Tüm lot') }],
    ['kanit', 'Nesnel kanıt', 'memo'],
    ['sevkedildi', 'Müşteriye sevk edildi', 'bool'],
    ['holdetiket', 'Hold etiketi no', 'text', { max: 50 }],
    ['holdgerekce', 'Hold uygulanmadı gerekçesi', 'text', { max: 300 }],
    ['acilonlem', 'Acil önlem (containment)', 'memo'],
    ['acilsorumlu', 'Acil önlem sorumlusu', 'text', { max: 100 }],
    ['aciltermin', 'Acil önlem hedef tarihi', 'date'],
    ['mrbuyeleri', 'MRB üyeleri', 'text', { max: 300 }],
    ['capagerekce', 'CAPA açılmadı gerekçesi', 'text', { max: 300 }],
    ['uygulama', 'Karar uygulama kaydı', 'memo'],
    ['ymsonuc', 'Yeniden muayene sonucu', 'choice', { options: ch('Kabul', 'Red', 'Koşullu kabul') }],
    ['ymyapan', 'Yeniden muayene yapan', 'text', { max: 100 }],
    ['ymtarih', 'Yeniden muayene zamanı', 'datetime'],
    ['ymnot', 'Yeniden muayene notu', 'memo'],
  ]},
  { name: 'muayene', display: 'Final muayene (FQC)', plural: 'Final muayeneler (FQC)', primary: ['muayeneno', 'FQC no', 30], cols: [
    ['onaylayan', 'Kalite onayı (serbest bırakma)', 'text', { max: 100 }],
    ['onayzamani', 'Kalite onay zamanı', 'datetime'],
    ['sevkonay', 'Lojistik / sevkiyat onayı', 'text', { max: 100 }],
    ['sevkonayzamani', 'Sevkiyat onay zamanı', 'datetime'],
    ['degisiklik', 'Değişiklik kontrolü (ECR/ECO, FR-QMS-021)', 'text', { max: 300 }],
    ['gecicizin', 'Geçici izin (tarih / adet / lot sınırı)', 'text', { max: 300 }],
  ]},
  { name: 'fai', display: 'İlk parça muayenesi (FAI)', plural: 'İlk parça muayeneleri (FAI)', primary: ['faino', 'FAI no', 30], cols: [
    ['uretimonay', 'Üretim müdürü imzası', 'text', { max: 100 }],
    ['uretimonayzamani', 'Üretim müdürü imza zamanı', 'datetime'],
  ]},
  { name: 'olcum', display: 'Karakteristik ölçümü', plural: 'Karakteristik ölçümleri', primary: ['ad', 'Karakteristik', 200], cols: [
    ['aciklama', 'Not', 'text', { max: 300 }],
  ]},
];
