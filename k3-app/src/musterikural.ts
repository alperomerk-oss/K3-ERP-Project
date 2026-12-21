// Müşteri ana verisi kuralları: kod önerisi ve kilidi, onay akışı (QP-SAL-001 r08 §7.2), iletişim kişileri (QP-SAL-002 §6).
// Ekran (Musteri.tsx) yalnız arayüzdür; durum geçişleri ve doğrulamalar burada.
import { bind, C, create, isDuplicate, list, nowIso, pad, ref, SET, update, type Rec } from './data';

const stamp = (who: string) => `${new Date().toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })} · ${who}`;
const log = (r: Rec | undefined, who: string, text: string) => [r?.k3_gecmis, `${stamp(who)}: ${text}`].filter(Boolean).join('\n');

/** Durumlar: Taslak → Üst yönetim onayı bekliyor → Onaylı ⇄ Pasif. Boş durum = bu ekrandan önce betikle yüklenmiş kayıt. */
export const D = { taslak: C(0), bekliyor: C(1), onayli: C(2), pasif: C(3) };
export const isLegacy = (m: Rec) => m.k3_durum == null;
/** Teklif/sipariş açılabilir mi? Eski (betikle yüklenmiş) kayıtlar kullanımda olduğu için engellenmez. */
export const usable = (m: Rec) => isLegacy(m) || m.k3_durum === D.onayli;

// ------------------------------------------------------------------ kod
export const KOD_RE = /^\d{3}$/;
/** En büyük sayısal kodun bir fazlası (3 hane). */
export function nextKod(musteriler: Rec[]): string {
  const max = musteriler.map(m => Number(m.k3_kod)).filter(n => Number.isInteger(n)).reduce((a, n) => Math.max(a, n), 0);
  if (max >= 999) throw new Error('3 haneli müşteri kodu kalmadı (999).');
  return pad(max + 1, 3);
}

/** İlişkili kayıt sayıları; teklif veya sipariş varsa kod kilitlidir (iç no ve ürün ID'nin ilk parçası). */
export async function usage(musteriId: string) {
  const f = `_k3_musteri_value eq ${musteriId}`;
  const [teklif, siparis, ncr] = await Promise.all([
    list(SET.teklif, { select: ['k3_teklifid', 'k3_teklifno', 'k3_durum', 'k3_toplam', 'k3_parabirimi', 'createdon'], filter: f, orderBy: ['createdon desc'], top: 50 }),
    list(SET.siparis, { select: ['k3_siparisid', 'k3_siparisno', 'k3_musteripono', 'k3_durum', 'k3_siparistarihi', 'createdon'], filter: f, orderBy: ['createdon desc'], top: 50 }),
    list(SET.ncr, { select: ['k3_ncrid', 'k3_ncrno', 'k3_durum', 'k3_parcano', 'createdon'], filter: f, orderBy: ['createdon desc'], top: 50 }),
  ]);
  return { teklif, siparis, ncr, kodLocked: teklif.length > 0 || siparis.length > 0 };
}

// ------------------------------------------------------------------ kayıt
export type MusteriForm = {
  kod: string; ad: string; kisaad: string; vergidairesi: string; vergino: string; ulke: string; sektor?: number;
  eposta: string; telefon: string; adres: string; faturaadresi: string;
  parabirimi?: number; odemesarti: string; incoterms?: number; parcaliteslim: boolean; notlar: string;
};
export const emptyForm = (kod = ''): MusteriForm => ({
  kod, ad: '', kisaad: '', vergidairesi: '', vergino: '', ulke: 'Türkiye', sektor: undefined, eposta: '', telefon: '', adres: '', faturaadresi: '',
  parabirimi: undefined, odemesarti: '', incoterms: undefined, parcaliteslim: false, notlar: '',
});
export const toForm = (m: Rec): MusteriForm => ({
  kod: m.k3_kod ?? '', ad: m.k3_ad ?? '', kisaad: m.k3_kisaad ?? '', vergidairesi: m.k3_vergidairesi ?? '', vergino: m.k3_vergino ?? '', ulke: m.k3_ulke ?? '',
  sektor: m.k3_sektor ?? undefined, eposta: m.k3_eposta ?? '', telefon: m.k3_telefon ?? '', adres: m.k3_adres ?? '', faturaadresi: m.k3_faturaadresi ?? '',
  parabirimi: m.k3_parabirimi ?? undefined, odemesarti: m.k3_odemesarti ?? '', incoterms: m.k3_incoterms ?? undefined, parcaliteslim: !!m.k3_parcaliteslim, notlar: m.k3_notlar ?? '',
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function check(v: MusteriForm, others: Rec[]) {
  if (!KOD_RE.test(v.kod.trim())) throw new Error('Müşteri kodu 3 haneli sayı olmalı (ör. 040).');
  if (others.some(o => o.k3_kod === v.kod.trim())) throw new Error(`${v.kod} kodu başka bir müşteride kullanılıyor.`);
  if (!v.ad.trim()) throw new Error('Müşteri adı (ünvan) zorunlu.');
  if (v.eposta.trim() && !EMAIL_RE.test(v.eposta.trim())) throw new Error('Genel e-posta adresi geçersiz.');
  const name = v.ad.trim().toLocaleLowerCase('tr');
  const same = others.find(o => String(o.k3_ad ?? '').trim().toLocaleLowerCase('tr') === name);
  if (same) throw new Error(`Aynı adla kayıtlı müşteri var: ${same.k3_kod} ${same.k3_ad}.`);
}
const body = (v: MusteriForm) => ({
  k3_ad: v.ad.trim(), k3_kisaad: v.kisaad.trim() || null, k3_vergidairesi: v.vergidairesi.trim() || null, k3_vergino: v.vergino.trim() || null,
  k3_ulke: v.ulke.trim() || null, k3_sektor: v.sektor ?? null, k3_eposta: v.eposta.trim() || null, k3_telefon: v.telefon.trim() || null,
  k3_adres: v.adres.trim() || null, k3_faturaadresi: v.faturaadresi.trim() || null, k3_parabirimi: v.parabirimi ?? null,
  k3_odemesarti: v.odemesarti.trim() || null, k3_incoterms: v.incoterms ?? null, k3_parcaliteslim: v.parcaliteslim, k3_notlar: v.notlar.trim() || null,
});

/** Yeni müşteri Taslak olarak açılır. Kod çakışırsa (aynı anda başka kayıt) hata verir; kullanıcı yeni öneriyi alır. */
export async function createMusteri(v: MusteriForm, all: Rec[], who: string): Promise<Rec> {
  check(v, all);
  try {
    return await create(SET.musteri, { ...body(v), k3_kod: v.kod.trim(), k3_sonlot: 0, k3_durum: D.taslak, k3_hazirlayan: who, k3_gecmis: log(undefined, who, `Müşteri kaydı açıldı (kod ${v.kod.trim()}).`) });
  } catch (e) {
    if (isDuplicate(e)) throw new Error(`${v.kod} kodu az önce başka bir kayıtta kullanıldı; kodu değiştirip tekrar deneyin.`);
    throw e;
  }
}

/** Kod yalnız kilitli değilse değişir. Değişen alanlar geçmişe yazılır. */
export async function saveMusteri(m: Rec, v: MusteriForm, all: Rec[], kodLocked: boolean, who: string) {
  check(v, all.filter(o => o.k3_musteriid !== m.k3_musteriid));
  const b: Rec = body(v);
  const changed = Object.keys(b).filter(k => (m[k] ?? null) !== b[k] && !(m[k] == null && b[k] === false));
  if (v.kod.trim() !== m.k3_kod) {
    if (kodLocked) throw new Error('Müşteri kodu kilitli: bu müşteriye ait teklif veya sipariş var (iç no ve ürün ID bu koda bağlı).');
    b.k3_kod = v.kod.trim(); changed.push(`k3_kod (${m.k3_kod} → ${b.k3_kod})`);
  }
  if (!changed.length) return 'Değişiklik yok';
  b.k3_gecmis = log(m, who, `Güncellendi: ${changed.map(k => k.replace('k3_', '')).join(', ')}.`);
  try { await update(SET.musteri, m.k3_musteriid, b); }
  catch (e) { if (isDuplicate(e)) throw new Error(`${v.kod} kodu başka bir müşteride kullanılıyor.`); throw e; }
  return 'Müşteri kaydedildi';
}

// ------------------------------------------------------------------ onay akışı (QP-SAL-001 §7.2: yeni müşteri → üst yönetim onayı)
/** Onaya göndermeden önce asgari bilgiler: teklif alıcısı olacak bir e-posta, ülke ve sektör. */
export function readiness(m: Rec, kisiler: Rec[]): string[] {
  const miss: string[] = [];
  if (!m.k3_ulke) miss.push('Ülke');
  if (m.k3_sektor == null) miss.push('Sektör (ITAR/EAR ve SHGM değerlendirmesi buna bağlı)');
  if (!recipients(m, kisiler).to.length) miss.push('Teklif alıcısı: "teklif alıcısı" işaretli bir kişi veya genel e-posta');
  return miss;
}
export async function submitForApproval(m: Rec, kisiler: Rec[], who: string) {
  if (m.k3_durum !== D.taslak) throw new Error('Yalnız taslak kayıt onaya gönderilir.');
  const miss = readiness(m, kisiler);
  if (miss.length) throw new Error('Onaya göndermeden önce tamamlayın: ' + miss.join('; '));
  await update(SET.musteri, m.k3_musteriid, { k3_durum: D.bekliyor, k3_hazirlayan: m.k3_hazirlayan || who, k3_gecmis: log(m, who, 'Üst yönetim onayına gönderildi (QP-SAL-001 §7.2).') });
}
export async function approve(m: Rec, who: string) {
  if (m.k3_durum !== D.bekliyor) throw new Error('Kayıt onay beklemiyor.');
  const self = m.k3_hazirlayan && m.k3_hazirlayan === who ? ' UYARI: kaydı hazırlayan ile onaylayan aynı kişi.' : '';
  await update(SET.musteri, m.k3_musteriid, { k3_durum: D.onayli, k3_onaylayan: who, k3_onayzamani: nowIso(), k3_gecmis: log(m, who, 'Müşteri onaylandı.' + self) });
}
export async function reject(m: Rec, note: string, who: string) {
  if (m.k3_durum !== D.bekliyor) throw new Error('Kayıt onay beklemiyor.');
  if (!note.trim()) throw new Error('İade gerekçesi zorunlu.');
  await update(SET.musteri, m.k3_musteriid, { k3_durum: D.taslak, k3_gecmis: log(m, who, `Onaydan iade edildi: ${note.trim()}`) });
}
/** Pasif müşteriye yeni teklif açılmaz; mevcut kayıtlar etkilenmez. */
export async function setPassive(m: Rec, passive: boolean, note: string, who: string) {
  if (passive) {
    if (!note.trim()) throw new Error('Pasife alma gerekçesi zorunlu.');
    await update(SET.musteri, m.k3_musteriid, { k3_durum: D.pasif, k3_gecmis: log(m, who, `Pasife alındı: ${note.trim()}`) });
  } else {
    if (m.k3_durum !== D.pasif) throw new Error('Kayıt pasif değil.');
    await update(SET.musteri, m.k3_musteriid, { k3_durum: D.onayli, k3_gecmis: log(m, who, `Yeniden aktif edildi.${note.trim() ? ' ' + note.trim() : ''}`) });
  }
}
/** Betikle yüklenmiş (durumu boş) kaydı onaylı olarak işaretler; onay geçmişi olmadığı not edilir. */
export async function adoptLegacy(m: Rec, who: string) {
  if (!isLegacy(m)) throw new Error('Kayıt zaten onay akışında.');
  await update(SET.musteri, m.k3_musteriid, { k3_durum: D.onayli, k3_onaylayan: who, k3_onayzamani: nowIso(), k3_gecmis: log(m, who, 'Mevcut (ilk yüklemeyle gelen) müşteri onaylı olarak işaretlendi.') });
}

// ------------------------------------------------------------------ iletişim kişileri
export type KisiForm = { ad: string; rol: string; eposta: string; telefon: string; teklifalicisi: boolean; cc: boolean };
export const emptyKisi = (): KisiForm => ({ ad: '', rol: '', eposta: '', telefon: '', teklifalicisi: false, cc: false });
export const listKisiler = (musteriId: string) =>
  list(SET.musterikisi, { filter: `_k3_musteri_value eq ${musteriId}`, orderBy: ['k3_ad asc'] });

export async function saveKisi(m: Rec, k: KisiForm, who: string, existing?: Rec) {
  if (!k.ad.trim()) throw new Error('Kişi adı zorunlu.');
  if (k.eposta.trim() && !EMAIL_RE.test(k.eposta.trim())) throw new Error('E-posta adresi geçersiz.');
  if ((k.teklifalicisi || k.cc) && !k.eposta.trim()) throw new Error('Teklif alıcısı veya CC için e-posta zorunlu.');
  if (k.teklifalicisi && k.cc) throw new Error('Bir kişi aynı anda hem alıcı (To) hem CC olamaz.');
  const b = { k3_ad: k.ad.trim(), k3_rol: k.rol.trim() || null, k3_eposta: k.eposta.trim() || null, k3_telefon: k.telefon.trim() || null, k3_teklifalicisi: k.teklifalicisi, k3_cc: k.cc };
  if (existing) await update(SET.musterikisi, existing.k3_musterikisiid, b);
  else await create(SET.musterikisi, { ...b, k3_pasif: false, 'k3_musteri@odata.bind': bind(SET.musteri, m.k3_musteriid) });
  await update(SET.musteri, m.k3_musteriid, { k3_gecmis: log(m, who, `İletişim kişisi ${existing ? 'güncellendi' : 'eklendi'}: ${k.ad.trim()}${k.teklifalicisi ? ' (teklif alıcısı)' : k.cc ? ' (CC)' : ''}.`) });
}
/** Kişi silinmez, pasife alınır (geçmiş gönderim kayıtları bu kişiye bakabilir). */
export async function setKisiPassive(m: Rec, k: Rec, passive: boolean, who: string) {
  await update(SET.musterikisi, k.k3_musterikisiid, { k3_pasif: passive, ...(passive ? { k3_teklifalicisi: false, k3_cc: false } : {}) });
  await update(SET.musteri, m.k3_musteriid, { k3_gecmis: log(m, who, `İletişim kişisi ${passive ? 'pasife alındı' : 'yeniden aktif'}: ${k.k3_ad}.`) });
}

/** Teklif maili alıcıları: To = teklif alıcısı işaretli aktif kişiler, yoksa genel e-posta; CC = CC işaretli aktif kişiler. */
export function recipients(m: Rec, kisiler: Rec[]) {
  const act = kisiler.filter(k => !k.k3_pasif && k.k3_eposta && (!ref(k, 'k3_musteri') || ref(k, 'k3_musteri') === m.k3_musteriid));
  const to = act.filter(k => k.k3_teklifalicisi).map(k => k.k3_eposta as string);
  return { to: to.length ? to : m.k3_eposta ? [m.k3_eposta as string] : [], cc: act.filter(k => k.k3_cc).map(k => k.k3_eposta as string) };
}
