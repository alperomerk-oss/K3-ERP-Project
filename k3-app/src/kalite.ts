// Quality rules: NCR / MRB (FR-QMS-002, AS9100 8.7), final inspection FQC (FR-QMS-007), FAI (AS9100 8.5.1.3, AS9102) and the G3 gate.
import { bind, C, create, get, list, nowIso, ref, SET, today, update, type Rec } from './data';
import { capaFromNcr, linkNcrToCapa } from './capaflow';
import { cevrimlerOf } from './cevrim';

const chunks = async <T,>(xs: T[], f: (x: T) => Promise<unknown>, n = 8) => { for (let i = 0; i < xs.length; i += n) await Promise.all(xs.slice(i, i + n).map(f)); };
const join = (...xs: (string | undefined | false)[]) => xs.filter(Boolean).join('\n');
const stamp = (who: string) => `${who}, ${new Date().toLocaleString('tr-TR')}`;

/* =====================================================================  NCR  */
// FR-QMS-002-F01 sections: 1 kimlik · 2 sınıflandırma · 3 tanım · 4 karantina · 5 acil önlem · 6 MRB (+ CAPA kararı)
// · 7 yeniden muayene · 8 kapanış. Rules from QP-QMS-005 (uygunsuz ürün) and QP-QMS-004 (CAPA tetikleyicileri).

export type NcrInput = {
  kaynak: number; sinif?: number; kategori?: number; kapsam?: number; bulgu: string; kanit?: string; gereksinim?: string; miktar?: number; parcano?: string;
  sevkedildi?: boolean; ayirma?: boolean; ayirmayeri?: string; holdetiket?: string; holdgerekce?: string;
  isemriId?: string; isemriopId?: string; urunIds?: string[]; urunKodlar?: string[];
  hmlotId?: string; malkabulId?: string; kurcevrimiId?: string; tedarikciId?: string; musteriId?: string; hold?: boolean;
};

/** Opens an NCR and immediately segregates what it covers: lot → Karantina, products → Beklemede, work order → HOLD when asked. */
export async function openNcr(p: NcrInput, who: string): Promise<Rec> {
  if (!p.bulgu.trim()) throw new Error('Uygunsuzluk tanımı yazılmalı (ne, nerede, ne zaman, nasıl tespit edildi).');
  const rec: Rec = {
    k3_kaynak: p.kaynak, k3_sinif: p.sinif ?? null, k3_kategori: p.kategori ?? null, k3_kapsam: p.kapsam ?? null, k3_durum: C(0), k3_tespit: nowIso(), k3_tespiteden: who,
    k3_bulgu: p.bulgu.trim(), k3_kanit: p.kanit?.trim() || null, k3_gereksinim: p.gereksinim?.trim() || null, k3_miktar: p.miktar ?? null, k3_parcano: p.parcano ?? null,
    k3_sevkedildi: !!p.sevkedildi, k3_ayirma: !!p.ayirma, k3_ayirmayeri: p.ayirmayeri?.trim() || null, k3_holdetiket: p.holdetiket?.trim() || null,
    k3_holdgerekce: p.holdgerekce?.trim() || null, k3_urunler: p.urunKodlar?.join(', ') || null,
  };
  const b = (nav: string, set: Parameters<typeof bind>[0], id?: string) => { if (id) rec[`${nav}@odata.bind`] = bind(set, id); };
  b('k3_isemri', SET.isemri, p.isemriId); b('k3_isemriop', SET.isemriop, p.isemriopId); b('k3_urun', SET.urun, p.urunIds?.length === 1 ? p.urunIds[0] : undefined);
  b('k3_hmlot', SET.hmlot, p.hmlotId); b('k3_malkabul', SET.malkabul, p.malkabulId); b('k3_kurcevrimi', SET.kurcevrimi, p.kurcevrimiId);
  b('k3_tedarikci', SET.tedarikci, p.tedarikciId); b('k3_musteri', SET.musteri, p.musteriId);
  const ncr = await create(SET.ncr, rec);
  const id = ncr.k3_ncrid as string;
  if (p.hmlotId) await update(SET.hmlot, p.hmlotId, { k3_kalitedurumu: C(2), 'k3_ncr@odata.bind': bind(SET.ncr, id) });
  if (p.urunIds?.length) await chunks(p.urunIds, u => update(SET.urun, u, { k3_durum: C(2) }));
  if (p.kurcevrimiId) await update(SET.kurcevrimi, p.kurcevrimiId, { 'k3_ncr@odata.bind': bind(SET.ncr, id) });
  if (p.isemriId && p.hold) {
    await update(SET.isemri, p.isemriId, { k3_durum: C(3), 'k3_holdncr@odata.bind': bind(SET.ncr, id) });
    const us = await list(SET.urun, { filter: `_k3_isemri_value eq ${p.isemriId}`, select: ['k3_urunid', 'k3_durum'] });
    await chunks(us.filter(u => [C(0), C(1)].includes(u.k3_durum)), u => update(SET.urun, u.k3_urunid, { k3_durum: C(2) }));
  }
  return get(SET.ncr, id);
}

/** Default for "müşteri onayı gerekli mi?" (FR-QMS-002 §6): repair always, use-as-is when major (QP-QMS-005 8.2). */
export const needsCustomer = (n: { k3_sinif?: number; k3_karar?: number }) => n.k3_karar === C(1) || (n.k3_sinif === C(0) && n.k3_karar === C(0));
/** Use-as-is and repair are the dispositions that can need the customer's approval. */
export const canAskCustomer = (karar?: number) => karar === C(0) || karar === C(1);
/** Rework / repair: re-inspection is mandatory before the product can move on (QP-QMS-005 §9). */
export const needsReinspection = (karar?: number) => karar === C(1) || karar === C(2);
/** CAPA is mandatory (QP-QMS-004 P1 / QP-QMS-005 §10): major NCR, product already shipped, FAI failure, customer return. */
export function capaRequired(n: Rec, sinif = n.k3_sinif): string | null {
  if (sinif === C(0)) return 'Majör NCR (QP-QMS-004: P1, 24 saat)';
  if (n.k3_sevkedildi) return 'Uygunsuz ürün müşteriye sevk edilmiş (QP-QMS-005 §10)';
  if (n.k3_kaynak === C(3)) return 'FAI başarısız (QP-QUA-005 7.4)';
  if (n.k3_kaynak === C(4)) return 'Müşteri iadesi / şikâyeti (QP-SAL-003)';
  return null;
}
/** MRB decision deadline (QP-QMS-005 8.1): 24 h for P1 (major), 72 h for P2. */
export const mrbHours = (n: Rec) => (n.k3_sinif === C(0) ? 24 : 72);
/** MRB decision can be applied (customer approval in place when needed). */
export const decided = (n?: Rec) => !!n && [C(3), C(4), C(5)].includes(n.k3_durum);
/** The NCR no longer holds its products back: decided and, for rework / repair, re-inspected and accepted. */
export const ncrClears = (n: Rec) => decided(n) && (!needsReinspection(n.k3_karar) || [C(0), C(2)].includes(n.k3_ymsonuc ?? -1));

/** Product IDs an NCR covers: the single lookup plus the listed codes. */
export async function ncrUrunler(n: Rec): Promise<Rec[]> {
  const codes = String(n.k3_urunler ?? '').split(/[,\s]+/).filter(Boolean);
  const out: Rec[] = [];
  if (ref(n, 'k3_urun')) out.push(await get(SET.urun, ref(n, 'k3_urun')!, ['k3_urunid', 'k3_urunkodu', 'k3_durum', '_k3_isemri_value']));
  for (const c of codes) if (!out.some(u => u.k3_urunkodu === c)) {
    const r = await list(SET.urun, { filter: `k3_urunkodu eq '${c.replace(/'/g, "''")}'`, top: 1, select: ['k3_urunid', 'k3_urunkodu', 'k3_durum', '_k3_isemri_value'] });
    if (r[0]) out.push(r[0]);
  }
  return out;
}

export type MrbPrep = { sinif?: number; kategori?: number; ayirma: boolean; ayirmayeri: string; holdetiket: string; holdgerekce: string; acilonlem: string; acilsorumlu: string; aciltermin: string };
/** Sections 2, 4 and 5 completed → MRB. */
export async function startMrb(n: Rec, p: MrbPrep) {
  if (n.k3_durum !== C(0)) return;
  if (p.sinif == null) throw new Error('NCR tipi (Majör / Minör) seçilmeli.');
  if (p.kategori == null) throw new Error('Uygunsuzluk kategorisi seçilmeli.');
  if (p.ayirma && !p.ayirmayeri.trim()) throw new Error('Karantina alanı yazılmalı.');
  if (!p.ayirma && !p.holdgerekce.trim()) throw new Error('Hold uygulanmadıysa gerekçesi yazılmalı (QP-QMS-005 §7).');
  if (p.sinif === C(0) && !p.acilonlem.trim()) throw new Error('Majör NCR’de acil önlem (containment) yazılmalı (QP-QMS-004 7.2).');
  await update(SET.ncr, n.k3_ncrid, {
    k3_sinif: p.sinif, k3_kategori: p.kategori, k3_ayirma: p.ayirma, k3_ayirmayeri: p.ayirmayeri.trim() || null, k3_holdetiket: p.holdetiket.trim() || null,
    k3_holdgerekce: p.ayirma ? null : p.holdgerekce.trim(), k3_acilonlem: p.acilonlem.trim() || null, k3_acilsorumlu: p.acilsorumlu.trim() || null,
    k3_aciltermin: p.aciltermin || null, k3_durum: C(1),
  });
}

export type MrbDecision = { karar: number; aciklama: string; sinif: number; musteri: boolean; uyeler: string; capa: boolean; caparef: string; capagerekce: string; kok?: number };
/** MRB decision (section 6). Customer approval, when required, comes before anything is applied. */
export async function decideNcr(n: Rec, p: MrbDecision, who: string) {
  if (![C(0), C(1)].includes(n.k3_durum)) throw new Error('Bu NCR için karar zaten verilmiş.');
  if (!n.k3_ayirma && !n.k3_holdgerekce) throw new Error('Önce karantina (hold) bölümü tamamlanmalı.');
  if (!p.aciklama.trim()) throw new Error('MRB karar gerekçesi / teknik değerlendirme yazılmalı.');
  if (p.sinif === C(0) && !p.uyeler.trim()) throw new Error('Majör NCR’de MRB üyeleri yazılmalı (QP-QMS-005 8.1).');
  if (p.karar === C(4) && !ref(n, 'k3_hmlot') && !ref(n, 'k3_tedarikci')) throw new Error('"İade" yalnız tedarik edilen malzeme için verilir.');
  const must = capaRequired(n, p.sinif);
  if (must && !p.capa) throw new Error(`CAPA açılmalı: ${must}.`);
  if (!p.capa && !p.capagerekce.trim()) throw new Error('CAPA açılmayacaksa gerekçesi yazılmalı.');
  const cust = canAskCustomer(p.karar) && p.musteri;
  let capaNo: string | null = null;
  const self = n.k3_tespiteden && n.k3_tespiteden === who ? ' · UYARI: karar, NCR’yi açan kişi tarafından verildi.' : '';
  await update(SET.ncr, n.k3_ncrid, {
    k3_sinif: p.sinif, k3_karar: p.karar, k3_kararaciklama: p.aciklama.trim() + self, k3_kararveren: who, k3_karartarihi: nowIso(), k3_mrbuyeleri: p.uyeler.trim() || null,
    k3_dof: p.capa, k3_capagerekce: p.capa ? null : p.capagerekce.trim(), k3_kokkategori: p.kok ?? null,
    k3_musterionay: cust ? C(1) : C(0), k3_durum: cust ? C(2) : C(3),
  });
  if (p.capa && !ref(n, 'k3_capa')) {
    const c = p.caparef.trim() ? await linkNcrToCapa(n, p.caparef) : await capaFromNcr({ ...n, k3_sinif: p.sinif }, p.sinif, who);
    capaNo = c.k3_capano;
  }
  if (!cust) await applyDecision({ ...n, k3_karar: p.karar });
  return capaNo;
}

export async function customerAnswer(n: Rec, ok: boolean, refNo: string, who: string) {
  if (n.k3_durum !== C(2)) throw new Error('NCR müşteri onayı beklemiyor.');
  if (!refNo.trim()) throw new Error('Müşteri onay / ret yazısının referansı girilmeli.');
  if (ok) {
    await update(SET.ncr, n.k3_ncrid, { k3_musterionay: C(2), k3_musterionayref: refNo.trim(), k3_durum: C(3) });
    await applyDecision(n);
  } else {
    await update(SET.ncr, n.k3_ncrid, {
      k3_musterionay: C(3), k3_musterionayref: refNo.trim(), k3_durum: C(1), k3_karar: null,
      k3_kararaciklama: join(n.k3_kararaciklama, `Müşteri kararı reddetti (${refNo.trim()}; ${stamp(who)}). Yeni MRB kararı gerekli.`),
    });
  }
}

const ieOpen = async (u: Rec) => { const id = ref(u, 'k3_isemri'); if (!id) return false; const ie = await get(SET.isemri, id, ['k3_durum']); return ie.k3_durum < C(4); };

/** Effects of the decision on products and lots. Work-order HOLD is released separately by quality. */
async function applyDecision(n: Rec) {
  const k = n.k3_karar;
  for (const u of await ncrUrunler(n)) {
    let d: number;
    if (k === C(3)) d = C(5);                               // hurda
    else if (needsReinspection(k)) d = C(4);                // tamir / yeniden işleme → re-inspection
    else d = (await ieOpen(u)) ? C(1) : C(3);               // kabul (use-as-is) / eski "sınıf düşürme"
    await update(SET.urun, u.k3_urunid, { k3_durum: d });
  }
  const lot = ref(n, 'k3_hmlot');
  if (lot && (k === C(0) || k === C(5))) await update(SET.hmlot, lot, { k3_kalitedurumu: C(1) });
}

/** Section 7: how the decision was carried out and, for rework / repair, the re-inspection. A rejected re-inspection goes back to MRB. */
export async function ncrImplement(n: Rec, p: { uygulama: string; ym?: number; ymnot: string }, who: string) {
  if (n.k3_durum !== C(3)) throw new Error('NCR karar uygulama aşamasında değil.');
  if (!p.uygulama.trim()) throw new Error('Karar uygulama kaydı yazılmalı (hurda kaydı, iade irsaliyesi, rework iş talimatı vb.).');
  const re = needsReinspection(n.k3_karar);
  if (re && p.ym == null) throw new Error('Rework / repair sonrası yeniden muayene sonucu girilmeli (QP-QMS-005 §9).');
  if (re && p.ym !== C(0) && !p.ymnot.trim()) throw new Error('Red veya koşullu kabulde yeniden muayene notu yazılmalı.');
  const data: Rec = { k3_uygulama: p.uygulama.trim() };
  if (re) Object.assign(data, { k3_ymsonuc: p.ym, k3_ymyapan: who, k3_ymtarih: nowIso(), k3_ymnot: p.ymnot.trim() || null });
  if (re && p.ym === C(1)) {
    await update(SET.ncr, n.k3_ncrid, { ...data, k3_durum: C(1), k3_karar: null, k3_musterionay: null,
      k3_kararaciklama: join(n.k3_kararaciklama, `Yeniden muayene RED (${stamp(who)}): ${p.ymnot.trim()}. Yeni MRB kararı gerekli.`) });
    await chunks(await ncrUrunler(n), u => update(SET.urun, u.k3_urunid, { k3_durum: C(2) }));
    return;
  }
  await update(SET.ncr, n.k3_ncrid, { ...data, k3_durum: C(4) });
  if (re) for (const u of await ncrUrunler(n)) if (u.k3_durum === C(4)) await update(SET.urun, u.k3_urunid, { k3_durum: (await ieOpen(u)) ? C(1) : C(3) });
}

/** Section 8: closure by the quality manager. Open CAPA keeps going on its own record ("CAPA'ya devredildi"). */
export async function closeNcr(n: Rec, not: string, who: string) {
  if (n.k3_durum !== C(4)) throw new Error('NCR kapanış aşamasında değil.');
  const ie = ref(n, 'k3_isemri');
  if (ie) { const w = await get(SET.isemri, ie, ['k3_durum', '_k3_holdncr_value']); if (w.k3_durum === C(3) && ref(w, 'k3_holdncr') === n.k3_ncrid) throw new Error('İş emri hâlâ bu NCR nedeniyle HOLD durumunda. Önce HOLD kaldırılmalı.'); }
  const self = n.k3_tespiteden === who ? 'UYARI: NCR’yi açan kişi kapattı (form: kapanış Kalite Müdürü onayı).' : '';
  await update(SET.ncr, n.k3_ncrid, { k3_dogrulama: join(not.trim(), self) || null, k3_kapatan: who, k3_kapanis: nowIso(), k3_durum: C(5) });
}

export async function cancelNcr(n: Rec, gerekce: string, who: string) {
  if (!gerekce.trim()) throw new Error('İptal gerekçesi yazılmalı.');
  if (n.k3_durum >= C(3)) throw new Error('Karar uygulanmış NCR iptal edilemez.');
  await update(SET.ncr, n.k3_ncrid, { k3_durum: C(6), k3_kararaciklama: join(n.k3_kararaciklama, `İptal: ${gerekce.trim()} (${stamp(who)})`) });
}

/* ===============================================================  measurements  */

export type Char = { ad: string; balon?: number; bolge?: string; nominal?: number; alt?: number; ust?: number; birim?: string; cihaz?: string; kritik?: boolean; nitel?: boolean };
/** OK when the value lies within limits, or the attribute result is OK. */
export function judge(c: { k3_alt?: number; k3_ust?: number }, olcum?: number | null, nitel?: string | null): number | null {
  if (nitel != null && nitel !== '') return /^(ok|uygun|evet|var)$/i.test(nitel.trim()) ? C(0) : C(1);
  if (olcum == null || isNaN(olcum)) return null;
  if (c.k3_alt != null && olcum < c.k3_alt) return C(1);
  if (c.k3_ust != null && olcum > c.k3_ust) return C(1);
  return C(0);
}

async function checkGauge(cihazId: string | undefined, ist: Map<string, Rec>) {
  const g = cihazId ? ist.get(cihazId) : undefined;
  if (g?.k3_kalibrasyonbitis && g.k3_kalibrasyonbitis < today()) throw new Error(`${g.k3_kod} kalibrasyon süresi geçmiş; bu cihazla ölçüm kaydedilemez.`);
}

export async function addChar(owner: { muayene?: string; fai?: string }, c: Char, ist: Map<string, Rec>) {
  if (!c.ad.trim()) throw new Error('Karakteristik adı yazılmalı.');
  if (!c.nitel && c.alt == null && c.ust == null) throw new Error('Ölçülebilir karakteristik için alt veya üst sınır girilmeli (niteliksel ise işaretleyin).');
  if (c.alt != null && c.ust != null && c.alt > c.ust) throw new Error('Alt sınır üst sınırdan büyük olamaz.');
  await checkGauge(c.cihaz, ist);
  const rec: Rec = {
    k3_ad: c.ad.trim(), k3_balon: c.balon ?? null, k3_bolge: c.bolge || null, k3_nominal: c.nominal ?? null, k3_alt: c.alt ?? null, k3_ust: c.ust ?? null,
    k3_birim: c.nitel ? 'OK/NOK' : c.birim || null, k3_kritik: !!c.kritik,
  };
  if (owner.muayene) rec['k3_muayene@odata.bind'] = bind(SET.muayene, owner.muayene);
  if (owner.fai) rec['k3_fai@odata.bind'] = bind(SET.fai, owner.fai);
  if (c.cihaz) rec['k3_cihaz@odata.bind'] = bind(SET.istasyon, c.cihaz);
  return create(SET.olcum, rec);
}

/** Saves one measured value (FQC: one row per characteristic × product ID, FAI: on the definition row itself). */
export async function saveValue(def: Rec, urunId: string | undefined, rows: Rec[], val: string, ist: Map<string, Rec>) {
  await checkGauge(ref(def, 'k3_cihaz'), ist);
  const nitel = def.k3_birim === 'OK/NOK';
  const num = Number(val.replace(',', '.'));
  if (val.trim() && !nitel && isNaN(num)) throw new Error(`${def.k3_ad}: sayı girilmeli.`);
  const data: Rec = nitel ? { k3_niteliksel: val.trim() || null, k3_olcum: null } : { k3_olcum: val.trim() ? num : null, k3_niteliksel: null };
  data.k3_sonuc = judge(def, data.k3_olcum, data.k3_niteliksel);
  if (!urunId) return update(SET.olcum, def.k3_olcumid, data);
  const row = rows.find(r => ref(r, 'k3_urun') === urunId && r.k3_ad === def.k3_ad && !!ref(r, 'k3_urun'));
  if (row) return update(SET.olcum, row.k3_olcumid, data);
  const rec: Rec = {
    k3_ad: def.k3_ad, k3_balon: def.k3_balon, k3_bolge: def.k3_bolge, k3_nominal: def.k3_nominal, k3_alt: def.k3_alt, k3_ust: def.k3_ust,
    k3_birim: def.k3_birim, k3_kritik: def.k3_kritik, ...data,
    'k3_muayene@odata.bind': bind(SET.muayene, ref(def, 'k3_muayene')!), 'k3_urun@odata.bind': bind(SET.urun, urunId),
  };
  if (ref(def, 'k3_cihaz')) rec['k3_cihaz@odata.bind'] = bind(SET.istasyon, ref(def, 'k3_cihaz')!);
  return create(SET.olcum, rec);
}

/* =====================================================================  FQC  */
// FR-QMS-007 final muayene / sevkiyat onayı + QP-QUA-003. Section B checklist is per lot; items 1 and 3 come from the
// per-product measurements (dimensional / attribute), the other eight are answered once for the lot.

export type CheckItem = { key: string; ad: string; kriter: string; /** `sevk`: muayenede henüz var olamaz (CoC FQC onayından sonra düzenlenir); FR-LOG-005'te doğrulanır. */ auto?: 'boyut' | 'gorsel' | 'sevk'; kategori: number };
export const FQC_LISTE: CheckItem[] = [
  { key: 'boyut', ad: 'Boyutsal uygunluk', kriter: 'Çizim toleransları', auto: 'boyut', kategori: C(0) },
  { key: 'yuzey', ad: 'Yüzey kalitesi', kriter: 'Spesifikasyon sınırları', kategori: C(1) },
  { key: 'gorsel', ad: 'Görsel muayene (hasar, çatlak, boşluk)', kriter: 'Sıfır majör hata', auto: 'gorsel', kategori: C(1) },
  { key: 'malzeme', ad: 'Malzeme uygunluğu (CoC / CoA)', kriter: 'Şartnameye uygun malzeme', kategori: C(2) },
  { key: 'agirlik', ad: 'Ağırlık kontrolü', kriter: 'Teknik şartname', kategori: C(0) },
  { key: 'etiket', ad: 'Etiketleme (parça no, lot, rev)', kriter: 'Doğru ve okunabilir', kategori: C(6) },
  { key: 'fod', ad: 'FOD kontrolü', kriter: 'Yabancı cisim yok', kategori: C(5) },
  { key: 'ambalaj', ad: 'Ambalaj uygunluğu', kriter: 'QP-LOG-002 ambalaj sınıfı', kategori: C(6) },
  { key: 'coc', ad: 'CoC hazır ve imzalı', kriter: 'Müşteri gereksinimi', auto: 'sevk', kategori: C(3) },
  { key: 'packing', ad: 'Packing list doğruluğu', kriter: 'Miktar, lot, parça no eşleşmesi', auto: 'sevk', kategori: C(3) },
];
/** E = evet (uygun), H = hayır, UD = uygulanamaz (gerekçe "gözlem" alanında). */
export type CheckAns = { s?: 'E' | 'H' | 'UD'; not?: string };
export type FqcListe = { v: 2; items: Record<string, CheckAns> };
export const parseJson = <T,>(s?: string, d = {} as T): T => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
export const fqcListe = (m: Rec): FqcListe => { const x = parseJson<Partial<FqcListe>>(m.k3_gorsel); return x.v === 2 ? (x as FqcListe) : { v: 2, items: {} }; };
const GORSEL_AD = 'Görsel muayene (hasar, çatlak, boşluk, delaminasyon)';
const isAttr = (def: Rec) => def.k3_birim === 'OK/NOK';

export async function loadFqc(id: string) {
  const [m, rows] = await Promise.all([get(SET.muayene, id), list(SET.olcum, { filter: `_k3_muayene_value eq ${id}`, orderBy: ['k3_balon asc', 'createdon asc'] })]);
  const [ie, urun] = await Promise.all([
    get(SET.isemri, ref(m, 'k3_isemri')!),
    list(SET.urun, { filter: `_k3_isemri_value eq ${ref(m, 'k3_isemri')}`, orderBy: ['k3_urunkodu asc'], select: ['k3_urunid', 'k3_urunkodu', 'k3_durum'] }),
  ]);
  let po = '';
  try { const sk = ref(ie, 'k3_sipariskalemi'); if (sk) { const k = await get(SET.sipariskalemi, sk, ['_k3_siparis_value']); const sp = ref(k, 'k3_siparis'); if (sp) po = (await get(SET.siparis, sp, ['k3_musteripono'])).k3_musteripono ?? ''; } } catch { /* PO is informative only */ }
  return { m, ie, po, urun, defs: rows.filter(r => !ref(r, 'k3_urun')), vals: rows.filter(r => !!ref(r, 'k3_urun')) };
}

/** Starts the final inspection of a work order; characteristics are copied from the part's approved FAI when there is one,
 *  and the per-part visual check of QP-QUA-003 7.1 is always added. */
export async function startFqc(ie: Rec, who: string): Promise<string> {
  if (![C(2), C(4)].includes(ie.k3_durum)) throw new Error('Final muayene yalnız üretimdeki veya üretimi tamamlanmış iş emrine açılır.');
  const open = await list(SET.muayene, { filter: `_k3_isemri_value eq ${ie.k3_isemriid} and k3_durum eq ${C(0)}`, top: 1, select: ['k3_muayeneid'] });
  if (open.length) return open[0].k3_muayeneid;
  const m = await create(SET.muayene, {
    'k3_isemri@odata.bind': bind(SET.isemri, ie.k3_isemriid), k3_parcano: ie.k3_parcano, k3_parcarev: ie.k3_parcarev,
    k3_durum: C(0), k3_muayeneci: who, k3_baslangic: nowIso(), k3_gorsel: JSON.stringify({ v: 2, items: {} }),
  });
  const fai = await approvedFai(ie.k3_parcano, ie.k3_parcarev, ref(ie, 'k3_musteri'));
  let n = 0;
  if (fai) {
    const defs = await list(SET.olcum, { filter: `_k3_fai_value eq ${fai.k3_faiid}`, orderBy: ['k3_balon asc'] });
    n = defs.length;
    await chunks(defs, d => create(SET.olcum, {
      k3_ad: d.k3_ad, k3_balon: d.k3_balon, k3_bolge: d.k3_bolge, k3_nominal: d.k3_nominal, k3_alt: d.k3_alt, k3_ust: d.k3_ust, k3_birim: d.k3_birim, k3_kritik: d.k3_kritik,
      'k3_muayene@odata.bind': bind(SET.muayene, m.k3_muayeneid), ...(ref(d, 'k3_cihaz') ? { 'k3_cihaz@odata.bind': bind(SET.istasyon, ref(d, 'k3_cihaz')!) } : {}),
    }));
    await update(SET.muayene, m.k3_muayeneid, { k3_kontrolplani: `${fai.k3_faino} karakteristikleri` });
  }
  await create(SET.olcum, { k3_ad: GORSEL_AD, k3_balon: n + 1, k3_bolge: 'QP-QUA-003 7.1 · 500 lux, 4× büyüteç', k3_birim: 'OK/NOK', 'k3_muayene@odata.bind': bind(SET.muayene, m.k3_muayeneid) });
  return m.k3_muayeneid;
}

/** Per product ID: failed characteristics (dimensional / attribute) and how many are still to measure. */
export function fqcResults(d: Awaited<ReturnType<typeof loadFqc>>) {
  return d.urun.map(u => {
    const vs = d.defs.map(def => ({ def, v: d.vals.find(v => ref(v, 'k3_urun') === u.k3_urunid && v.k3_ad === def.k3_ad) }));
    const failed = vs.filter(x => x.v?.k3_sonuc === C(1));
    return { u, fails: failed.map(x => x.def.k3_ad as string), failAttr: failed.some(x => isAttr(x.def)), failDim: failed.some(x => !isAttr(x.def)), missing: vs.filter(x => x.v?.k3_sonuc == null).length };
  });
}
const inScope = (u: Rec) => ![C(5), C(6)].includes(u.k3_durum);

/** Section B answers: the two automatic items are derived from the measurement table. */
export function fqcChecklist(d: Awaited<ReturnType<typeof loadFqc>>) {
  const res = fqcResults(d).filter(r => inScope(r.u));
  const li = fqcListe(d.m);
  return FQC_LISTE.map(it => {
    if (!it.auto) return { it, ...li.items[it.key] };
    // önceki sürümde tamamlanmış kayıtta verilen cevap korunur
    if (it.auto === 'sevk') { const eski = d.m.k3_durum === C(0) ? undefined : li.items[it.key]; return { it, not: 'Sevkiyat kontrolünde doğrulanır (FR-LOG-005)', ...eski } as { it: CheckItem } & CheckAns; }
    const defs = d.defs.filter(def => (it.auto === 'gorsel') === isAttr(def));
    if (!defs.length) return { it, s: it.auto === 'boyut' ? undefined : undefined, not: 'Karakteristik tanımlı değil' } as { it: CheckItem } & CheckAns;
    const vals = res.flatMap(r => defs.map(def => d.vals.find(v => ref(v, 'k3_urun') === r.u.k3_urunid && v.k3_ad === def.k3_ad)));
    const bad = res.filter(r => defs.some(def => d.vals.find(v => ref(v, 'k3_urun') === r.u.k3_urunid && v.k3_ad === def.k3_ad)?.k3_sonuc === C(1)));
    const s: CheckAns['s'] = vals.some(v => v?.k3_sonuc == null) ? undefined : bad.length ? 'H' : 'E';
    return { it, s, not: bad.length ? `Uygunsuz: ${bad.map(r => r.u.k3_urunkodu).join(', ')}` : vals.length ? `${res.length} ürün ölçüldü` : '' };
  });
}

/** QP-QUA-003 §6 preconditions, shown on the inspection (information; the release gates enforce the hard ones). */
export async function fqcPrecheck(ie: Rec, defs: Rec[], ist: Map<string, Rec>) {
  const id = ie.k3_isemriid;
  const [ops, ncrs, tk, cy] = await Promise.all([
    list(SET.isemriop, { filter: `_k3_isemri_value eq ${id}`, select: ['k3_durum'] }),
    list(SET.ncr, { filter: `_k3_isemri_value eq ${id} and k3_durum lt ${C(5)}`, select: ['k3_ncrno'] }),
    list(SET.tuketim, { filter: `_k3_isemri_value eq ${id}`, select: ['_k3_hmlot_value'] }),
    cevrimlerOf(id),
  ]);
  const lots = await Promise.all([...new Set(tk.map(t => ref(t, 'k3_hmlot')!).filter(Boolean))].map(l => get(SET.hmlot, l, ['k3_hmlotno', 'k3_cocref'])));
  const openOps = ops.filter(o => ![C(3), C(4)].includes(o.k3_durum)).length;
  const noCoc = lots.filter(l => !l.k3_cocref);
  const cyBad = cy.filter(c => c.k3_sonuc !== C(1));
  const gauges = defs.map(d => ist.get(ref(d, 'k3_cihaz') ?? '')).filter(Boolean) as Rec[];
  const boyut = defs.filter(d => !isAttr(d)), cihazsiz = boyut.filter(d => !ist.get(ref(d, 'k3_cihaz') ?? '')).length, tarihsiz = [...new Set(gauges.filter(g => !g.k3_kalibrasyonbitis).map(g => g.k3_kod))];
  const daqsiz = cy.filter(c => !String(c.k3_daqdosya ?? '').trim());
  const expired = gauges.filter(g => g.k3_kalibrasyonbitis && g.k3_kalibrasyonbitis < today());
  let fai: [boolean, string] = [true, 'FAI gerekmiyor'];
  if (ie.k3_faigerekli) { const f = ref(ie, 'k3_fai') ? await get(SET.fai, ref(ie, 'k3_fai')!, ['k3_faino', 'k3_durum']) : undefined; fai = [f?.k3_durum === C(3), f ? `${f.k3_faino}: ${f.k3_durum === C(3) ? 'onaylı' : 'onaylı değil'}` : 'FAI yok']; }
  return [
    { ad: 'Yolculuk kartı tüm adımlarda tamam', ok: !openOps && ops.length > 0, not: ops.length ? (openOps ? `${openOps} adım açık` : `${ops.length} adım tamam`) : 'Rota yok' },
    { ad: 'Bu lot / parça için açık NCR yok', ok: !ncrs.length, not: ncrs.map(n => n.k3_ncrno).join(', ') || 'Yok' },
    { ad: 'Kullanılan malzemelerin CoC / CoA’ları mevcut', ok: lots.length > 0 && !noCoc.length, not: lots.length ? (noCoc.length ? `CoC eksik: ${noCoc.map(l => l.k3_hmlotno).join(', ')}` : `${lots.length} lot`) : 'Tüketim kaydı yok' },
    { ad: 'Kür datalogger kaydı incelendi ve uygun', ok: cy.length > 0 && !cyBad.length && !daqsiz.length, not: cy.length ? (cyBad.length ? `İncelenmemiş / sapmalı: ${cyBad.map(c => c.k3_cyno).join(', ')}` : daqsiz.length ? `DAQ dosyası yazılmamış: ${daqsiz.map(c => c.k3_cyno).join(', ')}` : `${cy.length} çevrim uygun`) : 'Kür çevrimi yok' },
    { ad: 'Ölçüm cihazları kalibre', ok: boyut.length > 0 && !cihazsiz && !tarihsiz.length && !expired.length, not: expired.length ? `Süresi geçmiş: ${expired.map(g => g.k3_kod).join(', ')}` : !boyut.length ? 'Boyutsal karakteristik yok' : cihazsiz ? `${cihazsiz} ölçüde cihaz seçilmemiş` : tarihsiz.length ? `Kalibrasyon tarihi tanımlı değil: ${tarihsiz.join(', ')}` : `${new Set(gauges.map(g => g.k3_kod)).size} cihaz` },
    { ad: 'FAI tetikleyicisi kontrol edildi', ok: fai[0], not: fai[1] },
  ];
}

/** Closes section B/C. Failed products get one NCR each; a lot-level "Hayır" opens one NCR for the lot. */
export async function completeFqc(d: Awaited<ReturnType<typeof loadFqc>>, who: string) {
  if (d.m.k3_durum !== C(0)) throw new Error('Muayene tamamlanmış.');
  if (!d.defs.length) throw new Error('En az bir karakteristik tanımlanmalı (kontrol planı / çizim).');
  const res = fqcResults(d).filter(r => inScope(r.u));
  const eksik = res.filter(r => r.missing);
  if (eksik.length) throw new Error(`Eksik ölçüm: ${eksik.map(r => `${r.u.k3_urunkodu} (${r.missing})`).join(', ')}`);
  const list10 = fqcChecklist(d);
  const bos = list10.filter(x => !x.it.auto && !x.s);
  if (bos.length) throw new Error(`Kontrol listesinde cevaplanmamış madde: ${bos.map(x => x.it.ad).join(', ')}`);
  const udNot = list10.filter(x => x.s === 'UD' && !x.not?.trim());
  if (udNot.length) throw new Error(`"Uygulanamaz" için gerekçe yazılmalı: ${udNot.map(x => x.it.ad).join(', ')}`);
  const base = { kaynak: C(2), isemriId: d.ie.k3_isemriid, musteriId: ref(d.ie, 'k3_musteri'), parcano: `${d.ie.k3_parcano ?? ''} ${d.ie.k3_parcarev ?? ''}`.trim(),
    ayirma: true, ayirmayeri: 'Final muayene ret alanı', holdetiket: d.m.k3_muayeneno, gereksinim: d.m.k3_kontrolplani || 'Kontrol planı / çizim' };
  const bad = res.filter(r => r.fails.length);
  for (const r of bad) {
    await openNcr({ ...base, kategori: r.failDim ? C(0) : C(1), kapsam: C(0), urunIds: [r.u.k3_urunid], urunKodlar: [r.u.k3_urunkodu], miktar: 1,
      bulgu: `${d.m.k3_muayeneno} final muayene: ${r.fails.join('; ')}`, kanit: 'Ölçüm değerleri FQC kaydında' }, who);
  }
  const lotBad = list10.filter(x => !x.it.auto && x.s === 'H');
  if (lotBad.length) {
    const us = res.filter(r => !r.fails.length).map(r => r.u);
    await openNcr({ ...base, kategori: lotBad[0].it.kategori, kapsam: C(2), urunIds: us.map(u => u.k3_urunid), urunKodlar: us.map(u => u.k3_urunkodu), miktar: us.length,
      bulgu: `${d.m.k3_muayeneno} final muayene kontrol listesi: ${lotBad.map(x => `${x.it.ad}${x.not ? ` (${x.not})` : ''}`).join('; ')}` }, who);
  }
  const red = bad.length > 0 || lotBad.length > 0;
  await update(SET.muayene, d.m.k3_muayeneid, { k3_durum: C(1), k3_bitis: nowIso(), k3_sonuc: red ? C(1) : C(0), k3_muayeneci: d.m.k3_muayeneci || who });
  return bad.length + (lotBad.length ? 1 : 0);
}

/** Section D: quality engineer's approval = release signature (QP-QUA-003 §10), with the change-control box. */
export async function approveFqc(m: Rec, p: { degisiklik: string; gecicizin: string }, who: string, admin = '') {
  if (m.k3_durum !== C(1)) throw new Error('Önce muayene tamamlanmalı.');
  if (m.k3_onaylayan) throw new Error('Kalite onayı zaten verilmiş.');
  if (!p.degisiklik.trim()) throw new Error('Değişiklik kontrolü doldurulmalı: ECR/ECO ve FR-QMS-021 no, ya da "Değişiklik yok".');
  const self = admin ? `${admin} (${stamp(who)})` : m.k3_muayeneci === who ? `UYARI: muayeneyi yapan kişi onayladı (${stamp(who)}).` : '';
  await update(SET.muayene, m.k3_muayeneid, { k3_onaylayan: who, k3_onayzamani: nowIso(), k3_degisiklik: p.degisiklik.trim(), k3_gecicizin: p.gecicizin.trim() || null, k3_notlar: join(m.k3_notlar, self) || null });
}

/** Admin bekleyen kalite ve (sonuç kabulse) sevkiyat onayını birlikte verir. */
export async function fqcAdmin(m0: Rec, p: { degisiklik: string; gecicizin: string }, who: string, admin: string) {
  let m = m0; const imza = `${who} (admin)`;
  if (!m.k3_onaylayan) await approveFqc(m, p, imza, admin);
  else await update(SET.muayene, m.k3_muayeneid, { k3_notlar: join(m.k3_notlar, `${admin} (${stamp(who)})`) });
  m = await get(SET.muayene, m.k3_muayeneid);
  if (m.k3_sonuc === C(0) && !m.k3_sevkonay) await shipApproveFqc(m, imza);
}

export async function shipApproveFqc(m: Rec, who: string) {
  if (!m.k3_onaylayan) throw new Error('Sevkiyat onayı, kalite onayından sonra verilir.');
  if (m.k3_sonuc !== C(0)) throw new Error('Red sonuçlu muayene için sevkiyat onayı verilemez; uygunsuz ürünler NCR ile yönetilir.');
  await update(SET.muayene, m.k3_muayeneid, { k3_sevkonay: who, k3_sevkonayzamani: nowIso() });
}

/* =====================================================================  FAI  */
// FR-QMS-009 (A genel · B boyutsal · C malzeme ve proses doğrulama · D fonksiyonel test · E sonuç · F imzalar)
// with the AS9102 Form 1-3 structure of QP-QUA-005 §7.

export const FAI_DOGRULAMA = [
  { key: 'malzeme', ad: 'Malzeme uygunluğu', gereksinim: 'Çizim / BOM’daki malzeme', belge: 'CoC / CoA' },
  { key: 'proses', ad: 'Proses uygunluğu', gereksinim: 'Onaylı proses parametreleri', belge: 'Kürleme kayıt formu (FR-QMS-008)' },
  { key: 'yuzey', ad: 'Yüzey işlem', gereksinim: 'Spesifikasyon', belge: 'Test raporu / sertifika' },
  { key: 'etiket', ad: 'Etiketleme', gereksinim: 'Müşteri gereksinimi', belge: 'Görsel kontrol' },
  { key: 'izlenebilirlik', ad: 'Kayıt izlenebilirliği', gereksinim: 'Lot / seri no takibi', belge: 'İş emri + CoC' },
];
export type FaiTest = { ad: string; sartname: string; sonuc: string; kriter: string; ok?: boolean };
export type Form2 = {
  malzeme: { malzeme?: string; spes?: string; hmlot?: string; ureticilotu?: string; coc?: string; skt?: string }[];
  proses: { cy?: string; recete?: string; ekipman?: string; parametre?: string; sonuc?: number }[];
  dogrulama?: Record<string, 'U' | 'D' | 'UD'>; testler?: FaiTest[];
};
/** New part and the 2-year gap need a full FAI (QP-QUA-005 7.1). */
export const fullFaiOnly = (neden?: number) => neden === C(0) || neden === C(5);

/** Parça no müşteriye aittir: başka müşterinin aynı numaralı parçasının FAI'si geçmez. Müşterisi yazılmamış eski FAI kabul edilir. */
const faiMusteri = (musteri?: string) => (f: Rec) => !musteri || !ref(f, 'k3_musteri') || ref(f, 'k3_musteri') === musteri;
export async function approvedFai(parcano?: string, rev?: string, musteri?: string) {
  if (!parcano) return undefined;
  const r = await list(SET.fai, { filter: `k3_parcano eq '${parcano.replace(/'/g, "''")}' and k3_durum eq ${C(3)}`, orderBy: ['k3_onayzamani desc'] });
  return r.filter(faiMusteri(musteri)).find(f => (f.k3_parcarev ?? '') === (rev ?? ''));
}

/** G3: is a (new) FAI required for this part number / revision, and why. */
export async function faiNeed(parcano?: string, rev?: string, musteri?: string): Promise<{ need: boolean; neden?: number; why: string }> {
  if (!parcano) return { need: false, why: 'Parça no yok' };
  const all = (await list(SET.fai, { filter: `k3_parcano eq '${parcano.replace(/'/g, "''")}' and k3_durum eq ${C(3)}`, select: ['k3_faino', 'k3_parcarev', 'k3_onayzamani', '_k3_musteri_value'] })).filter(faiMusteri(musteri));
  const same = all.filter(f => (f.k3_parcarev ?? '') === (rev ?? ''));
  if (!all.length) return { need: true, neden: C(0), why: 'Bu parça için onaylı FAI yok (yeni P/N).' };
  if (!same.length) return { need: true, neden: C(1), why: `Onaylı FAI başka revizyon için (${all.map(f => f.k3_parcarev || '—').join(', ')}).` };
  const ies = await list(SET.isemri, { filter: `k3_parcano eq '${parcano.replace(/'/g, "''")}' and k3_durum eq ${C(5)}${musteri ? ` and _k3_musteri_value eq ${musteri}` : ''}`, select: ['k3_kapanis'], orderBy: ['k3_kapanis desc'], top: 1 });
  const last = ies[0]?.k3_kapanis ?? same[0].k3_onayzamani;
  if (last && Date.now() - Date.parse(last) > 2 * 365 * 864e5) return { need: true, neden: C(5), why: 'Son üretimden bu yana 2 yıldan uzun süre geçti.' };
  return { need: false, why: `Geçerli FAI: ${same[0].k3_faino}. Malzeme veya proses değişikliği varsa kısmi FAI gerekir.` };
}

/** Form 2 snapshot: materials (lots, CoC) and special processes (cure cycles) from the work order. */
export async function buildForm2(isemriId: string): Promise<Form2> {
  const [tk, cy] = await Promise.all([
    list(SET.tuketim, { filter: `_k3_isemri_value eq ${isemriId}`, select: ['_k3_hmlot_value', 'k3_miktar'] }),
    cevrimlerOf(isemriId),
  ]);
  const lots = await Promise.all([...new Set(tk.map(t => ref(t, 'k3_hmlot')!))].map(id => get(SET.hmlot, id, ['k3_hmlotno', 'k3_ureticilotu', 'k3_cocref', '_k3_malzeme_value', 'k3_skt'])));
  const mz = await Promise.all([...new Set(lots.map(l => ref(l, 'k3_malzeme')!))].map(id => get(SET.malzeme, id, ['k3_malzemeid', 'k3_ad', 'k3_kod', 'k3_sartname', 'k3_uretici'])));
  const ist = await Promise.all([...new Set(cy.map(c => ref(c, 'k3_ekipman')).filter(Boolean) as string[])].map(id => get(SET.istasyon, id, ['k3_istasyonid', 'k3_kod', 'k3_ad'])));
  return {
    malzeme: lots.map(l => { const m = mz.find(x => x.k3_malzemeid === ref(l, 'k3_malzeme')); return { malzeme: m?.k3_ad, spes: [m?.k3_uretici, m?.k3_sartname].filter(Boolean).join(' · ') || m?.k3_kod, hmlot: l.k3_hmlotno, ureticilotu: l.k3_ureticilotu, coc: l.k3_cocref, skt: l.k3_skt }; }),
    proses: cy.map(c => { const e = ist.find(x => x.k3_istasyonid === ref(c, 'k3_ekipman')); return { cy: c.k3_cyno, recete: c.k3_recete, ekipman: e ? `${e.k3_kod} ${e.k3_ad}` : '', parametre: `${c.k3_sicaklikhedef ?? ''} °C · ${c.k3_surehedef ?? ''} dk · ${c.k3_basinc ?? ''} bar`, sonuc: c.k3_sonuc }; }),
  };
}

export async function createFai(p: { ie?: Rec; urunId?: string; parcano: string; parcarev: string; parcaadi: string; cizimno: string; tur: number; neden: number; musteriId?: string }, who: string) {
  if (!p.parcano.trim()) throw new Error('Parça no zorunlu.');
  if (fullFaiOnly(p.neden) && p.tur !== C(0)) throw new Error('İlk FAI ve 2 yıldan uzun ara için tam FAI (Form 1 + 2 + 3) yapılır (QP-QUA-005 7.1).');
  const form2 = p.ie ? await buildForm2(p.ie.k3_isemriid) : { malzeme: [], proses: [] };
  const rec: Rec = {
    k3_parcano: p.parcano.trim(), k3_parcarev: p.parcarev.trim() || null, k3_parcaadi: p.parcaadi.trim() || null, k3_cizimno: p.cizimno.trim() || null,
    k3_tur: p.tur, k3_neden: p.neden, k3_durum: C(0), k3_hazirlayan: who,
    k3_form1: JSON.stringify({ organizasyon: 'K3 Teknoloji', parcano: p.parcano.trim(), rev: p.parcarev.trim(), cizim: p.cizimno.trim(), seri: '' }),
    k3_form2: JSON.stringify(form2),
  };
  if (p.ie) rec['k3_isemri@odata.bind'] = bind(SET.isemri, p.ie.k3_isemriid);
  if (p.urunId) rec['k3_urun@odata.bind'] = bind(SET.urun, p.urunId);
  const mus = p.musteriId ?? (p.ie ? ref(p.ie, 'k3_musteri') : undefined);
  if (mus) rec['k3_musteri@odata.bind'] = bind(SET.musteri, mus);
  const f = await create(SET.fai, rec);
  if (p.ie) await update(SET.isemri, p.ie.k3_isemriid, { 'k3_fai@odata.bind': bind(SET.fai, f.k3_faiid), k3_faigerekli: true });
  return f.k3_faiid as string;
}

export async function loadFai(id: string) {
  const [f, defs] = await Promise.all([get(SET.fai, id), list(SET.olcum, { filter: `_k3_fai_value eq ${id}`, orderBy: ['k3_balon asc', 'createdon asc'] })]);
  return { f, defs };
}

const form2Of = (f: Rec) => parseJson<Form2>(f.k3_form2, { malzeme: [], proses: [] });
export async function refreshForm2(f: Rec) {
  if (!ref(f, 'k3_isemri')) return;
  const old = form2Of(f);
  await update(SET.fai, f.k3_faiid, { k3_form2: JSON.stringify({ ...(await buildForm2(ref(f, 'k3_isemri')!)), dogrulama: old.dogrulama, testler: old.testler }) });
}
/** Saves the section C answers / section D tests kept in the Form 2 JSON. */
export async function saveForm2(f: Rec, patch: Partial<Form2>) {
  if (f.k3_durum !== C(0)) throw new Error('FAI hazırlık aşamasında değil.');
  await update(SET.fai, f.k3_faiid, { k3_form2: JSON.stringify({ ...form2Of(f), ...patch }) });
}

/** Issues on a FAI that block approval: unmeasured / failed characteristics, section C "değil", failed tests. */
export function faiIssues(f: Rec, defs: Rec[]) {
  const f2 = form2Of(f);
  const dog = FAI_DOGRULAMA.filter(x => !f2.dogrulama?.[x.key]);
  const dogBad = FAI_DOGRULAMA.filter(x => f2.dogrulama?.[x.key] === 'D');
  const tests = f2.testler ?? [];
  return {
    missing: [...defs.filter(d => d.k3_sonuc == null).map(d => `#${d.k3_balon ?? d.k3_ad}`), ...dog.map(x => x.ad), ...tests.filter(t => t.ok == null).map(t => `Test: ${t.ad}`)],
    bad: [...defs.filter(d => d.k3_sonuc === C(1)).map(d => `#${d.k3_balon} ${d.k3_ad}`), ...dogBad.map(x => x.ad), ...tests.filter(t => t.ok === false).map(t => `Test: ${t.ad}`)],
  };
}

export async function submitFai(f: Rec, defs: Rec[]) {
  if (f.k3_durum !== C(0)) throw new Error('FAI hazırlık aşamasında değil.');
  if (!ref(f, 'k3_urun')) throw new Error('FAI parçasının ürün ID’si (lot / seri no) seçilmeli.');
  if (!defs.length) throw new Error('B bölümü: çizimdeki boyut / özellikler (balon no ile) girilmeli.');
  const nb = defs.filter(d => d.k3_balon == null);
  if (nb.length) throw new Error(`Balon no eksik: ${nb.map(d => d.k3_ad).join(', ')}`);
  const dup = defs.map(d => d.k3_balon).filter((b, i, a) => a.indexOf(b) !== i);
  if (dup.length) throw new Error(`Tekrarlanan balon no: ${[...new Set(dup)].join(', ')}`);
  const { missing } = faiIssues(f, defs);
  if (missing.length) throw new Error(`Tamamlanmamış: ${missing.join(', ')}`);
  await update(SET.fai, f.k3_faiid, { k3_durum: C(1) });
}

/** F: production manager's signature (any time before the quality decision). */
export async function signProduction(f: Rec, who: string) {
  if (![C(0), C(1)].includes(f.k3_durum)) throw new Error('FAI karar aşamasını geçmiş.');
  await update(SET.fai, f.k3_faiid, { k3_uretimonay: who, k3_uretimonayzamani: nowIso() });
}

/** E: quality decision. Approved / conditional opens G3 (after the customer if needed); rejected stops production: NCR + HOLD. */
/** `admin`: hazırlayan ve üretim müdürü imzası şartını geçer, kayda yazılır. Uygunsuz ölçüm şartı admin için de geçerlidir. */
export async function decideFai(f: Rec, defs: Rec[], p: { karar: 'onay' | 'kosullu' | 'red'; musteri: boolean; not: string }, who: string, admin = '') {
  if (f.k3_durum !== C(1)) throw new Error('FAI kalite onayında değil.');
  const { bad } = faiIssues(f, defs);
  if (p.karar !== 'red') {
    if (!admin && f.k3_hazirlayan && f.k3_hazirlayan === who) throw new Error('FAI’yi hazırlayan kişi kalite onayını veremez.');
    if (!admin && !f.k3_uretimonay) throw new Error('Üretim müdürü imzası eksik (FR-QMS-009 F).');
    if (bad.length) throw new Error(`Uygun olmayan kalem varken FAI onaylanamaz: ${bad.join('; ')}. Reddedip NCR ile ilerleyin.`);
    if (p.karar === 'kosullu' && !p.not.trim()) throw new Error('Koşullu onayda takip gereken konu (sapma notu) yazılmalı.');
  }
  if (p.karar === 'red') {
    if (!bad.length && !p.not.trim()) throw new Error('Red gerekçesi yazılmalı.');
    const ieId = ref(f, 'k3_isemri');
    const ie = ieId ? await get(SET.isemri, ieId, ['k3_durum']) : undefined;
    await openNcr({
      kaynak: C(3), sinif: C(0), kategori: defs.some(d => d.k3_sonuc === C(1)) ? C(0) : C(6), kapsam: C(0), isemriId: ieId,
      urunIds: ref(f, 'k3_urun') ? [ref(f, 'k3_urun')!] : [], musteriId: ref(f, 'k3_musteri'), hold: !!ie && [C(1), C(2)].includes(ie.k3_durum),
      parcano: `${f.k3_parcano} ${f.k3_parcarev ?? ''}`.trim(), miktar: 1, ayirma: true, ayirmayeri: 'FAI parçası karantina', holdetiket: f.k3_faino,
      gereksinim: `Çizim ${f.k3_cizimno ?? f.k3_parcano}`, bulgu: `${f.k3_faino} reddedildi: ${bad.join('; ') || p.not}`, kanit: `${f.k3_faino} ölçüm ve doğrulama kayıtları`,
    }, who);
    await update(SET.fai, f.k3_faiid, { k3_durum: C(4), k3_sonuc: C(1), k3_onaylayan: who, k3_onayzamani: nowIso(), k3_notlar: join(f.k3_notlar, p.not) || null });
    return;
  }
  await update(SET.fai, f.k3_faiid, { k3_durum: p.musteri ? C(2) : C(3), k3_sonuc: p.karar === 'kosullu' ? C(2) : C(0), k3_onaylayan: who, k3_onayzamani: nowIso(), k3_notlar: join(f.k3_notlar, admin && `${admin}${f.k3_uretimonay ? '' : ' Üretim müdürü imzası alınmadı.'} (${stamp(who)})`, p.karar === 'kosullu' ? `KOŞULLU ONAY: ${p.not.trim()}` : p.not) || null });
  if (!p.musteri) await linkApproved(f);
}

export async function customerFai(f: Rec, refNo: string) {
  if (f.k3_durum !== C(2)) throw new Error('FAI müşteri onayında değil.');
  if (!refNo.trim()) throw new Error('Müşteri onay referansı girilmeli.');
  await update(SET.fai, f.k3_faiid, { k3_durum: C(3), k3_musterionayref: refNo.trim() });
  await linkApproved(f);
}

/** An approved FAI satisfies G3 for every open work order of the same part number and revision. */
async function linkApproved(f: Rec) {
  const ies = await list(SET.isemri, { filter: `k3_parcano eq '${String(f.k3_parcano).replace(/'/g, "''")}' and k3_durum lt ${C(5)}`, select: ['k3_isemriid', 'k3_parcarev'] });
  await chunks(ies.filter(i => (i.k3_parcarev ?? '') === (f.k3_parcarev ?? '')), i => update(SET.isemri, i.k3_isemriid, { 'k3_fai@odata.bind': bind(SET.fai, f.k3_faiid) }));
}

/* ========================================================  gates used by production  */

/** Section D rules: G3 (FAI), FQC and NCR coverage for every product result. Returns blocking messages. */
export async function closeChecks(ie: Rec, urun: Rec[], sonuc: Record<string, number>): Promise<string[]> {
  const errs: string[] = [];
  const serbest = urun.filter(u => sonuc[u.k3_urunid] === C(3));
  if (serbest.length && ie.k3_faigerekli) {
    const f = ref(ie, 'k3_fai') ? await get(SET.fai, ref(ie, 'k3_fai')!, ['k3_durum', 'k3_faino']) : undefined;
    if (!f || f.k3_durum !== C(3)) errs.push(`G3: ${f ? f.k3_faino + ' onaylanmadan' : 'FAI yapılmadan'} ürün serbest bırakılamaz.`);
  }
  const [fqcs, ncrs] = await Promise.all([
    list(SET.muayene, { filter: `_k3_isemri_value eq ${ie.k3_isemriid} and k3_durum eq ${C(1)}`, select: ['k3_muayeneid', 'k3_muayeneno', 'k3_onaylayan'] }),
    list(SET.ncr, { filter: `_k3_isemri_value eq ${ie.k3_isemriid} and k3_durum ne ${C(6)}`, select: ['k3_ncrno', 'k3_durum', 'k3_karar', 'k3_ymsonuc', 'k3_urunler', '_k3_urun_value'] }),
  ]);
  const covers = (n: Rec, u: Rec) => ref(n, 'k3_urun') === u.k3_urunid || String(n.k3_urunler ?? '').split(/[,\s]+/).includes(u.k3_urunkodu);
  if (serbest.length) {
    if (!fqcs.length) errs.push('Final muayene (FQC) tamamlanmadan ürün serbest bırakılamaz.');
    else {
      if (!fqcs.some(m => m.k3_onaylayan)) errs.push(`FR-QMS-007 kalite onayı (serbest bırakma imzası) verilmeden ürün serbest bırakılamaz: ${fqcs.map(m => m.k3_muayeneno).join(', ')}.`);
      const vals = await list(SET.olcum, { filter: fqcs.map(m => `_k3_muayene_value eq ${m.k3_muayeneid}`).join(' or '), select: ['_k3_urun_value', 'k3_sonuc'] });
      for (const u of serbest) {
        const bad = vals.some(v => ref(v, 'k3_urun') === u.k3_urunid && v.k3_sonuc === C(1));
        const ok = ncrs.some(n => covers(n, u) && ncrClears(n) && [C(0), C(1), C(2), C(5)].includes(n.k3_karar));
        if (bad && !ok) errs.push(`${u.k3_urunkodu}: FQC’de uygunsuz; MRB kabul kararı veya yeniden muayene kabulü olmadan serbest bırakılamaz.`);
      }
    }
  }
  for (const u of urun) {
    const open = ncrs.filter(n => covers(n, u) && !ncrClears(n));
    if (open.length && sonuc[u.k3_urunid] === C(3)) errs.push(`${u.k3_urunkodu}: ${open.map(n => n.k3_ncrno).join(', ')} kararı / yeniden muayenesi tamamlanmadan serbest bırakılamaz.`);
    if ([C(4), C(5)].includes(sonuc[u.k3_urunid]) && !ncrs.some(n => covers(n, u))) errs.push(`${u.k3_urunkodu}: ${sonuc[u.k3_urunid] === C(5) ? 'hurda' : 'yeniden işleme'} için NCR gerekli (AS9100 8.7).`);
  }
  return errs;
}

/** HOLD may be lifted only when its NCR has an applicable MRB decision. */
export async function holdNcrState(ie: Rec) {
  const id = ref(ie, 'k3_holdncr');
  return id ? get(SET.ncr, id, ['k3_ncrid', 'k3_ncrno', 'k3_durum', 'k3_karar']) : undefined;
}
