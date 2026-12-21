// Sprint 6: Mal kabul, FR-QMS-007 r01 "Girdi muayene ve kabul formu" (QP-QUA-001 r04 IQC adımları).
// Existing tables get the missing form fields; girisbelge holds the incoming documents per lot:
// CoC (FR-QMS-013 alanları), SDS/MSDS (GHS / 1907/2006 Ek II, 16 bölüm), CoA (analiz sertifikası). Form content is JSON in k3_icerik.
const ch = (...labels) => labels.map((l, i) => [313000000 + i, l]);

module.exports = [
  { name: 'malkabul', display: 'Mal kabul', plural: 'Mal kabuller', primary: ['iqcno', 'Mal kabul no (IQC)', 20], cols: [
    ['teslimalan', 'Teslim alan (mal kabul yapan)', 'text', { max: 100 }],
    ['belgekontrol', 'Belge kontrolü (FR-QMS-007 C, JSON)', 'memo'],
    ['tedarikcibilgi', 'Tedarikçi bilgilendirildi', 'bool'],
    ['kkonaylayan', 'Kalite kontrol onaylayan', 'text', { max: 100 }],
    ['kkonayzamani', 'Kalite kontrol onay zamanı', 'datetime'],
    ['sabilgi', 'Satın alma bilgi alan', 'text', { max: 100 }],
    ['sabilgizamani', 'Satın alma bilgi zamanı', 'datetime'],
    ['gecmis', 'Geçmiş', 'memo'],
  ]},
  { name: 'malkabulkalemi', display: 'Mal kabul kalemi', plural: 'Mal kabul kalemleri', primary: ['ad', 'Kalem', 100], cols: [
    ['irsaliyemiktar', 'İrsaliye miktarı', 'dec', { min: 0, max: 10000000 }],
    ['seri', 'Model / seri no', 'text', { max: 100 }],
    ['kimyasal', 'Kimyasal (SDS / CoA zorunlu)', 'bool'],
    ['sicaklik', 'Teslim anı sıcaklığı (°C)', 'dec', { min: -100, max: 100 }],
    ['aciklama', 'Açıklama', 'text', { max: 500 }],
    ['ncr', 'NCR', 'lookup', { target: 'ncr' }],
  ]},
  { name: 'girisbelge', display: 'Giriş belgesi', plural: 'Giriş belgeleri', primary: ['kayitno', 'Kayıt no', 20, 'GB-{DATETIMEUTC:yyyy}-{SEQNUM:4}'], cols: [
    ['tur', 'Belge türü', 'choice', { options: ch('CoC — Uygunluk belgesi', 'SDS / MSDS — Güvenlik bilgi formu', 'CoA — Analiz sertifikası'), req: true }],
    ['malkabul', 'Mal kabul', 'lookup', { target: 'malkabul', req: true }],
    ['malkabulkalemi', 'Mal kabul kalemi', 'lookup', { target: 'malkabulkalemi' }],
    ['hmlot', 'HM lotu', 'lookup', { target: 'hmlot' }],
    ['tedarikci', 'Tedarikçi', 'lookup', { target: 'tedarikci' }],
    ['belgeno', 'Tedarikçi belge no', 'text', { max: 100 }],
    ['belgetarihi', 'Belge tarihi', 'date'],
    ['durum', 'Durum', 'choice', { options: ch('Doldurulacak', 'Doğrulandı', 'Uygun değil'), req: true }],
    ['icerik', 'Form içeriği (JSON)', 'memo', { max: 100000 }],
    ['dogrulayan', 'Doğrulayan', 'text', { max: 100 }],
    ['dogrulamazamani', 'Doğrulama zamanı', 'datetime'],
    ['gecmis', 'Geçmiş', 'memo'],
  ]},
];
