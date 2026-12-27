// Parça BOM'u ve malzeme ihtiyacı (Bom.tsx / bomkural.ts, Malzemeler.tsx / malzemekural.ts). QP-MFG-004 §7, QP-PUR-002 §6, QP-LOG-001 §8.
// Tasarım: docs/superpowers/specs/2026-12-27-bom-malzeme-ihtiyaci-design.md
// Yalnız ekleme yapar: mevcut kolonlar değişmez (asıl uygulama aynı Dataverse'i kullanır).
const ch = (...labels) => labels.map((l, i) => [313000000 + i, l]);
const satir = [
  ['satir', 'Satır no', 'int', { min: 0, max: 9999 }],
  ['malzeme', 'Malzeme', 'lookup', { target: 'malzeme', req: true }],
  ['miktar', 'Parça başına miktar (temel birim)', 'dec', { min: 0, max: 10000000 }],
  ['fire', 'Fire (%)', 'dec', { min: 0, max: 100 }],
  ['operasyon', 'Kullanıldığı operasyon', 'lookup', { target: 'operasyon' }],
  ['kritik', 'Kritik / güvenlik kritik', 'bool'],
  ['alternatif', 'Onaylı muadil malzemeler (JSON)', 'memo', { max: 4000 }],
];

module.exports = [
  { name: 'malzeme', display: 'Malzeme', plural: 'Malzemeler', primary: ['kod', 'Malzeme kodu', 20], cols: [
    ['minstok', 'Minimum stok', 'dec', { min: 0, max: 10000000 }],
    ['pasif', 'Pasif', 'bool'],
    ['gecmis', 'Geçmiş', 'memo', { max: 100000 }],
  ]},
  { name: 'bom', display: 'Malzeme listesi (BOM)', plural: 'Malzeme listeleri (BOM)', primary: ['bomno', 'BOM no', 20, 'BOM-{DATETIMEUTC:yyyy}-{SEQNUM:4}'], cols: [
    ['anahtar', 'Benzersiz anahtar (müşteri|parça|rev|versiyon)', 'text', { max: 250, req: true }],
    ['musteri', 'Müşteri', 'lookup', { target: 'musteri', req: true }],
    ['parcano', 'Müşteri parça no', 'text', { max: 100, req: true }],
    ['parcarev', 'Teknik resim / parça revizyonu', 'text', { max: 100 }],
    ['parcaadi', 'Parça adı', 'text', { max: 200 }],
    ['versiyon', 'BOM versiyonu', 'int', { min: 1, max: 999 }],
    ['durum', 'Durum', 'choice', { options: ch('Taslak', 'Onay bekliyor', 'Yürürlükte', 'Arşiv', 'İptal') }],
    ['eco', 'ECO / değişiklik no', 'text', { max: 100 }],
    ['aciklama', 'Açıklama', 'memo'],
    ['hazirlayan', 'Hazırlayan', 'text', { max: 100 }],
    ['onaylayan', 'Onaylayan', 'text', { max: 100 }],
    ['onayzamani', 'Onay zamanı', 'datetime'],
    ['onayzinciri', 'Onay zinciri (JSON)', 'memo', { max: 20000 }],
    ['gecmis', 'Geçmiş', 'memo', { max: 100000 }],
  ]},
  { name: 'bomkalemi', display: 'Malzeme listesi satırı', plural: 'Malzeme listesi satırları', primary: ['ad', 'Satır', 100], cols: [
    ['bom', 'BOM', 'lookup', { target: 'bom', req: true }], ...satir,
    ['notlar', 'Not', 'text', { max: 500 }],
  ]},
  { name: 'isemrimalzeme', display: 'İş emri malzemesi', plural: 'İş emri malzemeleri', primary: ['ad', 'Satır', 100], cols: [
    ['isemri', 'İş emri', 'lookup', { target: 'isemri', req: true }], ...satir,
    ['planlanan', 'Planlanan toplam', 'dec', { min: 0, max: 100000000 }],
  ]},
  { name: 'isemri', display: 'İş emri', plural: 'İş emirleri', primary: ['iseno', 'İş emri ID / rev.', 30], cols: [
    ['bom', 'Kullanılan BOM', 'lookup', { target: 'bom' }],
    ['bomkontrol', 'BOM / malzeme kontrolü uygulanır', 'bool'],
  ]},
  { name: 'tuketim', display: 'Malzeme kullanımı', plural: 'Malzeme kullanımları', primary: ['ad', 'Satır', 100], cols: [
    ['isemrimalzeme', 'İş emri malzeme satırı', 'lookup', { target: 'isemrimalzeme' }],
    ['uyari', 'Aşım / FIFO gerekçesi', 'text', { max: 1000 }],
  ]},
];
