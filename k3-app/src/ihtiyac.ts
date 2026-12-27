// Malzeme ihtiyacı: saf hesap ve kontrol kuralları (QP-MFG-004 §7, QP-LOG-001 §8). Dataverse'e dokunmaz, import içermez; test/ihtiyac.test.ts ile denenir.

/** BOM satırı ya da iş emrindeki kopyası. `miktar`: parça başına, malzemenin temel biriminde. */
export type Satir = { id: string; satir: number; malzeme: string; miktar: number; fire: number; adetBirim: boolean; operasyon?: string; kritik: boolean; alternatif: string[]; planlanan?: number };
export type Lot = { id: string; no: string; malzeme: string; durum: 'kabul' | 'bekle' | 'diger'; skt?: string; outDk: number; limitDk: number; kabul: string; stok: number; coc?: string };
export type Gerek = { malzeme: string; alternatif: string[]; miktar: number; kritik: boolean };
export type IhtiyacSatiri = Gerek & { kullanilabilir: number; gelecek: number; eksik: number; lotlar: string[] };

/** Dataverse ondalıkları 3 hane tutar; kayan nokta artıkları da burada temizlenir. */
export const yuvarla = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
const trSayi = (n: number) => n.toLocaleString('tr-TR', { maximumFractionDigits: 3 });
const BELIRSIZ = /^[+-]?[1-9]\d{0,2}\.\d{3}$/; // "1.250": bin iki yüz elli mi, 1,25 mi?
/** "1,20", "1.20", "0.125", "1.200,5" ve "1.000.000" okur. Geçersiz ya da belirsiz ("1.250") yazımda NaN döner; tahmin etmez. */
export const sayi = (s: string): number => {
  const t = s.trim();
  if (BELIRSIZ.test(t)) return NaN;
  if (/^[+-]?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
  return /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(t) ? Number(t.replace(',', '.')) : NaN;
};
/** Formdan sayı okur: boşsa null, okunamıyorsa ne yazılacağını söyleyen hata. */
export function sayiOku(s: string, ad: string): number | null {
  const t = s.trim();
  if (!t) return null;
  if (BELIRSIZ.test(t)) throw new Error(`${ad}: "${t}" iki anlama gelebilir. Binlik için ${t.replace('.', '')}, ondalık için ${t.replace('.', ',')} yazın.`);
  const n = sayi(t);
  if (Number.isNaN(n)) throw new Error(`${ad} geçerli bir sayı olmalı.`);
  return n;
}
/** Alandan çıkınca ondalık noktayı virgüle çevirir (2.5 → 2,5). "1.500" ve "1.200,5" gibi binlik olabilecek yazımlara dokunmaz. */
export const virgulle = (s: string) => { const t = s.trim(); return /^[+-]?\d*\.\d+$/.test(t) && !BELIRSIZ.test(t) ? t.replace('.', ',') : s; };
/** Sayıyı form alanına yazar; `sayi` ile aynı değer okunur. */
export const sayiYaz = (n?: number | null) => (n == null ? '' : String(n).replace('.', ','));
/** Dataverse'e kayıpsız yazılabilir mi (en çok 3 ondalık)? */
export const ucHane = (n: number) => Math.abs(n * 1000 - Math.round(n * 1000)) <= 1e-6;
const duz = (s?: string) => (s ?? '').trim().replace(/i\u0307/g, 'i').replace(/[İı]/g, 'I').toUpperCase();
/** Aynı parça mı? Büyük/küçük harf ve Türkçe i farkı sayılmaz. */
export const ayniParcaNo = (a?: string, b?: string) => !!duz(a) && duz(a) === duz(b);
/** Parçanın yürürlükteki listelerinden biri. Listeler artık revizyonsuzdur; revizyonlu eski listelerde önce aynı revizyon, sonra revizyonsuz, sonra en yeni versiyon seçilir. */
export function listeSec<T extends { rev?: string | null; v?: number | null }>(xs: T[], rev?: string): T | undefined {
  return (duz(rev) ? xs.find(x => duz(x.rev ?? '') === duz(rev)) : undefined) ?? xs.find(x => !duz(x.rev ?? '')) ?? [...xs].sort((a, b) => (b.v ?? 0) - (a.v ?? 0))[0];
}
export const parcaAnahtari = (musteriKod: string, parcaNo: string, rev?: string) => `${duz(musteriKod)}|${duz(parcaNo)}|${duz(rev) || '-'}`;

export function planla(s: Satir, adet: number): number {
  const x = yuvarla(adet * s.miktar * (1 + s.fire / 100));
  return s.adetBirim ? Math.ceil(x) : x;
}

/** Kalemlerin ihtiyacını malzeme + onaylı muadil kümesi başına toplar (bir satırın muadili başka satır için geçerli değildir). */
export function gerekler(xs: { satirlar: Satir[]; adet: number }[]): Gerek[] {
  const m = new Map<string, Gerek>();
  for (const x of xs) for (const s of x.satirlar) {
    const alternatif = [...new Set(s.alternatif)].filter(a => a !== s.malzeme).sort();
    const k = [s.malzeme, ...alternatif].join('|');
    const g = m.get(k) ?? { malzeme: s.malzeme, alternatif, miktar: 0, kritik: false };
    m.set(k, { ...g, miktar: yuvarla(g.miktar + planla(s, x.adet)), kritik: g.kritik || s.kritik });
  }
  return [...m.values()];
}

/** Malzeme listesi kopyası olmayan (eski) iş emri: lotlardan kullanılan miktarı satırlardan düşer. Sonuç adet = 1 ile hesaplanır. */
export function kullanimDus(satirlar: Satir[], adet: number, kullanilan: Map<string, number>): Satir[] {
  const kalan = new Map(kullanilan);
  const xs = satirlar.map(s => ({ ...s, miktar: planla(s, adet), fire: 0 }));
  const dus = (s: Satir, mz: string) => { const n = Math.min(s.miktar, kalan.get(mz) ?? 0); if (n > 0) { s.miktar = yuvarla(s.miktar - n); kalan.set(mz, yuvarla(kalan.get(mz)! - n)); } };
  xs.forEach(s => dus(s, s.malzeme));
  xs.forEach(s => s.alternatif.forEach(a => dus(s, a)));
  return xs;
}

export const uygunLot = (l: Lot, bugun: string) => l.durum === 'kabul' && l.stok > 0 && (!l.skt || l.skt >= bugun) && !(l.limitDk > 0 && l.outDk >= l.limitDk);

/**
 * G2 7. maddesinin (malzeme kabulü, CoC, lot, raf ömrü, out-time) kanıtı. Lotlar kabul sırasıyla, ihtiyaç dolana kadar yazılır.
 * Stok yetmiyorsa, lotta CoC no yoksa veya SKT planlanan bitişten önceyse madde "Bekliyor" kalır ve nedeni yazılır.
 */
export function malzemeKaniti(satirlar: { malzeme: string; alternatif: string[]; miktar: number; ayrilan: number; stok: number }[], lotlar: Lot[], p: { bugun: string; bitis?: string; ad: (malzeme: string) => string; tarih: (t: string) => string }): { d: 'T' | 'B'; k: string } {
  let tamam = satirlar.length > 0;
  const parca = satirlar.map(s => {
    const eldeki = yuvarla(s.ayrilan + s.stok), sorun: string[] = [], yazi: string[] = [];
    if (eldeki < s.miktar) sorun.push(`eksik: ${trSayi(s.miktar)} gerekli, uygun stok ${trSayi(eldeki)}`);
    let toplam = 0;
    for (const l of lotlar.filter(x => uygunLot(x, p.bugun) && (x.malzeme === s.malzeme || s.alternatif.includes(x.malzeme))).sort((a, b) => a.kabul.localeCompare(b.kabul))) {
      if (toplam >= s.miktar) break;
      toplam = yuvarla(toplam + l.stok);
      if (!l.coc) sorun.push(`${l.no} lotunda CoC no yok`);
      if (l.skt && p.bitis && l.skt < p.bitis) sorun.push(`${l.no} lotunun SKT'si planlanan bitişten önce`);
      yazi.push([l.no, l.coc && `CoC ${l.coc}`, l.skt && `SKT ${p.tarih(l.skt)}`, l.limitDk > 0 && `kalan out-time ${trSayi(Math.round((l.limitDk - l.outDk) / 6) / 10)} sa`].filter(Boolean).join(', '));
    }
    if (sorun.length) tamam = false;
    return `${p.ad(s.malzeme)}: ${[...yazi, ...sorun].join(' | ')}`;
  });
  return { d: tamam ? 'T' : 'B', k: parca.join('; ') };
}

/**
 * Havuzu ihtiyaçlara dağıtır ve her ihtiyaca hangi malzemeden ne kadar verildiğini döndürür: hiçbir miktar iki kez sayılmaz ve toplam karşılanan en yüksektir.
 * Muadiller kesişince önceki ihtiyaca verilen miktar başka malzemeye kaydırılabilir (artırma yolu); önceki ihtiyacın karşılanan toplamı azalmaz.
 * Hesap binde bir tam sayılarla yapılır.
 */
export function akislar(g: Gerek[], miktar: number[], havuz0: Map<string, number>): Map<string, number>[] {
  const bin = (n: number) => Math.round(n * 1000);
  const havuz = new Map([...havuz0].map(([k, v]) => [k, bin(v)]));
  const akis = g.map(() => new Map<string, number>());
  const izin = g.map(x => [x.malzeme, ...x.alternatif.filter(a => a !== x.malzeme)]);
  const yol = (i: number, n: number, gorulen: Set<string>): number => {
    for (const mz of izin[i]) {
      if (gorulen.has(mz)) continue;
      const bos = havuz.get(mz) ?? 0;
      if (bos > 0) { const v = Math.min(n, bos); havuz.set(mz, bos - v); akis[i].set(mz, (akis[i].get(mz) ?? 0) + v); return v; }
    }
    for (const mz of izin[i]) {
      if (gorulen.has(mz)) continue;
      gorulen.add(mz);
      for (let j = 0; j < g.length; j++) {
        const alinmis = j === i ? 0 : akis[j].get(mz) ?? 0;
        if (alinmis <= 0) continue;
        const v = yol(j, Math.min(n, alinmis), gorulen);
        if (v > 0) { akis[j].set(mz, akis[j].get(mz)! - v); akis[i].set(mz, (akis[i].get(mz) ?? 0) + v); return v; }
      }
    }
    return 0;
  };
  // önce ana malzemeler kendi satırına, sonra kalan ihtiyaç muadillerle
  const acik = miktar.map(bin);
  g.forEach((x, i) => { const v = Math.min(acik[i], havuz.get(x.malzeme) ?? 0); if (v > 0) { acik[i] -= v; havuz.set(x.malzeme, havuz.get(x.malzeme)! - v); akis[i].set(x.malzeme, v); } });
  g.forEach((_, i) => { while (acik[i] > 0) { const v = yol(i, acik[i], new Set()); if (!v) break; acik[i] -= v; } });
  return akis.map(m => new Map([...m].filter(([, n]) => n > 0).map(([mz, n]) => [mz, n / 1000])));
}
/** Her ihtiyacın karşılanan miktarı. `artan`: ana malzemeden artan stok ilk satırında görünsün. */
function dagit(g: Gerek[], miktar: number[], havuz: Map<string, number>, artan: boolean): number[] {
  const akis = akislar(g, miktar, havuz);
  const kullanilan = (mz: string) => akis.reduce((a, m) => a + (m.get(mz) ?? 0), 0);
  return g.map((x, i) => yuvarla([...akis[i].values()].reduce((a, n) => a + n, 0)
    + (artan && g.findIndex(y => y.malzeme === x.malzeme) === i ? (havuz.get(x.malzeme) ?? 0) - kullanilan(x.malzeme) : 0)));
}

export function ihtiyacHesapla(g: Gerek[], lotlar: Lot[], gelecek: Map<string, number>, bugun: string): IhtiyacSatiri[] {
  const stok = new Map<string, number>(), yol = new Map(gelecek);
  const ekle = (m: Map<string, number>, mz: string, n: number) => m.set(mz, yuvarla((m.get(mz) ?? 0) + n));
  const uygun = lotlar.filter(l => uygunLot(l, bugun));
  uygun.forEach(l => ekle(stok, l.malzeme, l.stok));
  lotlar.filter(l => l.durum === 'bekle' && l.stok > 0).forEach(l => ekle(yol, l.malzeme, l.stok));
  const hepsi = new Map(stok); yol.forEach((n, mz) => ekle(hepsi, mz, n));
  const miktar = g.map(x => x.miktar);
  const kullanilabilir = dagit(g, miktar, stok, true);
  const gel = dagit(g, miktar.map((m, i) => Math.max(0, yuvarla(m - kullanilabilir[i]))), yol, true);
  const karsilanan = dagit(g, miktar, hepsi, false); // eksik, eldeki ve yoldaki birlikte dağıtılarak bulunur
  return g.map((x, i) => ({
    ...x, kullanilabilir: kullanilabilir[i], gelecek: Math.max(gel[i], yuvarla(karsilanan[i] - kullanilabilir[i])), eksik: yuvarla(x.miktar - karsilanan[i]),
    lotlar: uygun.filter(l => l.malzeme === x.malzeme || x.alternatif.includes(l.malzeme)).map(l => l.no),
  }));
}

type SaSatiri = { k3_miktar?: number; k3_teslimalinan?: number; k3_kapananmiktar?: number };
/** SA satırında hâlâ beklenen miktar: teslim alınan ve "Kalanı kapat" ile kapatılan düşülür. */
export const saKalan = (k: SaSatiri) => Math.max(0, yuvarla((k.k3_miktar ?? 0) - (k.k3_teslimalinan ?? 0) - (k.k3_kapananmiktar ?? 0)));
/** Gönderilmiş SA'nın teslim durumu. Hiç mal gelmeden tamamı kapatılan SA iptal sayılır. */
export const saDurumu = (ks: SaSatiri[]): 'tamam' | 'iptal' | 'kismi' | 'acik' => {
  const geldi = ks.some(k => (k.k3_teslimalinan ?? 0) > 0);
  return ks.some(k => saKalan(k) > 0) ? (geldi ? 'kismi' : 'acik') : geldi ? 'tamam' : 'iptal';
};

/** BOM onaya gitmeden önceki kontroller. `birim`: malzeme id → birim kodu. */
export function bomHatalari(s: Satir[], birim: Map<string, number>): string[] {
  if (!s.length) return ['En az bir satır ekleyin.'];
  const e: string[] = [];
  const gorulen = new Set<string>();
  for (const x of s) {
    const p = `Satır ${x.satir}`;
    if (!x.malzeme) { e.push(`${p}: malzeme zorunlu.`); continue; }
    if (!(x.miktar > 0)) e.push(`${p}: parça başına miktar 0'dan büyük olmalı.`);
    else if (!ucHane(x.miktar)) e.push(`${p}: parça başına miktar en çok 3 ondalık olabilir, daha küçük birim kullanın.`);
    if (!(x.fire >= 0 && x.fire <= 100)) e.push(`${p}: fire %0–100 arası olmalı.`);
    else if (!ucHane(x.fire)) e.push(`${p}: fire en çok 3 ondalık olabilir.`);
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
  if (s.planlanan != null && toplam > s.planlanan) r.gerekceIster.push(`Planlanan miktar aşılıyor: toplam ${trSayi(toplam)}, planlanan ${trSayi(s.planlanan)}.`);
  const eski = p.lotlar.filter(l => l.id !== p.lot.id && l.malzeme === p.lot.malzeme && uygunLot(l, p.bugun) && l.kabul < p.lot.kabul).sort((a, b) => a.kabul.localeCompare(b.kabul))[0];
  if (eski) r.gerekceIster.push(`FIFO: daha önce kabul edilen ${eski.no} lotu kullanılabilir durumda.`);
  if (s.operasyon && p.operasyon && s.operasyon !== p.operasyon) r.uyari.push('Malzeme listesinde bu malzeme başka bir operasyona bağlı.');
  return r;
}
