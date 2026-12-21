// Sprint 6b: tedarikçi etiketi bilgileri ve takip anahtarı (mal kabul), kabul zamanı (out-time takibi).
// Tedarikçi ambalaj etiketinden: lot no, SKT, müşteri no (tedarikçideki K3 müşteri no), malzeme no, malzeme adı.
// Takip anahtarı bu beş alandan türetilir (iqc.ts trackKey) ve lotta saklanır; aynı anahtar ikinci kez gelirse uyarılır.
module.exports = [
  { name: 'malkabulkalemi', display: 'Mal kabul kalemi', plural: 'Mal kabul kalemleri', primary: ['ad', 'Kalem', 100], cols: [
    ['etiketmusterino', 'Etiket: müşteri no', 'text', { max: 100 }],
    ['etiketmalzemeno', 'Etiket: malzeme no', 'text', { max: 100 }],
    ['etiketmalzemeadi', 'Etiket: malzeme adı', 'text', { max: 200 }],
    ['takipkey', 'Takip anahtarı', 'text', { max: 40 }],
  ]},
  { name: 'hmlot', display: 'Hammadde lotu', plural: 'Hammadde lotları', primary: ['hmlotno', 'K3 HM lotu', 20], cols: [
    ['etiketmusterino', 'Etiket: müşteri no', 'text', { max: 100 }],
    ['etiketmalzemeno', 'Etiket: malzeme no', 'text', { max: 100 }],
    ['etiketmalzemeadi', 'Etiket: malzeme adı', 'text', { max: 200 }],
    ['takipkey', 'Takip anahtarı', 'text', { max: 40 }],
    ['takipkaynak', 'Takip anahtarı kaynağı (malzeme no | lot | SKT | müşteri no)', 'text', { max: 400 }],
    ['kabulzamani', 'Kabul zamanı (out-time başlangıcı)', 'datetime'],
  ]},
];
