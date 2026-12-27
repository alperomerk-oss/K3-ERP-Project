// Kullanıcı istek listesi (2026-12-27): kalem para birimi, onaycı listesi, admin, tedarikçi teklif bilgisi. Admin seçeneği: 16_options.js
// Yalnız ekleme yapar: mevcut kolonlar değişmez (asıl uygulama aynı Dataverse'i kullanır).
const C = i => 313000000 + i;
module.exports = [
  { name: 'teklif', display: 'Teklif', plural: 'Teklifler', primary: ['teklifno', 'Teklif no', 30], cols: [
    ['toplamlar', 'Para birimine göre toplamlar (JSON)', 'text', { max: 200 }],
  ]},
  { name: 'teklifkalemi', display: 'Teklif kalemi', plural: 'Teklif kalemleri', primary: ['ad', 'Kalem', 100], cols: [
    ['parabirimi', 'Para birimi', 'choice', { options: ['TRY', 'EUR', 'USD'].map((l, i) => [C(i), l]) }],
  ]},
  { name: 'onaymatrisi', display: 'Onay kuralı', plural: 'Onay matrisi', primary: ['ad', 'Kural', 200], cols: [
    ['onaylayanlar', 'Onaylayanlar, onay sırasıyla (JSON)', 'memo', { max: 4000 }],
  ]},
  { name: 'satkalemi', display: 'Satın alma talebi kalemi', plural: 'Satın alma talebi kalemleri', primary: ['ad', 'Kalem', 100], cols: [
    ['tedteklifno', 'Tedarikçi teklif no', 'text', { max: 60 }],
    ['tedtekliftarihi', 'Tedarikçi teklif tarihi', 'date'],
  ]},
];
