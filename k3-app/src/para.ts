// Para birimine göre toplamlar. Saf; test/para.test.ts ile denenir. Birimler hiçbir yerde birbirine çevrilmez veya toplanmaz.

export const PARA = ['TRY', 'EUR', 'USD'];
const TRY = 313000000;
export type Tutar = { para: number; tutar: number };
const yuvarla = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** Kalemleri para birimine göre toplar; sıra, birimin ilk geçtiği kaleme göredir. */
export function topla(kalemler: { para: number; tutar: number }[]): Tutar[] {
  const m = new Map<number, number>();
  for (const k of kalemler) m.set(k.para, yuvarla((m.get(k.para) ?? 0) + k.tutar));
  return [...m].map(([para, tutar]) => ({ para, tutar }));
}
type Kayit = { k3_toplam?: number | null; k3_parabirimi?: number | null; k3_toplamlar?: string | null };
/** Tekliflerin toplamları. `k3_toplamlar` yoksa ya da ilk toplamı `k3_toplam` ile uyuşmuyorsa (asıl uygulamada değiştirilmiş) tek toplam geçerlidir. */
export function toplamlariOku(t: Kayit): Tutar[] {
  const tek = { para: t.k3_parabirimi ?? TRY, tutar: t.k3_toplam ?? 0 };
  try {
    const x = JSON.parse(t.k3_toplamlar ?? '') as Tutar[];
    if (Array.isArray(x) && x.length && x[0].para === tek.para && Math.abs(x[0].tutar - tek.tutar) < 0.01) return x;
  } catch { /* tek toplam */ }
  return [tek];
}
/** Kayda yazılacak alanlar: ana birim, ilk kalemin birimidir. */
export const toplamlariYaz = (ts: Tutar[]) => ({ k3_parabirimi: ts[0]?.para ?? TRY, k3_toplam: ts[0]?.tutar ?? 0, k3_toplamlar: ts.length > 1 ? JSON.stringify(ts) : null });
/** "1.000 TRY · 500 EUR" */
export const tutarMetni = (ts: Tutar[]) => ts.map(t => `${t.tutar.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} ${PARA[t.para - TRY] ?? ''}`).join(' · ');
/** TL eşiği kuralları için: döviz varsa bilinmiyor (null) sayılır ve eşik kuralları ihtiyatla uygulanır. */
export const tlTutari = (ts: Tutar[]) => (ts.every(t => t.para === TRY) ? ts.reduce((a, t) => a + t.tutar, 0) : null);
