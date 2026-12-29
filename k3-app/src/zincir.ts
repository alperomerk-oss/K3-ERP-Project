// Onay zincirinin saf kuralları: import içermez, test/zincir.test.ts ile denenir. Matris okuma ve kullanıcı: onay.ts.

export type Aday = { ad: string; eposta: string };
export type Adim = { seviye: number; rol: string; adaylar: Aday[]; kosullar: string[]; onaylayan?: string; zaman?: string; uyari?: string };
export type Kullanici = { name: string; upn: string };
export type Kosul = { kosul: number; esik?: number };
/** Akışın bir seviyesi. Koşullardan biri sağlanırsa seviye uygulanır. `kisiler`: ilki asıl onaylayan, sonrakiler yedeği (birinin onayı yeter). */
export type Seviye = { rol: string; kosullar: Kosul[]; kisiler: Aday[] };
export type MatrisSatiri = { k3_seviye?: number | null; k3_rol?: string | null; k3_kosul?: number | null; k3_esik?: number | null; k3_onaylayanlar?: string | null; k3_onaylayanad?: string | null; k3_onaylayaneposta?: string | null; k3_pasif?: boolean | null; modifiedon?: string | null };
/** 313000000 = "Her zaman", +1 = "Tutar eşiği" (data.ts ONAY_KOSUL). */
export const HERZAMAN = 313000000, TUTAR = 313000001;

const norm = (s: string) => s.trim().toLocaleLowerCase('tr');
export const isMe = (a: Aday, u: Kullanici) => (!!a.eposta && !!u.upn && norm(a.eposta) === norm(u.upn)) || (!!a.ad && norm(a.ad) === norm(u.name));
const sameName = (x?: string, y?: string) => !!x && !!y && norm(x) === norm(y);
const ayniKisi = (a: Aday, b: Aday) => (a.eposta && b.eposta ? norm(a.eposta) === norm(b.eposta) : !!a.ad && norm(a.ad) === norm(b.ad));

const aday = (a: Partial<Aday> | null | undefined): Aday => ({ ad: String(a?.ad ?? '').trim(), eposta: String(a?.eposta ?? '').trim() });
const dolu = (a: Aday) => !!(a.ad || a.eposta);
const dizi = (json?: string | null): Record<string, unknown>[] => { try { const v = JSON.parse(json ?? ''); return Array.isArray(v) ? v : []; } catch { return []; } };
/** Kayıt bütün akışı mı tutuyor? (Eski kayıtlar tek kuraldır.) */
export const akisMi = (r: MatrisSatiri) => dizi(r.k3_onaylayanlar).some(x => Array.isArray(x?.kisiler));
/** Bir belge tipinin kayıtlarından akış. Belge başına tek kayıt vardır; akış kaydı yoksa eski ayrı kurallar tek akışta birleştirilir: aynı sıradaki kurallar bir seviye olur, bir kuralın sıralı kişileri ardışık seviyeler olur. */
export function akisOku(rows: MatrisSatiri[]): Seviye[] {
  const akis = rows.filter(akisMi).sort((a, b) => String(b.modifiedon ?? '').localeCompare(String(a.modifiedon ?? '')))[0];
  if (akis) return dizi(akis.k3_onaylayanlar).map(x => ({ rol: String(x.rol ?? ''), kosullar: Array.isArray(x.kosullar) && x.kosullar.length ? x.kosullar as Kosul[] : [{ kosul: HERZAMAN }], kisiler: ((x.kisiler ?? []) as Aday[]).map(aday).filter(dolu) }));
  const kurallar = rows.filter(r => !r.k3_pasif), out: Seviye[] = [];
  for (const s of [...new Set(kurallar.map(k => k.k3_seviye ?? 1))].sort((a, b) => a - b)) {
    const ks = kurallar.filter(k => (k.k3_seviye ?? 1) === s).map(k => {
      const xs = dizi(k.k3_onaylayanlar).map(x => aday(x as Partial<Aday>)), tek = aday({ ad: k.k3_onaylayanad ?? '', eposta: k.k3_onaylayaneposta ?? '' });
      return { k, kisiler: (xs.length ? xs : [tek]).filter(dolu) };
    });
    for (let i = 0; i < Math.max(1, ...ks.map(x => x.kisiler.length)); i++) {
      const y: Seviye = { rol: '', kosullar: [], kisiler: [] };
      const bu = ks.filter(x => i === 0 || x.kisiler[i]);
      for (const { k, kisiler } of bu) {
        const c: Kosul = { kosul: k.k3_kosul ?? HERZAMAN, ...(k.k3_kosul === TUTAR ? { esik: k.k3_esik ?? 0 } : {}) };
        if (!y.kosullar.some(z => z.kosul === c.kosul && z.esik === c.esik)) y.kosullar.push(c);
        const a = kisiler[i]; if (a && !y.kisiler.some(z => ayniKisi(z, a))) y.kisiler.push(a);
      }
      if (y.kosullar.some(z => z.kosul === HERZAMAN)) y.kosullar = [{ kosul: HERZAMAN }];
      y.rol = [...new Set(bu.map(x => x.k.k3_rol).filter(Boolean))].join(' / ');
      out.push(y);
    }
  }
  return out;
}
/** Uygulanan seviyelerden onay adımları; numaralar baştan verilir. `uygun` koşulu değerlendirir, `metin` geçmişte ve ekranda görünen yazısını verir. */
export function adimlariKur(akis: Seviye[], uygun: (k: Kosul) => boolean, metin: (k: Kosul) => string): Adim[] {
  return akis.map(s => ({ s, ks: s.kosullar.filter(uygun) })).filter(x => x.ks.length)
    .map(({ s, ks }, i) => ({ seviye: i + 1, rol: s.rol, adaylar: s.kisiler, kosullar: ks.map(metin) }));
}

export const current = (chain: Adim[]) => chain.find(a => !a.onaylayan);
/** Sıradaki adımın onaylayanları, matristeki GÜNCEL e-postalarıyla. Zincir belgede saklanır; matriste adres sonradan değişirse belgedeki kopya eskir.
 * Kişi adıyla bulunur (önce aynı rolde). Matriste artık olmayan kişi belgedeki haliyle kalır: onay yetkisi de zincirdedir. */
export function guncelAdaylar(chain: Adim[], akis: Seviye[]): Aday[] {
  const a = current(chain);
  if (!a) return [];
  const sirali = [...akis.filter(s => s.rol === a.rol), ...akis.filter(s => s.rol !== a.rol)].flatMap(s => s.kisiler);
  return a.adaylar.map(x => sirali.find(k => sameName(k.ad, x.ad) && k.eposta) ?? x);
}
export const done = (chain: Adim[]) => chain.length > 0 && chain.every(a => a.onaylayan);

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
/** `yazi`: belge geçmişine yazılacak cümle. */
export type OnaySonuc = { chain: Adim[]; seviye: number; yazi: string; warn?: string; tamam: boolean };
export function approveStep(chain: Adim[], u: Kullanici, hazirlayan?: string): OnaySonuc {
  const c = check(chain, u, hazirlayan);
  if (c.err) throw new Error(c.err);
  const a = current(chain)!;
  const next = chain.map(x => (x === a ? { ...x, onaylayan: u.name, zaman: new Date().toISOString(), uyari: c.warn } : x));
  return { chain: next, seviye: a.seviye, yazi: `Seviye ${a.seviye} onayı verildi.`, warn: c.warn, tamam: done(next) };
}
/** Admin bekleyen bütün adımları geçer. Yetki onay.ts'de denetlenir. Kimin onayının geçildiği yazılır. */
export function adminGec(chain: Adim[], u: Kullanici, gerekce: string): OnaySonuc {
  const bekleyen = chain.filter(a => !a.onaylayan);
  if (!bekleyen.length) throw new Error('Onay zinciri zaten tamamlandı.');
  if (!u.name) throw new Error('Kullanıcı bilgisi okunamadı; sayfayı yenileyin.');
  if (!gerekce.trim()) throw new Error('Admin gerekçesi zorunlu.');
  const zaman = new Date().toISOString(), uyari = `ADMİN geçişi: ${gerekce.trim()}`;
  return { chain: chain.map(a => (a.onaylayan ? a : { ...a, onaylayan: u.name, zaman, uyari })), seviye: bekleyen[0].seviye, tamam: true,
    yazi: `ADMİN onayı: ${bekleyen.map(a => `seviye ${a.seviye} (${[a.rol, a.adaylar.map(x => x.ad || x.eposta).join(', ')].filter(Boolean).join(', ')})`).join('; ')} beklenmeden geçildi. Gerekçe: ${gerekce.trim()}.` };
}
