// (Eski adı schema9.js; main ile çakışmasın diye schema11.js oldu.)
// Müşteri ana verisi (ana veri ekranı, Musteri.tsx / musterikural.ts).
// QP-SAL-001 r08 §7.2: yeni müşteri üst yönetim onayı; §11: sektöre göre yasal kontroller.
// QP-SAL-002 §6: müşteri iletişim kanalları -> k3_musterikisi (teklif alıcısı / CC, mail akışı buradan okur).
// Yalnız ekleme yapar: mevcut k3_musteri kolonları (ad, kod, sonlot, notlar, adres) değişmez.
const ch = (...labels) => labels.map((l, i) => [313000000 + i, l]);

module.exports = [
  { name: 'musteri', display: 'Müşteri', plural: 'Müşteriler', primary: ['ad', 'Müşteri adı', 200], cols: [
    ['kisaad', 'Kısa ad', 'text', { max: 50 }],
    ['vergidairesi', 'Vergi dairesi', 'text', { max: 100 }],
    ['vergino', 'Vergi no', 'text', { max: 20 }],
    ['ulke', 'Ülke', 'text', { max: 60 }],
    ['sektor', 'Sektör', 'choice', { options: ch('Savunma', 'Havacılık', 'Sanayi', 'Diğer') }],
    ['eposta', 'Genel e-posta', 'text', { max: 100 }],
    ['telefon', 'Telefon', 'text', { max: 30 }],
    ['faturaadresi', 'Fatura adresi', 'memo'],
    ['parabirimi', 'Varsayılan para birimi', 'choice', { options: ch('TRY', 'EUR', 'USD') }],
    ['odemesarti', 'Ödeme şartı', 'text', { max: 200 }],
    ['incoterms', 'Incoterms', 'choice', { options: ch('EXW', 'FCA', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP', 'FAS', 'FOB', 'CFR', 'CIF') }],
    ['parcaliteslim', 'Parçalı teslimat kabul', 'bool'],
    ['durum', 'Müşteri onay durumu', 'choice', { options: ch('Taslak', 'Üst yönetim onayı bekliyor', 'Onaylı', 'Pasif') }],
    ['hazirlayan', 'Kaydı hazırlayan', 'text', { max: 100 }],
    ['onaylayan', 'Onaylayan (üst yönetim)', 'text', { max: 100 }],
    ['onayzamani', 'Onay zamanı', 'datetime'],
    ['gecmis', 'Geçmiş', 'memo'],
  ]},
  { name: 'musterikisi', display: 'Müşteri iletişim kişisi', plural: 'Müşteri iletişim kişileri', primary: ['ad', 'Ad soyad', 100], cols: [
    ['musteri', 'Müşteri', 'lookup', { target: 'musteri', req: true }],
    ['rol', 'Rol / ünvan', 'text', { max: 100 }],
    ['eposta', 'E-posta', 'text', { max: 100 }],
    ['telefon', 'Telefon', 'text', { max: 30 }],
    ['teklifalicisi', 'Teklif alıcısı (To)', 'bool'],
    ['cc', 'Teklif CC', 'bool'],
    ['pasif', 'Pasif', 'bool'],
  ]},
];
