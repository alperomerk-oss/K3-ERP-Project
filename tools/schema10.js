// Onay matrisi, teklif onayı + müşteriye gönderim (mail), satın alma talebi (SAT) → satın alma siparişi (SA).
// QP-PUR-002 r05 §6 (talep içeriği), §7 (PO içeriği, flowdown), §8 (onay eşikleri); FR-PUR-002-01 (SA formu).
// QP-SAL-001 r08 §7.2 (onay eşikleri). Yalnız ekleme yapar; yeni seçenekler için 10_options.js.
const ch = (...labels) => labels.map((l, i) => [313000000 + i, l]);
const BIRIM = ch('m²', 'kg', 'adet', 'm', 'L', 'g');

module.exports = [
  // ---------- onay matrisi (rol bazlı yetkinin ilk adımı) ----------
  { name: 'onaymatrisi', display: 'Onay kuralı', plural: 'Onay matrisi', primary: ['ad', 'Kural', 150], cols: [
    ['belgetipi', 'Belge tipi', 'choice', { options: ch('Teklif', 'Satın alma talebi (SAT)', 'Satın alma siparişi (SA)', 'Müşteri', 'İş emri'), req: true }],
    ['seviye', 'Onay seviyesi', 'int', { min: 1, max: 9 }],
    ['rol', 'Rol', 'text', { max: 100 }],
    ['onaylayanad', 'Onaylayan (ad soyad)', 'text', { max: 100 }],
    ['onaylayaneposta', 'Onaylayan e-posta / kullanıcı', 'text', { max: 150 }],
    ['kosul', 'Koşul', 'choice', { options: ch('Her zaman', 'Tutar eşiği (TL) üstü', 'Yeni müşteri / OTL dışı tedarikçi', 'Kritik / güvenlik kritik malzeme', 'Acil alım') }],
    ['esik', 'Tutar eşiği (TL)', 'dec', { min: 0, max: 100000000000 }],
    ['pasif', 'Pasif', 'bool'],
    ['notlar', 'Not / dayanak', 'text', { max: 300 }],
  ]},

  // ---------- teklif onayı ve gönderim ----------
  { name: 'teklif', display: 'Teklif', plural: 'Teklifler', primary: ['teklifno', 'Teklif no (TKL-…-rXX)', 40], cols: [
    ['hazirlayan', 'Hazırlayan', 'text', { max: 100 }],
    ['onayzinciri', 'Onay zinciri (JSON)', 'memo', { max: 20000 }],
    ['onaylayan', 'Onaylayan', 'text', { max: 100 }],
    ['onayzamani', 'Onay zamanı', 'datetime'],
    ['gonderimzamani', 'Müşteriye gönderim zamanı', 'datetime'],
    ['gecmis', 'Geçmiş', 'memo'],
  ]},
  { name: 'teklifgonderim', display: 'Teklif gönderimi', plural: 'Teklif gönderimleri', primary: ['kayitno', 'Gönderim no', 20, 'TGN-{DATETIMEUTC:yyyy}-{SEQNUM:4}'], cols: [
    ['teklif', 'Teklif', 'lookup', { target: 'teklif', req: true }],
    ['musteri', 'Müşteri', 'lookup', { target: 'musteri' }],
    ['revizyon', 'Teklif revizyonu', 'int', { min: 0, max: 99 }],
    ['kime', 'Kime (To)', 'memo', { max: 2000 }],
    ['cc', 'CC', 'memo', { max: 2000 }],
    ['konu', 'Konu', 'text', { max: 300 }],
    ['govde', 'İleti', 'memo', { max: 20000 }],
    ['kanal', 'Gönderim kanalı', 'choice', { options: ch('E-posta istemcisi (Outlook taslağı)', 'Outlook bağlantısı (otomatik)', 'Başka kanal (elle)') }],
    ['gonderen', 'Gönderen', 'text', { max: 100 }],
    ['gonderimzamani', 'Gönderim zamanı', 'datetime'],
  ]},

  // ---------- satın alma talebi (SAT) ----------
  { name: 'sat', display: 'Satın alma talebi', plural: 'Satın alma talepleri', primary: ['satno', 'SAT no', 20, 'SAT-{DATETIMEUTC:yyyy}-{SEQNUM:4}'], cols: [
    ['talepeden', 'Talep eden', 'text', { max: 100 }],
    ['birim', 'Talep eden birim', 'text', { max: 100 }],
    ['tarih', 'Talep tarihi', 'date'],
    ['kaynak', 'Talep kaynağı', 'choice', { options: ch('Müşteri siparişi', 'İş emri', 'Stok seviyesi', 'Ekipman / kalibrasyon', 'Proje / geliştirme', 'Diğer') }],
    ['siparis', 'İlgili müşteri siparişi', 'lookup', { target: 'siparis' }],
    ['isemri', 'İlgili iş emri', 'lookup', { target: 'isemri' }],
    ['gerekce', 'Gerekçe / açıklama', 'memo'],
    ['acil', 'Acil alım (QP-PUR-002 §11)', 'bool'],
    ['durum', 'Durum', 'choice', { options: ch('Taslak', 'Onay bekliyor', 'Onaylandı', 'Reddedildi', 'Kısmen SA\'ya dönüştü', 'SA\'ya dönüştü', 'İptal') }],
    ['onayzinciri', 'Onay zinciri (JSON)', 'memo', { max: 20000 }],
    ['onaylayan', 'Onaylayan', 'text', { max: 100 }],
    ['onayzamani', 'Onay zamanı', 'datetime'],
    ['gecmis', 'Geçmiş', 'memo'],
  ]},
  { name: 'satkalemi', display: 'Satın alma talebi kalemi', plural: 'Satın alma talebi kalemleri', primary: ['ad', 'Kalem', 100], cols: [
    ['sat', 'SAT', 'lookup', { target: 'sat', req: true }],
    ['satir', 'Satır no', 'int', { min: 0, max: 9999 }],
    ['malzeme', 'Malzeme', 'lookup', { target: 'malzeme' }],
    ['tanim', 'Malzeme / hizmet tanımı', 'text', { max: 200 }],
    ['sartname', 'Şartname / rev.', 'text', { max: 150 }],
    ['miktar', 'Miktar', 'dec', { min: 0, max: 10000000 }],
    ['birimi', 'Birim', 'choice', { options: BIRIM }],
    ['ihtiyactarihi', 'İhtiyaç tarihi', 'date'],
    ['onerilentedarikci', 'Önerilen tedarikçi', 'lookup', { target: 'tedarikci' }],
    ['sipariskalemi', 'İlgili sipariş kalemi', 'lookup', { target: 'sipariskalemi' }],
    ['kritik', 'Kritik / güvenlik kritik', 'bool'],
    ['flowdown', 'Flowdown şartları (JSON)', 'memo', { max: 4000 }],
    ['saedilen', 'SA\'ya aktarılan miktar', 'dec', { min: 0, max: 10000000 }],
  ]},

  // ---------- satın alma siparişi (SA) — mevcut tablolara FR-PUR-002-01 alanları ----------
  { name: 'satinalma', display: 'Satın alma siparişi', plural: 'Satın alma siparişleri', primary: ['sano', 'K3 satın alma no', 20], cols: [
    ['hazirlayan', 'Hazırlayan', 'text', { max: 100 }],
    ['parabirimi', 'Para birimi', 'choice', { options: ch('TRY', 'EUR', 'USD') }],
    ['toplam', 'Genel toplam', 'dec', { min: 0, max: 100000000000 }],
    ['tlkarsiligi', 'TL karşılığı (onay eşiği için)', 'dec', { min: 0, max: 100000000000 }],
    ['odemesarti', 'Ödeme şartı', 'text', { max: 200 }],
    ['teslimyeri', 'Teslim yeri / şekli', 'text', { max: 200 }],
    ['tedarikciteklifno', 'Tedarikçi teklif no / tarih', 'text', { max: 100 }],
    ['ilgilikisi', 'Tedarikçi ilgili kişi / e-posta', 'text', { max: 200 }],
    ['acil', 'Acil alım', 'bool'],
    ['kritik', 'Kritik malzeme içerir', 'bool'],
    ['flowdown', 'Teknik şartlar ve flowdown (FR-PUR-002-01, JSON)', 'memo', { max: 20000 }],
    ['onayzinciri', 'Onay zinciri (JSON)', 'memo', { max: 20000 }],
    ['onaylayan', 'Son onaylayan', 'text', { max: 100 }],
    ['onayzamani', 'Onay tamamlanma zamanı', 'datetime'],
    ['gonderimzamani', 'Tedarikçiye gönderim zamanı', 'datetime'],
    ['gecmis', 'Geçmiş', 'memo'],
  ]},
  { name: 'satinalmakalemi', display: 'Satın alma kalemi', plural: 'Satın alma kalemleri', primary: ['ad', 'Kalem', 100], cols: [
    ['satkalemi', 'SAT kalemi', 'lookup', { target: 'satkalemi' }],
    ['sartname', 'Şartname / rev.', 'text', { max: 150 }],
  ]},
];
