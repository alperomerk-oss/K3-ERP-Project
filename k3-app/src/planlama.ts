// Parti, kür çevrimi, ihtiyaç dağıtımı ve ayırma kuralları: saf fonksiyonlar, Dataverse yok. Testler: test/planlama.test.ts, test/dagitim.test.ts
// Tasarım: docs/superpowers/specs/2026-12-27-planlama-ayirma-parti-design.md §5.2–5.6
import { akislar, uygunLot, yuvarla, type Gerek, type Lot } from './ihtiyac.ts';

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

// ================================================================ ihtiyacın işlere dağıtılması (§5.2)
/** `satir`: iş emri malzeme satırı (iş emrine BOM alınmışsa). */
export type IsGerek = Gerek & { satir?: string };
/** İhtiyaç sahibi: iş emri açılmış parti veya sipariş kaleminin iş emri açılmamış adedi. `min`: minimum stok; en son sırada, bugünkü lot tarihiyle hesaplanır. `oncelik`: 0–3 = P1–P4. */
export type Is = { id: string; ad: string; bas: string; bit?: string; oncelik: number; termin?: string; sipno: string; gerek: IsGerek[]; ayrilan?: Ayrilan[]; ayirmaZaman?: string; min?: boolean };
export type Ayrilan = { satir?: string; malzeme: string; miktar: number };
/** Stokta olmayan miktarın kaynağı. saHazir: tedarikçiye gönderilmemiş SA · onayli: SA'ya dönmemiş talep · taslak: hazırlanan talep. */
export type Yol = { malzeme: string; miktar: number; tur: 'kabul' | 'sa' | 'saHazir' | 'onayli' | 'taslak'; tarih?: string; no?: string };
export type YolNotu = Yol & { kapsar: boolean };
/** `yolda`: başlangıca yetişen miktar · `alinacak`: eksiğin, hiçbir talep veya siparişte olmayan kısmı. */
export type DagSatir = IsGerek & { ayrilan: number; stok: number; stokAkis: Map<string, number>; yolda: number; eksik: number; alinacak: number; notlar: YolNotu[] };
export type IsSonuc = { satirlar: DagSatir[]; karsiliksiz: { malzeme: string; miktar: number }[] };

const buyuk = (a: string, b: string) => (a > b ? a : b);
const topla = (m: Map<string, number>) => yuvarla([...m.values()].reduce((a, n) => a + n, 0));
const sira = (a: Is, b: Is) => Number(!!a.min) - Number(!!b.min) || a.bas.localeCompare(b.bas) || a.oncelik - b.oncelik || (a.termin ?? '9').localeCompare(b.termin ?? '9') || a.sipno.localeCompare(b.sipno) || a.ad.localeCompare(b.ad);

/**
 * Stoğu ve yoldaki miktarı işlere sırayla dağıtır; hiçbir miktar iki işe sayılmaz. Önce ayrılmış miktarlar (ayırma sırasıyla), sonra başlangıç tarihine göre diğer ihtiyaç.
 * Lot, SKT'si işin planlanan bitişinden (yoksa başlangıcından) önce doluyorsa o iş için sayılmaz; uygun lotlardan SKT'si yakın olan önce kullanılır.
 * `one`: bu iş sıranın başına alınır (G2 kontrolü).
 */
export function dagitim(p: { isler: Is[]; lotlar: Lot[]; yol: Yol[]; bugun: string; one?: string }): Map<string, IsSonuc> {
  const fefo = (a: Lot, b: Lot) => (a.skt ?? '9').localeCompare(b.skt ?? '9') || a.kabul.localeCompare(b.kabul);
  const stok = p.lotlar.filter(l => uygunLot(l, p.bugun)).map(l => ({ ...l })).sort(fefo);
  const bekleyen = p.lotlar.filter(l => l.durum === 'bekle' && l.stok > 0).map(l => ({ ...l })).sort(fefo);
  const yol = p.yol.filter(y => y.miktar > 0).map(y => ({ ...y })).sort((a, b) => (a.tarih ?? '9').localeCompare(b.tarih ?? '9'));
  const gun = (i: Is) => i.min ? p.bugun : buyuk(p.bugun, buyuk(i.bas, i.bit ?? ''));
  const tarihli = (ls: Lot[], i: Is) => ls.filter(l => l.stok > 0 && (!l.skt || l.skt >= gun(i)));
  const havuz = (xs: { malzeme: string; miktar: number }[]) => { const m = new Map<string, number>(); xs.forEach(x => m.set(x.malzeme, yuvarla((m.get(x.malzeme) ?? 0) + x.miktar))); return m; };
  const lotHavuz = (ls: Lot[]) => havuz(ls.map(l => ({ malzeme: l.malzeme, miktar: l.stok })));
  const lottan = (ls: Lot[], mz: string, n: number) => { let k = n; for (const l of ls) { if (k <= 0) break; if (l.malzeme !== mz) continue; const v = Math.min(k, l.stok); l.stok = yuvarla(l.stok - v); k = yuvarla(k - v); } return yuvarla(n - k); };

  const r = new Map<string, IsSonuc>(p.isler.map(i => [i.id, { karsiliksiz: [], satirlar: i.gerek.map(g => ({ ...g, ayrilan: 0, stok: 0, stokAkis: new Map(), yolda: 0, eksik: 0, alinacak: 0, notlar: [] })) }]));
  for (const i of p.isler.filter(x => x.ayrilan?.length).sort((a, b) => (a.ayirmaZaman ?? '').localeCompare(b.ayirmaZaman ?? '') || sira(a, b))) {
    const s = r.get(i.id)!;
    for (const a of i.ayrilan!) {
      const n = lottan(tarihli(stok, i), a.malzeme, a.miktar), g = s.satirlar.find(x => (a.satir ? x.satir === a.satir : x.malzeme === a.malzeme || x.alternatif.includes(a.malzeme)));
      if (g) g.ayrilan = yuvarla(g.ayrilan + n);
      if (n < a.miktar) s.karsiliksiz.push({ malzeme: a.malzeme, miktar: yuvarla(a.miktar - n) });
    }
  }
  for (const i of [...p.isler].sort((a, b) => Number(b.id === p.one) - Number(a.id === p.one) || sira(a, b))) {
    const xs = r.get(i.id)!.satirlar, acik = () => xs.map(x => Math.max(0, yuvarla(x.miktar - x.ayrilan - x.stok - x.yolda)));
    const uygun = tarihli(stok, i);
    akislar(xs, acik(), lotHavuz(uygun)).forEach((akis, n) => { akis.forEach((v, mz) => lottan(uygun, mz, v)); xs[n].stokAkis = akis; xs[n].stok = topla(akis); });

    const gelen = tarihli(bekleyen, i), zamaninda = yol.filter(y => y.tur === 'sa' && y.tarih && y.tarih <= i.bas);
    const h = lotHavuz(gelen); havuz(zamaninda).forEach((v, mz) => h.set(mz, yuvarla((h.get(mz) ?? 0) + v)));
    const yoldan = (ys: Yol[], mz: string, n: number, kapsar: boolean, not: YolNotu[]) => { let k = n; for (const y of ys) { if (k <= 0) break; if (y.malzeme !== mz || y.miktar <= 0) continue; const v = Math.min(k, y.miktar); y.miktar = yuvarla(y.miktar - v); k = yuvarla(k - v); not.push({ ...y, miktar: v, kapsar }); } };
    akislar(xs, acik(), h).forEach((akis, n) => {
      akis.forEach((v, mz) => { const l = lottan(gelen, mz, v); if (l) xs[n].notlar.push({ malzeme: mz, miktar: l, tur: 'kabul', kapsar: true }); yoldan(zamaninda, mz, yuvarla(v - l), true, xs[n].notlar); });
      xs[n].yolda = topla(akis);
    });
    const eksik = acik(), kalanYol = yol.filter(y => y.miktar > 0);
    akislar(xs, eksik, havuz(kalanYol)).forEach((akis, n) => { akis.forEach((v, mz) => yoldan(kalanYol, mz, v, false, xs[n].notlar)); xs[n].eksik = eksik[n]; xs[n].alinacak = yuvarla(eksik[n] - topla(akis)); });
  }
  return r;
}

export type Etki = { is: Is; malzeme: string; once: number; sonra: number };
/** İki dağıtım arasında eksiği artan işler (sıra düzeninde). */
export function etki(once: Map<string, IsSonuc>, sonra: Map<string, IsSonuc>, isler: Is[]): Etki[] {
  const eksik = (m: Map<string, IsSonuc>, id: string) => { const t = new Map<string, number>(); m.get(id)?.satirlar.forEach(s => t.set(s.malzeme, yuvarla((t.get(s.malzeme) ?? 0) + s.eksik))); return t; };
  return [...isler].sort(sira).flatMap(i => { const a = eksik(once, i.id); return [...eksik(sonra, i.id)].filter(([mz, n]) => n > (a.get(mz) ?? 0)).map(([malzeme, n]) => ({ is: i, malzeme, once: a.get(malzeme) ?? 0, sonra: n })); });
}

// ================================================================ malzeme planı ve talep önerisi (§5.7)
const SONSUZ = '9999-12-31';
/**
 * `yolda`: kabul bekleyen lot ve tedarikçiye gönderilmiş SA · `talepte`: talepler ve gönderilmemiş SA · `oneri`: hiçbir talepte veya siparişte olmayan eksik, minimum stok dahil.
 * `tarih`: ihtiyaç tarihi, bilinmiyorsa boş · `minKalan`: işlerden sonra minimuma kalan stok · `gec`: başlangıca yetişmeyen SA. İşler sıra düzenindedir; son satır minimum stok olabilir.
 */
export type PlanSatir = { malzeme: string; pasif: boolean; ihtiyac: number; stok: number; ayrilan: number; serbest: number; yolda: number; talepte: number; eksik: number; oneri: number; min: number; minKalan: number; minAlti: boolean;
  tarih?: string; ilkEksik?: string; kritik: boolean; gec: YolNotu[]; isler: { is: Is; satir: DagSatir }[] };
export type Karsiliksiz = { is: Is; malzeme: string; miktar: number };
/** Malzeme başına durum. Minimum stok, sıranın sonundaki bir iş gibi dağıtılır; bu yüzden öneri işlerin eksiğiyle aynı hesaptan çıkar. */
export function malzemePlani<T extends Is>(p: { isler: T[]; lotlar: Lot[]; yol: Yol[]; kartlar: { id: string; min?: number; pasif?: boolean }[]; bugun: string }): { satirlar: PlanSatir[]; karsiliksiz: Karsiliksiz[] } {
  const minler = p.kartlar.filter(k => !k.pasif && (k.min ?? 0) > 0).map((k): Is => ({ id: `min:${k.id}`, ad: 'Minimum stok', bas: SONSUZ, oncelik: 3, sipno: '', min: true, gerek: [{ malzeme: k.id, alternatif: [], miktar: k.min!, kritik: false }] }));
  const isler = [...p.isler, ...minler].sort(sira), r = dagitim({ isler, lotlar: p.lotlar, yol: p.yol, bugun: p.bugun });
  const karsiliksiz = p.isler.flatMap(is => r.get(is.id)!.karsiliksiz.map(k => ({ is, ...k })));
  const top = (xs: number[]) => yuvarla(xs.reduce((a, n) => a + n, 0));
  const satirlar = p.kartlar.map((k): PlanSatir => {
    const hepsi = isler.flatMap(i => r.get(i.id)!.satirlar.filter(s => s.malzeme === k.id && s.miktar > 0).map(satir => ({ is: i, satir })));
    const gercek = hepsi.filter(x => !x.is.min), m = hepsi.find(x => x.is.min)?.satir, min = m?.miktar ?? 0;
    const lotlar = p.lotlar.filter(l => l.malzeme === k.id), yol = p.yol.filter(y => y.malzeme === k.id && y.miktar > 0);
    const stok = top(lotlar.filter(l => uygunLot(l, p.bugun)).map(l => l.stok));
    const ayrilan = yuvarla(top(p.isler.flatMap(i => (i.ayrilan ?? []).filter(a => a.malzeme === k.id).map(a => a.miktar))) - top(karsiliksiz.filter(x => x.malzeme === k.id).map(x => x.miktar)));
    const alan = gercek.filter(x => x.satir.alinacak > 0).map(x => x.is.bas).sort()[0] ?? (m?.alinacak ? p.bugun : undefined);
    return { malzeme: k.id, pasif: !!k.pasif, ihtiyac: top(gercek.map(x => x.satir.miktar)), stok, ayrilan, serbest: yuvarla(stok - ayrilan),
      yolda: top([...lotlar.filter(l => l.durum === 'bekle' && l.stok > 0).map(l => l.stok), ...yol.filter(y => y.tur === 'sa').map(y => y.miktar)]), talepte: top(yol.filter(y => y.tur !== 'sa').map(y => y.miktar)),
      eksik: top(gercek.map(x => x.satir.eksik)), oneri: top(hepsi.map(x => x.satir.alinacak)), min, minKalan: m?.stok ?? 0, minAlti: min > 0 && m!.stok < min,
      tarih: !alan || alan === SONSUZ ? undefined : buyuk(alan, p.bugun), ilkEksik: gercek.filter(x => x.satir.eksik > 0 && x.is.bas !== SONSUZ).map(x => x.is.bas).sort()[0], kritik: gercek.some(x => x.satir.kritik),
      gec: gercek.flatMap(x => x.satir.notlar.filter(n => n.tur === 'sa' && !n.kapsar)), isler: hepsi };
  }).filter(s => s.ihtiyac || s.min || s.stok || s.yolda || s.talepte);
  return { satirlar, karsiliksiz };
}

// ================================================================ ayırma (§5.3–5.5)
/** Ayrılanın kullanılmamış kısmı. Satırda ayrılandan başka malzeme (ya da fazlası) kullanıldıysa satırın diğer ayırmasından düşülür. */
export function kalanAyirma(ayrilan: Ayrilan[], tuketim: Ayrilan[]): Ayrilan[] {
  const k = ayrilan.map(a => ({ ...a })), kul = tuketim.map(t => ({ ...t }));
  for (const ayni of [true, false]) for (const t of kul) for (const a of k) {
    if (a.satir !== t.satir || (ayni && a.malzeme !== t.malzeme)) continue;
    const v = Math.min(a.miktar, t.miktar); a.miktar = yuvarla(a.miktar - v); t.miktar = yuvarla(t.miktar - v);
  }
  return k;
}
/** Kendi ayırmasından fazlası yalnız serbest stoktan kullanılır. `diger`: başka partilere ayrılmış kalan miktar. */
export function tuketimSiniri(p: { miktar: number; kendi: number; diger: number; stok: number }): string | null {
  const enCok = yuvarla(p.kendi + Math.max(0, p.stok - p.diger - p.kendi));
  return p.miktar <= enCok ? null : `Bu malzemenin kalan stoğu başka iş emirlerine ayrılmış; bu iş emrinde en çok ${enCok.toLocaleString('tr-TR', { maximumFractionDigits: 3 })} kullanılabilir.`;
}
export function aktarmaHatasi(p: { durum: number; g2: boolean; baslayan: boolean; tuketim: boolean; gerekce: string }): string | null {
  if (!p.g2) return 'Kaynak iş emrinin G2 onayı yok; ayrılmış malzemesi de yok.';
  if (p.durum !== 1 || p.baslayan || p.tuketim) return 'Kaynak iş emrinin üretimi başlamış; malzemesi aktarılamaz.';
  return p.gerekce.trim() ? null : 'Aktarma için gerekçe yazılmalı.';
}
