// Toplantı kararları (2026-12): teklifte sevkiyat şartı, kalıp kartı ve ürün başına kalıp no.
// Yalnız ekleme yapar: mevcut kolonlar değişmez (asıl uygulama aynı Dataverse'i kullanır).
module.exports = [
  { name: 'teklif', display: 'Teklif', plural: 'Teklifler', primary: ['teklifno', 'Teklif no', 30], cols: [
    ['sevksarti', 'Sevkiyat şartı', 'text', { max: 300 }],
  ]},
  // kalipno: ürün bu kalıpta üretildi (kalıp kartının numarası; kart silinse de kayıt kalır)
  { name: 'urun', display: 'Ürün ID', plural: 'Ürün ID\'leri', primary: ['urunkodu', 'Ürün ID', 30], cols: [
    ['kalipno', 'Kalıp no', 'text', { max: 50 }],
  ]},
  { name: 'kalip', display: 'Kalıp', plural: 'Kalıplar', primary: ['kalipno', 'Kalıp no', 50], cols: [
    ['ad', 'Kalıp adı', 'text', { max: 200 }],
    ['parcano', 'Parça no', 'text', { max: 200 }],
    ['konum', 'Konum', 'text', { max: 100 }],
    ['sonbakim', 'Son bakım', 'date'],
    ['bakimgun', 'Bakım aralığı (gün)', 'int', { min: 1, max: 3650 }],
    ['sonrakibakim', 'Sonraki bakım', 'date'],
    ['pasif', 'Kullanım dışı', 'bool'],
    ['notlar', 'Notlar', 'memo'],
    ['gecmis', 'Geçmiş', 'memo', { max: 20000 }],
  ]},
];
