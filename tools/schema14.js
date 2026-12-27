// G1 kontrol listesi (FR-SAL-001-01 r03), planlanan üretim başlangıcı, G2'de kalite onayı ve malzeme ayırma. Ekranlar: SiparisG1.tsx, IsEmirleri.tsx; kurallar: g1.ts, planlama.ts, isler.ts, ayirma.ts.
// Tasarım: docs/superpowers/specs/2026-12-27-planlama-ayirma-parti-design.md §6
// Yalnız ekleme yapar: mevcut kolonlar değişmez (asıl uygulama aynı Dataverse'i kullanır).
const ch = (...labels) => labels.map((l, i) => [313000000 + i, l]);

module.exports = [
  { name: 'siparis', display: 'Müşteri siparişi', plural: 'Müşteri siparişleri', primary: ['siparisno', 'K3 iç sipariş no', 20], cols: [
    ['g1kontrol', 'G1 kontrol listesi (JSON)', 'memo', { max: 100000 }],
    ['g1onaylayan', 'G1 onaylayan', 'text', { max: 400 }],
    ['g1zaman', 'G1 onay zamanı', 'datetime'],
  ]},
  { name: 'sipariskalemi', display: 'Sipariş kalemi', plural: 'Sipariş kalemleri', primary: ['ad', 'Kalem', 100], cols: [
    ['planbas', 'Planlanan üretim başlangıcı', 'date'],
    ['ilkplanbas', 'İlk planlanan üretim başlangıcı', 'date'],
    ['oncelik', 'Öncelik (QP-MFG-001 §3)', 'choice', { options: ch('P1 — Hat duruşu riski', 'P2 — Teslim 5 iş günü içinde', 'P3 — Normal', 'P4 — Ar-Ge') }],
  ]},
  { name: 'isemri', display: 'İş emri', plural: 'İş emirleri', primary: ['iseno', 'İş emri ID / rev.', 30], cols: [
    ['g2kaliteonaylayan', 'G2 kalite onaylayan', 'text', { max: 100 }],
    ['g2kalitezaman', 'G2 kalite onay zamanı', 'datetime'],
  ]},
  { name: 'ayirma', display: 'Malzeme ayırma', plural: 'Malzeme ayırmaları', primary: ['ad', 'Satır', 100], cols: [
    ['isemri', 'İş emri', 'lookup', { target: 'isemri', req: true }],
    ['isemrimalzeme', 'İş emri malzeme satırı', 'lookup', { target: 'isemrimalzeme' }],
    ['malzeme', 'Malzeme', 'lookup', { target: 'malzeme', req: true }],
    ['hmlot', 'Kilitlenen lot (kullanılmıyor)', 'lookup', { target: 'hmlot' }],
    ['miktar', 'Ayrılan miktar', 'dec', { min: 0, max: 100000000 }],
    ['kullanilan', 'Kullanılan (bırakılırken yazılır)', 'dec', { min: 0, max: 100000000 }],
    ['durum', 'Durum', 'choice', { options: ch('Aktif', 'Kullanıldı', 'Serbest bırakıldı', 'Aktarıldı') }],
    ['neden', 'Neden', 'text', { max: 1000 }],
    ['yapan', 'Yapan', 'text', { max: 100 }],
    ['zaman', 'Zaman', 'datetime'],
  ]},
];
