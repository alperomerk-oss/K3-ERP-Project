// Onay zincirinin saf kuralları: import içermez, test/zincir.test.ts ile denenir. Matris okuma ve kullanıcı: onay.ts.

export type Aday = { ad: string; eposta: string };
export type Adim = { seviye: number; rol: string; adaylar: Aday[]; kosullar: string[]; onaylayan?: string; zaman?: string; uyari?: string };
export type Kullanici = { name: string; upn: string };
/** `sira`: aynı belgede kuralların uygulanma sırası. `onaylayanlar`: hepsi, yazıldıkları sırayla onaylar. */
export type Kural = { sira: number; rol: string; onaylayanlar: Aday[]; kosul: string };

const norm = (s: string) => s.trim().toLocaleLowerCase('tr');
export const isMe = (a: Aday, u: Kullanici) => (!!a.eposta && !!u.upn && norm(a.eposta) === norm(u.upn)) || (!!a.ad && norm(a.ad) === norm(u.name));
const sameName = (x?: string, y?: string) => !!x && !!y && norm(x) === norm(y);
const ayniKisi = (a: Aday, b: Aday) => (a.eposta && b.eposta ? norm(a.eposta) === norm(b.eposta) : !!a.ad && norm(a.ad) === norm(b.ad));

/** Kayıttaki onaylayan listesi. Liste yoksa (eski kural) tek kişilik ad / e-posta kolonları okunur. Bu kolonlar ilk onaylayanı tutar; asıl uygulamada değiştirilmişse onlar geçerlidir. */
export function onaylayanlarOku(json?: string | null, ad?: string | null, eposta?: string | null): Aday[] {
  let xs: Aday[] = [];
  try { const v = json ? JSON.parse(json) : []; if (Array.isArray(v)) xs = v.map(a => ({ ad: String(a?.ad ?? ''), eposta: String(a?.eposta ?? '') })); } catch { xs = []; }
  const ilk = { ad: ad ?? '', eposta: eposta ?? '' };
  xs = xs.length ? [ilk, ...xs.slice(1)] : [ilk];
  return xs.filter(a => a.ad.trim() || a.eposta.trim());
}

/** Uygulanan kurallardan sıralı adımlar. Aynı sıradaki kurallar birbirinin yedeğidir: adımda ikisinden biri onaylar. Bir kuralın kendi kişilerinin hepsi sırayla onaylar. */
export function adimlariKur(kurallar: Kural[]): Adim[] {
  const out: Adim[] = [];
  for (const s of [...new Set(kurallar.map(k => k.sira))].sort((a, b) => a - b)) {
    const ks = kurallar.filter(k => k.sira === s);
    const rol = [...new Set(ks.map(k => k.rol).filter(Boolean))].join(' / '), kosullar = [...new Set(ks.map(k => k.kosul))];
    for (let i = 0; i < Math.max(1, ...ks.map(k => k.onaylayanlar.length)); i++) {
      const adaylar: Aday[] = [];
      for (const k of ks) { const a = k.onaylayanlar[i]; if (a && !adaylar.some(x => ayniKisi(x, a))) adaylar.push(a); }
      out.push({ seviye: out.length + 1, rol, adaylar, kosullar });
    }
  }
  return out;
}

export const current = (chain: Adim[]) => chain.find(a => !a.onaylayan);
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
