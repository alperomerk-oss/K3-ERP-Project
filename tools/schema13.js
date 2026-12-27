// Planlama aşama 1: parti no ve ortak kür çevrimi (planlama.ts, cevrim.ts). QP-MFG-001 §5, QP-MFG-002 r05.
// Tasarım: docs/superpowers/specs/2026-12-27-planlama-ayirma-parti-design.md §6
// Yalnız ekleme yapar: mevcut kolonlar değişmez (asıl uygulama aynı Dataverse'i kullanır).
module.exports = [
  { name: 'isemri', display: 'İş emri', plural: 'İş emirleri', primary: ['iseno', 'İş emri ID / rev.', 30], cols: [
    ['partino', 'Parti no', 'int', { min: 1, max: 999 }],
  ]},
  // ad = "<iş emri no> / <ürün ID>"
  { name: 'cevrimurun', display: 'Çevrime giren ürün', plural: 'Çevrime giren ürünler', primary: ['ad', 'Satır', 100], cols: [
    ['kurcevrimi', 'Kür çevrimi', 'lookup', { target: 'kurcevrimi', req: true }],
    ['isemri', 'İş emri', 'lookup', { target: 'isemri', req: true }],
    ['isemriop', 'Kür operasyonu', 'lookup', { target: 'isemriop' }],
    ['urun', 'Ürün', 'lookup', { target: 'urun' }],
  ]},
];
