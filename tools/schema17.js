// Teklifte ana para birimi (2026-12-27): dövizli kalemleri ana birime çevirmek için kullanılan kurlar.
// Yalnız ekleme yapar: mevcut kolonlar değişmez (asıl uygulama aynı Dataverse'i kullanır).
module.exports = [
  { name: 'teklif', display: 'Teklif', plural: 'Teklifler', primary: ['teklifno', 'Teklif no', 30], cols: [
    ['kurlar', 'Toplamda kullanılan kurlar (JSON)', 'text', { max: 500 }],
  ]},
];
