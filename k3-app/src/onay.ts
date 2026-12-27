// Ortak onay katmanı: onay matrisi (k3_onaymatrisi) → belge başına onay zinciri (JSON, belgede saklanır).
// Rol bazlı yetkinin ilk adımı: onaylayan, matriste o seviyeye yazılmış kişiyle (ad veya e-posta/kullanıcı) eşleşmeli.
// Hazırlayan kendi belgesini onaylayamaz; o seviyede başka onaylayıcı yoksa onaylar ama geçmişe UYARI düşer.
import { useEffect, useState } from 'react';
import { getContext } from '@microsoft/power-apps/app';
import { C, list, ONAY_KOSUL, SET, type Rec } from './data';

export const BT = { teklif: C(0), sat: C(1), sa: C(2), musteri: C(3), isemri: C(4), bom: C(5) };
export const KOSUL = { herzaman: C(0), tutar: C(1), yeni: C(2), kritik: C(3), acil: C(4) };

export type Aday = { ad: string; eposta: string };
export type Adim = { seviye: number; rol: string; adaylar: Aday[]; kosullar: string[]; onaylayan?: string; zaman?: string; uyari?: string };
export type Baglam = { tutarTL?: number | null; yeni?: boolean; kritik?: boolean; acil?: boolean };
export type Kullanici = { name: string; upn: string };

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
export const loadRules = (belgetipi: number) =>
  list(SET.onaymatrisi, { filter: `k3_belgetipi eq ${belgetipi}`, orderBy: ['k3_seviye asc', 'k3_ad asc'] }).then(rs => rs.filter(r => !r.k3_pasif));

/** Kural bu belgeye uygulanır mı? Tutar bilinmiyorsa (TL karşılığı yok) tutar eşiği kuralları ihtiyatla uygulanır. */
export function applies(r: Rec, b: Baglam): boolean {
  switch (r.k3_kosul ?? KOSUL.herzaman) {
    case KOSUL.tutar: return b.tutarTL == null || b.tutarTL > (r.k3_esik ?? 0);
    case KOSUL.yeni: return !!b.yeni;
    case KOSUL.kritik: return !!b.kritik;
    case KOSUL.acil: return !!b.acil;
    default: return true;
  }
}
export function buildChain(rules: Rec[], b: Baglam): Adim[] {
  const by = new Map<number, Adim>();
  for (const r of rules.filter(r => applies(r, b))) {
    const s = r.k3_seviye ?? 1;
    const a: Adim = by.get(s) ?? { seviye: s, rol: '', adaylar: [], kosullar: [] };
    if (r.k3_rol && !a.rol.split(' / ').includes(r.k3_rol)) a.rol = [a.rol, r.k3_rol].filter(Boolean).join(' / ');
    if (r.k3_onaylayanad || r.k3_onaylayaneposta) a.adaylar.push({ ad: r.k3_onaylayanad ?? '', eposta: r.k3_onaylayaneposta ?? '' });
    const k = ONAY_KOSUL[(r.k3_kosul ?? KOSUL.herzaman) - C(0)];
    const kt = r.k3_kosul === KOSUL.tutar ? `${k.replace(' üstü', '')} > ${(r.k3_esik ?? 0).toLocaleString('tr-TR')} TL` : k;
    if (!a.kosullar.includes(kt)) a.kosullar.push(kt);
    by.set(s, a);
  }
  const chain = [...by.values()].sort((x, y) => x.seviye - y.seviye);
  return chain.length ? chain : [{ seviye: 1, rol: 'Onaylayan', adaylar: [], kosullar: ['Onay matrisinde kural tanımlı değil'] }];
}
export const parseChain = (s?: string): Adim[] => { try { return s ? JSON.parse(s) : []; } catch { return []; } };
export const current = (chain: Adim[]) => chain.find(a => !a.onaylayan);
export const done = (chain: Adim[]) => chain.length > 0 && chain.every(a => a.onaylayan);

const norm = (s: string) => s.trim().toLocaleLowerCase('tr');
const isMe = (a: Aday, u: Kullanici) => (!!a.eposta && !!u.upn && norm(a.eposta) === norm(u.upn)) || (!!a.ad && norm(a.ad) === norm(u.name));
const sameName = (x?: string, y?: string) => !!x && !!y && norm(x) === norm(y);

/** Bu kullanıcı zincirdeki sıradaki adımı onaylayabilir mi? err: engel, warn: geçmişe yazılacak uyarı. */
export function check(chain: Adim[], u: Kullanici, hazirlayan?: string): { err?: string; warn?: string } {
  const a = current(chain);
  if (!a) return { err: 'Onay zinciri zaten tamamlandı.' };
  if (!u.name) return { err: 'Kullanıcı bilgisi okunamadı; sayfayı yenileyin.' };
  const warns: string[] = [];
  if (a.adaylar.length && !a.adaylar.some(x => isMe(x, u)))
    return { err: `Seviye ${a.seviye} (${a.rol}) onayı yalnız şu kişilerde: ${a.adaylar.map(x => x.ad || x.eposta).join(', ')}.` };
  if (sameName(hazirlayan, u.name)) {
    const others = a.adaylar.filter(x => !isMe(x, u));
    if (others.length) return { err: `Hazırlayan kendi belgesini onaylayamaz. Bu seviyeyi onaylayabilecek: ${others.map(x => x.ad || x.eposta).join(', ')}.` };
    warns.push('UYARI: hazırlayan ile onaylayan aynı kişi (bu seviyede başka onaylayıcı tanımlı değil).');
  }
  if (!a.adaylar.length) warns.push(`UYARI: onay matrisinde seviye ${a.seviye} için kişi tanımlı değil.`);
  if (chain.some(x => x.onaylayan && sameName(x.onaylayan, u.name))) warns.push('UYARI: aynı kişi birden fazla seviyeyi onayladı.');
  return { warn: warns.join(' ') || undefined };
}
/** Sıradaki adımı onaylar; yeni zinciri ve uyarıyı döndürür. */
export function approveStep(chain: Adim[], u: Kullanici, hazirlayan?: string): { chain: Adim[]; seviye: number; warn?: string; tamam: boolean } {
  const c = check(chain, u, hazirlayan);
  if (c.err) throw new Error(c.err);
  const a = current(chain)!;
  const next = chain.map(x => (x === a ? { ...x, onaylayan: u.name, zaman: new Date().toISOString(), uyari: c.warn } : x));
  return { chain: next, seviye: a.seviye, warn: c.warn, tamam: done(next) };
}
/** Sıradaki adımın e-posta adresleri (bildirim için). */
export const nextMails = (chain: Adim[]) => (current(chain)?.adaylar ?? []).map(a => a.eposta).filter(e => MAIL_RE.test(e));
export const chainText = (chain: Adim[]) => chain.map(a => `S${a.seviye} ${a.rol}: ${a.onaylayan ? `${a.onaylayan} ✓` : 'bekliyor'}`).join(' · ');

// ---------------------------------------------------------------- geçmiş satırı
export const stamp = (who: string) => `${new Date().toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })} · ${who}`;
export const log = (r: Rec | undefined, who: string, text: string) => [r?.k3_gecmis, `${stamp(who)}: ${text}`].filter(Boolean).join('\n');

// ---------------------------------------------------------------- QP-PUR-002 §8 varsayılan kuralları (kişi atanmadan)
export const DEFAULT_RULES: Rec[] = [
  { k3_ad: 'SA ≤ 5.000 TL — Operasyonlar Sorumlusu', k3_belgetipi: BT.sa, k3_seviye: 1, k3_rol: 'Operasyonlar Sorumlusu', k3_kosul: KOSUL.herzaman, k3_notlar: 'QP-PUR-002 §8' },
  { k3_ad: 'SA > 5.000 TL — Kalite Müdürü', k3_belgetipi: BT.sa, k3_seviye: 2, k3_rol: 'Kalite Müdürü', k3_kosul: KOSUL.tutar, k3_esik: 5000, k3_notlar: 'QP-PUR-002 §8' },
  { k3_ad: 'SA kritik malzeme — Kalite Müdürü', k3_belgetipi: BT.sa, k3_seviye: 2, k3_rol: 'Kalite Müdürü', k3_kosul: KOSUL.kritik, k3_notlar: 'QP-PUR-002 §8: her miktarda' },
  { k3_ad: 'SA > 25.000 TL — YK Üyesi', k3_belgetipi: BT.sa, k3_seviye: 3, k3_rol: 'YK Üyesi', k3_kosul: KOSUL.tutar, k3_esik: 25000, k3_notlar: 'QP-PUR-002 §8' },
  { k3_ad: 'SA acil alım — YK Üyesi', k3_belgetipi: BT.sa, k3_seviye: 3, k3_rol: 'YK Üyesi', k3_kosul: KOSUL.acil, k3_notlar: 'QP-PUR-002 §11 (24 saat içinde yazılı onay)' },
  { k3_ad: 'SA > 100.000 TL — Üst Yönetim', k3_belgetipi: BT.sa, k3_seviye: 4, k3_rol: 'Üst Yönetim', k3_kosul: KOSUL.tutar, k3_esik: 100000, k3_notlar: 'QP-PUR-002 §8' },
  { k3_ad: 'SA OTL dışı tedarikçi — Üst Yönetim', k3_belgetipi: BT.sa, k3_seviye: 4, k3_rol: 'Üst Yönetim', k3_kosul: KOSUL.yeni, k3_notlar: 'QP-PUR-002 §8 + QP-PUR-001' },
  { k3_ad: 'SAT — talep onayı', k3_belgetipi: BT.sat, k3_seviye: 1, k3_rol: 'Operasyonlar Sorumlusu', k3_kosul: KOSUL.herzaman, k3_notlar: 'QP-PUR-002 §6' },
  { k3_ad: 'BOM — Kalite Müdürü', k3_belgetipi: BT.bom, k3_seviye: 1, k3_rol: 'Kalite Müdürü', k3_kosul: KOSUL.herzaman, k3_notlar: 'QP-MFG-004 §7 (rol teyit edilecek)' },
  { k3_ad: 'Teklif — iç onay', k3_belgetipi: BT.teklif, k3_seviye: 1, k3_rol: 'Teklif onaylayıcı', k3_kosul: KOSUL.herzaman, k3_notlar: 'Teklif müşteriye gönderilmeden önce' },
  { k3_ad: 'Teklif yeni müşteri — Üst Yönetim', k3_belgetipi: BT.teklif, k3_seviye: 2, k3_rol: 'Üst Yönetim', k3_kosul: KOSUL.yeni, k3_notlar: 'QP-SAL-001 §7.2' },
];
