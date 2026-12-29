// Traceability report: any K3 number → the 11-step chain it belongs to, with who/when and a CSV export.
import { useEffect, useState } from 'react';
import { FAI_DURUM, FQC_SONUC, NCR_DURUM, NCR_KARAR, NCR_KAYNAK, OLCUM_SONUC, BIRIM, C, CEVRIM_SONUC, ISEMRI_DURUM, URUN_DURUM, ESLESME, fmtDate, fmtDateTime, fmtNum, get, KALEM_KARAR, KALITE, label, list, ref, SA_DURUM, SET, SIPARIS_DURUM, TEKLIF_DURUM, SEVK_DURUM, COC_DURUM, type Rec } from './data';
import { teklifTutari } from './teklifonaykural';
import { cevrimKapsami, cevrimlerOf } from './cevrim';
import { partiOf } from './planlama';
import { Badge, useAction, useMasters } from './ui';
import { Icon } from './icons';

type Step = { n: number; title: string; no?: string; rows: [string, string][]; pending?: string; who?: string; when?: string };
type Table = { title: string; head: string[]; rows: string[][] };
type Result = { kind: string; head: string; steps: Step[]; extra?: Table; more?: Table[] };

const STEP_TITLES = ['', 'Talep (RFQ)', 'Teklif', 'Sipariş / sözleşme', 'Ürün ID tahsisi', 'Satın alma', 'Mal kabul', 'Hammadde lotu', 'İş emri', 'Ürün ID (çıkış)', 'Kalite', 'Sevkiyat'];
const who = (r?: Rec) => r?.['_createdby_value@OData.Community.Display.V1.FormattedValue'] ?? r?.createdbyname ?? '';
const one = async (set: Parameters<typeof list>[0], filter: string) => (await list(set, { filter, top: 1 }))[0];

/** Step 11: the shipment that carried this product ID, with its CoC (FR-QMS-013) and packing list (FR-LOG-006). */
async function shipStep(u: Rec): Promise<Step> {
  const its = await list(SET.sevkkalemi, { filter: `_k3_urun_value eq ${u.k3_urunid}` }).catch(() => [] as Rec[]);
  const ships = await Promise.all(its.map(i => get(SET.sevkiyat, ref(i, 'k3_sevkiyat')!)));
  const k = ships.findIndex(s => s.k3_durum === C(3)) >= 0 ? ships.findIndex(s => s.k3_durum === C(3)) : ships.findIndex(s => s.k3_durum !== C(4));
  if (k < 0) return { n: 11, title: STEP_TITLES[11], rows: [], pending: u.k3_durum === C(3) ? 'Serbest bırakıldı; sevkiyat açılmadı' : 'Henüz sevkiyata eklenmedi' };
  const s = ships[k], i = its[k];
  const coc = ref(i, 'k3_coc') ? await get(SET.coc, ref(i, 'k3_coc')!) : undefined;
  return { n: 11, title: STEP_TITLES[11], no: s.k3_sevkno, who: s.k3_sevkeden ?? who(s), when: s.k3_sevktarihi ?? s.createdon, rows: [
    ['Durum', label(SEVK_DURUM, s.k3_durum)], ['Alıcı', s.k3_alici ?? ''], ['Kargo / takip', [s.k3_kargo, s.k3_takipno].filter(Boolean).join(' · ') || '—'], ['İrsaliye / fatura', [s.k3_irsaliye, s.k3_faturano].filter(Boolean).join(' · ') || '—'],
    ['Paket', `${i.k3_paketno ?? '—'} / ${s.k3_paketsayisi ?? '—'} · FR-LOG-006`],
    ['CoC (FR-QMS-013)', coc ? `${coc.k3_cocno} · ${label(COC_DURUM, coc.k3_durum)}${coc.k3_yetkili ? ` · ${coc.k3_yetkili}` : ''}` : '—'],
    ['Sevkiyat onayı (FR-LOG-005)', s.k3_kaliteonay ? `${s.k3_kaliteonay} · ${fmtDateTime(s.k3_kaliteonayzamani)}` : 'Bekliyor'],
  ] };
}

async function traceProduct(code: string, byId: Map<string, Rec>): Promise<Result | null> {
  const u = await one(SET.urun, `k3_urunkodu eq '${code}'`); if (!u) return null;
  const sk = await get(SET.sipariskalemi, ref(u, 'k3_sipariskalemi')!);
  const sp = await get(SET.siparis, ref(sk, 'k3_siparis')!);
  const tk = ref(sp, 'k3_teklif') ? await get(SET.teklif, ref(sp, 'k3_teklif')!) : undefined;
  const m = byId.get(ref(sp, 'k3_musteri') ?? '');
  const prod = await buildProduction(u, byId);
  return {
    kind: 'Ürün ID', head: code,
    steps: [
      { n: 1, title: STEP_TITLES[1], rows: [], pending: 'RFQ kaydı bu teklife bağlanmamış' },
      tk ? { n: 2, title: STEP_TITLES[2], no: tk.k3_teklifno, who: who(tk), when: tk.createdon, rows: [['Müşteri', `${m?.k3_kod} ${m?.k3_ad}`], ['Durum', label(TEKLIF_DURUM, tk.k3_durum)], ['Toplam', teklifTutari(tk)]] } : { n: 2, title: STEP_TITLES[2], rows: [], pending: 'Teklif bağlantısı yok' },
      { n: 3, title: STEP_TITLES[3], no: sp.k3_siparisno, who: who(sp), when: sp.createdon, rows: [['Müşteri PO', `${sp.k3_musteripono}${sp.k3_musteriporev ? ' rev ' + sp.k3_musteriporev : ''}`], ['PO kalemi', sk.k3_musteripokalemi ?? '—'], ['Parça no / rev', `${sk.k3_musteriparcano ?? ''} ${sk.k3_teknikresimrev ?? ''}`], ['G1 sözleşme onayı', sp.k3_g1onay ? (sp.k3_g1onaylayan || 'Verildi') : 'Bekliyor'], ['Durum', label(SIPARIS_DURUM, sp.k3_durum)]] },
      { n: 4, title: STEP_TITLES[4], no: code, who: who(u), when: u.createdon, rows: [['Lot', String(u.k3_lot).padStart(3, '0')], ['Parça / adet', `${String(u.k3_parca).padStart(3, '0')} / ${String(u.k3_adet).padStart(3, '0')}`], ['Sipariş kalemi miktarı', `${sk.k3_miktar} adet`], ['Termin', fmtDate(sk.k3_termin)]] },
      ...prod.steps,
      await shipStep(u),
    ],
    more: prod.more,
  };
}

/** Raw-material lot → receipt line → IQC → PO, for several lots at once. */
async function lotChains(lotIds: string[], byId: Map<string, Rec>) {
  return Promise.all([...new Set(lotIds)].map(async id => {
    const h = await get(SET.hmlot, id);
    const mkk = await get(SET.malkabulkalemi, ref(h, 'k3_malkabulkalemi')!);
    const mk = await get(SET.malkabul, ref(mkk, 'k3_malkabul')!);
    const sa = await get(SET.satinalma, ref(mk, 'k3_satinalma')!);
    return { h, mkk, mk, sa, mz: byId.get(ref(h, 'k3_malzeme') ?? ''), t: byId.get(ref(sa, 'k3_tedarikci') ?? '') };
  }));
}

async function buildProduction(u: Rec, byId: Map<string, Rec>): Promise<{ steps: Step[]; more?: Table[] }> {
  const ieId = ref(u, 'k3_isemri');
  if (!ieId) return { steps: [
    ...[5, 6, 7, 8].map(n => ({ n, title: STEP_TITLES[n], rows: [] as [string, string][], pending: 'Bu ürün ID için iş emri açılmamış' })),
    ...[9, 10].map(n => ({ n, title: STEP_TITLES[n], rows: [] as [string, string][], pending: 'Üretim sonrası' })),
  ] };
  const [ie, ops, tk, cy, ist] = await Promise.all([
    get(SET.isemri, ieId), list(SET.isemriop, { filter: `_k3_isemri_value eq ${ieId}`, orderBy: ['k3_sira asc'] }),
    list(SET.tuketim, { filter: `_k3_isemri_value eq ${ieId}` }), cevrimlerOf(ieId).then(cs => cs.filter(c => !c._urunler || c._urunler.includes(u.k3_urunid))), list(SET.istasyon, {}),
  ]);
  const bom = ref(ie, 'k3_bom') ? await get(SET.bom, ref(ie, 'k3_bom')!, ['k3_bomno', 'k3_versiyon']) : undefined;
  const ortak = [...new Set((await Promise.all(cy.filter(c => c._urunler).map(cevrimKapsami))).flat().filter(k => k.ie.k3_isemriid !== ieId).map(k => k.ie.k3_iseno as string))];
  const istAd = new Map(ist.map(s => [s.k3_istasyonid, `${s.k3_kod} ${s.k3_ad}`]));
  const [fqcs, ncrs, fai] = await Promise.all([
    list(SET.muayene, { filter: `_k3_isemri_value eq ${ieId}`, orderBy: ['createdon desc'] }),
    list(SET.ncr, { filter: `_k3_isemri_value eq ${ieId} and k3_durum ne ${C(6)}` }),
    ref(ie, 'k3_fai') ? get(SET.fai, ref(ie, 'k3_fai')!) : Promise.resolve(undefined),
  ]);
  const olc = await list(SET.olcum, { filter: `_k3_urun_value eq ${u.k3_urunid}`, orderBy: ['k3_balon asc'] });
  const myNcr = ncrs.filter(n => ref(n, 'k3_urun') === u.k3_urunid || String(n.k3_urunler ?? '').split(/[,\s]+/).includes(u.k3_urunkodu) || (!n.k3_urunler && !ref(n, 'k3_urun')));
  const fqc = fqcs.find(m => m.k3_durum === C(1)) ?? fqcs[0];
  const myOlc = olc.filter(o => ref(o, 'k3_muayene') === fqc?.k3_muayeneid);
  const fqcRes = !fqc ? '—' : fqc.k3_durum !== C(1) ? 'Muayene sürüyor' : myOlc.some(o => o.k3_sonuc === C(1)) ? 'Uygun değil' : myOlc.length ? 'Uygun' : label(FQC_SONUC, fqc.k3_sonuc);
  const ch = await lotChains(tk.map(t => ref(t, 'k3_hmlot')!), byId);
  const none = (n: number, p: string): Step => ({ n, title: STEP_TITLES[n], rows: [], pending: p });
  const applicable = ops.filter(o => o.k3_durum !== C(4));
  const done = applicable.filter(o => o.k3_durum === C(3));
  const fin = ops.find(o => /final/i.test(o.k3_ad)); const boy = ops.find(o => /boyutsal/i.test(o.k3_ad));
  const kkRow = (o?: Rec): string => (!o ? '—' : o.k3_durum === C(4) ? 'Uygulanmadı' : o.k3_kkonay ? `Onaylı · ${o.k3_kkonaylayan} · ${fmtDateTime(o.k3_kkzaman)}` : o.k3_durum === C(3) ? 'Onay bekliyor' : 'Yapılmadı');
  const steps: Step[] = [
    ch.length ? { n: 5, title: STEP_TITLES[5], no: [...new Set(ch.map(c => c.sa.k3_sano))].join(', '), rows: ch.map(c => [c.h.k3_hmlotno, `${c.sa.k3_sano} · ${c.t?.k3_ad ?? ''} · PO eşleşme ${label(ESLESME, c.sa.k3_eslesme)}`] as [string, string]) } : none(5, 'İş emrinde henüz malzeme kullanımı yok'),
    ch.length ? { n: 6, title: STEP_TITLES[6], no: [...new Set(ch.map(c => c.mk.k3_iqcno))].join(', '), rows: ch.map(c => [c.h.k3_hmlotno, `${c.mk.k3_iqcno} · irsaliye ${c.mk.k3_irsaliyeno ?? ''} · ${label(KALEM_KARAR, c.mkk.k3_karar)}`] as [string, string]) } : none(6, 'İş emrinde henüz malzeme kullanımı yok'),
    ch.length ? { n: 7, title: STEP_TITLES[7], no: ch.map(c => c.h.k3_hmlotno).join(', '), rows: ch.map(c => [c.h.k3_hmlotno, `${c.mz?.k3_ad ?? ''} · üretici lotu ${c.h.k3_ureticilotu} · SKT ${fmtDate(c.h.k3_skt)} · out-time ${c.h.k3_outtimedakika ?? 0} dk`] as [string, string]) } : none(7, 'İş emrinde henüz malzeme kullanımı yok'),
    { n: 8, title: STEP_TITLES[8], no: ie.k3_iseno, who: ie.k3_g2onay ? ie.k3_g2onaylayan : undefined, when: ie.k3_g2onay ? ie.k3_g2zaman : undefined, rows: [['Durum', label(ISEMRI_DURUM, ie.k3_durum)], ['Parti', `Parti ${partiOf(ie).no} · ${ie.k3_planlanan ?? '—'} adet`], ['Parça', `${ie.k3_parcano} ${ie.k3_parcarev ?? ''} ${ie.k3_parcaadi ?? ''}`], ['BOM', bom ? `${bom.k3_bomno} v${bom.k3_versiyon}` : '—'], ['G2 üretime izin', !ie.k3_g2onay ? 'Bekliyor' : ie.k3_g2kaliteonaylayan ? `Operasyon: ${ie.k3_g2onaylayan} · Kalite: ${ie.k3_g2kaliteonaylayan}` : 'Verildi'], ['Tamamlanan adım', `${done.length} / ${applicable.length}`], ['Kür çevrimleri', cy.map(c => `${c.k3_cyno} ${label(CEVRIM_SONUC, c.k3_sonuc)}`).join(', ') || '—'], ...(ortak.length ? [['Aynı çevrime giren iş emirleri', ortak.join(', ')] as [string, string]] : [])] },
    ie.k3_durum >= C(4) ? { n: 9, title: STEP_TITLES[9], no: u.k3_urunkodu, when: ie.k3_kapanis, rows: [['Ürün durumu', label(URUN_DURUM, u.k3_durum)], ['Kalıp no', u.k3_kalipno || '—'], ['İş emri sonucu', `${ie.k3_kabul} kabul · ${ie.k3_red} ret · ${ie.k3_hurda} hurda / ${ie.k3_uretilen}`]] } : none(9, `Üretim sürüyor (ürün durumu: ${label(URUN_DURUM, u.k3_durum)})`),
    fqc || fin?.k3_kkonay ? { n: 10, title: STEP_TITLES[10], no: fqc?.k3_muayeneno, who: fqc?.k3_muayeneci ?? fin?.k3_kkonaylayan, when: fqc?.k3_bitis ?? fin?.k3_kkzaman, rows: [
      ['Final muayene (FQC)', fqc ? `${fqc.k3_muayeneno} · bu ürün: ${fqcRes} · ${myOlc.length} ölçüm` : 'Kayıt yok'],
      ['G3 · FAI', fai ? `${fai.k3_faino} · ${label(FAI_DURUM, fai.k3_durum)}` : ie.k3_faigerekli ? 'Gerekli, yapılmadı' : 'Gerekmedi / önceki FAI geçerli'],
      ['NCR', myNcr.length ? myNcr.map(n => `${n.k3_ncrno} ${label(NCR_DURUM, n.k3_durum)}${n.k3_karar != null ? ' · ' + label(NCR_KARAR, n.k3_karar) : ''}`).join('; ') : 'Yok'],
      ['KK onayları', `Boyutsal: ${kkRow(boy)} · Final: ${kkRow(fin)}`]] } : none(10, `Final muayene açılmadı${myNcr.length ? ` · NCR: ${myNcr.map(n => n.k3_ncrno).join(', ')}` : ''}`),
  ];
  const more: Table[] = [{ title: 'Operasyon kayıtları (FR-MFG-001 C)', head: ['Adım', 'Operasyon', 'İstasyon', 'Başlangıç', 'Bitiş', 'Operatör', 'KK onayı'],
    rows: ops.map(o => [String(o.k3_sira / 10), o.k3_ad + (o.k3_durum === C(4) ? ' (UD)' : ''), istAd.get(ref(o, 'k3_istasyon') ?? '') ?? '', fmtDateTime(o.k3_baslangic), fmtDateTime(o.k3_bitis), o.k3_operator ?? '', o.k3_kkonay ? o.k3_kkonaylayan : ''] ) }];
  if (myOlc.length) more.push({ title: `Final muayene ölçümleri (${fqc!.k3_muayeneno})`, head: ['#', 'Karakteristik', 'Tolerans', 'Ölçülen', 'Sonuç'], rows: myOlc.map(o => [String(o.k3_balon ?? ''), o.k3_ad, o.k3_birim === 'OK/NOK' ? 'OK/NOK' : `${fmtNum(o.k3_alt, 4)} – ${fmtNum(o.k3_ust, 4)} ${o.k3_birim ?? ''}`, o.k3_niteliksel ?? fmtNum(o.k3_olcum, 4), label(OLCUM_SONUC, o.k3_sonuc)]) });
  if (myNcr.length) more.push({ title: 'Uygunsuzluklar (NCR)', head: ['NCR', 'Tespit yeri', 'Uygunsuzluk', 'Karar', 'Durum'], rows: myNcr.map(n => [n.k3_ncrno, label(NCR_KAYNAK, n.k3_kaynak), String(n.k3_bulgu ?? '').slice(0, 120), label(NCR_KARAR, n.k3_karar), label(NCR_DURUM, n.k3_durum)]) });
  if (tk.length) more.push({ title: 'Malzeme kullanımı (FR-MFG-001 B)', head: ['HM lotu', 'Miktar', 'Toplam out-time', 'Kaydeden', 'Zaman'], rows: tk.map(t => [t.k3_ad.split(' / ')[1], fmtNum(t.k3_miktar, 3), `${t.k3_outtimetoplam} dk`, t.k3_operator ?? '', fmtDateTime(t.k3_zaman)]) });
  return { steps, more };
}

async function traceLot(no: string, byId: Map<string, Rec>): Promise<Result | null> {
  const h = await one(SET.hmlot, `k3_hmlotno eq '${no}'`); if (!h) return null;
  const mkk = await get(SET.malkabulkalemi, ref(h, 'k3_malkabulkalemi')!);
  const mk = await get(SET.malkabul, ref(mkk, 'k3_malkabul')!);
  const sak = await get(SET.satinalmakalemi, ref(mkk, 'k3_satinalmakalemi')!);
  const sa = await get(SET.satinalma, ref(mk, 'k3_satinalma')!);
  const mz = byId.get(ref(h, 'k3_malzeme') ?? ''); const t = byId.get(ref(sa, 'k3_tedarikci') ?? '');
  const hr = await list(SET.hmhareket, { filter: `_k3_hmlot_value eq ${h.k3_hmlotid}`, orderBy: ['k3_zaman asc'] });
  const TUR = ['Giriş', 'Üretime çıkış', 'Üretimden iade', 'Fire', 'Ters kayıt', 'Soğuk odadan çıkış', 'Soğuk odaya giriş'];
  return {
    kind: 'Hammadde lotu', head: no,
    steps: [
      { n: 5, title: STEP_TITLES[5], no: sa.k3_sano, who: who(sa), when: sa.createdon, rows: [['Tedarikçi', t?.k3_ad ?? ''], ['Tedarikçi sipariş no', sa.k3_tedarikcisiparisno ?? '—'], ['Teyitteki K3 SA no', sa.k3_teyittekisano ?? '—'], ['PO eşleşme', label(ESLESME, sa.k3_eslesme)], ['SA satırı', `${sak.k3_satir} · ${fmtNum(sak.k3_miktar)} ${label(BIRIM, mz?.k3_birim)}`], ['Durum', label(SA_DURUM, sa.k3_durum)]] },
      { n: 6, title: STEP_TITLES[6], no: mk.k3_iqcno, who: who(mk), when: mk.k3_kabulzamani, rows: [['İrsaliye no', mk.k3_irsaliyeno ?? ''], ['Belgeler', mkk.k3_belgeuygun ? 'Uygun' : 'Uygun değil'], ['Ambalaj / fiziksel', mkk.k3_fizikseluygun ? 'Uygun' : 'Uygun değil'], ['Şartname', mkk.k3_teknikuygun ? 'Uygun' : 'Uygun değil'], ['Kalem kararı', label(KALEM_KARAR, mkk.k3_karar)]] },
      { n: 7, title: STEP_TITLES[7], no, who: who(h), when: h.createdon, rows: [['Malzeme', `${mz?.k3_kod} ${mz?.k3_ad}`], ['Tedarikçi etiketi', [h.k3_etiketmalzemeno, h.k3_etiketmalzemeadi, h.k3_etiketmusterino && `müşteri no ${h.k3_etiketmusterino}`].filter(Boolean).join(' · ') || '—'], ['Takip anahtarı', h.k3_takipkey ?? '—'], ['Kabul zamanı (out-time başlangıcı)', fmtDateTime(h.k3_kabulzamani) || '—'], ['Üretici lotu', h.k3_ureticilotu], ['CoC / CoA', h.k3_cocref ?? '—'], ['SKT', fmtDate(h.k3_skt)], ['Kalite durumu', label(KALITE, h.k3_kalitedurumu)], ['Konum', h.k3_konum ?? ''], ['Birikimli out-time', `${h.k3_outtimedakika ?? 0} dk`]] },
      ...(await forwardSteps(h)),
    ],
    extra: { title: 'Lot hareketleri', head: ['Hareket no', 'Tür', 'Miktar', 'Zaman', 'Açıklama'], rows: hr.map(x => [x.k3_hareketno, TUR[x.k3_tur - C(0)] ?? '', fmtNum(x.k3_miktar, 3), fmtDateTime(x.k3_zaman), x.k3_aciklama ?? '']) },
  };
}

/** Forward trace: which work orders and product IDs used this lot. */
async function forwardSteps(h: Rec): Promise<Step[]> {
  const tk = await list(SET.tuketim, { filter: `_k3_hmlot_value eq ${h.k3_hmlotid}` });
  if (!tk.length) return [{ n: 8, title: STEP_TITLES[8], rows: [], pending: 'Bu lot henüz bir iş emrinde kullanılmadı' }];
  const ieIds = [...new Set(tk.map(t => ref(t, 'k3_isemri')!))];
  const [ies, us] = await Promise.all([
    list(SET.isemri, { filter: ieIds.map(i => `k3_isemriid eq ${i}`).join(' or ') }),
    list(SET.urun, { filter: ieIds.map(i => `_k3_isemri_value eq ${i}`).join(' or '), orderBy: ['k3_urunkodu asc'] }),
  ]);
  return [
    { n: 8, title: STEP_TITLES[8], no: ies.map(i => i.k3_iseno).join(', '), rows: tk.map(t => [t.k3_ad.split(' / ')[0], `${fmtNum(t.k3_miktar, 3)} kullanıldı · ${t.k3_operator ?? ''} · ${fmtDateTime(t.k3_zaman)}`] as [string, string]) },
    { n: 9, title: STEP_TITLES[9], no: `${us.length} ürün ID`, rows: [['Bu lottan üretilen ürünler', us.map(u => u.k3_urunkodu).join(', ')]] },
  ];
}

/** Resolve other numbers to a starting record. */
async function resolve(q: string, byId: Map<string, Rec>): Promise<Result | null> {
  const s = q.trim().toUpperCase();
  if (/^\d{3}-\d{3}-\d{3}-\d{3}$/.test(s)) return traceProduct(s, byId);
  if (/^HM-/.test(s)) return traceLot(s, byId);
  if (/^K3T-/.test(s)) { // tracking key from the internal label: the newest lot with this supplier label
    const h = (await list(SET.hmlot, { filter: `k3_takipkey eq '${s}'`, select: ['k3_hmlotno'], orderBy: ['createdon desc'], top: 1 }))[0];
    return h ? traceLot(h.k3_hmlotno, byId) : null;
  }
  if (/^CY-/.test(s)) {
    const c = await one(SET.kurcevrimi, `k3_cyno eq '${s.replace(/'/g, "''")}'`); if (!c) return null;
    const kap = await cevrimKapsami(c), ilk = kap.flatMap(k => k.urunler)[0]; if (!ilk) return null;
    const r = await traceProduct(ilk.k3_urunkodu, byId);
    if (r) { r.kind = 'Kür çevrimi'; r.head = s; r.extra = { title: `Bu çevrime giren ürünler (${label(CEVRIM_SONUC, c.k3_sonuc)}); zincir ilk ürün için gösterilir`, head: ['Ürün ID', 'İş emri', 'Parti', 'Ürün durumu'], rows: kap.flatMap(k => k.urunler.map(x => [x.k3_urunkodu, k.ie.k3_iseno + (k.ana && kap.length > 1 ? ' (ana kayıt)' : ''), String(partiOf(k.ie).no), label(URUN_DURUM, x.k3_durum)])) }; }
    return r;
  }
  if (/^IE_/.test(s)) {
    const ie = await one(SET.isemri, `k3_iseno eq '${s}'`); if (!ie) return null;
    const us = await list(SET.urun, { filter: `_k3_isemri_value eq ${ie.k3_isemriid}`, orderBy: ['k3_urunkodu asc'] });
    if (!us.length) return null;
    const r = await traceProduct(us[0].k3_urunkodu, byId);
    if (r) { r.kind = 'İş emri'; r.head = s; r.extra = { title: 'Bu iş emrinin ürün ID\'leri', head: ['Ürün ID', 'Durum'], rows: us.map(u => [u.k3_urunkodu, label(URUN_DURUM, u.k3_durum)]) }; }
    return r;
  }
  if (/^\d{11}$/.test(s) || /^TKL-/.test(s)) {
    const icNo = s.startsWith('TKL-') ? s.slice(4, 15) : s;
    const sp = await one(SET.siparis, `k3_siparisno eq '${icNo}'`); if (!sp) return null;
    const sks = await list(SET.sipariskalemi, { filter: `_k3_siparis_value eq ${sp.k3_siparisid}` });
    const us = sks.length ? await list(SET.urun, { filter: sks.map(k => `_k3_sipariskalemi_value eq ${k.k3_sipariskalemiid}`).join(' or '), orderBy: ['k3_urunkodu asc'] }) : [];
    if (!us.length) return null;
    const r = await traceProduct(us[0].k3_urunkodu, byId);
    if (r) { r.kind = 'Sipariş'; r.head = icNo; r.extra = { title: 'Bu siparişin ürün ID\'leri', head: ['Ürün ID', 'Lot', 'Adet'], rows: us.map(u => [u.k3_urunkodu, String(u.k3_lot).padStart(3, '0'), String(u.k3_adet).padStart(3, '0')]) }; }
    return r;
  }
  if (/^(IQC|SA)-/.test(s)) {
    let lots: Rec[] = [];
    if (s.startsWith('IQC-')) {
      const mk = await one(SET.malkabul, `k3_iqcno eq '${s}'`); if (!mk) return null;
      const ks = await list(SET.malkabulkalemi, { filter: `_k3_malkabul_value eq ${mk.k3_malkabulid}` });
      lots = ks.length ? await list(SET.hmlot, { filter: ks.map(k => `_k3_malkabulkalemi_value eq ${k.k3_malkabulkalemiid}`).join(' or ') }) : [];
    } else {
      const sa = await one(SET.satinalma, `k3_sano eq '${s}'`); if (!sa) return null;
      const mks = await list(SET.malkabul, { filter: `_k3_satinalma_value eq ${sa.k3_satinalmaid}` });
      const ks = mks.length ? await list(SET.malkabulkalemi, { filter: mks.map(k => `_k3_malkabul_value eq ${k.k3_malkabulid}`).join(' or ') }) : [];
      lots = ks.length ? await list(SET.hmlot, { filter: ks.map(k => `_k3_malkabulkalemi_value eq ${k.k3_malkabulkalemiid}`).join(' or ') }) : [];
    }
    if (!lots.length) return null;
    const r = await traceLot(lots[0].k3_hmlotno, byId);
    if (r) { r.kind = s.startsWith('SA') ? 'Satın alma' : 'Mal kabul'; r.head = s; r.extra = { title: 'Bu kayıttan açılan HM lotları', head: ['HM lotu', 'Üretici lotu', 'Kalite durumu', 'Giriş'], rows: lots.map(h => [h.k3_hmlotno, h.k3_ureticilotu, label(KALITE, h.k3_kalitedurumu), fmtNum(h.k3_giris)]) }; }
    return r;
  }
  return null;
}

function csv(r: Result) {
  const lines = [['Adım', 'Başlık', 'Kayıt no', 'Alan', 'Değer', 'Kaydeden', 'Zaman']];
  for (const s of r.steps) {
    if (s.pending) lines.push([String(s.n), s.title, '', 'Durum', s.pending, '', '']);
    for (const [k, v] of s.rows) lines.push([String(s.n), s.title, s.no ?? '', k, v, s.who ?? '', s.when ? fmtDateTime(s.when) : '']);
  }
  for (const t of [r.extra, ...(r.more ?? [])].filter(Boolean) as Table[]) { lines.push([]); lines.push([t.title]); lines.push(t.head); t.rows.forEach(x => lines.push(x)); }
  const body = '﻿' + lines.map(l => l.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type: 'text/csv;charset=utf-8' }));
  a.download = `iz-${r.head}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export default function Izlenebilirlik({ initialQuery }: { initialQuery?: string }) {
  const { byId } = useMasters();
  const { busy, run } = useAction();
  const [q, setQ] = useState(initialQuery ?? '');
  const [r, setR] = useState<Result | null | undefined>(undefined);
  const search = (v = q) => run(async () => { if (!v.trim()) return; setR(await resolve(v, byId)); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (initialQuery) search(initialQuery); }, []);
  return (
    <div className="page wide">
      <div className="page-head"><h1>İzlenebilirlik</h1></div>
      <div className="search-hero">
        <Icon name="search" />
        <input placeholder="Ürün ID, HM lotu, iş emri, kür çevrimi, sipariş, teklif, SA veya IQC no okutun / yazın" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && search()} />
        <button className="primary" disabled={busy} onClick={() => search()}>{busy ? 'Aranıyor…' : 'Sorgula'}</button>
      </div>
      <p className="muted small">Örnekler: 039-001-000-001 · HM-2026-1000 · K3T-… (etiket takip anahtarı) · IE_2026_1000_00 · CY-2026-1000 · 03926121501 · SA-2026-1000 · IQC-2026-1000</p>
      {r === null && <div className="card warn">Kayıt bulunamadı. Numarayı kontrol edin.</div>}
      {r && (
        <>
          <div className="trace-head">
            <div><span className="muted small">{r.kind}</span><h2>{r.head}</h2></div>
            <button className="secondary" onClick={() => csv(r)}><Icon name="download" size={18} /> CSV indir</button>
          </div>
          <ol className="trace">
            {r.steps.map(s => (
              <li key={s.n} className={s.pending ? 'pending' : 'done'}>
                <span className="trace-n">{s.n}</span>
                <div className="trace-body">
                  <div className="trace-title"><b>{s.title}</b>{s.no && <code>{s.no}</code>}{s.pending ? <Badge text="Bekliyor" /> : <Badge text="Kayıtlı" tone="green" />}</div>
                  {s.pending ? <p className="muted small">{s.pending}</p> : (
                    <dl>{s.rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
                  )}
                  {(s.who || s.when) && <p className="trace-meta">{s.who}{s.who && s.when ? ' · ' : ''}{s.when && fmtDateTime(s.when)}</p>}
                </div>
              </li>
            ))}
          </ol>
          {[r.extra, ...(r.more ?? [])].filter((t): t is Table => !!t).map(t => <div key={t.title}><h2>{t.title}</h2><div className="table-wrap"><table><thead><tr>{t.head.map(h => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{t.rows.map((x, i) => <tr key={i}>{x.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div></div>)}
        </>
      )}
    </div>
  );
}
