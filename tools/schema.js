// Sprint 1 data model: master data + RFQ/teklif/sipariş/ürün ID + satın alma/mal kabul/HM lotu.
// Column spec: [logicalSuffix, displayName, type, opts]
//   types: text, memo, int, dec, date, datetime, bool, choice, lookup
// Table: { name, display, plural, primary:[suffix, display, maxLen, autoNumberFormat?], cols:[...] }
// Choice values start at 313000000 (publisher option prefix 31300).
const ch = (...labels) => labels.map((l, i) => [313000000 + i, l]);

const DURUM_KALITE = ch('Beklemede (sarı)', 'Kabul (yeşil)', 'Karantina (kırmızı)', 'Tarihi geçmiş');
const BIRIM = ch('m²', 'kg', 'adet', 'm', 'L', 'g');
const PARA = ch('TRY', 'EUR', 'USD');

module.exports = [
  // ---------- Ana veri ----------
  { name: 'musteri', display: 'Müşteri', plural: 'Müşteriler', primary: ['ad', 'Müşteri adı', 200], cols: [
    ['kod', 'Müşteri kodu (3 hane)', 'text', { max: 3, req: true }],
    ['sonlot', 'Son tahsis edilen lot', 'int', { min: 0, max: 999 }],
    ['notlar', 'Notlar', 'memo'],
  ]},
  { name: 'tedarikci', display: 'Tedarikçi', plural: 'Tedarikçiler', primary: ['ad', 'Tedarikçi unvanı', 200], cols: [
    ['kod', 'Tedarikçi kodu', 'text', { max: 20, req: true }],
    ['onaydurumu', 'Onay durumu', 'choice', { options: ch('Onaylı', 'Değerlendirmede', 'Askıda', 'Onaysız') }],
    ['kapsam', 'Onay kapsamı', 'memo'],
    ['eposta', 'E-posta', 'text', { max: 100 }],
  ]},
  { name: 'malzeme', display: 'Malzeme', plural: 'Malzemeler', primary: ['kod', 'Malzeme kodu', 20, 'MAL-{SEQNUM:6}'], cols: [
    ['ad', 'Malzeme adı', 'text', { max: 200, req: true }],
    ['uretici', 'Üretici / marka', 'text', { max: 100 }],
    ['ureticiurunkodu', 'Üretici ürün kodu', 'text', { max: 100 }],
    ['sartname', 'Şartname / revizyon', 'text', { max: 100 }],
    ['birim', 'Temel birim', 'choice', { options: BIRIM, req: true }],
    ['depolamasarti', 'Depolama şartı', 'choice', { options: ch('-18°C dondurucu', '+4°C soğuk oda', 'Oda sıcaklığı', 'Kimyasal dolabı') }],
    ['rafomruzorunlu', 'Raf ömrü takibi', 'bool'],
    ['outtimelimitsaat', 'Out-time limiti (saat)', 'dec', { min: 0, max: 100000 }],
  ]},
  { name: 'sayac', display: 'Numara sayacı', plural: 'Numara sayaçları', primary: ['ad', 'Sayaç anahtarı', 100], cols: [
    ['sondeger', 'Son değer', 'int', { min: 0, max: 2147483647 }],
    ['aciklama', 'Açıklama', 'text', { max: 200 }],
  ]},

  // ---------- Ticari ----------
  { name: 'rfq', display: 'Teklif talebi (RFQ)', plural: 'Teklif talepleri', primary: ['rfqno', 'Müşteri RFQ no', 100], cols: [
    ['musteri', 'Müşteri', 'lookup', { target: 'musteri', req: true }],
    ['talepTarihi', 'Talep tarihi', 'date'],
    ['istenentermin', 'İstenen termin', 'date'],
    ['kapsam', 'Kapsam / teknik veri', 'memo'],
    ['durum', 'Durum', 'choice', { options: ch('Yeni', 'Değerlendirmede', 'Teklif verildi', 'Kapandı') }],
  ]},
  { name: 'teklif', display: 'Teklif', plural: 'Teklifler', primary: ['teklifno', 'Teklif no (TKL-…-rXX)', 40], cols: [
    ['rfq', 'RFQ', 'lookup', { target: 'rfq' }],
    ['musteri', 'Müşteri', 'lookup', { target: 'musteri', req: true }],
    ['anano', 'Teklif ana no (rev. hariç)', 'text', { max: 30 }],
    ['revizyon', 'Revizyon', 'int', { min: 0, max: 99 }],
    ['oncekirevizyon', 'Önceki revizyon', 'lookup', { target: 'teklif' }],
    ['durum', 'Durum', 'choice', { options: ch('Taslak', 'Onayda', 'Gönderildi', 'Kabul edildi', 'Reddedildi', 'Revize edildi', 'İptal') }],
    ['gecerlilik', 'Geçerlilik tarihi', 'date'],
    ['parabirimi', 'Para birimi', 'choice', { options: PARA }],
    ['toplam', 'Toplam tutar', 'dec', { min: 0, max: 100000000000 }],
    ['odemesarti', 'Ödeme / teslim şartları', 'memo'],
  ]},
  { name: 'teklifkalemi', display: 'Teklif kalemi', plural: 'Teklif kalemleri', primary: ['ad', 'Kalem', 100], cols: [
    ['teklif', 'Teklif', 'lookup', { target: 'teklif', req: true }],
    ['satir', 'Satır no', 'int', { min: 0, max: 9999 }],
    ['musteriparcano', 'Müşteri parça no', 'text', { max: 100 }],
    ['teknikresimrev', 'Teknik resim / model rev.', 'text', { max: 100 }],
    ['miktar', 'Miktar', 'dec', { min: 0, max: 1000000 }],
    ['birimfiyat', 'Birim fiyat', 'dec', { min: 0, max: 100000000 }],
    ['termin', 'Termin', 'date'],
  ]},
  { name: 'siparis', display: 'Müşteri siparişi', plural: 'Müşteri siparişleri', primary: ['siparisno', 'K3 iç sipariş no', 20], cols: [
    ['musteri', 'Müşteri', 'lookup', { target: 'musteri', req: true }],
    ['teklif', 'Kabul edilen teklif revizyonu', 'lookup', { target: 'teklif' }],
    ['musteripono', 'Müşteri PO no', 'text', { max: 100, req: true }],
    ['musteriporev', 'Müşteri PO revizyonu', 'text', { max: 20 }],
    ['siparistarihi', 'Sipariş tarihi', 'date'],
    ['durum', 'Durum', 'choice', { options: ch('Gözden geçirmede', 'Kabul edildi (G1)', 'Üretime devredildi', 'Kısmi sevk', 'Tamamlandı', 'İptal') }],
    ['g1onay', 'G1 sözleşme onayı', 'bool'],
  ]},
  { name: 'sipariskalemi', display: 'Sipariş kalemi', plural: 'Sipariş kalemleri', primary: ['ad', 'Kalem', 100], cols: [
    ['siparis', 'Sipariş', 'lookup', { target: 'siparis', req: true }],
    ['k3satir', 'K3 satır no', 'int', { min: 0, max: 9999 }],
    ['musteripokalemi', 'Müşteri PO kalemi', 'text', { max: 20 }],
    ['musteriparcano', 'Müşteri parça no', 'text', { max: 100 }],
    ['teknikresimrev', 'Teknik resim / model rev.', 'text', { max: 100 }],
    ['icparcakodu', 'İç parça kodu (PPP)', 'int', { min: 0, max: 999 }],
    ['lot', 'K3 üretim lotu (LLL)', 'int', { min: 1, max: 999 }],
    ['miktar', 'Miktar (adet)', 'int', { min: 1, max: 999 }],
    ['termin', 'Termin', 'date'],
    ['ust', 'Üst kalem (montaj)', 'lookup', { target: 'sipariskalemi' }],
  ]},
  { name: 'urun', display: 'Ürün ID', plural: 'Ürün ID\'leri', primary: ['urunkodu', 'Ürün ID (MMM-LLL-PPP-AAA)', 15], cols: [
    ['sipariskalemi', 'Sipariş kalemi', 'lookup', { target: 'sipariskalemi', req: true }],
    ['musteri', 'Müşteri', 'lookup', { target: 'musteri' }],
    ['lot', 'Lot (LLL)', 'int', { min: 1, max: 999 }],
    ['parca', 'Parça (PPP)', 'int', { min: 0, max: 999 }],
    ['adet', 'Adet (AAA)', 'int', { min: 1, max: 999 }],
    ['parent', 'Üst ürün (parent)', 'lookup', { target: 'urun' }],
    ['yerinegectigi', 'Yerine geçtiği ürün', 'lookup', { target: 'urun' }],
    ['durum', 'Durum', 'choice', { options: ch('Planlandı', 'Üretimde', 'Beklemede', 'Serbest', 'Yeniden işleme', 'Hurda', 'Sevk edildi') }],
    ['musteriseri', 'Müşteri seri no', 'text', { max: 100 }],
  ]},

  // ---------- Tedarik ve mal kabul ----------
  { name: 'satinalma', display: 'Satın alma siparişi', plural: 'Satın alma siparişleri', primary: ['sano', 'K3 satın alma no', 20, 'SA-{DATETIMEUTC:yyyy}-{SEQNUM:4}'], cols: [
    ['tedarikci', 'Tedarikçi', 'lookup', { target: 'tedarikci', req: true }],
    ['siparis', 'İlgili müşteri siparişi', 'lookup', { target: 'siparis' }],
    ['tarih', 'SA tarihi', 'date'],
    ['tedarikcisiparisno', 'Tedarikçi sipariş no', 'text', { max: 100 }],
    ['teyittekisano', 'Teyitteki K3 SA no', 'text', { max: 20 }],
    ['teyittarihi', 'Teyit tarihi', 'date'],
    ['eslesme', 'PO eşleşme kontrolü', 'choice', { options: ch('Teyit eksik', 'Uygun', 'Uyumsuz') }],
    ['durum', 'Durum', 'choice', { options: ch('Taslak', 'Gönderildi', 'Teyit alındı', 'Kısmi teslim', 'Tamamlandı', 'İptal') }],
    ['sartlar', 'Teknik şartlar (CoC/CoA, raf ömrü, flowdown)', 'memo'],
  ]},
  { name: 'satinalmakalemi', display: 'Satın alma kalemi', plural: 'Satın alma kalemleri', primary: ['ad', 'Kalem', 100], cols: [
    ['satinalma', 'Satın alma', 'lookup', { target: 'satinalma', req: true }],
    ['satir', 'SA satır no', 'int', { min: 0, max: 9999 }],
    ['malzeme', 'Malzeme', 'lookup', { target: 'malzeme', req: true }],
    ['miktar', 'Sipariş miktarı', 'dec', { min: 0, max: 10000000 }],
    ['birimfiyat', 'Birim fiyat', 'dec', { min: 0, max: 100000000 }],
    ['termin', 'Termin', 'date'],
    ['teslimalinan', 'Teslim alınan miktar', 'dec', { min: 0, max: 10000000 }],
  ]},
  { name: 'malkabul', display: 'Mal kabul', plural: 'Mal kabuller', primary: ['iqcno', 'Mal kabul no (IQC)', 20, 'IQC-{DATETIMEUTC:yyyy}-{SEQNUM:4}'], cols: [
    ['satinalma', 'Satın alma', 'lookup', { target: 'satinalma', req: true }],
    ['tedarikci', 'Tedarikçi', 'lookup', { target: 'tedarikci' }],
    ['irsaliyeno', 'İrsaliye no', 'text', { max: 100 }],
    ['kabulzamani', 'Kabul zamanı', 'datetime'],
    ['teslimtipi', 'Teslimat tipi', 'choice', { options: ch('Hammadde', 'Kimyasal / reçine', 'Cihaz / ekipman', 'Yedek parça', 'Sarf malzeme', 'Diğer') }],
    ['karar', 'Kabul kararı', 'choice', { options: ch('Beklemede', 'Tam kabul', 'Şartlı kabul', 'Ret') }],
    ['aciklama', 'Açıklama', 'memo'],
  ]},
  { name: 'malkabulkalemi', display: 'Mal kabul kalemi', plural: 'Mal kabul kalemleri', primary: ['ad', 'Kalem', 100], cols: [
    ['malkabul', 'Mal kabul', 'lookup', { target: 'malkabul', req: true }],
    ['satinalmakalemi', 'SA kalemi', 'lookup', { target: 'satinalmakalemi', req: true }],
    ['malzeme', 'Malzeme', 'lookup', { target: 'malzeme' }],
    ['satir', 'Kabul satır no', 'int', { min: 0, max: 9999 }],
    ['ureticilotu', 'Üretici lotu', 'text', { max: 100, req: true }],
    ['miktar', 'Teslim miktarı', 'dec', { min: 0, max: 10000000 }],
    ['skt', 'Son kullanma tarihi', 'date'],
    ['cocref', 'CoC / CoA referansı', 'text', { max: 100 }],
    ['belgeuygun', 'Belgeler uygun (CoC/CoA/SDS)', 'bool'],
    ['fizikseluygun', 'Ambalaj / fiziksel durum uygun', 'bool'],
    ['teknikuygun', 'Şartnameye uygun', 'bool'],
    ['karar', 'Kalem kararı', 'choice', { options: ch('Beklemede', 'Kabul', 'Şartlı kabul', 'Ret') }],
  ]},
  { name: 'hmlot', display: 'Hammadde lotu', plural: 'Hammadde lotları', primary: ['hmlotno', 'K3 HM lotu', 20, 'HM-{DATETIMEUTC:yyyy}-{SEQNUM:4}'], cols: [
    ['malzeme', 'Malzeme', 'lookup', { target: 'malzeme', req: true }],
    ['malkabulkalemi', 'Mal kabul kalemi', 'lookup', { target: 'malkabulkalemi', req: true }],
    ['ureticilotu', 'Üretici lotu', 'text', { max: 100, req: true }],
    ['cocref', 'CoC / CoA referansı', 'text', { max: 100 }],
    ['skt', 'Son kullanma tarihi', 'date'],
    ['kalitedurumu', 'Kalite durumu', 'choice', { options: DURUM_KALITE }],
    ['konum', 'Depo / konum', 'text', { max: 50 }],
    ['giris', 'Giriş miktarı', 'dec', { min: 0, max: 10000000 }],
    ['outtimedakika', 'Birikimli out-time (dakika)', 'int', { min: 0, max: 2147483647 }],
    ['disarida', 'Şu an dışarıda mı', 'bool'],
    ['soncikis', 'Son dışarı çıkış zamanı', 'datetime'],
  ]},
  { name: 'hmhareket', display: 'Hammadde hareketi', plural: 'Hammadde hareketleri', primary: ['hareketno', 'Hareket no (HMH)', 20, 'HMH-{DATETIMEUTC:yyyy}-{SEQNUM:6}'], cols: [
    ['hmlot', 'HM lotu', 'lookup', { target: 'hmlot', req: true }],
    ['tur', 'Hareket türü', 'choice', { options: ch('Giriş', 'Üretime çıkış', 'Üretimden iade', 'Fire', 'Ters kayıt (düzeltme)', 'Soğuk odadan çıkış', 'Soğuk odaya giriş'), req: true }],
    ['miktar', 'Miktar', 'dec', { min: -10000000, max: 10000000 }],
    ['zaman', 'Zaman', 'datetime'],
    ['tersi', 'Düzelttiği hareket', 'lookup', { target: 'hmhareket' }],
    ['aciklama', 'Açıklama', 'text', { max: 500 }],
  ]},
];
