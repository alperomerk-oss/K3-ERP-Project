// Teklifin ana para birimi, kur çevrimi ve toplam. Saf; test/para.test.ts ile denenir. Kuru okuyan: kur.ts.
// Kurlar her zaman "1 birim döviz kaç TL" olarak saklanır; EUR → USD çevrimi TL üzerinden yapılır.

export const PARA = ['TRY', 'EUR', 'USD'];
export const TRY = 313000000;
export type Tutar = { para: number; tutar: number };
export type TlKur = { tarih: string; kaynak: string; tl: Record<number, number> };
/** Teklifte saklanan kur. `cevrim`: toplamda gerçekten kullanılan dövizler (boşsa kur yalnız onay eşiği içindir). */
export type Kur = TlKur & { cevrim: number[] };
const yuvarla = (n: number, h = 2) => { const k = 10 ** h; return Math.round((n + Number.EPSILON) * k) / k; };
const ad = (p: number) => PARA[p - TRY] ?? '';
const tlKuru = (tl: Record<number, number>, p: number) => (p === TRY ? 1 : tl[p] > 0 ? tl[p] : null);

/** Listelerde: teklif toplamlarını ana para birimine göre toplar. Farklı ana birimler birbirine eklenmez. */
export function topla(ts: Tutar[]): Tutar[] {
  const m = new Map<number, number>();
  for (const k of ts) m.set(k.para, yuvarla((m.get(k.para) ?? 0) + k.tutar, 3));
  return [...m].map(([para, tutar]) => ({ para, tutar }));
}
/** Toplam için TL kuru gereken dövizler. Bütün kalemler ana birimdeyse boştur. */
export function gerekliKurlar(paralar: number[], ana: number): number[] {
  return paralar.some(p => p !== ana) ? [...new Set([ana, ...paralar])].filter(p => p !== TRY).sort((a, b) => a - b) : [];
}
/** Kalem tutarı ana birimde (kuruşa yuvarlanır, böylece görünen tutarların toplamı genel toplamı verir). Kur yoksa null. */
export function anaTutar(t: Tutar, ana: number, tl: Record<number, number>): number | null {
  if (t.para === ana) return yuvarla(t.tutar);
  const a = tlKuru(tl, t.para), b = tlKuru(tl, ana);
  return a && b ? yuvarla(t.tutar * a / b) : null;
}
/** Genel toplam ana birimde. `eksik`: kuru bilinmediği için toplama girmeyen kalem var. */
export function genelToplam(ks: Tutar[], ana: number, tl: Record<number, number>): { toplam: number; eksik: boolean } {
  const xs = ks.map(k => anaTutar(k, ana, tl));
  return { toplam: yuvarla(xs.reduce<number>((a, x) => a + (x ?? 0), 0)), eksik: xs.includes(null) };
}
type Kayit = { k3_toplam?: number | null; k3_parabirimi?: number | null; k3_kurlar?: string | null };
export const toplamOku = (t: Kayit): Tutar => ({ para: t.k3_parabirimi ?? TRY, tutar: t.k3_toplam ?? 0 });
export function kurOku(t: Kayit): Kur | null {
  try { const k = JSON.parse(t.k3_kurlar ?? ''); return k?.tl && Array.isArray(k.cevrim) ? k : null; } catch { return null; }
}
/** "1.000 TRY · 500 EUR" */
export const tutarMetni = (ts: Tutar[]) => ts.map(t => `${t.tutar.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} ${ad(t.para)}`).join(' · ');
/** "1 EUR = 54,983 TRY (TCMB döviz satış, 25.12.2026)"; kur çevrimi yapılmadıysa boş. */
export function kurMetni(k: Kur | null): string {
  if (!k?.cevrim.length) return '';
  return `${k.cevrim.map(p => `1 ${ad(p)} = ${(k.tl[p] ?? 0).toLocaleString('tr-TR', { maximumFractionDigits: 5 })} TRY`).join(' · ')} (${k.kaynak}, ${k.tarih.split('-').reverse().join('.')})`;
}
/** Onay matrisindeki TL eşikleri için. Dövizli teklifte kur bilinmiyorsa null; eşik koşulları o zaman ihtiyatla uygulanır. */
export function tlTutari(t: Kayit): number | null {
  const x = toplamOku(t);
  return x.para === TRY ? x.tutar : anaTutar(x, TRY, kurOku(t)?.tl ?? {});
}
