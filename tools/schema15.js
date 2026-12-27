// "Kalanı kapat": SA satırında gelmeyecek miktar. Ekran: SatinAlma.tsx; kurallar: satinalmakural.ts, ihtiyac.ts saKalan.
// Tasarım: docs/superpowers/specs/2026-12-27-planlama-ayirma-parti-design.md §5.8, §6. Talep kaynağı seçeneği: 15_options.js
// Yalnız ekleme yapar: mevcut kolonlar değişmez (asıl uygulama aynı Dataverse'i kullanır).
module.exports = [
  { name: 'satinalmakalemi', display: 'Satın alma kalemi', plural: 'Satın alma kalemleri', primary: ['ad', 'Kalem', 100], cols: [
    ['kapananmiktar', 'Kapatılan (gelmeyecek) miktar', 'dec', { min: 0, max: 10000000 }],
    ['kapamanedeni', 'Kapatma nedeni', 'text', { max: 500 }],
  ]},
];
