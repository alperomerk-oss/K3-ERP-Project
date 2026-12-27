// Thin, untyped Dataverse layer over the Power Apps SDK client (generated services are too strict for partial records).
import { getClient } from '@microsoft/power-apps/data';
import { dataSourcesInfo } from '../.power/schemas/appschemas/dataSourcesInfo';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Rec = Record<string, any>;
const client = getClient(dataSourcesInfo);

export const SET = {
  musteri: 'k3_musteris', tedarikci: 'k3_tedarikcis', malzeme: 'k3_malzemes', rfq: 'k3_rfqs',
  teklif: 'k3_teklifs', teklifkalemi: 'k3_teklifkalemis', siparis: 'k3_siparises', sipariskalemi: 'k3_sipariskalemis',
  urun: 'k3_uruns', satinalma: 'k3_satinalmas', satinalmakalemi: 'k3_satinalmakalemis', malkabul: 'k3_malkabuls',
  malkabulkalemi: 'k3_malkabulkalemis', hmlot: 'k3_hmlots', hmhareket: 'k3_hmharekets',
  istasyon: 'k3_istasyons', operasyon: 'k3_operasyons', rota: 'k3_rotas', rotaadimi: 'k3_rotaadimis',
  isemri: 'k3_isemris', isemriop: 'k3_isemriops', kurcevrimi: 'k3_kurcevrimis', tuketim: 'k3_tuketims',
  ncr: 'k3_ncrs', muayene: 'k3_muayenes', fai: 'k3_fais', olcum: 'k3_olcums', capa: 'k3_capas', scar: 'k3_scars',
  sevkiyat: 'k3_sevkiyats', coc: 'k3_cocs', sevkkalemi: 'k3_sevkkalemis', girisbelge: 'k3_girisbelges',
  musterikisi: 'k3_musterikisis',
  onaymatrisi: 'k3_onaymatrisis', teklifgonderim: 'k3_teklifgonderims', sat: 'k3_sats', satkalemi: 'k3_satkalemis',
  bom: 'k3_boms', bomkalemi: 'k3_bomkalemis', isemrimalzeme: 'k3_isemrimalzemes', cevrimurun: 'k3_cevrimuruns', ayirma: 'k3_ayirmas',
} as const;
type SetName = (typeof SET)[keyof typeof SET];

/** Dataverse hatası JSON olarak gelir; yalnız mesajı ve kodu bırakır (`isDuplicate` koda bakar). */
function hataMetni(m: string): string {
  try { const e = JSON.parse(m)?.error; return e?.message ? `${e.message}${e.code ? ` (${e.code})` : ''}` : m; } catch { return m; }
}
function unwrap<T>(r: { success: boolean; data: T; error?: unknown }, what: string): T {
  if (!r.success) {
    const e = r.error as { message?: string } | undefined;
    throw new Error(`${what}: ${hataMetni(e?.message ?? JSON.stringify(r.error))}`);
  }
  return r.data;
}

export async function list(set: SetName, o: { select?: string[]; filter?: string; orderBy?: string[]; top?: number } = {}): Promise<Rec[]> {
  return unwrap(await client.retrieveMultipleRecordsAsync<Rec>(set, { maxPageSize: 500, ...o }), `${set} okunamadı`) ?? [];
}
/** `list` ile aynı, ama tüm sayfaları okur (stok toplamı gibi eksik kayıt kabul etmeyen yerler için). */
export async function listAll(set: SetName, o: { select?: string[]; filter?: string; orderBy?: string[]; maxPageSize?: number } = {}): Promise<Rec[]> {
  const out: Rec[] = [];
  let skipToken: string | undefined;
  do {
    const r = await client.retrieveMultipleRecordsAsync<Rec>(set, { maxPageSize: 500, ...o, ...(skipToken ? { skipToken } : {}) });
    out.push(...(unwrap(r, `${set} okunamadı`) ?? []));
    skipToken = r.skipToken;
  } while (skipToken);
  return out;
}
export async function get(set: SetName, id: string, select?: string[]): Promise<Rec> {
  return unwrap(await client.retrieveRecordAsync<Rec>(set, id, select ? { select } : undefined), `${set} okunamadı`);
}
export async function create(set: SetName, rec: Rec): Promise<Rec> {
  return unwrap(await client.createRecordAsync<Rec, Rec>(set, rec), `${set} kaydedilemedi`);
}
export async function update(set: SetName, id: string, rec: Rec): Promise<Rec> {
  return unwrap(await client.updateRecordAsync<Rec, Rec>(set, id, rec), `${set} güncellenemedi`);
}
/** Uploads a file into a Dataverse file column (max 32 MB here). */
export async function uploadFile(set: SetName, id: string, col: string, file: File): Promise<void> {
  unwrap(await client.uploadFileToRecord(set, id, col, file.name, new Uint8Array(await file.arrayBuffer())), 'Dosya yüklenemedi');
}
export async function downloadFile(set: SetName, id: string, col: string): Promise<Uint8Array> {
  return unwrap(await client.downloadFileFromRecord(set, id, col), 'Dosya indirilemedi');
}
const MIME: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
/** Opens downloaded bytes in a new tab (PDF / image); falls back to saving the file. */
export function openBytes(bytes: Uint8Array, name: string) {
  const type = MIME[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const w = window.open(url, '_blank');
  if (!w) { const a = document.createElement('a'); a.href = url; a.download = name; a.click(); }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Value for an "@odata.bind" lookup. */
export const bind = (set: SetName, id: string) => `/${set}(${id})`;
/** Lookup id as returned by Dataverse. */
export const ref = (r: Rec, col: string): string | undefined => r[`_${col}_value`];

export const isDuplicate = (e: unknown) => /duplicate|0x80060892|already exists|aynı anahtar|yinelen/i.test(String((e as Error)?.message ?? e));

export const today = () => new Date().toISOString().slice(0, 10);
export const nowIso = () => new Date().toISOString();
export const pad = (n: number, w: number) => String(n).padStart(w, '0');
export const fmtDate = (s?: string) => (s ? new Date(s.length === 10 ? s + 'T00:00:00' : s).toLocaleDateString('tr-TR') : '');
export const fmtDateTime = (s?: string) => (s ? new Date(s).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }) : '');
export const fmtNum = (n?: number, d = 2) => (n == null ? '' : n.toLocaleString('tr-TR', { maximumFractionDigits: d }));

// Choice values (publisher option prefix 31300)
export const C = (i: number) => 313000000 + i;
export const TEKLIF_DURUM = ['Taslak', 'Onayda', 'Gönderildi', 'Kabul edildi', 'Reddedildi', 'Revize edildi', 'İptal', 'Onaylandı'];
export const SIPARIS_DURUM = ['Gözden geçirmede', 'Kabul edildi (G1)', 'Üretime devredildi', 'Kısmi sevk', 'Tamamlandı', 'İptal'];
/** QP-MFG-001 §3: başlangıç tarihleri eşitse malzeme sırasını belirler. Boşsa P3 sayılır. */
export const ONCELIK = ['P1 — Hat duruşu riski', 'P2 — Teslim 5 iş günü içinde', 'P3 — Normal', 'P4 — Ar-Ge'];
export const AYIRMA_DURUM = ['Aktif', 'Kullanıldı', 'Serbest bırakıldı', 'Aktarıldı'];
export { PARA } from './para';
/** Ödeme şartı seçenekleri; kayıtta metin olarak durur. Eski serbest metinler listede ayrıca gösterilir (ui.tsx OdemeSarti). */
export const ODEME_SARTI = ['Peşin', '15 gün', '30 gün', '45 gün', '60 gün', '90 gün', '120 gün'];
export const SA_DURUM = ['Taslak', 'Gönderildi', 'Teyit alındı', 'Kısmi teslim', 'Tamamlandı', 'İptal', 'Onay bekliyor', 'Onaylandı'];
export const ESLESME = ['Teyit eksik', 'Uygun', 'Uyumsuz'];
export const BIRIM = ['m²', 'kg', 'adet', 'm', 'L', 'g'];
export const DEPO = ['-18°C dondurucu', '+4°C soğuk oda', 'Oda sıcaklığı', 'Kimyasal dolabı'];
export const KALITE = ['Beklemede', 'Kabul', 'Karantina', 'Tarihi geçmiş'];
export const TESLIM_TIPI = ['Hammadde', 'Kimyasal / reçine', 'Cihaz / ekipman', 'Yedek parça', 'Sarf malzeme', 'Diğer'];
export const KARAR = ['Beklemede', 'Tam kabul', 'Şartlı kabul', 'Ret'];
export const KALEM_KARAR = ['Beklemede', 'Kabul', 'Şartlı kabul', 'Ret'];
export const ISEMRI_DURUM = ['Taslak', 'Üretime serbest (G2)', 'Üretimde', 'Beklemede (HOLD)', 'Üretim tamamlandı', 'Kapandı', 'İptal'];
export const ISEMRI_TUR = ['Normal', 'Acil', 'Prototip', 'Yeniden işleme'];
export const OP_DURUM = ['Bekliyor', 'Devam ediyor', 'Duraklatıldı', 'Tamamlandı', 'Uygulanmadı (UD)'];
export const CEVRIM_SONUC = ['Değerlendirmede', 'Parametreler uygun', 'Sapma / inceleme bekliyor', 'Proses reddedildi'];
export const ISTASYON_TUR = ['Pres', 'Otoklav', 'Fırın', 'Ply kesim', 'Serim tezgahı', 'Trim / CNC', 'Yüzey / boyahane', 'Soğuk depo', 'DAQ / ölçüm', 'Kalite kontrol', 'Robot', 'Kalıp şartlandırıcı', 'Diğer'];
export const HAREKET_TUR = ['Giriş', 'Üretime çıkış', 'Üretimden iade', 'Fire', 'Ters kayıt', 'Soğuk odadan çıkış', 'Soğuk odaya giriş'];
export const URUN_DURUM = ['Planlandı', 'Üretimde', 'Beklemede', 'Serbest', 'Yeniden işleme', 'Hurda', 'Sevk edildi'];
export const NCR_KAYNAK = ['Giriş KK (IQC)', 'Proses içi', 'Final muayene', 'FAI', 'Müşteri iadesi / şikâyeti', 'Tedarikçi kaynaklı', 'İç denetim bulgusu', 'Diğer', 'Dış denetim bulgusu', 'FOD bulgusu'];
export const NCR_SINIF = ['Majör', 'Minör'];
export const NCR_DURUM = ['Açık', 'MRB değerlendirmede', 'Müşteri onayı bekliyor', 'Karar uygulanıyor', 'Kapanış onayı bekliyor', 'Kapandı', 'İptal'];
export const NCR_KARAR = ['Kabul (use-as-is)', 'Tamir (repair)', 'Yeniden işleme (rework)', 'Hurda (scrap)', 'İade (return to supplier)', 'Sınıf düşürme'];
/** FR-QMS-002-F01 §2 · §6 · §7 */
export const NCR_KATEGORI = ['Boyutsal', 'Görsel / yüzey', 'Malzeme', 'Belge / CoC', 'NDT', 'FOD', 'Diğer'];
export const NCR_KAPSAM = ['Tek parça', 'Kısmi lot', 'Tüm lot'];
export const YM_SONUC = ['Kabul', 'Red', 'Koşullu kabul'];
/** Options offered in the UI, in form order (codes kept for older records are left out). */
export const NCR_KAYNAK_FORM = [0, 1, 2, 3, 4, 5, 9, 6, 8, 7].map(C);
export const NCR_KARAR_FORM = [0, 2, 1, 3, 4].map(C);
export const MUSTERI_ONAY = ['Gerekmez', 'Bekleniyor', 'Onaylandı', 'Reddedildi'];
export const KOK_KATEGORI = ['İnsan', 'Makine / ekipman', 'Malzeme', 'Metot / talimat', 'Ölçüm', 'Çevre', 'Tedarikçi', 'Tasarım'];
export const FQC_DURUM = ['Devam ediyor', 'Tamamlandı', 'İptal'];
export const FQC_SONUC = ['Kabul — sevkiyata uygun', 'Red — karantina / yeniden işleme', 'Şartlı kabul — müşteri onayı'];
export const FAI_TUR = ['Tam FAI', 'Kısmi (delta) FAI'];
export const FAI_NEDEN = ['İlk FAI (yeni P/N)', 'Revizyon FAI', 'Proses değişim FAI', 'Malzeme değişim FAI', 'Üretim yeri / ekipman değişikliği', 'Tekrar FAI (2 yıldan uzun ara)', 'Müşteri şikâyeti (kök neden proses / tasarım)', 'Tekrar FAI (önceki FAI reddi)'];
/** FR-QMS-009 FAI türü, in form order; proses değişikliği covers supplier / equipment / method (QP-QUA-005 7.1). */
export const FAI_NEDEN_FORM = [0, 1, 3, 2, 5, 7, 6].map(C);
export const FAI_SONUC = ['Onaylandı', 'Reddedildi', 'Koşullu onay — takip gerekli'];
export const FAI_DURUM = ['Hazırlanıyor', 'Kalite onayında', 'Müşteri onayında', 'Onaylandı', 'Reddedildi', 'İptal'];
export const OLCUM_SONUC = ['Uygun', 'Uygun değil'];
/** FR-QMS-002-F02 CAPA · F03 8D · F04 SCAR (QP-QMS-004) */
export const CAPA_TETIK = ['İç tetkik bulgusu', 'NCR (uygunsuz ürün)', 'Müşteri şikâyeti', 'Tedarikçi uygunsuzluğu', 'YGG çıktısı', 'KPI sapması', 'Diğer', 'Dış tetkik bulgusu'];
export const CAPA_TETIK_FORM = [0, 7, 1, 2, 3, 4, 5, 6].map(C);
export const CAPA_ONCELIK = ['P1 — Kritik', 'P2 — Yüksek', 'P3 — Normal'];
export const CAPA_TIP = ['Düzeltici faaliyet', 'Önleyici faaliyet'];
export const CAPA_DURUM = ['Açık — geçici aksiyon', 'Kök neden analizi', 'Plan onayı bekliyor', 'Aksiyonlar uygulanıyor', 'Etkinlik doğrulaması bekliyor', 'Kapanış onayı bekliyor', 'Kapandı', 'İptal'];
export const KOK_YONTEM = ['5-Neden', 'Ishikawa (balık kılçığı)', 'Hata ağacı (FTA)', 'Pareto', 'FMEA güncelleme', 'Diğer'];
export const ETKINLIK = ['Etkin', 'Kısmen etkin', 'Etkin değil'];
export const SCAR_KATEGORI = ['Kalite — PPM / NCR', 'Teslimat — OTD', 'Belge eksikliği (CoC / CoA / SDS)', 'Sahte / şüpheli parça', 'Sertifika kaybı', 'Diğer'];
export const SCAR_DURUM = ['Tedarikçi yanıtı bekleniyor', 'Yanıt değerlendirmede', 'Etkinlik doğrulaması bekleniyor', 'ASL güncellemesi bekliyor', 'Kapandı', 'İptal'];
export const ASL = ['A — Tercih edilen', 'B — Onaylı', 'C — Koşullu', 'D — Risk altında', 'E — Askıya alındı / çıkarıldı'];
/** QP-LOG-002 r03 · FR-LOG-005 / FR-LOG-006 · FR-QMS-013 */
export const SEVK_DURUM = ['Hazırlanıyor', 'Kalite onayı bekliyor', 'Sevke hazır', 'Sevk edildi', 'İptal'];
export const AMBALAJ_SINIF = ['A — Kritik yapı', 'B — Standart', 'C — Elektronik / hassas (ESD)', 'D — Müşteri özel'];
export const COC_DURUM = ['Taslak', 'İmzalandı', 'Askıya alındı', 'İptal'];
export const GB_TUR = ['CoC — Uygunluk belgesi', 'SDS / MSDS — Güvenlik bilgi formu', 'CoA — Analiz sertifikası'];
export const GB_KISA = ['CoC', 'SDS', 'CoA'];
export const GB_DURUM = ['Doldurulacak', 'Doğrulandı', 'Uygun değil'];
/** Müşteri ana verisi (schema11.js; QP-SAL-001 §7.2, §11) */
export const MUSTERI_DURUM = ['Taslak', 'Üst yönetim onayı bekliyor', 'Aktif', 'Pasif']; // Dataverse'teki etiketi "Onaylı"; müşteri açılışında onay kalktı
export const SEKTOR = ['Savunma', 'Havacılık', 'Sanayi', 'Diğer'];
export const INCOTERMS = ['EXW', 'FCA', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP', 'FAS', 'FOB', 'CFR', 'CIF'];
/** Onay matrisi, teklif gönderimi, SAT (schema10.js; QP-PUR-002 §6–§8) */
export const BELGE_TIPI = ['Teklif', 'Satın alma talebi (SAT)', 'Satın alma siparişi (SA)', 'Müşteri', 'İş emri', 'Malzeme listesi (BOM)', 'Admin (tüm onaylar)'];
/** Parça BOM'u (schema12.js; QP-MFG-004 §7) */
export const BOM_DURUM = ['Taslak', 'Onay bekliyor', 'Yürürlükte', 'Arşiv', 'İptal'];
export const ONAY_KOSUL = ['Her zaman', 'Tutar eşiği (TL) üstü', 'Yeni müşteri / OTL dışı tedarikçi', 'Kritik / güvenlik kritik malzeme', 'Acil alım'];
export const GONDERIM_KANAL = ['E-posta istemcisi (Outlook taslağı)', 'Outlook bağlantısı (otomatik)', 'Başka kanal (elle)'];
export const SAT_DURUM = ['Taslak', 'Onay bekliyor', 'Onaylandı', 'Reddedildi', "Kısmen SA'ya dönüştü", "SA'ya dönüştü", 'İptal'];
export const SAT_KAYNAK = ['Müşteri siparişi', 'İş emri', 'Stok seviyesi', 'Ekipman / kalibrasyon', 'Proje / geliştirme', 'Diğer', 'Malzeme planı'];
/** SA durumları form sırasında (6 = Onay bekliyor, 7 = Onaylandı sonradan eklendi). */
export const SA_DURUM_SIRA = [0, 6, 7, 1, 2, 3, 4, 5].map(C);
export const label = (arr: string[], v?: number) => (v == null ? '' : arr[v - 313000000] ?? '');
export async function remove(set: SetName, id: string): Promise<void> {
  const r = await client.deleteRecordAsync(set, id) as { success: boolean; error?: unknown } | undefined;
  if (r?.success === false) unwrap({ ...r, data: undefined }, `${set} silinemedi`);
}
