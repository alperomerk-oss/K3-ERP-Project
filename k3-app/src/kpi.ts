// KPI data: loads the (small) transactional tables once and derives the K3-SUR-001 indicators available today.
import { C, list, listAll, ref, SET, today, type Rec } from './data';
import { saKalan } from './ihtiyac';

export type Snapshot = {
  teklif: Rec[]; siparis: Rec[]; sk: Rec[]; urun: Rec[]; sa: Rec[]; sak: Rec[]; mk: Rec[]; mkk: Rec[]; hm: Rec[]; ie: Rec[]; ops: Rec[]; ncr: Rec[]; fqc: Rec[]; fai: Rec[]; capa: Rec[]; scar: Rec[]; sevk: Rec[]; sevkk: Rec[]; tuketim: Rec[];
};

export async function loadSnapshot(): Promise<Snapshot> {
  const [teklif, siparis, sk, urun, sa, sak, mk, mkk, hm, ie, ops, ncr, fqc, fai, capa, scar, sevk, sevkk, tuketim] = await Promise.all([
    list(SET.teklif, { select: ['k3_teklifid', 'k3_teklifno', 'k3_durum', 'k3_toplam', 'k3_parabirimi', 'createdon', '_k3_musteri_value'] }),
    list(SET.siparis, { select: ['k3_siparisid', 'k3_siparisno', 'k3_durum', 'k3_g1onay', 'k3_musteripono', 'k3_siparistarihi', '_k3_teklif_value', '_k3_musteri_value', 'createdon'] }),
    list(SET.sipariskalemi, { select: ['k3_sipariskalemiid', '_k3_siparis_value', 'k3_lot', 'k3_miktar', 'k3_termin', 'k3_musteriparcano'] }),
    list(SET.urun, { select: ['k3_urunid', 'k3_urunkodu', 'k3_durum', '_k3_sipariskalemi_value', '_k3_musteri_value', '_k3_isemri_value'] }),
    list(SET.satinalma, { select: ['k3_satinalmaid', 'k3_sano', 'k3_durum', 'k3_eslesme', '_k3_tedarikci_value'] }),
    list(SET.satinalmakalemi, { select: ['k3_satinalmakalemiid', '_k3_satinalma_value', 'k3_miktar', 'k3_teslimalinan', 'k3_kapananmiktar', 'k3_termin'] }),
    list(SET.malkabul, { select: ['k3_malkabulid', 'k3_iqcno', '_k3_satinalma_value', '_k3_tedarikci_value', 'k3_kabulzamani'] }),
    list(SET.malkabulkalemi, { select: ['k3_malkabulkalemiid', '_k3_malkabul_value', 'k3_karar', 'createdon'] }),
    list(SET.hmlot, { select: ['k3_hmlotid', 'k3_hmlotno', 'k3_kalitedurumu', 'k3_skt', 'k3_outtimedakika', '_k3_malkabulkalemi_value', '_k3_malzeme_value'] }),
    list(SET.isemri, { select: ['k3_isemriid', 'k3_iseno', 'k3_durum', 'k3_plabit', 'k3_uretilen', 'k3_kabul', 'k3_red', 'k3_hurda', 'k3_kapanis'] }),
    list(SET.isemriop, { select: ['k3_ad', 'k3_durum', 'k3_suredk', 'k3_kkonay', '_k3_operasyon_value', '_k3_isemri_value'] }),
    list(SET.ncr, { select: ['k3_ncrno', 'k3_durum', 'k3_kaynak', 'k3_sinif', 'k3_karar', 'k3_kokkategori', 'k3_tespit', 'k3_kapanis', 'createdon'] }),
    list(SET.muayene, { select: ['k3_durum', 'k3_sonuc', 'k3_bitis'] }),
    list(SET.fai, { select: ['k3_durum', 'k3_parcano'] }),
    list(SET.capa, { select: ['k3_durum', 'k3_oncelik', 'k3_hedef', 'k3_acilis', 'k3_kapanis', 'k3_tekrar', 'k3_etkinlik', 'k3_kokkategori', 'createdon'] }).catch(() => []),
    list(SET.scar, { select: ['k3_durum', 'k3_yanittermin', 'k3_yanittarih', 'k3_sonuc'] }).catch(() => []),
    list(SET.sevkiyat, { select: ['k3_sevkiyatid', 'k3_durum', 'k3_sevktarihi', 'k3_plantarih'] }).catch(() => []),
    list(SET.sevkkalemi, { select: ['_k3_sevkiyat_value', '_k3_urun_value', '_k3_sipariskalemi_value'] }).catch(() => []),
    listAll(SET.tuketim, { select: ['_k3_isemri_value'] }),
  ]);
  return { teklif, siparis, sk, urun, sa, sak, mk, mkk, hm, ie, ops, ncr, fqc, fai, capa, scar, sevk, sevkk, tuketim };
}

const pct = (a: number, b: number) => (b ? (100 * a) / b : null);

export function kpis(s: Snapshot) {
  const acikTeklif = s.teklif.filter(t => [C(0), C(1), C(2)].includes(t.k3_durum));
  const kabul = s.teklif.filter(t => t.k3_durum === C(3)).length;
  const ret = s.teklif.filter(t => t.k3_durum === C(4)).length;
  const acikSiparis = s.siparis.filter(x => ![C(4), C(5)].includes(x.k3_durum));
  const g1Bekleyen = acikSiparis.filter(x => !x.k3_g1onay).length;
  const aktifSa = new Set(s.sa.filter(x => x.k3_durum !== C(5)).map(x => x.k3_satinalmaid));
  const bekleyenSak = s.sak.filter(k => aktifSa.has(ref(k, 'k3_satinalma')) && saKalan(k) > 0).length;
  const eslesmeKontrol = s.sa.filter(x => x.k3_eslesme === C(1) || x.k3_eslesme === C(2));
  const lotRet = s.mkk.filter(k => k.k3_karar === C(3)).length;
  const karantina = s.hm.filter(h => h.k3_kalitedurumu === C(2)).length;

  // Trace completeness: every product ID reaches line → order → offer; every HM lot reaches receipt line → IQC → PO.
  // Üretimi bitmiş (Serbest / Sevk edildi ya da iş emri tamamlanmış) ürün ayrıca hammadde lotuna ulaşmalı; hurdada aranmaz.
  const lotlu = new Set(s.tuketim.map(t => ref(t, 'k3_isemri')));
  const bitenIe = new Set(s.ie.filter(x => x.k3_durum === C(4) || x.k3_durum === C(5)).map(x => x.k3_isemriid));
  const lotGerek = (u: Rec) => u.k3_durum !== C(5) && (u.k3_durum === C(3) || u.k3_durum === C(6) || bitenIe.has(ref(u, 'k3_isemri')));
  const lotTam = (u: Rec) => !lotGerek(u) || lotlu.has(ref(u, 'k3_isemri'));
  const skById = new Map(s.sk.map(k => [k.k3_sipariskalemiid, k]));
  const sipById = new Map(s.siparis.map(x => [x.k3_siparisid, x]));
  const urunTam = s.urun.filter(u => { const k = skById.get(ref(u, 'k3_sipariskalemi')); const sp = k && sipById.get(ref(k, 'k3_siparis')); return !!(sp && ref(sp, 'k3_teklif') && sp.k3_musteripono) && lotTam(u); }).length;
  const mkkById = new Map(s.mkk.map(k => [k.k3_malkabulkalemiid, k]));
  const mkById = new Map(s.mk.map(k => [k.k3_malkabulid, k]));
  const hmTam = s.hm.filter(h => { const k = mkkById.get(ref(h, 'k3_malkabulkalemi')); const m = k && mkById.get(ref(k, 'k3_malkabul')); return !!(m && ref(m, 'k3_satinalma')); }).length;

  const bitti = s.ie.filter(x => x.k3_durum === C(4) || x.k3_durum === C(5));
  const sum = (f: string) => bitti.reduce((a, x) => a + (x[f] ?? 0), 0);
  const acikIe = s.ie.filter(x => [C(0), C(1), C(2), C(3)].includes(x.k3_durum));
  const acikNcr = s.ncr.filter(n => n.k3_durum < C(5));
  const kapali = s.ncr.filter(n => n.k3_durum === C(5) && n.k3_kapanis);
  const fqcBitti = s.fqc.filter(m => m.k3_durum === C(1));
  const t0 = today();
  // OTD (QP-QMS-006 §6, QM-002 H-02 ≥ %95): order lines due so far, fully delivered on or before their due date / lines due.
  const sevkById = new Map(s.sevk.map(x => [x.k3_sevkiyatid, x]));
  const shipDate = new Map<string, string>();
  for (const k of s.sevkk) { const sv = sevkById.get(ref(k, 'k3_sevkiyat') ?? ''); if (sv?.k3_durum === C(3) && sv.k3_sevktarihi) shipDate.set(ref(k, 'k3_urun')!, sv.k3_sevktarihi.slice(0, 10)); }
  const iptalSp = new Set(s.siparis.filter(x => x.k3_durum === C(5)).map(x => x.k3_siparisid));
  const dueLines = s.sk.filter(k => k.k3_termin && k.k3_termin <= t0 && !iptalSp.has(ref(k, 'k3_siparis')));
  const lineOnTime = (k: Rec) => { const us = s.urun.filter(u => ref(u, 'k3_sipariskalemi') === k.k3_sipariskalemiid && u.k3_durum !== C(5)); return us.length > 0 && us.every(u => (shipDate.get(u.k3_urunid) ?? '9999') <= k.k3_termin); };
  const shippedIds = new Set(shipDate.keys());
  const sevkeHazir = s.urun.filter(u => u.k3_durum === C(3) && !shippedIds.has(u.k3_urunid)).length;
  const capaAcik = s.capa.filter(c => c.k3_durum < C(6));
  const capaKapali = s.capa.filter(c => c.k3_durum === C(6) && c.k3_kapanis);
  const capaGun = (p: number) => { const x = capaKapali.filter(c => c.k3_oncelik === p); return x.length ? x.reduce((a, c) => a + (Date.parse(c.k3_kapanis) - Date.parse(c.k3_acilis ?? c.createdon)) / 864e5, 0) / x.length : null; };
  const capaN = s.capa.filter(c => c.k3_durum !== C(7)).length;
  return {
    capaAcik: capaAcik.length, capaP1: capaAcik.filter(c => c.k3_oncelik === C(0)).length, capaGecikmis: capaAcik.filter(c => c.k3_hedef && c.k3_hedef < t0).length,
    capaZamaninda: pct(capaKapali.filter(c => !c.k3_hedef || c.k3_kapanis.slice(0, 10) <= c.k3_hedef).length, capaKapali.length), capaKapaliN: capaKapali.length,
    capaP1Gun: capaGun(C(0)), capaP2Gun: capaGun(C(1)), capaTekrar: s.capa.filter(c => c.k3_tekrar && c.k3_durum !== C(7)).length, capaN,
    scarAcik: s.scar.filter(x => x.k3_durum < C(4)).length, scarGecikmis: s.scar.filter(x => x.k3_durum === C(0) && x.k3_yanittermin && x.k3_yanittermin < t0).length, scarEtkinDegil: s.scar.filter(x => x.k3_sonuc === C(2)).length,
    otd: pct(dueLines.filter(lineOnTime).length, dueLines.length), otdN: dueLines.length, sevkeHazir, sevkAcik: s.sevk.filter(x => x.k3_durum < C(3)).length, sevkEdilen: s.sevk.filter(x => x.k3_durum === C(3)).length,
    acikNcr: acikNcr.length, majorNcr: acikNcr.filter(n => n.k3_sinif === C(0)).length, mrbBekleyen: acikNcr.filter(n => n.k3_durum <= C(2)).length, ncrN: s.ncr.filter(n => n.k3_durum !== C(6)).length,
    ncrKapanis: kapali.length ? kapali.reduce((a, n) => a + (Date.parse(n.k3_kapanis) - Date.parse(n.k3_tespit ?? n.createdon)) / 864e5, 0) / kapali.length : null, ncrKapaliN: kapali.length, ncrRwHurda: pct(s.ncr.filter(n => n.k3_durum !== C(6) && [C(2), C(3)].includes(n.k3_karar)).length, s.ncr.filter(n => n.k3_durum !== C(6) && n.k3_karar != null).length), ncrMusteri: s.ncr.filter(n => n.k3_durum !== C(6) && (n.k3_kaynak === C(4) || n.k3_sevkedildi)).length,
    fqcFpy: pct(fqcBitti.filter(m => m.k3_sonuc === C(0)).length, fqcBitti.length), fqcN: fqcBitti.length,
    faiOnay: s.fai.filter(f => f.k3_durum === C(3)).length, faiAcik: s.fai.filter(f => [C(0), C(1), C(2)].includes(f.k3_durum)).length,
    fpy: pct(sum('k3_kabul'), sum('k3_uretilen')), hurda: pct(sum('k3_hurda'), sum('k3_uretilen')), uretilen: sum('k3_uretilen'), bitenIe: bitti.length,
    acikIe: acikIe.length, hold: s.ie.filter(x => x.k3_durum === C(3)).length, geciken: acikIe.filter(x => x.k3_plabit && x.k3_plabit < today()).length,
    acikTeklif: acikTeklif.length, kabul, ret, kazanma: pct(kabul, kabul + ret),
    acikSiparis: acikSiparis.length, g1Bekleyen, urunSayisi: s.urun.length,
    bekleyenSak, eslesme: pct(eslesmeKontrol.filter(x => x.k3_eslesme === C(1)).length, eslesmeKontrol.length), eslesmeN: eslesmeKontrol.length,
    teyitEksik: s.sa.filter(x => x.k3_eslesme === C(0) && x.k3_durum !== C(5)).length,
    lotRet: pct(lotRet, s.mkk.length), lotN: s.mkk.length, karantina, hmSayisi: s.hm.length,
    izZinciri: pct(urunTam + hmTam, s.urun.length + s.hm.length), izN: s.urun.length + s.hm.length,
  };
}

/** Last n months as YYYY-MM keys with Turkish short labels. */
export function lastMonths(n: number) {
  const out: { key: string; label: string }[] = [];
  const d = new Date(); d.setDate(1);
  for (let i = n - 1; i >= 0; i--) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push({ key: `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`, label: m.toLocaleDateString('tr-TR', { month: 'short' }) + (m.getMonth() === 0 || i === n - 1 ? ` ${String(m.getFullYear()).slice(2)}` : '') });
  }
  return out;
}
