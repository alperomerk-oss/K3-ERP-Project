// G1 kayıtları: kontrol listesi, sipariş türüne göre onaylar, planlanan üretim başlangıcı (FR-SAL-001-01 r03, QP-SAL-001 §7.2, QP-MFG-001 §3). Saf kurallar: g1.ts. Ekran: SiparisG1.tsx.
import { C, get, list, listAll, nowIso, ref, SET, update, type Rec } from './data';
import { G1_ROL_AD, g1Eksik, g1Onaylar, g1Tamam, parseG1, turOner, type G1, type G1Rol } from './g1';
import { listByIds } from './malzemekural';
import { stamp } from './onay';

export type KalemPlan = { planbas: string; oncelik?: number };
const satirlari = (sipId: string) => listAll(SET.sipariskalemi, { filter: `_k3_siparis_value eq ${sipId}`, orderBy: ['k3_k3satir asc'] });
const kalemler = (ks: Rec[]) => ks.map(k => ({ satir: k.k3_k3satir, planbas: k.k3_planbas ?? undefined, termin: k.k3_termin ?? undefined }));
const yaz = (g: G1, who: string, s: string): G1 => ({ ...g, gecmis: [...(g.gecmis ?? []), `${stamp(who)}: ${s}`] });
const onayVar = (g: G1) => Object.keys(g.onay ?? {}).length > 0;

async function oku(sipId: string) {
  const sip = await get(SET.siparis, sipId);
  if (sip.k3_g1onay) throw new Error('Siparişin G1 onayı verilmiş. Sayfayı yenileyin.');
  if (sip.k3_durum === C(5)) throw new Error('Sipariş iptal edilmiş.');
  return { sip, g: parseG1(sip.k3_g1kontrol) };
}

/** Müşterinin G1'i verilmiş başka siparişi ve aynı parça numarası var mı? */
export async function turOnerisi(sip: Rec, ks: Rec[]): Promise<number> {
  const once = await listAll(SET.siparis, { filter: `_k3_musteri_value eq ${ref(sip, 'k3_musteri')} and k3_g1onay eq true and k3_siparisid ne ${sip.k3_siparisid}`, select: ['k3_siparisid'] });
  const eski = new Set((await listByIds(SET.sipariskalemi, '_k3_siparis_value', once.map(s => s.k3_siparisid), { select: ['k3_musteriparcano'] })).map(k => k.k3_musteriparcano?.trim()));
  return turOner({ oncekiSiparis: once.length, yeniParca: ks.some(k => !eski.has(k.k3_musteriparcano?.trim())) });
}

export async function g1Kaydet(sipId: string, form: G1, plan: Record<string, KalemPlan>) {
  const { g } = await oku(sipId);
  if (onayVar(g)) throw new Error('Onay verilmiş; değiştirmek için önce onayları geri alın.');
  for (const [id, p] of Object.entries(plan)) await update(SET.sipariskalemi, id, { k3_planbas: p.planbas || null, k3_oncelik: p.oncelik ?? null });
  await update(SET.siparis, sipId, { k3_g1kontrol: JSON.stringify({ ...form, onay: {}, gecmis: g.gecmis }) });
}

/** Bütün koşullar tamamsa G1'i verir ve ilk üretim planını saklar. */
async function bitir(sip: Rec, g: G1, ks: Rec[]): Promise<boolean> {
  const tamam = g1Tamam(g);
  if (tamam) for (const k of ks) if (!k.k3_ilkplanbas) await update(SET.sipariskalemi, k.k3_sipariskalemiid, { k3_ilkplanbas: k.k3_planbas });
  await update(SET.siparis, sip.k3_siparisid, { k3_g1kontrol: JSON.stringify(g), ...(tamam ? { k3_g1onay: true, k3_g1zaman: nowIso(), k3_g1onaylayan: g1Onaylar(g).map(r => `${G1_ROL_AD[r]}: ${g.onay![r]!.ad}`).join(', ').slice(0, 400), ...(sip.k3_durum === C(0) ? { k3_durum: C(1) } : {}) } : {}) });
  return tamam;
}
/** `etki`: onay sırasında ekranda görünen, eksiğe düşecek işler (geçmişe yazılır). Dönen değer: G1 tamamlandı mı. */
export async function g1Onayla(sipId: string, rol: G1Rol, who: string, etki: string): Promise<boolean> {
  const [{ sip, g }, ks] = await Promise.all([oku(sipId), satirlari(sipId)]);
  const e = g1Eksik(g, kalemler(ks)); if (e.length) throw new Error(e.join(' '));
  if (g.karar === 'R') throw new Error('Karar ret; onay verilemez.');
  if (!g1Onaylar(g).includes(rol)) throw new Error('Bu sipariş türünde bu onay gerekmiyor.');
  if (g.onay?.[rol]) throw new Error(`${G1_ROL_AD[rol]} onayı verilmiş. Sayfayı yenileyin.`);
  const ayni = Object.values(g.onay ?? {}).some(o => o?.ad === who);
  return bitir(sip, yaz({ ...g, onay: { ...g.onay, [rol]: { ad: who, zaman: nowIso() } } }, who, `${G1_ROL_AD[rol]} onayı verildi.${ayni ? ' UYARI: aynı kişi birden çok onay verdi.' : ''}${etki ? ` Etki: ${etki}` : ''}`), ks);
}
/** Şartlı kabulde koşulun kapandığını gösteren kanıt. */
export async function g1Kapat(sipId: string, kapanis: string, who: string): Promise<boolean> {
  if (!kapanis.trim()) throw new Error('Koşulun kapandığını gösteren kanıtı yazın (ör. müşteri e-postası, tarih).');
  const [{ sip, g }, ks] = await Promise.all([oku(sipId), satirlari(sipId)]);
  if (g.karar !== 'S') throw new Error('Karar şartlı kabul değil.');
  return bitir(sip, yaz({ ...g, kapanis: kapanis.trim() }, who, `Koşul kapandı: ${kapanis.trim()}`), ks);
}
export async function g1OnayGeri(sipId: string, who: string) {
  const { g } = await oku(sipId);
  await update(SET.siparis, sipId, { k3_g1kontrol: JSON.stringify(yaz({ ...g, onay: {}, kapanis: undefined }, who, 'Onaylar geri alındı; liste yeniden düzenlenebilir.')) });
}
export async function g1Ret(sipId: string, who: string) {
  const [{ g }, ies] = await Promise.all([oku(sipId), list(SET.isemri, { filter: `_k3_siparis_value eq ${sipId} and k3_durum ne ${C(6)}`, select: ['k3_iseno'], top: 1 })]);
  if (g.karar !== 'R' || !g.kosul?.trim()) throw new Error('Kararı "Ret" seçip gerekçesini yazın ve kaydedin.');
  if (ies.length) throw new Error(`Siparişe iş emri açılmış (${ies[0].k3_iseno}); sipariş reddedilemez.`);
  await update(SET.siparis, sipId, { k3_g1kontrol: JSON.stringify(yaz(g, who, `Sipariş reddedildi: ${g.kosul.trim()}`)), k3_durum: C(5) });
}

/** G1'den sonra kalemin başlangıcını veya önceliğini değiştirir. İlk plan korunur (QP-MFG-001 §3.3). */
export async function kalemPlani(sipId: string, skId: string, p: KalemPlan, gerekce: string, who: string) {
  const [sip, sk] = await Promise.all([get(SET.siparis, sipId, ['k3_g1kontrol']), get(SET.sipariskalemi, skId)]);
  if (!p.planbas) throw new Error('Planlanan üretim başlangıcını girin.');
  if (sk.k3_termin && p.planbas > sk.k3_termin) throw new Error('Üretim başlangıcı terminden sonra olamaz.');
  if (!gerekce.trim()) throw new Error('Plan değişikliği için gerekçe yazın.');
  await update(SET.sipariskalemi, skId, { k3_planbas: p.planbas, k3_oncelik: p.oncelik ?? null, ...(sk.k3_ilkplanbas ? {} : { k3_ilkplanbas: sk.k3_planbas ?? p.planbas }) });
  await update(SET.siparis, sipId, { k3_g1kontrol: JSON.stringify(yaz(parseG1(sip.k3_g1kontrol), who, `Satır ${sk.k3_k3satir} üretim başlangıcı ${sk.k3_planbas ?? '—'} → ${p.planbas}${sk.k3_oncelik !== (p.oncelik ?? null) ? ', öncelik değişti' : ''}. ${gerekce.trim()}`)) });
}

/** Siparişe bağlı satın alma talebi G1'den önce açılamaz. */
export async function g1Sart(sipId: string) {
  const s = await get(SET.siparis, sipId, ['k3_siparisno', 'k3_g1onay']);
  if (!s.k3_g1onay) throw new Error(`Sipariş ${s.k3_siparisno} için G1 onayı verilmemiş; bu siparişe bağlı satın alma talebi açılamaz.`);
}
