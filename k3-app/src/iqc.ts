// Mal kabul (IQC) kuralları — FR-QMS-007 r01 "Girdi muayene ve kabul formu" (A teslimat, B girdi muayene tablosu,
// C belge kontrolü, D kabul kararı, E imzalar) ve QP-QUA-001 r04 (IQC adımları, soğuk zincir, kabul / red / hold).
// Sonuç: ret → NCR (FR-QMS-002-F01); kabul / şartlı kabul → CoC (FR-QMS-013 alanları); kimyasal → SDS/MSDS + CoA.
// Kabul edilen lot, gerekli belgeler doğrulanana kadar "Beklemede" kalır ve üretimde kullanılamaz (FR-QMS-007 notu).
import { bind, BIRIM, C, create, DEPO, fmtNum, get, label, list, nowIso, ref, SET, today, update, uploadFile, type Rec } from './data';
import { saKalan, sayi, sayiOku, yuvarla } from './ihtiyac';
import { openNcr } from './kalite';
import type { Flow } from './satinalmakural';
import { rafOmru } from './uretimkural';

const stamp = (who: string) => `${new Date().toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })} · ${who}`;
const log = (r: Rec | undefined, who: string, text: string) => [r?.k3_gecmis, `${stamp(who)}: ${text}`].filter(Boolean).join('\n');
export const num = (s: string) => sayi(s) || 0;
/** Yazılmış ama okunamayan sayı için hata metni. */
const sayiHata = (s: string, ad: string) => { try { sayiOku(s, ad); return ''; } catch (e) { return (e as Error).message; } };

// Choice indexes used below
const KABUL = C(1), SARTLI = C(2), RET = C(3);
export const GB = { coc: C(0), sds: C(1), coa: C(2) };
export const GBD = { bekliyor: C(0), dogru: C(1), uygunsuz: C(2) };
const LOT = { bekle: C(0), kabul: C(1), karantina: C(2), sktGecti: C(3) };

/* ------------------------------------------------------------ C. belge kontrolü */
export type Ans3 = 'E' | 'H' | 'UD';
export type BelgeRow = { key: string; ad: string; ger: string };
export const BELGE_ROWS: BelgeRow[] = [
  { key: 'irsaliye', ad: 'İrsaliye / Packing List', ger: 'PO no, parça no, miktar eşleşmesi' },
  { key: 'coc', ad: 'Uygunluk Sertifikası (CoC)', ger: 'Tedarikçi imzalı, spesifikasyon referansı' },
  { key: 'coa', ad: 'Analiz Sertifikası (CoA)', ger: 'Kimyasal / kritik malzeme için zorunlu' },
  { key: 'sds', ad: 'Güvenlik Bilgi Formu (SDS)', ger: 'Kimyasal malzeme için zorunlu' },
  { key: 'skt', ad: 'Son kullanma / üretim tarihi', ger: 'Raf ömürlü malzemede kontrol' },
  { key: 'rev', ad: 'Parça ve revizyon doğrulaması', ger: 'CoC, sipariş ve malzeme / parça revizyonu eşleşir' },
  { key: 'lot', ad: 'Lot ve izlenebilirlik zinciri', ger: 'CoC, irsaliye, fiziksel etiket ve üretici heat / batch / lot bağlantısı' },
  { key: 'test', ad: 'Test ve ölçüm raporları', ger: 'Siparişin gerektirdiği raporlar ve sonuçların kabul kriterine uygunluğu' },
];
export type BelgeKontrol = Record<string, { m?: Ans3; u?: boolean; not?: string }>;
export const parseJson = <T,>(s: string | undefined, d: T): T => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
/** A row is fine when the document is present and suitable (or justified N/A). */
const rowOk = (bk: BelgeKontrol, k: string) => bk[k]?.m === 'E' && bk[k]?.u === true;

/* ------------------------------------------------------------ B. girdi muayene satırı */
export type Line = {
  key: number; sak: Rec; include: boolean;
  ureticilotu: string; seri: string; etMusno: string; etMalzno: string; etMalzad: string; miktar: string; irsaliyemiktar: string; skt: string; sicaklik: string; aciklama: string;
  /** `belgeler`: her gerekli belge geldi mi (CoC / SDS / CoA ayrı); `belge` bunların özetidir (belgeOf). `sart`: SAT'taki flowdown. `uretim`: etiketteki üretim tarihi. */
  belgeler?: Partial<Record<number, boolean>>; sart?: Flow; uretim: string;
  belge?: boolean; fiziksel?: boolean; teknik?: boolean; karar?: number; kimyasal: boolean;
  /** Scanned supplier documents chosen at receipt, by document type (GB.coc / sds / coa). */
  files?: Partial<Record<number, File>>;
};
/* ------------------------------------------------------------ tedarikçi etiketi → takip anahtarı */
const norm = (s?: string) => (s ?? '').toLocaleUpperCase('tr').replace(/\s+/g, '');
const fnv = (s: string, seed: number) => { let h = seed >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; };
/** Tracking key derived from the supplier's package label: material no | lot | SKT | customer no.
 *  Same label data always gives the same key, so a second delivery of the same supplier lot is recognised. */
export function trackKey(p: { malzno?: string; lot?: string; skt?: string; musno?: string }) {
  const src = [norm(p.malzno), norm(p.lot), (p.skt ?? '').replace(/-/g, ''), norm(p.musno)].join('|');
  const b36 = (n: number) => n.toString(36).toUpperCase().padStart(7, '0').slice(-7);
  return { key: `K3T-${b36(fnv(src, 2166136261))}${b36(fnv(src, 374761393)).slice(0, 3)}`, src };
}
/** Lots already received with one of these keys (same supplier lot delivered before). */
export async function sameKeyLots(keys: string[]) {
  const k = [...new Set(keys.filter(Boolean))];
  if (!k.length) return [];
  return list(SET.hmlot, { filter: k.map(x => `k3_takipkey eq '${x}'`).join(' or '), select: ['k3_hmlotno', 'k3_takipkey', 'k3_kabulzamani'] });
}

export const frozen = (mz?: Rec) => mz?.k3_depolamasarti === C(0);
/** QP-QUA-001 7.6: transport temperature must be −18 °C ± 2. */
export const coldOk = (t: string) => t.trim() !== '' && num(t) >= -20 && num(t) <= -16;
/** CoC her zaman; SDS ve CoA kimyasalda veya satın alma şartında (flowdown) istenmişse. */
export const requiredDocs = (kimyasal: boolean, sart?: { sds?: boolean; coa?: boolean }) => [GB.coc, ...(kimyasal || sart?.sds ? [GB.sds] : []), ...(kimyasal || sart?.coa ? [GB.coa] : [])];
/** Bütün gerekli belgeler geldiyse true, biri eksikse false, cevaplanmamış varsa boş. */
export function belgeOf(l: Line): boolean | undefined {
  const v = requiredDocs(l.kimyasal, l.sart).map(t => l.belgeler?.[t]);
  return v.some(x => x == null) ? undefined : v.every(Boolean);
}
/** Belge kontrolü JSON'unda satırın belge cevabı: "satir10.CoC". */
export const satirBelge = (satir: number, tur: number) => `satir${satir}.${docAd(tur)}`;
const BK_ANAHTAR = ['coc', 'sds', 'coa'];
export const DOC_AD = ['CoC', 'SDS', 'CoA'];
export const docAd = (tur: number) => DOC_AD[tur - C(0)];
/** Supplier documents are scans or PDFs; Dataverse file column limit set to 32 MB. */
export const DOC_ACCEPT = '.pdf,.jpg,.jpeg,.png';
export const DOC_MAX_MB = 32;
export const fileError = (f: File) => (f.size > DOC_MAX_MB * 1024 * 1024 ? `${f.name}: dosya ${DOC_MAX_MB} MB'tan büyük` : !/\.(pdf|jpe?g|png)$/i.test(f.name) ? `${f.name}: yalnız PDF, JPG veya PNG` : '');
/** Suggested decision from the three checks (FR-QMS-007 B). */
export const suggest = (l: Line) => (l.belge && l.fiziksel && l.teknik ? KABUL : l.belge === false || l.fiziksel === false || l.teknik === false ? RET : undefined);

/** Everything that blocks saving one line; [] when it can be saved. */
export function lineErrors(l: Line, mz: Rec | undefined, bk: BelgeKontrol): string[] {
  const n = `${mz?.k3_ad ?? 'Kalem'}${l.ureticilotu ? ' / ' + l.ureticilotu : ''}`, e: string[] = [];
  if (!l.ureticilotu.trim()) e.push(`${n}: üretici lot / seri no zorunlu`);
  if (!l.etMalzno.trim()) e.push(`${n}: tedarikçi etiketindeki malzeme no zorunlu`);
  if (!l.etMalzad.trim()) e.push(`${n}: tedarikçi etiketindeki malzeme adı zorunlu`);
  const bozuk = [sayiHata(l.miktar, `${n} teslim miktarı`), sayiHata(l.irsaliyemiktar, `${n} irsaliye miktarı`), sayiHata(l.sicaklik, `${n} sıcaklığı`)].filter(Boolean);
  if (bozuk.length) return bozuk;
  if (num(l.miktar) <= 0) e.push(`${n}: teslim miktarı girin`);
  if (num(l.irsaliyemiktar) <= 0) e.push(`${n}: irsaliye miktarı girin`);
  if (mz?.k3_rafomruzorunlu && !l.skt) e.push(`${n}: son kullanma tarihi zorunlu (raf ömürlü malzeme)`);
  if (frozen(mz) && !l.sicaklik.trim()) e.push(`${n}: teslim anı sıcaklığını girin (soğuk zincir, QP-QUA-001 7.6)`);
  if (l.belge == null || l.fiziksel == null || l.teknik == null) e.push(`${n}: belge, fiziksel ve teknik kontrolleri işaretleyin`);
  if (!l.karar) e.push(`${n}: kabul türünü seçin`);
  if (l.karar === KABUL) {
    if (!(l.belge && l.fiziksel && l.teknik)) e.push(`${n}: uygun olmayan kontrol varken "Kabul" seçilemez; şartlı kabul veya ret seçin`);
    if (frozen(mz) && l.sicaklik.trim() && !coldOk(l.sicaklik)) e.push(`${n}: sıcaklık −18 °C ± 2 dışında; HOLD gerekir, "Kabul" seçilemez`);
    if (!rowOk(bk, 'irsaliye')) e.push(`${n}: irsaliye belge kontrolü uygun değilken "Kabul" seçilemez`);
    const uygunsuz = requiredDocs(l.kimyasal, l.sart).filter(t => !rowOk(bk, BK_ANAHTAR[t - C(0)])).map(docAd);
    if (uygunsuz.length) e.push(`${n}: ${uygunsuz.join(', ')} belge kontrolünde mevcut ve uygun olmalı; değilse şartlı kabul seçin`);
    if (l.skt && l.skt < today()) e.push(`${n}: son kullanma tarihi geçmiş; "Kabul" seçilemez`);
    const ro = rafOmru(l.sart?.rafomru, l.skt, l.uretim, today());
    if (ro.hata) e.push(`${n}: ${ro.hata}; "Kabul" seçilemez, şartlı kabul veya ret seçin`);
    if (ro.uretimGerek) e.push(`${n}: üretim tarihi zorunlu (siparişteki raf ömrü şartı yüzde: ${l.sart!.rafomru})`);
    const miss = requiredDocs(l.kimyasal, l.sart).filter(t => !l.files?.[t]).map(docAd);
    if (miss.length) e.push(`${n}: tam kabulde tedarikçi belgesi yüklenmeli (${miss.join(', ')}); belge gelmediyse şartlı kabul seçin`);
  }
  if (l.karar !== RET) for (const f of Object.values(l.files ?? {})) { const fe = f && fileError(f); if (fe) e.push(`${n}: ${fe}`); }
  if ((l.karar === SARTLI || l.karar === RET) && !l.aciklama.trim()) e.push(`${n}: şartlı kabul / ret için açıklama yazın`);
  if (num(l.miktar) > 0 && num(l.irsaliyemiktar) > 0 && num(l.miktar) !== num(l.irsaliyemiktar) && !l.aciklama.trim())
    e.push(`${n}: teslim ve irsaliye miktarı farklı; açıklama yazın`);
  return e;
}
export function belgeErrors(bk: BelgeKontrol, lines: Line[], byId: Map<string, Rec>): string[] {
  const e: string[] = [];
  for (const r of BELGE_ROWS) {
    const x = bk[r.key] ?? {};
    if (!x.m) e.push(`Belge kontrolü: "${r.ad}" için mevcut mu sorusunu cevaplayın`);
    else if (x.m === 'UD' && !x.not?.trim()) e.push(`Belge kontrolü: "${r.ad}" uygulanamaz ise gerekçe yazın`);
    else if (x.m === 'E' && x.u == null) e.push(`Belge kontrolü: "${r.ad}" uygun mu işaretleyin`);
  }
  const gerekli = new Set(lines.flatMap(l => requiredDocs(l.kimyasal, l.sart)));
  for (const t of gerekli) if (bk[BK_ANAHTAR[t - C(0)]]?.m === 'UD') e.push(`Belge kontrolü: ${docAd(t)} bu teslimatta gerekli (kimyasal kalem veya satın alma şartı); "uygulanamaz" olamaz`);
  if (lines.some(l => byId.get(ref(l.sak, 'k3_malzeme') ?? '')?.k3_rafomruzorunlu) && bk.skt?.m === 'UD') e.push('Raf ömürlü malzeme var: son kullanma tarihi kontrolü "uygulanamaz" olamaz');
  return e;
}
/** D. kabul kararı (KARAR: Beklemede, Tam kabul, Şartlı kabul, Ret). */
export function overall(lines: { karar?: number }[], teyitsiz: boolean) {
  if (teyitsiz) return C(0);
  if (lines.every(l => l.karar === KABUL)) return C(1);
  if (lines.every(l => l.karar === RET)) return C(3);
  return C(2);
}

/* ------------------------------------------------------------ kayıt */
export type ReceiptIn = {
  sa: Rec; lines: Line[]; irsaliye: string; tip: number; teyitsiz: boolean; bk: BelgeKontrol; genel: string; tedarikcibilgi: boolean; byId: Map<string, Rec>;
};
export function receiptErrors(p: ReceiptIn): string[] {
  const e: string[] = [];
  if (!p.irsaliye.trim()) e.push('İrsaliye no zorunlu');
  const act = p.lines.filter(l => l.include);
  if (!act.length) e.push('Gelen kalem seçilmedi');
  for (const l of act) e.push(...lineErrors(l, p.byId.get(ref(l.sak, 'k3_malzeme') ?? ''), p.bk));
  e.push(...belgeErrors(p.bk, act, p.byId));
  if (overall(act, false) === C(2) && !p.tedarikcibilgi) e.push('Şartlı kabul / kısmi ret var: tedarikçinin bilgilendirildiğini işaretleyin');
  return e;
}

/** Saves the form: IQC record, lines, one HM lot per manufacturer lot, stock movement, NCR for each rejected line,
 *  a CoC (and SDS + CoA for chemicals) to fill for each accepted line, PO received quantities. Returns the IQC id. */
export async function saveReceipt(p: ReceiptIn, who: string): Promise<string> {
  const errs = receiptErrors(p);
  if (errs.length) throw new Error(errs.join(' · '));
  const { sa, byId } = p, act = p.lines.filter(l => l.include), tedId = ref(sa, 'k3_tedarikci');
  const karar = overall(act, p.teyitsiz), at = nowIso();
  const keyOf = (l: Line) => trackKey({ malzno: l.etMalzno, lot: l.ureticilotu, skt: l.skt, musno: l.etMusno });
  const dup = await sameKeyLots(act.map(l => keyOf(l).key));
  const mk = await create(SET.malkabul, {
    'k3_satinalma@odata.bind': bind(SET.satinalma, sa.k3_satinalmaid), ...(tedId ? { 'k3_tedarikci@odata.bind': bind(SET.tedarikci, tedId) } : {}),
    k3_irsaliyeno: p.irsaliye.trim(), k3_kabulzamani: at, k3_teslimtipi: p.tip, k3_karar: karar, k3_teslimalan: who,
    k3_belgekontrol: JSON.stringify({ ...p.bk, ...Object.fromEntries(act.flatMap((l, i) => requiredDocs(l.kimyasal, l.sart).map(t => [satirBelge((i + 1) * 10, t), { m: l.belgeler?.[t] ? 'E' : 'H' }]))) }), k3_tedarikcibilgi: p.tedarikcibilgi,
    k3_aciklama: [p.genel.trim(), p.teyitsiz && 'Tedarikçi teyidi olmadan teslim alındı; lotlar karantinada.'].filter(Boolean).join('\n') || null,
    k3_gecmis: `${stamp(who)}: FR-QMS-007 girdi muayenesi kaydedildi (${act.length} kalem).`,
  });
  const mkId: string = mk.k3_malkabulid, iqc: string = mk.k3_iqcno ?? (await get(SET.malkabul, mkId)).k3_iqcno;
  const recv = new Map<string, number>();
  let satir = 0, ncrs = 0, docs = 0;
  for (const l of act) {
    satir += 10;
    const mzId = ref(l.sak, 'k3_malzeme')!, mz = byId.get(mzId)!;
    const lot = l.ureticilotu.trim(), miktar = num(l.miktar), tk = keyOf(l);
    const et = { k3_etiketmusterino: l.etMusno.trim() || null, k3_etiketmalzemeno: l.etMalzno.trim(), k3_etiketmalzemeadi: l.etMalzad.trim(), k3_takipkey: tk.key };
    const mkk = await create(SET.malkabulkalemi, {
      k3_ad: `${iqc} / ${satir}`, 'k3_malkabul@odata.bind': bind(SET.malkabul, mkId), 'k3_satinalmakalemi@odata.bind': bind(SET.satinalmakalemi, l.sak.k3_satinalmakalemiid),
      'k3_malzeme@odata.bind': bind(SET.malzeme, mzId), k3_satir: satir, k3_ureticilotu: lot, k3_seri: l.seri.trim() || null, k3_miktar: miktar,
      k3_irsaliyemiktar: num(l.irsaliyemiktar), k3_skt: l.skt || null, k3_belgeuygun: !!l.belge, k3_fizikseluygun: !!l.fiziksel, k3_teknikuygun: !!l.teknik,
      k3_karar: l.karar, k3_kimyasal: l.kimyasal, ...et, k3_sicaklik: l.sicaklik.trim() ? num(l.sicaklik) : null, k3_aciklama: l.aciklama.trim() || null,
    });
    const mkkId: string = mkk.k3_malkabulkalemiid;
    const kalite = l.karar === RET || p.teyitsiz ? LOT.karantina : l.skt && l.skt < today() ? LOT.sktGecti : LOT.bekle;
    const hm = await create(SET.hmlot, {
      'k3_malzeme@odata.bind': bind(SET.malzeme, mzId), 'k3_malkabulkalemi@odata.bind': bind(SET.malkabulkalemi, mkkId), k3_ureticilotu: lot,
      k3_skt: l.skt || null, k3_kalitedurumu: kalite, k3_konum: label(DEPO, mz.k3_depolamasarti) || null, k3_giris: miktar, k3_outtimedakika: 0, k3_disarida: false,
      ...et, k3_takipkaynak: tk.src, k3_kabulzamani: at,
    });
    const hmId: string = hm.k3_hmlotid, hmNo: string = hm.k3_hmlotno ?? (await get(SET.hmlot, hmId)).k3_hmlotno;
    await create(SET.hmhareket, { 'k3_hmlot@odata.bind': bind(SET.hmlot, hmId), k3_tur: C(0), k3_miktar: miktar, k3_zaman: at, k3_aciklama: `${iqc} mal kabul · ${tk.key}` });
    if (l.karar === RET) {
      const neden = [l.belge === false && `belge eksik (${requiredDocs(l.kimyasal, l.sart).filter(t => !l.belgeler?.[t]).map(docAd).join(', ')})`, l.fiziksel === false && 'ambalaj / fiziksel hasar', l.teknik === false && 'şartnameye uygun değil'].filter(Boolean).join(', ');
      const ncr = await openNcr({
        kaynak: C(0), kategori: l.belge === false ? C(3) : l.teknik === false ? C(2) : C(1), kapsam: C(2), holdetiket: iqc, hmlotId: hmId, malkabulId: mkId, tedarikciId: tedId,
        miktar, parcano: `${mz.k3_kod} ${mz.k3_ad} · ${hmNo}`, gereksinim: mz.k3_sartname || 'Satın alma şartları', ayirma: true, ayirmayeri: 'Karantina',
        bulgu: `${iqc} girdi muayenesinde (FR-QMS-007) ret: ${neden || 'bkz. açıklama'}. ${l.aciklama.trim()} Üretici lotu ${lot}, irsaliye ${p.irsaliye.trim()}, ${fmtNum(miktar)} ${label(BIRIM, mz.k3_birim)}.`,
      }, who);
      await update(SET.malkabulkalemi, mkkId, { 'k3_ncr@odata.bind': bind(SET.ncr, ncr.k3_ncrid) });
      ncrs++;
    } else {
      for (const tur of requiredDocs(l.kimyasal, l.sart)) {
        const gb = await create(SET.girisbelge, {
          k3_tur: tur, k3_durum: GBD.bekliyor, 'k3_malkabul@odata.bind': bind(SET.malkabul, mkId), 'k3_malkabulkalemi@odata.bind': bind(SET.malkabulkalemi, mkkId),
          'k3_hmlot@odata.bind': bind(SET.hmlot, hmId), ...(tedId ? { 'k3_tedarikci@odata.bind': bind(SET.tedarikci, tedId) } : {}),
          k3_icerik: JSON.stringify(prefill(tur, { mz, lot, seri: l.seri.trim(), miktar, birim: label(BIRIM, mz.k3_birim), skt: l.skt, uretim: l.uretim, saNo: sa.k3_sano, satir: l.sak.k3_satir, ted: byId.get(tedId ?? '')?.k3_ad })),
          k3_gecmis: `${stamp(who)}: ${iqc} kabulünde açıldı.`,
        });
        const f = l.files?.[tur];
        if (f) await attachDoc({ k3_girisbelgeid: gb.k3_girisbelgeid, k3_durum: GBD.bekliyor, k3_gecmis: gb.k3_gecmis ?? `${stamp(who)}: ${iqc} kabulünde açıldı.` }, f, who);
        docs++;
      }
      recv.set(l.sak.k3_satinalmakalemiid, (recv.get(l.sak.k3_satinalmakalemiid) ?? 0) + miktar);
    }
  }
  // PO received quantities (accepted and conditionally accepted material is on site; rejected goes back)
  const ks = await list(SET.satinalmakalemi, { filter: `_k3_satinalma_value eq ${sa.k3_satinalmaid}` });
  let complete = true;
  for (const k of ks) {
    const t = yuvarla((k.k3_teslimalinan ?? 0) + (recv.get(k.k3_satinalmakalemiid) ?? 0));
    if (recv.has(k.k3_satinalmakalemiid)) await update(SET.satinalmakalemi, k.k3_satinalmakalemiid, { k3_teslimalinan: t });
    if (saKalan({ ...k, k3_teslimalinan: t }) > 0) complete = false;
  }
  await update(SET.satinalma, sa.k3_satinalmaid, { k3_durum: complete ? C(4) : C(3) });
  const dupTxt = dup.length ? ` UYARI: aynı tedarikçi etiketi (takip anahtarı) daha önce alındı: ${dup.map(x => `${x.k3_hmlotno} (${x.k3_takipkey})`).join(', ')}.` : '';
  await update(SET.malkabul, mkId, { k3_gecmis: log(mk, who, `${docs} giriş belgesi doldurulacak${ncrs ? `, ${ncrs} ret için NCR açıldı` : ''}.${dupTxt}`) });
  return mkId;
}

/* ------------------------------------------------------------ IQC kaydını okuma */
export async function loadReceipt(id: string) {
  const mk = await get(SET.malkabul, id);
  const [lines, docs, sa] = await Promise.all([
    list(SET.malkabulkalemi, { filter: `_k3_malkabul_value eq ${id}`, orderBy: ['k3_satir asc'] }),
    list(SET.girisbelge, { filter: `_k3_malkabul_value eq ${id}`, orderBy: ['k3_kayitno asc'] }),
    ref(mk, 'k3_satinalma') ? get(SET.satinalma, ref(mk, 'k3_satinalma')!) : Promise.resolve(undefined),
  ]);
  const lots = lines.length ? await list(SET.hmlot, { filter: lines.map(l => `_k3_malkabulkalemi_value eq ${l.k3_malkabulkalemiid}`).join(' or '),
    select: ['k3_hmlotid', 'k3_hmlotno', 'k3_kalitedurumu', '_k3_malkabulkalemi_value', 'k3_skt', 'k3_ureticilotu', 'k3_giris', '_k3_malzeme_value',
      'k3_takipkey', 'k3_takipkaynak', 'k3_etiketmusterino', 'k3_etiketmalzemeno', 'k3_etiketmalzemeadi', 'k3_kabulzamani'] }) : [];
  const ncrIds = lines.map(l => ref(l, 'k3_ncr')).filter(Boolean) as string[];
  const ncrs = ncrIds.length ? await list(SET.ncr, { filter: ncrIds.map(n => `k3_ncrid eq ${n}`).join(' or '), select: ['k3_ncrid', 'k3_ncrno', 'k3_durum'] }) : [];
  return { mk, sa, lines, lots, docs, ncrs };
}
export type Receipt = Awaited<ReturnType<typeof loadReceipt>>;
export const lotOf = (d: Receipt, lineId: string) => d.lots.find(x => ref(x, 'k3_malkabulkalemi') === lineId);
export const docsOf = (d: Receipt, lineId: string) => d.docs.filter(x => ref(x, 'k3_malkabulkalemi') === lineId);
/** What still blocks a lot of this IQC record from being released (empty = releasable or already decided). */
export function lineBlockers(d: Receipt, line: Rec): string[] {
  if (line.k3_karar === RET) return [];
  const b: string[] = [];
  // satın alma şartıyla istenen SDS / CoA kabulde kayıt olarak açılır; o kayıtlar da beklenir
  for (const tur of new Set([...requiredDocs(!!line.k3_kimyasal), ...docsOf(d, line.k3_malkabulkalemiid).map(x => x.k3_tur as number)])) {
    const doc = docsOf(d, line.k3_malkabulkalemiid).find(x => x.k3_tur === tur);
    const ad = ['CoC', 'SDS', 'CoA'][tur - C(0)];
    if (!doc) b.push(`${ad} kaydı yok`);
    else if (doc.k3_durum === GBD.bekliyor) b.push(doc.k3_dosyaadi ? `${ad} doldurulup doğrulanmalı` : `${ad} tedarikçi belgesi yüklenip doğrulanmalı`);
    else if (doc.k3_durum === GBD.uygunsuz) b.push(`${ad} uygun değil`);
  }
  if (line.k3_karar === SARTLI && !d.mk.k3_kkonaylayan) b.push('Şartlı kabul: kalite kontrol onayı gerekli');
  return b;
}

/** Releases lots that are waiting ("Beklemede") once their documents are verified (and KK has signed a conditional acceptance). */
export async function releaseLots(id: string, who: string): Promise<string[]> {
  const d = await loadReceipt(id);
  const done: string[] = [];
  for (const line of d.lines) {
    const lot = lotOf(d, line.k3_malkabulkalemiid);
    if (!lot || lot.k3_kalitedurumu !== LOT.bekle || line.k3_karar === RET || lineBlockers(d, line).length) continue;
    const st = lot.k3_skt && lot.k3_skt < today() ? LOT.sktGecti : LOT.kabul;
    await update(SET.hmlot, lot.k3_hmlotid, { k3_kalitedurumu: st });
    done.push(lot.k3_hmlotno);
  }
  if (done.length) await update(SET.malkabul, id, { k3_gecmis: log(d.mk, who, `Belgeler doğrulandı; lot serbest: ${done.join(', ')} (yeşil etiket).`) });
  return done;
}

/** E. imzalar: kalite kontrol onayı and satın alma bilgisi. Self-approval is not blocked but logged (no role model yet). */
export async function signReceipt(d: Receipt, kind: 'kk' | 'sa', who: string) {
  const self = d.mk.k3_teslimalan && d.mk.k3_teslimalan === who;
  if (kind === 'kk') {
    if (d.mk.k3_kkonaylayan) throw new Error('Kalite kontrol onayı zaten verilmiş.');
    await update(SET.malkabul, d.mk.k3_malkabulid, { k3_kkonaylayan: who, k3_kkonayzamani: nowIso(),
      k3_gecmis: log(d.mk, who, `Kalite kontrol onayı verildi.${self ? ' UYARI: mal kabulü yapan ile kalite onaylayan aynı kişi.' : ''}`) });
    return releaseLots(d.mk.k3_malkabulid, who);
  }
  if (d.mk.k3_sabilgi) throw new Error('Satın alma bilgisi zaten imzalanmış.');
  await update(SET.malkabul, d.mk.k3_malkabulid, { k3_sabilgi: who, k3_sabilgizamani: nowIso(), k3_gecmis: log(d.mk, who, 'Satın alma bilgilendirildi.') });
  return [];
}

/* ------------------------------------------------------------ giriş belgeleri (CoC / SDS / CoA) */
export type FType = 'text' | 'area' | 'date' | 'yn' | 'ghs' | 'signal' | 'tests';
export type FDef = { key: string; label: string; type: FType; req?: boolean; hint?: string; verify?: boolean };
export type Section = { title: string; note?: string; fields: FDef[] };
export type DocData = Record<string, unknown>;
export type TestRow = { p: string; y: string; min: string; max: string; birim: string; s: string; ok?: boolean };

export const GHS = [
  ['GHS01', 'Patlayıcı'], ['GHS02', 'Alevlenir'], ['GHS03', 'Oksitleyici'], ['GHS04', 'Basınçlı gaz'], ['GHS05', 'Aşındırıcı'],
  ['GHS06', 'Akut toksik'], ['GHS07', 'Zararlı / tahriş edici'], ['GHS08', 'Sağlık tehlikesi'], ['GHS09', 'Çevre tehlikesi'],
] as const;
export const TEST_SUGGEST = [
  ['Viskozite', 'ASTM D2196', 'mPa·s'], ['Yoğunluk', 'ISO 1183', 'g/cm³'], ['Jel süresi', 'ASTM D2471', 'dk'], ['Reçine içeriği', 'ASTM D3529', '%'],
  ['Uçucu madde', 'ASTM D3530', '%'], ['Reçine akışı', 'ASTM D3531', '%'], ['Camsı geçiş (Tg)', 'ASTM D7028', '°C'], ['Epoksi eşdeğer ağırlığı', 'ASTM D1652', 'g/eq'],
  ['Alan ağırlığı', 'ASTM D3776', 'g/m²'], ['Nem', 'ASTM D4019', '%'], ['Çekme dayanımı', 'ASTM D3039', 'MPa'],
] as const;

const V = (key: string, label: string): FDef => ({ key, label, type: 'yn', req: true, verify: true });
export const FORMS: Record<number, { title: string; std: string; sections: Section[] }> = {
  [GB.coc]: {
    title: 'Uygunluk Belgesi (CoC)', std: 'FR-QMS-013 alanları · AS9100 8.4.3 / 8.6 · QP-QUA-001 7.1',
    sections: [
      { title: 'Belge ve sözleşme', fields: [
        { key: 'duzenleyen', label: 'Düzenleyen firma (tedarikçi / üretici)', type: 'text', req: true },
        { key: 'adres', label: 'Düzenleyen adresi', type: 'text' },
        { key: 'po', label: 'K3 satın alma no / kalem', type: 'text', req: true },
      ] },
      { title: 'Ürün', fields: [
        { key: 'parca', label: 'Parça no / malzeme tanımı', type: 'text', req: true },
        { key: 'miktar', label: 'Miktar / birim', type: 'text', req: true },
        { key: 'lot', label: 'Lot / batch / seri no', type: 'text', req: true },
        { key: 'sartname', label: 'Çizim ve şartname no / geçerli revizyon', type: 'text', req: true },
        { key: 'uretimtarihi', label: 'Üretim tarihi', type: 'date' },
        { key: 'skt', label: 'Son kullanma tarihi', type: 'date' },
        { key: 'testref', label: 'Test, FAI ve özel proses rapor / sertifika referansları', type: 'area' },
        { key: 'sapma', label: 'Onaylı sapma / imtiyaz no ve müşteri onayı', type: 'text', req: true },
      ] },
      { title: 'Beyan ve yetki', fields: [
        { key: 'beyan', label: 'Uygunluk beyanı var: ürün belirtilen sözleşme ve teknik şartlara uygundur', type: 'yn', req: true },
        { key: 'yetkili', label: 'Serbest bırakmaya yetkili ad / görev', type: 'text', req: true },
        { key: 'imza', label: 'Belge imzalı ve tarihli', type: 'yn', req: true },
      ] },
      { title: 'K3 doğrulaması', note: 'QP-QUA-001 7.1 ve 7.5 (sahte / şüpheli parça kontrolü)', fields: [
        V('d_lot', 'CoC lot no = ambalaj etiketi = irsaliye'), V('d_po', 'PO no, parça no ve miktar eşleşiyor'),
        V('d_spec', 'K3 şartnamesine ve geçerli revizyona atıf doğru'), V('d_sahte', 'Sahte / şüpheli parça belirtisi yok (üretici, tarih, lot tutarlı)'),
      ] },
    ],
  },
  [GB.sds]: {
    title: 'Güvenlik Bilgi Formu (SDS, eski adıyla MSDS)', std: 'GHS (BM Rev.10) · REACH 1907/2006 Ek II · KKDİK · 16 bölüm',
    sections: [
      { title: '1 · Madde / karışım ve şirket tanıtımı', fields: [
        { key: 'urunadi', label: 'Ürün adı (ticari ad)', type: 'text', req: true }, { key: 'urunkodu', label: 'Ürün kodu', type: 'text' },
        { key: 'kullanim', label: 'Belirlenmiş kullanımlar', type: 'text' }, { key: 'uretici', label: 'Üretici / tedarikçi, adres', type: 'text', req: true },
        { key: 'acil', label: 'Acil durum telefonu', type: 'text', req: true },
      ] },
      { title: '2 · Zararlılık tanımlanması', fields: [
        { key: 'ghs', label: 'GHS piktogramları', type: 'ghs' }, { key: 'sinyal', label: 'Uyarı kelimesi', type: 'signal', req: true },
        { key: 'h', label: 'Zararlılık ifadeleri (H)', type: 'area', hint: 'ör. H315, H317, H411' }, { key: 'p', label: 'Önlem ifadeleri (P)', type: 'area', hint: 'ör. P261, P280' },
      ] },
      { title: '3 · Bileşim / bileşenler', fields: [{ key: 'bilesim', label: 'Tehlikeli bileşenler: ad, CAS no, EC no, %, sınıflandırma', type: 'area', req: true }] },
      { title: '4 · İlk yardım önlemleri', fields: [{ key: 'ilkyardim', label: 'Solunum, cilt, göz, yutma', type: 'area' }] },
      { title: '5 · Yangınla mücadele', fields: [{ key: 'yangin', label: 'Uygun söndürücüler, özel tehlikeler', type: 'area' }] },
      { title: '6 · Kaza sonucu serbest kalma', fields: [{ key: 'yayilma', label: 'Kişisel ve çevresel önlemler, temizleme', type: 'area' }] },
      { title: '7 · Elleçleme ve depolama', fields: [{ key: 'depolama', label: 'Güvenli depolama koşulları (sıcaklık, uyumsuz maddeler)', type: 'area', req: true }] },
      { title: '8 · Maruziyet kontrolleri / kişisel korunma', fields: [{ key: 'kkd', label: 'Mesleki maruziyet sınırları ve KKD (eldiven, göz, solunum)', type: 'area', req: true }] },
      { title: '9 · Fiziksel ve kimyasal özellikler', fields: [{ key: 'fizik', label: 'Görünüş, koku, parlama noktası, kaynama noktası, yoğunluk, çözünürlük', type: 'area' }] },
      { title: '10 · Kararlılık ve tepkime', fields: [{ key: 'kararlilik', label: 'Kaçınılacak koşullar ve maddeler, tehlikeli bozunma ürünleri', type: 'area' }] },
      { title: '11 · Toksikolojik bilgiler', fields: [{ key: 'toksik', label: 'Akut toksisite, hassaslaştırma, CMR etkileri', type: 'area' }] },
      { title: '12 · Ekolojik bilgiler', fields: [{ key: 'ekoloji', label: 'Ekotoksisite, kalıcılık, biyobirikim', type: 'area' }] },
      { title: '13 · Bertaraf', fields: [{ key: 'bertaraf', label: 'Atık yönetimi, atık kodu', type: 'text' }] },
      { title: '14 · Taşımacılık', fields: [
        { key: 'un', label: 'UN numarası', type: 'text', hint: 'Tehlikeli değilse "yok"' }, { key: 'tasimasinif', label: 'Taşıma sınıfı (ADR / IATA / IMDG)', type: 'text' },
        { key: 'ambalajgrubu', label: 'Ambalaj grubu', type: 'text' },
      ] },
      { title: '15 · Mevzuat bilgileri', fields: [{ key: 'mevzuat', label: 'KKDİK / REACH, SEA (CLP) ve diğer düzenlemeler', type: 'text' }] },
      { title: '16 · Diğer bilgiler', fields: [{ key: 'revtarih', label: 'SDS revizyon tarihi', type: 'date', req: true }, { key: 'surum', label: 'Sürüm no', type: 'text' }] },
      { title: 'K3 doğrulaması', note: 'QP-QUA-001 7.1: güncel, Türkçe, tehlike sınıfı doğru', fields: [
        V('d_tr', 'Türkçe SDS mevcut'), V('d_16', '16 bölümün tamamı var'), V('d_guncel', 'Güncel sürüm (son revizyon)'),
        V('d_etiket', 'Ambalaj etiketi SDS’teki zararlılık sınıfıyla uyumlu'), V('d_depo', 'Depolama şartı K3 depolama yerine uygun'),
      ] },
    ],
  },
  [GB.coa]: {
    title: 'Analiz Sertifikası (CoA)', std: 'EN 10204 3.1 yapısı · ISO/IEC 17025 · QP-QUA-001 7.1 (kritik malzemede zorunlu)',
    sections: [
      { title: 'Ürün ve lot', fields: [
        { key: 'urunadi', label: 'Ürün adı', type: 'text', req: true }, { key: 'urunkodu', label: 'Ürün kodu', type: 'text' },
        { key: 'uretici', label: 'Üretici', type: 'text', req: true }, { key: 'lot', label: 'Lot / batch no', type: 'text', req: true },
        { key: 'uretimtarihi', label: 'Üretim tarihi', type: 'date', req: true }, { key: 'skt', label: 'Son kullanma tarihi', type: 'date' },
        { key: 'standart', label: 'Ürün şartnamesi / revizyon', type: 'text', req: true },
      ] },
      { title: 'Laboratuvar', fields: [
        { key: 'lab', label: 'Laboratuvar ve akreditasyon no (ISO/IEC 17025)', type: 'text' }, { key: 'analiztarihi', label: 'Analiz tarihi', type: 'date', req: true },
      ] },
      { title: 'Test sonuçları', fields: [{ key: 'tests', label: 'Parametre, yöntem, şartname sınırı, sonuç', type: 'tests', req: true }] },
      { title: 'Onay', fields: [{ key: 'onaylayan', label: 'Kalite onaylayan ad / görev', type: 'text', req: true }, { key: 'imza', label: 'Belge imzalı ve tarihli', type: 'yn', req: true }] },
      { title: 'K3 doğrulaması', fields: [
        V('d_lot', 'CoA lot no = teslim edilen lot'), V('d_spec', 'Tüm sonuçlar K3 şartname sınırları içinde'), V('d_tarih', 'Analiz ve son kullanma tarihleri tutarlı'),
      ] },
    ],
  },
};

type Pre = { mz: Rec; lot: string; seri: string; miktar: number; birim: string; skt?: string; uretim?: string; saNo: string; satir?: number; ted?: string };
function prefill(tur: number, p: Pre): DocData {
  const parca = [p.mz.k3_ureticiurunkodu || p.mz.k3_kod, p.mz.k3_ad].filter(Boolean).join(' · ');
  if (tur === GB.coc) return { duzenleyen: p.mz.k3_uretici || p.ted || '', po: `${p.saNo}${p.satir ? ' / ' + p.satir : ''}`, parca, miktar: `${fmtNum(p.miktar)} ${p.birim}`,
    lot: [p.lot, p.seri].filter(Boolean).join(' / '), sartname: p.mz.k3_sartname || '', skt: p.skt || '', uretimtarihi: p.uretim || '' };
  if (tur === GB.sds) return { urunadi: p.mz.k3_ad, urunkodu: p.mz.k3_ureticiurunkodu || '', uretici: p.mz.k3_uretici || p.ted || '', ghs: [] };
  return { urunadi: p.mz.k3_ad, urunkodu: p.mz.k3_ureticiurunkodu || '', uretici: p.mz.k3_uretici || '', lot: p.lot, skt: p.skt || '', uretimtarihi: p.uretim || '', standart: p.mz.k3_sartname || '',
    tests: [{ p: '', y: '', min: '', max: '', birim: '', s: '' }] };
}

const empty = (v: unknown) => v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length);
/** What prevents verifying the document as suitable. */
export function docErrors(tur: number, data: DocData, belgeno: string, belgetarihi: string, hasFile = true): string[] {
  const e: string[] = [];
  if (!hasFile) e.push('Tedarikçinin gönderdiği belgenin taranmış dosyasını (PDF / JPG) yükleyin');
  if (!belgeno.trim()) e.push('Tedarikçi belge no zorunlu');
  if (!belgetarihi) e.push('Belge tarihi zorunlu');
  for (const s of FORMS[tur].sections) for (const f of s.fields) {
    const v = data[f.key];
    if (f.type === 'yn') { if (f.req && v !== true) e.push(`${f.verify ? 'Doğrulama' : s.title}: "${f.label}" evet olmalı`); continue; }
    if (f.type === 'tests') {
      const rows = ((v as TestRow[]) ?? []).filter(r => r.p.trim() || r.s.trim());
      if (!rows.length) e.push('En az bir test sonucu girin');
      rows.forEach((r, i) => {
        if (!r.p.trim() || !r.s.trim()) e.push(`Test ${i + 1}: parametre ve sonuç zorunlu`);
        if (r.ok == null) e.push(`Test ${i + 1}: uygun mu işaretleyin`);
        else if (!r.ok) e.push(`Test ${i + 1} (${r.p}): şartname dışında; belge "uygun değil" olarak işaretlenmeli`);
      });
      continue;
    }
    if (f.req && empty(v)) e.push(`${s.title}: "${f.label}" zorunlu`);
  }
  return e;
}

/** Tedarikçinin son teslimatının etiketindeki müşteri no (tedarikçinin K3'e verdiği numara). */
export async function sonMusteriNo(tedarikciId: string): Promise<string> {
  const mk = await list(SET.malkabul, { filter: `_k3_tedarikci_value eq ${tedarikciId}`, select: ['k3_malkabulid'], orderBy: ['createdon desc'], top: 10 });
  if (!mk.length) return '';
  const ks = await list(SET.malkabulkalemi, { filter: `(${mk.map(m => `_k3_malkabul_value eq ${m.k3_malkabulid}`).join(' or ')}) and k3_etiketmusterino ne null`, select: ['k3_etiketmusterino'], orderBy: ['createdon desc'], top: 1 });
  return ks[0]?.k3_etiketmusterino ?? '';
}

export async function saveDoc(doc: Rec, data: DocData, belgeno: string, belgetarihi: string, who: string) {
  await update(SET.girisbelge, doc.k3_girisbelgeid, { k3_icerik: JSON.stringify(data), k3_belgeno: belgeno.trim() || null, k3_belgetarihi: belgetarihi || null,
    k3_gecmis: log(doc, who, 'Taslak kaydedildi.') });
}
/** Verify (ok) or reject the document. Verifying releases the lot when nothing else is missing. Returns released lots. */
export async function decideDoc(doc: Rec, data: DocData, belgeno: string, belgetarihi: string, ok: boolean, not: string, who: string): Promise<string[]> {
  const tur = doc.k3_tur as number;
  if (ok) { const e = docErrors(tur, data, belgeno, belgetarihi, !!doc.k3_dosyaadi); if (e.length) throw new Error(e.join(' · ')); }
  else if (!not.trim()) throw new Error('Uygun değil kararı için neyin eksik / hatalı olduğunu yazın.');
  const mk = await get(SET.malkabul, ref(doc, 'k3_malkabul')!, ['k3_teslimalan']);
  const self = mk.k3_teslimalan === who;
  await update(SET.girisbelge, doc.k3_girisbelgeid, {
    k3_icerik: JSON.stringify(data), k3_belgeno: belgeno.trim() || null, k3_belgetarihi: belgetarihi || null, k3_durum: ok ? GBD.dogru : GBD.uygunsuz,
    k3_dogrulayan: who, k3_dogrulamazamani: nowIso(),
    k3_gecmis: log(doc, who, ok ? `Doğrulandı.${self ? ' UYARI: mal kabulü yapan ile doğrulayan aynı kişi.' : ''}` : `Uygun değil: ${not.trim()}`),
  });
  // CoC no lota da yazılır: G2, final muayene, FAI ve müşteri CoC'si lottan okur
  if (ok && tur === GB.coc && ref(doc, 'k3_hmlot')) await update(SET.hmlot, ref(doc, 'k3_hmlot')!, { k3_cocref: belgeno.trim().slice(0, 100) });
  return ok ? releaseLots(ref(doc, 'k3_malkabul')!, who) : [];
}
/** Stores the supplier's scanned document on the record (replaces an earlier file). */
export async function attachDoc(doc: Rec, file: File, who: string) {
  const fe = fileError(file);
  if (fe) throw new Error(fe);
  if (doc.k3_durum === GBD.dogru) throw new Error('Doğrulanmış belgenin dosyası değiştirilemez');
  await uploadFile(SET.girisbelge, doc.k3_girisbelgeid, 'k3_dosya', file);
  await update(SET.girisbelge, doc.k3_girisbelgeid, { k3_dosyaadi: file.name.slice(0, 260), k3_dosyayukleyen: who, k3_dosyazamani: nowIso(),
    k3_gecmis: log(doc, who, `${doc.k3_dosyaadi ? 'Tedarikçi belgesi değiştirildi' : 'Tedarikçi belgesi yüklendi'}: ${file.name} (${Math.ceil(file.size / 1024)} KB).`) });
}
/** A document found unsuitable: open an NCR on the lot (puts it in quarantine). */
export async function docNcr(doc: Rec, not: string, who: string) {
  const lotId = ref(doc, 'k3_hmlot');
  const lot = lotId ? await get(SET.hmlot, lotId, ['k3_hmlotno', 'k3_ureticilotu', 'k3_giris']) : undefined;
  const ad = ['CoC', 'SDS', 'CoA'][(doc.k3_tur as number) - C(0)];
  return openNcr({
    kaynak: C(0), kategori: C(3), kapsam: C(2), hmlotId: lotId, malkabulId: ref(doc, 'k3_malkabul'), tedarikciId: ref(doc, 'k3_tedarikci'), miktar: lot?.k3_giris,
    parcano: lot?.k3_hmlotno, ayirma: true, ayirmayeri: 'Karantina', gereksinim: `${ad} — QP-QUA-001 7.1`,
    bulgu: `Giriş belgesi ${doc.k3_kayitno} (${ad}) uygun değil: ${not.trim() || doc.k3_gecmis?.split('\n').pop()}. Üretici lotu ${lot?.k3_ureticilotu ?? ''}.`,
  }, who);
}
