// Parti ve kür çevrimi kuralları: saf fonksiyonlar, Dataverse ve import yok. Testler: test/planlama.test.ts
// Tasarım: docs/superpowers/specs/2026-12-27-planlama-ayirma-parti-design.md §5.6

/** Bir sipariş kalemine açılmış iş emri. `durum`: ISEMRI_DURUM sırası (0 Taslak … 4 Üretim tamamlandı, 5 Kapandı, 6 İptal). */
export type Parti = { id: string; no: number; adet: number; durum: number };
const IPTAL = 6;
const gecerli = (ps: Parti[]) => ps.filter(p => p.durum !== IPTAL);

/** Henüz iş emri açılmamış adet. */
export const acikAdet = (miktar: number, ps: Parti[]) => Math.max(0, miktar - gecerli(ps).reduce((a, p) => a + p.adet, 0));
/** İptal edilen partinin numarası yeniden verilmez. */
export const yeniPartiNo = (ps: Parti[]) => Math.max(0, ...ps.map(p => p.no)) + 1;

export function adetHatasi(miktar: number, ps: Parti[], adet: number): string | null {
  if (!Number.isInteger(adet) || adet < 1) return 'Partinin adedi 1 veya daha büyük bir tam sayı olmalı.';
  const kalan = acikAdet(miktar, ps);
  if (!kalan) return `Bu sipariş kaleminin tamamı (${miktar} adet) için iş emri açılmış.`;
  return adet > kalan ? `Sipariş ${miktar} adet, açılmış partiler ${miktar - kalan} adet. Bu parti en çok ${kalan} adet olabilir.` : null;
}

/** Partiye verilecek ürün ID'leri: boştakilerin en küçüğünden, `ilk` verilirse ondan başlayarak. */
export function urunSec<T extends { kod: string }>(bos: T[], adet: number, ilk?: string): T[] {
  const s = [...bos].sort((a, b) => a.kod.localeCompare(b.kod));
  const i = ilk ? s.findIndex(x => x.kod === ilk) : 0;
  if (i < 0) throw new Error(`${ilk} boşta değil; başka bir iş emrine bağlı olabilir.`);
  const r = s.slice(i, i + adet);
  if (r.length < adet) throw new Error(`${adet} ürün ID gerekli, ${ilk ? `${ilk} ve sonrasında` : 'kalemde'} yalnız ${r.length} ürün ID boşta.`);
  return r;
}

export function bolmeHatasi(p: { durum: number; adet: number; yeni: number; baslayan: boolean; tuketim: boolean }): string | null {
  if (p.durum > 1) return 'Yalnız üretimi başlamamış iş emri bölünür.';
  if (p.baslayan) return 'İş emrinde başlamış adım var; bölünemez.';
  if (p.tuketim) return 'İş emrinde malzeme kullanılmış; bölünemez.';
  if (p.adet < 2) return `${p.adet} adetlik iş emri bölünemez.`;
  return !Number.isInteger(p.yeni) || p.yeni < 1 || p.yeni >= p.adet ? `Yeni partinin adedi 1 ile ${p.adet - 1} arasında tam sayı olmalı.` : null;
}

/** "10 adet: 6 üretimde, 4 iş emri açılmadı" */
export function partiOzeti(miktar: number, ps: Parti[]): string {
  const say = (...d: number[]) => ps.filter(p => d.includes(p.durum)).reduce((a, p) => a + p.adet, 0);
  const parca: [number, string][] = [[say(4, 5), 'üretimi tamamlandı'], [say(2), 'üretimde'], [say(3), 'beklemede (HOLD)'], [say(1), 'üretime serbest'], [say(0), 'G2 bekliyor'], [acikAdet(miktar, ps), 'iş emri açılmadı']];
  return `${miktar} adet: ${parca.filter(([n]) => n > 0).map(([n, t]) => `${n} ${t}`).join(', ')}`;
}

/** İlk parça onayını (G3) yapması gereken önceki parti. Sıra bu partideyse null. Kapanmış veya iptal parti sırayı devreder. */
export function faiSirasi(ps: Parti[], id: string): Parti | null {
  const ilk = ps.filter(p => p.durum < 4).sort((a, b) => a.no - b.no)[0];
  return ilk && ilk.id !== id ? ilk : null;
}

/** Hiçbir kür çevrimine girmemiş ürünler. Ürün satırı olmayan (eski) çevrim iş emrinin bütün ürünlerini kapsar. */
export function kurDisi(urunler: { id: string; kod: string; hurda: boolean }[], cevrimler: { urunler?: string[] }[]): string[] {
  if (cevrimler.some(c => !c.urunler)) return [];
  const giren = new Set(cevrimler.flatMap(c => c.urunler!));
  return urunler.filter(u => !u.hurda && !giren.has(u.id)).map(u => u.kod);
}

/** İş emri kaydından parti. Numarası olmayan eski iş emri 1 sayılır: o dönemde kaleme tek iş emri açılırdı. */
export const partiOf = (ie: Record<string, unknown>): Parti => ({ id: String(ie.k3_isemriid ?? ''), no: Number(ie.k3_partino ?? 1), adet: Number(ie.k3_planlanan ?? 0), durum: Number(ie.k3_durum ?? 313000000) - 313000000 });
