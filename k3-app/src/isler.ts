// Açık işlerin malzeme ihtiyacı: işleri, ayırmaları ve stoğu okur; dağıtım hesabı planlama.ts dosyasındadır (tasarım §5.2). Sonuç kaydedilmez, her açılışta yeniden hesaplanır.
// İş iki türdür: açık iş emri (id = iş emri) ve sipariş kaleminin iş emri açılmamış adedi (id = "sk:<kalem>").
import { BIRIM, C, fmtNum, get, label, listAll, ref, SET, today, type Rec } from './data';
import { BD, bomBul, kopyaSatirlari, toSatir, URETIMI_BITTI, yururlukteki, type BomSatir } from './bomkural';
import { gerekler, kullanimDus, uygunLot, yuvarla, type Gerek, type Lot, type Satir } from './ihtiyac';
import { listByIds, loadStok } from './malzemekural';
import { acikAdet, dagitim, etki, kalanAyirma, malzemePlani, partiOf, type Karsiliksiz, type PlanSatir as PlanHam, type Ayrilan, type DagSatir, type Etki, type Is, type IsSonuc, type Yol, type YolNotu } from './planlama';

export const AYR = { aktif: C(0), kullanildi: C(1), serbest: C(2), aktarildi: C(3) };
const NORMAL = 2; // önceliği yazılmamış kalem P3 sayılır
const TARIHSIZ = '9999-12-31';
export type IsKaydi = Is & { siparis?: string; kalem?: string; tarihYok: boolean };
export type AcikIsler = { isler: IsKaydi[]; lotlar: Lot[]; yol: Yol[]; bomsuz: (Rec & { _siparis: string })[]; bomlar: { siparis: string; bom: Rec }[] };
export const kalemIsi = (skId: string) => `sk:${skId}`;

async function kullanilanlar(ieIds: string[]): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  for (const t of await listByIds(SET.tuketim, '_k3_isemri_value', ieIds, { select: ['_k3_isemrimalzeme_value', 'k3_miktar'] })) {
    const id = ref(t, 'k3_isemrimalzeme'); if (id) m.set(id, yuvarla((m.get(id) ?? 0) + (t.k3_miktar ?? 0)));
  }
  return m;
}
/** Tüketimler, lotun malzemesiyle. */
async function tuketimler(ieIds: string[]): Promise<{ ie: string; satir?: string; malzeme: string; miktar: number }[]> {
  const tk = await listByIds(SET.tuketim, '_k3_isemri_value', ieIds, { select: ['_k3_isemri_value', '_k3_isemrimalzeme_value', '_k3_hmlot_value', 'k3_miktar'] });
  const lot = new Map((await listByIds(SET.hmlot, 'k3_hmlotid', tk.map(t => ref(t, 'k3_hmlot') ?? ''), { select: ['k3_hmlotid', '_k3_malzeme_value'] })).map(l => [l.k3_hmlotid, ref(l, 'k3_malzeme')]));
  return tk.flatMap(t => { const malzeme = lot.get(ref(t, 'k3_hmlot') ?? ''); return malzeme ? [{ ie: ref(t, 'k3_isemri')!, satir: ref(t, 'k3_isemrimalzeme') ?? undefined, malzeme, miktar: t.k3_miktar ?? 0 }] : []; });
}
/** Kopya satırının kalan ihtiyacı (planlanan − kullanılan), tek "adet" gibi hesaplanacak biçimde. */
const kalanSatir = (s: Satir, kul: Map<string, number>): Satir => ({ ...s, miktar: Math.max(0, yuvarla((s.planlanan ?? 0) - (kul.get(s.id) ?? 0))), fire: 0 });

export type AktifAyirma = { ie: Rec; ayrilan: Ayrilan[]; zaman: string };
/**
 * İş emirlerinin kullanılmamış ayırması. Yalnız G2'li ve üretimi bitmemiş iş emri stok tutar.
 * `taslak`: G2'si o anda verilen iş emirlerinin yeni yazılmış ayırması da okunur (aynı anda iki G2 kontrolü). `sadece`: durumuna bakmadan yalnız bu iş emri.
 */
export async function aktifAyirmalar({ taslak, sadece }: { taslak?: boolean; sadece?: string } = {}): Promise<Map<string, AktifAyirma>> {
  const rs = await listAll(SET.ayirma, { filter: `k3_durum eq ${AYR.aktif}${sadece ? ` and _k3_isemri_value eq ${sadece}` : ''}`, select: ['_k3_isemri_value', '_k3_isemrimalzeme_value', '_k3_malzeme_value', 'k3_miktar', 'createdon'] });
  if (!rs.length) return new Map();
  const ies = (await listByIds(SET.isemri, 'k3_isemriid', rs.map(r => ref(r, 'k3_isemri')!), { select: ['k3_isemriid', 'k3_iseno', 'k3_durum', 'k3_g2onay', 'k3_plabas', 'k3_plabit', 'k3_partino'] }))
    .filter(i => sadece || (i.k3_g2onay && [C(1), C(2), C(3)].includes(i.k3_durum)) || (taslak && i.k3_durum === C(0)));
  const tk = await tuketimler(ies.map(i => i.k3_isemriid));
  return new Map(ies.map(ie => {
    const my = rs.filter(r => ref(r, 'k3_isemri') === ie.k3_isemriid);
    const ayrilan = kalanAyirma(my.map(r => ({ satir: ref(r, 'k3_isemrimalzeme') ?? undefined, malzeme: ref(r, 'k3_malzeme')!, miktar: r.k3_miktar ?? 0 })), tk.filter(t => t.ie === ie.k3_isemriid));
    return [ie.k3_isemriid as string, { ie, ayrilan: ayrilan.filter(a => a.miktar > 0), zaman: my.map(r => r.createdon as string).sort()[0] }];
  }));
}

/** G1'i verilmiş açık siparişlerin işleri. `siparis`: G1'i verilmemiş olsa da hesaba katılacak sipariş ("G1 verilirse"). `malzeme`: işlerde geçmese de stoğu okunacak malzemeler. */
export async function isleriOku(byId: Map<string, Rec>, o: { siparis?: string; taslakAyirma?: boolean; malzeme?: string[] } = {}): Promise<AcikIsler> {
  const [sips, sks, ies, boms, ayir] = await Promise.all([
    listAll(SET.siparis, { filter: `k3_durum ne ${C(4)} and k3_durum ne ${C(5)}`, select: ['k3_siparisid', 'k3_siparisno', 'k3_g1onay', '_k3_musteri_value'] }),
    listAll(SET.sipariskalemi, { select: ['k3_sipariskalemiid', '_k3_siparis_value', 'k3_k3satir', 'k3_musteriparcano', 'k3_teknikresimrev', 'k3_miktar', 'k3_termin', 'k3_planbas', 'k3_oncelik'] }),
    listAll(SET.isemri, { filter: `k3_durum ne ${C(6)}`, select: ['k3_isemriid', 'k3_iseno', 'k3_partino', 'k3_planlanan', 'k3_durum', 'k3_plabas', 'k3_plabit', 'k3_parcano', 'k3_parcarev', '_k3_bom_value', '_k3_siparis_value', '_k3_sipariskalemi_value', '_k3_musteri_value'] }),
    listAll(SET.bom, { filter: `k3_durum eq ${BD.yururluk}`, select: ['k3_bomid', 'k3_bomno', 'k3_anahtar', 'k3_versiyon', 'k3_durum', 'k3_parcano', 'k3_parcarev', '_k3_musteri_value'] }), aktifAyirmalar({ taslak: o.taslakAyirma }),
  ]);
  const sip = new Map(sips.filter(s => s.k3_g1onay || s.k3_siparisid === o.siparis).map(s => [s.k3_siparisid as string, s])), sk = new Map(sks.map(k => [k.k3_sipariskalemiid as string, k]));
  const bomOf = (musteri?: string, parca?: string, rev?: string) => bomBul(boms.filter(b => ref(b, 'k3_musteri') === musteri), parca, rev);
  const acik = ies.filter(i => !URETIMI_BITTI.includes(i.k3_durum) && (!ref(i, 'k3_siparis') || sip.has(ref(i, 'k3_siparis')!)));
  const kalemler = sks.filter(k => sip.has(ref(k, 'k3_siparis')!)).map(k => ({ k, s: sip.get(ref(k, 'k3_siparis')!)!, kalan: acikAdet(k.k3_miktar ?? 0, ies.filter(i => ref(i, 'k3_sipariskalemi') === k.k3_sipariskalemiid).map(partiOf)) })).filter(x => x.kalan > 0)
    .map(x => ({ ...x, bom: bomOf(ref(x.s, 'k3_musteri'), x.k.k3_musteriparcano, x.k.k3_teknikresimrev) }));
  const partiler = acik.map(ie => ({ ie, bom: ref(ie, 'k3_bom') ? undefined : bomOf(ref(ie, 'k3_musteri'), ie.k3_parcano, ie.k3_parcarev) }));
  const listeli = partiler.filter(p => ref(p.ie, 'k3_bom')).map(p => p.ie.k3_isemriid as string), listesiz = partiler.filter(p => p.bom).map(p => p.ie.k3_isemriid as string);
  const [kopya, kul, eskiKul, bk] = await Promise.all([kopyaSatirlari(listeli), kullanilanlar(listeli), tuketimler(listesiz), listByIds(SET.bomkalemi, '_k3_bom_value', [...kalemler, ...partiler].map(x => x.bom?.k3_bomid ?? ''))]);
  const bomSatir = (b: Rec) => bk.filter(k => ref(k, 'k3_bom') === b.k3_bomid).map(k => toSatir(k, byId)).sort((a, z) => a.satir - z.satir);

  const isler: IsKaydi[] = [], bomsuz: AcikIsler['bomsuz'] = [], bomlar: AcikIsler['bomlar'] = [];
  const ekle = (id: string, ad: string, gerek: Is['gerek'], k?: Rec, ie?: Rec) => {
    const s = k ? ref(k, 'k3_siparis')! : ref(ie ?? {}, 'k3_siparis') ?? undefined, girilen = ie?.k3_plabas ?? k?.k3_planbas, a = ayir.get(id);
    isler.push({ id, ad, siparis: s, kalem: k?.k3_sipariskalemiid, bas: girilen ?? k?.k3_termin ?? TARIHSIZ, tarihYok: !girilen, bit: ie?.k3_plabit ?? undefined, oncelik: k?.k3_oncelik != null ? k.k3_oncelik - C(0) : NORMAL, termin: k?.k3_termin ?? undefined,
      sipno: (s && sip.get(s)?.k3_siparisno) || '', gerek, ...(a ? { ayrilan: a.ayrilan, ayirmaZaman: a.zaman } : {}) });
  };
  for (const { ie, bom } of partiler) {
    const id = ie.k3_isemriid as string, k = sk.get(ref(ie, 'k3_sipariskalemi') ?? ''), s = ref(ie, 'k3_siparis') ?? '';
    if (bom) bomlar.push({ siparis: s, bom });
    else if (!ref(ie, 'k3_bom')) { bomsuz.push({ k3_musteriparcano: ie.k3_parcano, k3_teknikresimrev: ie.k3_parcarev, k3_miktar: ie.k3_planlanan, _musteri: ref(ie, 'k3_musteri'), _siparis: s }); continue; }
    const kendi = new Map<string, number>(); if (bom) eskiKul.filter(t => t.ie === id).forEach(t => kendi.set(t.malzeme, yuvarla((kendi.get(t.malzeme) ?? 0) + t.miktar)));
    const gerek = bom ? gerekler([{ adet: 1, satirlar: kullanimDus(bomSatir(bom), ie.k3_planlanan ?? 0, kendi) }])
      : kopya.filter(x => ref(x, 'k3_isemri') === id).map(x => kalanSatir(toSatir(x, byId), kul)).sort((a, b) => a.satir - b.satir).map(x => ({ satir: x.id, malzeme: x.malzeme, alternatif: x.alternatif.filter(a => a !== x.malzeme), miktar: x.miktar, kritik: x.kritik }));
    ekle(id, `${ie.k3_iseno}${ie.k3_partino ? ` (Parti ${ie.k3_partino})` : ''}`, gerek, k, ie);
  }
  for (const { k, s, kalan, bom } of kalemler) {
    if (!bom) { bomsuz.push({ ...k, k3_miktar: kalan, _musteri: ref(s, 'k3_musteri'), _siparis: s.k3_siparisid }); continue; }
    bomlar.push({ siparis: s.k3_siparisid, bom });
    ekle(kalemIsi(k.k3_sipariskalemiid), `Sipariş ${s.k3_siparisno} satır ${k.k3_k3satir} (iş emri açılmamış ${kalan} adet)`, gerekler([{ adet: kalan, satirlar: bomSatir(bom) }]), k);
  }
  const mz = isler.flatMap(i => [...i.gerek.flatMap(g => [g.malzeme, ...g.alternatif]), ...(i.ayrilan ?? []).map(a => a.malzeme)]);
  const { lotlar, yol } = await loadStok([...new Set([...mz, ...(o.malzeme ?? [])])], byId);
  return { isler, lotlar, yol, bomsuz, bomlar };
}
const hesap = (d: AcikIsler, isler: Is[] = d.isler, one?: string) => dagitim({ isler, lotlar: d.lotlar, yol: d.yol, bugun: today(), one });

// ================================================================ ekran tablosu
export type TabloSatir = Gerek & { ayrilan: number; stok: number; yolda: number; eksik: number; alinacak: number; notlar: YolNotu[]; lotlar: string[] };
/** tarih: ilk işin başlangıcı · tarihYok: başlangıç girilmediği için termin kullanıldı · g1Yok: sipariş kabul edilmedi, hesap "kabul edilirse" sonucudur. */
export type Ihtiyac = { satirlar: TabloSatir[]; bomsuz: Rec[]; bomlar: Rec[]; tarih?: string; tarihYok?: boolean; g1Yok?: boolean };
function tablo(xs: DagSatir[], lotlar: Lot[]): TabloSatir[] {
  const m = new Map<string, TabloSatir>();
  for (const x of xs) {
    const k = [x.malzeme, ...[...x.alternatif].sort()].join('|');
    const t = m.get(k) ?? { malzeme: x.malzeme, alternatif: x.alternatif, kritik: false, miktar: 0, ayrilan: 0, stok: 0, yolda: 0, eksik: 0, alinacak: 0, notlar: [], lotlar: lotlar.filter(l => uygunLot(l, today()) && (l.malzeme === x.malzeme || x.alternatif.includes(l.malzeme))).map(l => l.no) };
    (['miktar', 'ayrilan', 'stok', 'yolda', 'eksik', 'alinacak'] as const).forEach(a => { t[a] = yuvarla(t[a] + x[a]); });
    t.kritik ||= x.kritik; t.notlar.push(...x.notlar); m.set(k, t);
  }
  return [...m.values()].filter(t => t.miktar > 0);
}
const ozet = (d: AcikIsler, my: IsKaydi[], r: Map<string, IsSonuc>) => {
  const ilk = [...my].sort((a, b) => a.bas.localeCompare(b.bas))[0];
  return { satirlar: tablo(my.flatMap(i => r.get(i.id)!.satirlar), d.lotlar), tarih: ilk && ilk.bas !== TARIHSIZ ? ilk.bas : undefined, tarihYok: my.some(i => i.tarihYok) };
};

/** Siparişin açık partilerinin ve iş emri açılmamış adedinin malzeme durumu. */
export async function siparisIhtiyaci(siparisId: string, byId: Map<string, Rec>): Promise<Ihtiyac> {
  const [d, sip] = await Promise.all([isleriOku(byId, { siparis: siparisId }), get(SET.siparis, siparisId, ['k3_g1onay'])]);
  const bomlar = [...new Map(d.bomlar.filter(b => b.siparis === siparisId).map(b => [b.bom.k3_bomid, b.bom])).values()];
  return { ...ozet(d, d.isler.filter(i => i.siparis === siparisId), hesap(d)), bomsuz: d.bomsuz.filter(b => b._siparis === siparisId), bomlar, g1Yok: !sip.k3_g1onay };
}

export type IeListe = { kopya: BomSatir[]; kullanilan: Map<string, number>; bom?: Rec };
/** İş emrine alınmış malzeme listesi ve satır başına kullanılan miktar. */
export async function isemriListesi(ie: Rec, byId: Map<string, Rec>): Promise<IeListe> {
  const b = ref(ie, 'k3_bom'); if (!b) return { kopya: [], kullanilan: new Map() };
  const [ks, kullanilan, bom] = await Promise.all([kopyaSatirlari([ie.k3_isemriid]), kullanilanlar([ie.k3_isemriid]), get(SET.bom, b)]);
  return { kopya: ks.map(k => toSatir(k, byId)).sort((a, z) => a.satir - z.satir), kullanilan, bom };
}
/** Doğrulanmış CoC no lota yazılmadan önce kabul edilmiş lotlar için belgeden okur. */
async function cocEkle(lotlar: Lot[], malzeme: Set<string>): Promise<Lot[]> {
  const eksik = lotlar.filter(l => !l.coc && malzeme.has(l.malzeme) && uygunLot(l, today()));
  const gb = await listByIds(SET.girisbelge, '_k3_hmlot_value', eksik.map(l => l.id), { select: ['_k3_hmlot_value', 'k3_belgeno'], filter: `k3_tur eq ${C(0)} and k3_durum eq ${C(1)}` });
  return lotlar.map(l => ({ ...l, coc: l.coc ?? gb.find(g => ref(g, 'k3_hmlot') === l.id)?.k3_belgeno ?? undefined }));
}
export type IeIhtiyac = Ihtiyac & IeListe & { stokLotlari: Lot[]; yeniVersiyon?: Rec; etkilenen: Etki[] };
/** İş emrinin malzeme durumu. `etkilenen`: G2 henüz verilmediyse, şimdi verilirse sırada önde olup eksiğe düşecek işler. */
export async function isemriIhtiyaci(ie: Rec, byId: Map<string, Rec>): Promise<IeIhtiyac> {
  const s = ref(ie, 'k3_siparis') ?? undefined;
  const [liste, aktif, d, sip] = await Promise.all([isemriListesi(ie, byId), ref(ie, 'k3_musteri') ? yururlukteki(ref(ie, 'k3_musteri')!, ie.k3_parcano, ie.k3_parcarev) : undefined, isleriOku(byId, { siparis: s }), s ? get(SET.siparis, s, ['k3_g1onay']) : undefined]);
  const r = hesap(d), my = d.isler.filter(i => i.id === ie.k3_isemriid);
  const bom = liste.bom ?? aktif;
  const oz = ozet(d, my, r), stokLotlari = ie.k3_g2onay ? d.lotlar : await cocEkle(d.lotlar, new Set(oz.satirlar.flatMap(x => [x.malzeme, ...x.alternatif])));
  return { ...liste, ...oz, stokLotlari, bomlar: bom ? [bom] : [], bomsuz: bom ? [] : [{ k3_musteriparcano: ie.k3_parcano, k3_teknikresimrev: ie.k3_parcarev, k3_miktar: ie.k3_planlanan, _musteri: ref(ie, 'k3_musteri') }],
    yeniVersiyon: liste.bom && aktif && aktif.k3_bomid !== liste.bom.k3_bomid ? aktif : undefined, g1Yok: sip ? !sip.k3_g1onay : false,
    etkilenen: !ie.k3_g2onay && my.length ? etki(r, hesap(d, d.isler, ie.k3_isemriid), d.isler.filter(i => i.id !== ie.k3_isemriid)) : [] };
}

/** G2 kontrolü: engeller, ayrılacak miktarlar ve sırada önde olup eksiğe düşecek işler. BOM kontrolünden önce açılmış iş emrinde boş döner. Yoldaki malzeme yeterli sayılmaz. */
export async function g2Malzeme(ie: Rec, byId: Map<string, Rec>): Promise<{ hatalar: string[]; ayir: Ayrilan[]; etkilenen: Etki[] }> {
  const dur = (hatalar: string[]) => ({ hatalar, ayir: [], etkilenen: [] });
  if (!ie.k3_bomkontrol) return dur([]);
  const aktif = await yururlukteki(ref(ie, 'k3_musteri')!, ie.k3_parcano, ie.k3_parcarev);
  if (!ref(ie, 'k3_bom')) return dur([aktif ? 'Malzeme listesi iş emrine alınmamış; "BOM\'u iş emrine al" ile ekleyin.' : 'Yürürlükte BOM yok; G2 verilemez.']);
  const d = await isleriOku(byId, { siparis: ref(ie, 'k3_siparis') ?? undefined }), r = hesap(d, d.isler, ie.k3_isemriid), my = r.get(ie.k3_isemriid);
  if (aktif?.k3_bomid !== ref(ie, 'k3_bom') || !my?.satirlar.length) return dur(['BOM değişti; "BOM\'u iş emrine al" ile yenileyin.']);
  const hatalar = tablo(my.satirlar, d.lotlar).filter(s => yuvarla(s.ayrilan + s.stok) < s.miktar).map(s => { const m = byId.get(s.malzeme), b = label(BIRIM, m?.k3_birim);
    return `${m?.k3_kod ?? ''} ${m?.k3_ad ?? ''}: ${fmtNum(s.miktar, 3)} ${b} gerekli, serbest ve tarihi uygun stok ${fmtNum(yuvarla(s.ayrilan + s.stok), 3)} ${b}.`; });
  return { hatalar, ayir: my.satirlar.flatMap(s => [...s.stokAkis].map(([malzeme, miktar]) => ({ satir: s.satir, malzeme, miktar }))), etkilenen: etki(hesap(d), r, d.isler.filter(i => i.id !== ie.k3_isemriid)) };
}

// ================================================================ etki ve uyarılar
export const etkiMetni = (xs: Etki[], byId: Map<string, Rec>) => xs.map(e => { const mz = byId.get(e.malzeme), b = label(BIRIM, mz?.k3_birim); return `${e.is.ad} · ${mz?.k3_ad ?? ''} eksik ${fmtNum(e.once, 3)} → ${fmtNum(e.sonra, 3)} ${b}`; }).join('; ');
export type YeniPlan = Record<string, { bas?: string; bit?: string; oncelik?: number }>;
/**
 * Plan değişikliğinin diğer işlere etkisi. `ekle`: sipariş henüz kabul edilmedi; işleri bugünkü sıraya eklenirse ne olur.
 * `yeni`: iş id → yeni başlangıç, bitiş ve öncelik (0–3).
 */
export async function planEtkisi(byId: Map<string, Rec>, p: { siparis?: string; ekle?: boolean; yeni: YeniPlan }): Promise<Etki[]> {
  const d = await isleriOku(byId, { siparis: p.siparis }), bu = (i: IsKaydi) => !!p.ekle && i.siparis === p.siparis;
  const once = d.isler.filter(i => !bu(i)), sonra = d.isler.map(i => { const y = p.yeni[i.id]; return y ? { ...i, bas: y.bas || i.bas, bit: 'bit' in y ? y.bit || undefined : i.bit, oncelik: y.oncelik ?? i.oncelik } : i; });
  return etki(hesap(d, once), hesap(d, sonra), once);
}

// ================================================================ malzeme planı (§5.7)
export type PlanSatir = Omit<PlanHam, 'isler'> & { isler: { is: Is & Partial<IsKaydi>; satir: DagSatir }[] };
/** `karsiliksiz`: ayrıldığı hâlde uygun stoğu kalmamış miktarlar (lot karantinada, süresi geçmiş veya fire yazılmış). */
export type Plan = { satirlar: PlanSatir[]; bomsuz: AcikIsler['bomsuz']; karsiliksiz: Karsiliksiz[] };
/** Bütün malzemelerin durumu ve talep önerisi. */
export async function planOku(malzeme: Rec[], byId: Map<string, Rec>): Promise<Plan> {
  const d = await isleriOku(byId, { malzeme: malzeme.map(m => m.k3_malzemeid) });
  return { ...malzemePlani({ isler: d.isler, lotlar: d.lotlar, yol: d.yol, bugun: today(), kartlar: malzeme.map(m => ({ id: m.k3_malzemeid, min: m.k3_minstok ?? undefined, pasif: !!m.k3_pasif })) }), bomsuz: d.bomsuz };
}
