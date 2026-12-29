// Teklif formunun saf kuralları (import yok): tarih ve adet kontrolü, değişiklik dökümü, son ret gerekçesi. Testler: test/teklifkural.test.ts
/** Adet tam sayıdır: "2,5" ve belirsiz "1.250" reddedilir. */
export const adetHatasi = (s: string, satir: number): string | undefined =>
  !s.trim() ? `Satır ${satir}: miktar zorunlu` : !/^\d+$/.test(s.trim()) ? `Satır ${satir}: miktar tam sayı olmalı (nokta veya virgül kullanmayın)` : Number(s) <= 0 ? `Satır ${satir}: miktar 0'dan büyük olmalı` : undefined;

/** Geçerlilik ve sevkiyat terminleri geçmişte olamaz. */
export function tarihHatalari(gecerlilik: string | undefined, kalemler: { satir: number; termin?: string }[], bugun: string): string[] {
  return [
    ...(gecerlilik && gecerlilik < bugun ? ['Geçerlilik tarihi geçmişte olamaz'] : []),
    ...kalemler.filter(k => k.termin && k.termin < bugun).map(k => `Satır ${k.satir}: sevkiyat termini geçmişte olamaz`),
  ];
}

export type Ozet = { bas: Record<string, string>; kalemler: { satir: number; alan: Record<string, string> }[] };
const alanFarki = (e: Record<string, string>, y: Record<string, string>) => Object.keys({ ...e, ...y }).filter(k => (e[k] ?? '') !== (y[k] ?? '')).map(k => `${k} ${e[k] || '—'} → ${y[k] || '—'}`);
/** İki kayıt arasındaki farkın geçmiş satırı; fark yoksa boş. */
export function teklifFarki(eski: Ozet, yeni: Ozet): string {
  const out = alanFarki(eski.bas, yeni.bas);
  const e = new Map(eski.kalemler.map(k => [k.satir, k.alan])), y = new Map(yeni.kalemler.map(k => [k.satir, k.alan]));
  for (const [s, a] of y) { const x = e.get(s); if (!x) out.push(`satır ${s} eklendi`); else { const f = alanFarki(x, a); if (f.length) out.push(`satır ${s}: ${f.join(', ')}`); } }
  for (const s of e.keys()) if (!y.has(s)) out.push(`satır ${s} silindi`);
  return out.join('; ');
}

const RET = 'Reddedildi, düzeltme için taslağa döndü: ';
/** Taslaktaki teklifin son ret gerekçesi. Ret sonrasında yeniden onaya gönderildiyse boş. */
export function sonRet(gecmis?: string): string | undefined {
  const xs = (gecmis ?? '').split('\n'), i = xs.reduce((a, x, k) => (x.includes(RET) ? k : a), -1);
  return i < 0 || xs.slice(i + 1).some(x => x.includes('Onaya gönderildi')) ? undefined : xs[i].slice(xs[i].indexOf(RET) + RET.length);
}
