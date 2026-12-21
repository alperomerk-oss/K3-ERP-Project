// Sprint 6c: tedarikçiden gelen giriş belgesinin (CoC / SDS / CoA) taranmış dosyası.
// Belgeyi tedarikçi düzenler; K3 dosyayı yükler, kontrol alanlarını kaydeder ve doğrular. Dosya olmadan "doğrulandı" verilemez.
module.exports = [
  { name: 'girisbelge', display: 'Giriş belgesi', plural: 'Giriş belgeleri', primary: ['kayitno', 'Kayıt no', 20, 'GB-{DATETIMEUTC:yyyy}-{SEQNUM:4}'], cols: [
    ['dosya', 'Tedarikçi belgesi (dosya)', 'file', { maxKb: 32768 }],
    ['dosyaadi', 'Dosya adı', 'text', { max: 260 }],
    ['dosyayukleyen', 'Dosyayı yükleyen', 'text', { max: 200 }],
    ['dosyazamani', 'Dosya yükleme zamanı', 'datetime'],
  ]},
];
