// Malzeme ihtiyacı: saf hesap ve kontrol kuralları (QP-MFG-004 §7, QP-LOG-001 §8). Dataverse'e dokunmaz, import içermez; test/ihtiyac.test.ts ile denenir.

/** BOM satırı ya da iş emrindeki kopyası. `miktar`: parça başına, malzemenin temel biriminde. */
export type Satir = { id: string; satir: number; malzeme: string; miktar: number; fire: number; adetBirim: boolean; operasyon?: string; kritik: boolean; alternatif: string[]; planlanan?: number };
export type Lot = { id: string; no: string; malzeme: string; durum: 'kabul' | 'bekle' | 'diger'; skt?: string; outDk: number; limitDk: number; kabul: string; stok: number };
export type Gerek = { malzeme: string; alternatif: string[]; miktar: number; kritik: boolean };
export type IhtiyacSatiri = Gerek & { kullanilabilir: number; gelecek: number; eksik: number; lotlar: string[] };

/** Dataverse ondalıkları 3 hane tutar; kayan nokta artıkları da burada temizlenir. */
export const yuvarla = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
/** "1,20", "1.20" ve "1.200,5" okur; geçersizse NaN. */
export const sayi = (s: string): number => {
  const t = s.trim();
  if (!t) return NaN;
  return Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
};
const duz = (s?: string) => (s ?? '').trim().toUpperCase();
export const parcaAnahtari = (musteriKod: string, parcaNo: string, rev?: string) => `${duz(musteriKod)}|${duz(parcaNo)}|${duz(rev) || '-'}`;

export function planla(s: Satir, adet: number): number {
  const x = yuvarla(adet * s.miktar * (1 + s.fire / 100));
  return s.adetBirim ? Math.ceil(x) : x;
}

/** Kalemlerin ihtiyacını malzeme başına toplar. */
export function gerekler(xs: { satirlar: Satir[]; adet: number }[]): Gerek[] {
  const m = new Map<string, Gerek>();
  for (const x of xs) for (const s of x.satirlar) {
    const g = m.get(s.malzeme) ?? { malzeme: s.malzeme, alternatif: [], miktar: 0, kritik: false };
    m.set(s.malzeme, { ...g, miktar: yuvarla(g.miktar + planla(s, x.adet)), kritik: g.kritik || s.kritik, alternatif: [...new Set([...g.alternatif, ...s.alternatif])] });
  }
  return [...m.values()];
}

export const uygunLot = (l: Lot, bugun: string) => l.durum === 'kabul' && l.stok > 0 && (!l.skt || l.skt >= bugun) && !(l.limitDk > 0 && l.outDk >= l.limitDk);

/** Havuzdaki miktarı önce ana malzemesine, sonra muadil olarak kalan eksiklere dağıtır; hiçbir miktar iki kez sayılmaz. */
function dagit(g: Gerek[], acik: number[], havuz: Map<string, number>): number[] {
  const ayrilan = g.map(() => 0);
  const al = (i: number, mz: string) => {
    const n = Math.min(acik[i], havuz.get(mz) ?? 0);
    if (n <= 0) return;
    acik[i] = yuvarla(acik[i] - n); ayrilan[i] = yuvarla(ayrilan[i] + n); havuz.set(mz, yuvarla(havuz.get(mz)! - n));
  };
  g.forEach((x, i) => al(i, x.malzeme));
  g.forEach((x, i) => x.alternatif.filter(a => a !== x.malzeme).forEach(a => al(i, a)));
  return g.map((x, i) => yuvarla(ayrilan[i] + (havuz.get(x.malzeme) ?? 0))); // artan stok da görünsün
}

export function ihtiyacHesapla(g: Gerek[], lotlar: Lot[], gelecek: Map<string, number>, bugun: string): IhtiyacSatiri[] {
  const stok = new Map<string, number>(), yol = new Map(gelecek);
  const ekle = (m: Map<string, number>, l: Lot) => m.set(l.malzeme, yuvarla((m.get(l.malzeme) ?? 0) + l.stok));
  const uygun = lotlar.filter(l => uygunLot(l, bugun));
  uygun.forEach(l => ekle(stok, l));
  lotlar.filter(l => l.durum === 'bekle' && l.stok > 0).forEach(l => ekle(yol, l));
  const acik = g.map(x => x.miktar);
  const kullanilabilir = dagit(g, acik, stok);
  const gel = dagit(g, acik, yol);
  return g.map((x, i) => ({
    ...x, kullanilabilir: kullanilabilir[i], gelecek: gel[i], eksik: acik[i],
    lotlar: uygun.filter(l => l.malzeme === x.malzeme || x.alternatif.includes(l.malzeme)).map(l => l.no),
  }));
}

/** BOM onaya gitmeden önceki kontroller. `birim`: malzeme id → birim kodu. */
export function bomHatalari(s: Satir[], birim: Map<string, number>): string[] {
  if (!s.length) return ['En az bir satır ekleyin.'];
  const e: string[] = [];
  const gorulen = new Set<string>();
  for (const x of s) {
    const p = `Satır ${x.satir}`;
    if (!x.malzeme) { e.push(`${p}: malzeme seçin.`); continue; }
    if (!(x.miktar > 0)) e.push(`${p}: parça başına miktar 0'dan büyük olmalı.`);
    else if (Math.abs(x.miktar * 1000 - Math.round(x.miktar * 1000)) > 1e-6) e.push(`${p}: miktar en çok 3 ondalık olabilir; daha küçük birim kullanın.`);
    if (!(x.fire >= 0 && x.fire <= 100)) e.push(`${p}: fire %0–100 arası olmalı.`);
    const k = `${x.malzeme}|${x.operasyon ?? ''}`;
    if (gorulen.has(k)) e.push(`${p}: aynı malzeme bu operasyonda tekrar ediyor.`);
    gorulen.add(k);
    if (x.alternatif.some(a => birim.get(a) !== birim.get(x.malzeme))) e.push(`${p}: muadilin birimi ana malzemeyle aynı olmalı.`);
  }
  return e;
}

export type TuketimSonucu = { satir?: Satir; engel: string[]; gerekceIster: string[]; uyari: string[] };
export function tuketimKontrol(p: { satirlar: Satir[]; kullanilan: Map<string, number>; lot: Lot; lotlar: Lot[]; miktar: number; operasyon?: string; bugun: string }): TuketimSonucu {
  const r: TuketimSonucu = { engel: [], gerekceIster: [], uyari: [] };
  const opUyar = (s: Satir) => (!!s.operasyon && s.operasyon === p.operasyon ? 0 : 1);
  const s = p.satirlar.filter(x => x.malzeme === p.lot.malzeme || x.alternatif.includes(p.lot.malzeme)).sort((a, b) => opUyar(a) - opUyar(b) || a.satir - b.satir)[0];
  if (!s) { r.engel.push('Bu malzeme iş emrinin malzeme listesinde yok; kullanılamaz.'); return r; }
  r.satir = s;
  const toplam = yuvarla((p.kullanilan.get(s.id) ?? 0) + p.miktar);
  if (s.planlanan != null && toplam > s.planlanan) r.gerekceIster.push(`Planlanan miktar aşılıyor: toplam ${toplam}, planlanan ${s.planlanan}.`);
  const eski = p.lotlar.filter(l => l.id !== p.lot.id && l.malzeme === p.lot.malzeme && uygunLot(l, p.bugun) && l.kabul < p.lot.kabul).sort((a, b) => a.kabul.localeCompare(b.kabul))[0];
  if (eski) r.gerekceIster.push(`FIFO: daha önce kabul edilen ${eski.no} lotu kullanılabilir durumda.`);
  if (s.operasyon && p.operasyon && s.operasyon !== p.operasyon) r.uyari.push('Malzeme listesinde bu malzeme başka bir operasyona bağlı.');
  return r;
}
