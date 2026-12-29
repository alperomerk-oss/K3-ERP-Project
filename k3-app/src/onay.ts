// Ortak onay katmanı: onay matrisi (k3_onaymatrisi) → belge başına onay zinciri (JSON, belgede saklanır).
// Zincirin saf kuralları zincir.ts'de. Onaylayan, matriste o seviyeye yazılmış kişiyle (ad veya e-posta/kullanıcı) eşleşmeli.
// Hazırlayan kendi belgesini onaylayamaz; o seviyede başka onaylayıcı yoksa onaylar ama geçmişe UYARI düşer.
import { useEffect, useState } from 'react';
import { getContext } from '@microsoft/power-apps/app';
import { C, list, ONAY_KOSUL, SET, type Rec } from './data';
import { adimlariKur, adminGec, akisOku, approveStep, guncelAdaylar, isMe, type Adim, type Kosul, type Kullanici, type OnaySonuc, type Seviye } from './zincir';
export { approveStep, check, current, done, type Adim, type Kullanici } from './zincir';

export const BT = { teklif: C(0), sat: C(1), sa: C(2), musteri: C(3), isemri: C(4), bom: C(5), admin: C(6) };
export const KOSUL = { herzaman: C(0), tutar: C(1), yeni: C(2), kritik: C(3), acil: C(4) };

export type Baglam = { tutarTL?: number | null; yeni?: boolean; kritik?: boolean; acil?: boolean };

// ---------------------------------------------------------------- kullanıcı ve uygulama linki
let ctxPromise: ReturnType<typeof getContext> | null = null;
const ctx = () => (ctxPromise ??= getContext());
export function useUser(): Kullanici {
  const [u, setU] = useState<Kullanici>({ name: '', upn: '' });
  useEffect(() => {
    ctx().then(c => setU({ name: c.user?.fullName || c.user?.userPrincipalName || 'Kullanıcı', upn: c.user?.userPrincipalName ?? '' })).catch(() => setU({ name: 'Kullanıcı', upn: '' }));
  }, []);
  return u;
}
/** Uygulamada bir kaydı açan link (App.tsx açılışta page / id parametrelerini okur). */
export async function appLink(page: string, id?: string): Promise<string> {
  try {
    const c = await ctx();
    const p = new URLSearchParams({ tenantId: c.user?.tenantId ?? '', page, ...(id ? { id } : {}) });
    return `https://apps.powerapps.com/play/e/${c.app.environmentId}/app/${c.app.appId}?${p}`;
  } catch { return ''; }
}

// ---------------------------------------------------------------- e-posta (istemci taslağı)
const enc = encodeURIComponent;
/** Kullanıcının e-posta istemcisinde (Outlook) doldurulmuş bir taslak açar. Ek eklenemez (mailto sınırı). */
export function mailto(to: string[], cc: string[], subject: string, body: string): string {
  const q = [cc.length ? `cc=${enc(cc.join(';'))}` : '', `subject=${enc(subject)}`, `body=${enc(body.replace(/\r?\n/g, '\r\n'))}`].filter(Boolean).join('&');
  return `mailto:${to.map(enc).join(';')}?${q}`;
}
export function openMail(url: string) {
  const w = window.open(url, '_blank');
  if (!w) window.location.href = url;
}
export const splitMails = (s: string) => s.split(/[;,\s]+/).map(x => x.trim()).filter(Boolean);
export const MAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------------------------------------------------------------- matris → zincir
/** Belgenin onay akışı. Belge tipi başına tek akış vardır (OnayMatrisi.tsx). */
export const loadRules = (belgetipi: number): Promise<Seviye[]> => list(SET.onaymatrisi, { filter: `k3_belgetipi eq ${belgetipi}` }).then(akisOku);

/** Koşul bu belgede sağlanıyor mu? Tutar bilinmiyorsa (TL karşılığı yok) tutar eşiği ihtiyatla sağlanmış sayılır. */
export function applies(k: Kosul, b: Baglam): boolean {
  switch (k.kosul) {
    case KOSUL.tutar: return b.tutarTL == null || b.tutarTL > (k.esik ?? 0);
    case KOSUL.yeni: return !!b.yeni;
    case KOSUL.kritik: return !!b.kritik;
    case KOSUL.acil: return !!b.acil;
    default: return true;
  }
}
export const kosulMetni = (k: Kosul) => (k.kosul === KOSUL.tutar ? `Tutar > ${(k.esik ?? 0).toLocaleString('tr-TR')} TL` : ONAY_KOSUL[k.kosul - C(0)] ?? '');
/** Akışın bu belgeye uygulanan seviyelerinden onay zinciri. */
export function buildChain(akis: Seviye[], b: Baglam): Adim[] {
  const chain = adimlariKur(akis, k => applies(k, b), kosulMetni);
  return chain.length ? chain : [{ seviye: 1, rol: 'Onaylayan', adaylar: [], kosullar: ['Onay matrisinde akış tanımlı değil'] }];
}
export const parseChain = (s?: string): Adim[] => { try { return s ? JSON.parse(s) : []; } catch { return []; } };

// ---------------------------------------------------------------- admin
/** Admin kişileri onay matrisindeki "Admin" kaydından okunur. Kayıt yoksa kimse admin değildir. */
export const adminler = async () => (await loadRules(BT.admin)).flatMap(s => s.kisiler);
/** Bu kullanıcı admin mi? Ekran yalnız düğmeyi göstermek için kullanır; yetki işlem anında `adminMi` ile yeniden denetlenir. */
export function useAdmin(u: Kullanici): boolean {
  const [a, setA] = useState(false);
  useEffect(() => { if (u.name) adminler().then(xs => setA(xs.some(x => isMe(x, u)))).catch(() => setA(false)); }, [u]);
  return a;
}
async function adminMi(u: Kullanici, gerekce: string) {
  if (!gerekce.trim()) throw new Error('Admin gerekçesi zorunlu.');
  if (!(await adminler()).some(x => isMe(x, u))) throw new Error('Bu işlem yalnız onay matrisinde "Admin" olarak tanımlı kişilerde.');
}
/** Kişi onayı isteyen, matrisi kullanmayan adımlar için (G1, G2, FAI, FQC, sevkiyat): yetkiyi denetler, geçmişe yazılacak cümleyi döndürür. */
export async function adminNotu(u: Kullanici, gerekce: string, ne: string): Promise<string> {
  await adminMi(u, gerekce);
  return `ADMİN onayı: ${ne}. Gerekçe: ${gerekce.trim()}.`;
}
/** Belge onayı: `gerekce` verilmişse admin bekleyen bütün seviyeleri geçer, verilmemişse sıradaki seviye onaylanır. */
export async function onayla(chain: Adim[], u: Kullanici, hazirlayan?: string, gerekce?: string): Promise<OnaySonuc> {
  if (gerekce == null) return approveStep(chain, u, hazirlayan);
  await adminMi(u, gerekce);
  return adminGec(chain, u, gerekce);
}
/** Sıradaki onaylayanların e-postaları: gönderim anında onay matrisinden okunur, belgedeki kopyadan değil. */
export const nextMails = async (chain: Adim[], belgetipi: number): Promise<string[]> => [...new Set(guncelAdaylar(chain, await loadRules(belgetipi)).map(a => a.eposta).filter(e => MAIL_RE.test(e)))];
export const chainText = (chain: Adim[]) => chain.map(a => `S${a.seviye} ${a.rol}: ${a.onaylayan ? `${a.onaylayan} ✓` : 'bekliyor'}`).join(' · ');

// ---------------------------------------------------------------- geçmiş satırı
export const stamp = (who: string) => `${new Date().toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })} · ${who}`;
export const log = (r: Rec | undefined, who: string, text: string) => [r?.k3_gecmis, `${stamp(who)}: ${text}`].filter(Boolean).join('\n');

// ---------------------------------------------------------------- prosedürdeki akışlar (yeni akış formu bunlarla açılır, kişiler boştur)
const her: Kosul[] = [{ kosul: KOSUL.herzaman }];
export const VARSAYILAN: Record<number, { seviyeler: Omit<Seviye, 'kisiler'>[]; not: string }> = {
  [BT.teklif]: { not: 'QP-SAL-001 §7.2', seviyeler: [{ rol: 'Teklif onaylayıcı', kosullar: her }, { rol: 'Üst Yönetim', kosullar: [{ kosul: KOSUL.yeni }] }] },
  [BT.sat]: { not: 'QP-PUR-002 §6', seviyeler: [{ rol: 'Operasyonlar Sorumlusu', kosullar: her }] },
  [BT.sa]: { not: 'QP-PUR-002 §8 ve §11, QP-PUR-001', seviyeler: [
    { rol: 'Operasyonlar Sorumlusu', kosullar: her },
    { rol: 'Kalite Müdürü', kosullar: [{ kosul: KOSUL.tutar, esik: 5000 }, { kosul: KOSUL.kritik }] },
    { rol: 'YK Üyesi', kosullar: [{ kosul: KOSUL.tutar, esik: 25000 }, { kosul: KOSUL.acil }] },
    { rol: 'Üst Yönetim', kosullar: [{ kosul: KOSUL.tutar, esik: 100000 }, { kosul: KOSUL.yeni }] }] },
  [BT.bom]: { not: 'QP-MFG-004 §7 (rol teyit edilecek)', seviyeler: [{ rol: 'Kalite Müdürü', kosullar: her }] },
  [BT.admin]: { not: '', seviyeler: [{ rol: 'Admin', kosullar: her }] },
};
/** Belgede gerçekten değerlendirilen koşullar; formda yalnız bunlar seçilebilir. */
export const KOSULLAR: Record<number, number[]> = { [BT.teklif]: [KOSUL.tutar, KOSUL.yeni], [BT.sat]: [KOSUL.kritik, KOSUL.acil], [BT.sa]: [KOSUL.tutar, KOSUL.yeni, KOSUL.kritik, KOSUL.acil], [BT.bom]: [KOSUL.kritik] };
