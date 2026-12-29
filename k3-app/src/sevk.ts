// Sevkiyat ve CoC — QP-LOG-002 r03 (paketleme ve sevkiyat), FR-LOG-005 (sevkiyat kontrol listesi), FR-LOG-006 (ambalaj
// listesi), FR-QMS-013 (ürün uygunluk belgesi) and QP-QUA-003 §9 (CoC only for released product; never for a lot with an open NCR).
// Flow: hazırlanıyor (ürün seçimi, ambalaj listesi, CoC) → kalite onayı (FR-LOG-005) → sevke hazır → sevk edildi.
import { bind, C, create, FQC_SONUC, get, label, list, MUSTERI_ONAY, NCR_KARAR, nowIso, ref, remove, SET, update, URUN_DURUM, type Rec } from './data';
import { sayiOku } from './ihtiyac';
import { cevrimlerOf } from './cevrim';

const stamp = (who: string) => `${new Date().toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })} · ${who}`;
const log = (r: Rec, who: string, text: string) => [r.k3_gecmis, `${stamp(who)}: ${text}`].filter(Boolean).join('\n');
const chunks = async <T,>(xs: T[], f: (x: T) => Promise<unknown>, n = 8) => { for (let i = 0; i < xs.length; i += n) await Promise.all(xs.slice(i, i + n).map(f)); };
const uniq = <T,>(xs: (T | undefined)[]) => [...new Set(xs.filter((x): x is T => x != null))];
/** Records by id, in batches so the OData filter stays short. */
async function byIds(set: Parameters<typeof list>[0], idCol: string, ids: string[], select?: string[]) {
  const out: Rec[] = [];
  for (let i = 0; i < ids.length; i += 25) out.push(...await list(set, { filter: ids.slice(i, i + 25).map(x => `${idCol} eq ${x}`).join(' or '), ...(select ? { select } : {}) }));
  return out;
}

/* ------------------------------------------------------- release evidence */
/** Per work order: latest completed final inspection, NCRs not yet closed, FAI (QP-QUA-003 §9, K3-AKIS-001 O05). */
async function ieEvidence(ieId: string) {
  const [ie, fqcs, ncrs] = await Promise.all([
    get(SET.isemri, ieId),
    list(SET.muayene, { filter: `_k3_isemri_value eq ${ieId} and k3_durum eq ${C(1)}`, orderBy: ['k3_bitis desc'] }),
    list(SET.ncr, { filter: `_k3_isemri_value eq ${ieId} and k3_durum lt ${C(5)}`, select: ['k3_ncrid', 'k3_ncrno', 'k3_durum'] }),
  ]);
  const fai = ref(ie, 'k3_fai') ? await get(SET.fai, ref(ie, 'k3_fai')!, ['k3_faiid', 'k3_faino', 'k3_durum']) : undefined;
  return { ie, fqc: fqcs[0] as Rec | undefined, ncrs, fai };
}
export type Evidence = Awaited<ReturnType<typeof ieEvidence>>;

/** Hard blockers (b) and warnings (w) for one product ID. */
export function checkItem(u: Rec, sk: Rec | undefined, ev: Evidence | undefined) {
  const b: string[] = [], w: string[] = [];
  if (u.k3_durum !== C(3)) b.push(`Ürün durumu "${label(URUN_DURUM, u.k3_durum)}": yalnız serbest bırakılmış ürün sevk edilir`);
  if (!ev) { b.push('İş emri yok'); return { b, w }; }
  const { ie, fqc, ncrs, fai } = ev;
  if (!fqc) b.push(`${ie.k3_iseno}: tamamlanmış final muayene (FR-QMS-007) yok`);
  else if (fqc.k3_sonuc !== C(0)) b.push(`${fqc.k3_muayeneno}: sonuç "${label(FQC_SONUC, fqc.k3_sonuc)}"; yetkisiz şartlı kabulle sevk edilmez`);
  else if (!fqc.k3_onaylayan) b.push(`${fqc.k3_muayeneno}: kalite onayı (serbest bırakma) verilmemiş`);
  else if (!fqc.k3_sevkonay) b.push(`${fqc.k3_muayeneno}: lojistik / sevkiyat onayı verilmemiş`);
  const open = ncrs.filter(n => n.k3_durum < C(4));
  if (open.length) b.push(`Açık NCR ${open.map(n => n.k3_ncrno).join(', ')}: açık NCR olan lot için CoC düzenlenmez (QP-QUA-003 §9)`);
  const closing = ncrs.filter(n => n.k3_durum === C(4));
  if (closing.length) w.push(`Kapanış onayı bekleyen NCR: ${closing.map(n => n.k3_ncrno).join(', ')}`);
  if (ie.k3_faigerekli && fai?.k3_durum !== C(3)) b.push(`FAI onaylı değil${fai ? ` (${fai.k3_faino})` : ''} (QP-QUA-005)`);
  const rs = String(sk?.k3_teknikresimrev ?? '').trim(), ri = String(ie.k3_parcarev ?? '').trim();
  if (rs && ri && rs.toLowerCase() !== ri.toLowerCase()) b.push(`Revizyon uyuşmuyor: sipariş ${rs}, iş emri ${ri} (FR-LOG-005, QP-QMS-009)`);
  return { b, w };
}

async function evidenceMap(ieIds: string[]) {
  return new Map(await Promise.all(uniq(ieIds).map(async i => [i, await ieEvidence(i)] as const)));
}

/* ------------------------------------------------------------- candidates */
export type Candidate = { u: Rec; sk?: Rec; ev?: Evidence; b: string[]; w: string[] };

/** Product IDs of an order that are not shipped, not scrapped and not in another active shipment. */
export async function candidates(siparisId: string): Promise<Candidate[]> {
  const sks = await list(SET.sipariskalemi, { filter: `_k3_siparis_value eq ${siparisId}` });
  if (!sks.length) return [];
  const us = (await byIds(SET.urun, '_k3_sipariskalemi_value', sks.map(k => k.k3_sipariskalemiid))).sort((a, b) => String(a.k3_urunkodu).localeCompare(b.k3_urunkodu));
  const ships = await list(SET.sevkiyat, { filter: `_k3_siparis_value eq ${siparisId} and k3_durum ne ${C(4)}`, select: ['k3_sevkiyatid'] });
  const items = ships.length ? await byIds(SET.sevkkalemi, '_k3_sevkiyat_value', ships.map(s => s.k3_sevkiyatid), ['_k3_urun_value']) : [];
  const taken = new Set(items.map(i => ref(i, 'k3_urun')));
  const free = us.filter(u => !taken.has(u.k3_urunid) && ![C(5), C(6)].includes(u.k3_durum));
  const ev = await evidenceMap(free.map(u => ref(u, 'k3_isemri')!).filter(Boolean));
  return free.map(u => {
    const sk = sks.find(k => k.k3_sipariskalemiid === ref(u, 'k3_sipariskalemi'));
    const e = ev.get(ref(u, 'k3_isemri') ?? '');
    return { u, sk, ev: e, ...checkItem(u, sk, e) };
  });
}

/* ------------------------------------------------------------------- load */
export async function loadShipment(id: string) {
  const s = await get(SET.sevkiyat, id);
  const [sp, items, cocs] = await Promise.all([
    get(SET.siparis, ref(s, 'k3_siparis')!),
    list(SET.sevkkalemi, { filter: `_k3_sevkiyat_value eq ${id}`, orderBy: ['k3_ad asc'] }),
    list(SET.coc, { filter: `_k3_sevkiyat_value eq ${id}`, orderBy: ['k3_cocno asc'] }),
  ]);
  const [sks, urun, ev] = await Promise.all([
    list(SET.sipariskalemi, { filter: `_k3_siparis_value eq ${sp.k3_siparisid}` }),
    byIds(SET.urun, 'k3_urunid', items.map(i => ref(i, 'k3_urun')!)),
    evidenceMap(items.map(i => ref(i, 'k3_isemri')!).filter(Boolean)),
  ]);
  return { s, sp, items, cocs, sks, urun, ev };
}
export type Ship = Awaited<ReturnType<typeof loadShipment>>;

export const activeCocs = (d: Ship) => d.cocs.filter(c => c.k3_durum !== C(3));
export function itemView(d: Ship) {
  return d.items.map(i => {
    const u = d.urun.find(x => x.k3_urunid === ref(i, 'k3_urun'))!;
    const sk = d.sks.find(k => k.k3_sipariskalemiid === ref(i, 'k3_sipariskalemi'));
    const ev = d.ev.get(ref(i, 'k3_isemri') ?? '');
    const coc = d.cocs.find(c => c.k3_cocid === ref(i, 'k3_coc'));
    // once shipped the product status is "Sevk edildi", which is not a blocker any more
    const chk = d.s.k3_durum === C(3) ? { b: [], w: [] } : checkItem(u ?? {}, sk, ev);
    return { i, u: u ?? {}, sk, ev, coc, ...chk };
  });
}
const blocked = (d: Ship) => itemView(d).filter(x => x.b.length);
const firstBlock = (d: Ship) => { const x = blocked(d)[0]; return x ? `${x.u.k3_urunkodu}: ${x.b[0]}` : ''; };

/* ----------------------------------------------------------------- create */
export async function createShipment(sp: Rec, urunIds: string[], plantarih: string, who: string) {
  if (!sp.k3_g1onay) throw new Error('Sipariş G1 sözleşme onayı verilmemiş.');
  if (sp.k3_durum === C(5)) throw new Error('İptal edilmiş siparişe sevkiyat açılmaz.');
  if (!urunIds.length) throw new Error('Sevk edilecek en az bir ürün ID seçilmeli.');
  const cs = (await candidates(sp.k3_siparisid)).filter(c => urunIds.includes(c.u.k3_urunid));
  if (cs.length !== urunIds.length) throw new Error('Seçilen ürünlerden biri başka bir sevkiyatta veya sevk edilmiş; listeyi yenileyin.');
  const bad = cs.find(c => c.b.length);
  if (bad) throw new Error(`${bad.u.k3_urunkodu}: ${bad.b[0]}`);
  const m = ref(sp, 'k3_musteri') ? await get(SET.musteri, ref(sp, 'k3_musteri')!, ['k3_musteriid', 'k3_ad', 'k3_adres']) : undefined;
  const s = await create(SET.sevkiyat, {
    'k3_siparis@odata.bind': bind(SET.siparis, sp.k3_siparisid), ...(m ? { 'k3_musteri@odata.bind': bind(SET.musteri, m.k3_musteriid) } : {}),
    k3_durum: C(0), k3_plantarih: plantarih || null, k3_alici: m?.k3_ad ?? null, k3_teslimadresi: m?.k3_adres ?? null, k3_paketsayisi: 1,
    k3_gecmis: `${stamp(who)}: Sevkiyat açıldı (${cs.length} ürün ID).`,
  });
  await addRows(s.k3_sevkiyatid, cs);
  return s;
}
async function addRows(sevkId: string, cs: Candidate[]) {
  await chunks(cs, c => create(SET.sevkkalemi, {
    k3_ad: c.u.k3_urunkodu, k3_paketno: 1,
    'k3_sevkiyat@odata.bind': bind(SET.sevkiyat, sevkId), 'k3_urun@odata.bind': bind(SET.urun, c.u.k3_urunid),
    ...(c.sk ? { 'k3_sipariskalemi@odata.bind': bind(SET.sipariskalemi, c.sk.k3_sipariskalemiid) } : {}),
    ...(ref(c.u, 'k3_isemri') ? { 'k3_isemri@odata.bind': bind(SET.isemri, ref(c.u, 'k3_isemri')!) } : {}),
  }));
}

/** Changing the items makes the packing list stale. */
const UNPACK = { k3_hazirlayan: null, k3_hazirlamazamani: null };
const mustPrepare = (d: Ship) => { if (d.s.k3_durum !== C(0)) throw new Error('Kalemler ve ambalaj listesi yalnız "Hazırlanıyor" aşamasında değişir.'); };

export async function addItems(d: Ship, urunIds: string[], who: string) {
  mustPrepare(d);
  const cs = (await candidates(d.sp.k3_siparisid)).filter(c => urunIds.includes(c.u.k3_urunid));
  const bad = cs.find(c => c.b.length);
  if (bad) throw new Error(`${bad.u.k3_urunkodu}: ${bad.b[0]}`);
  if (!cs.length) throw new Error('Eklenecek ürün seçilmedi.');
  await addRows(d.s.k3_sevkiyatid, cs);
  await update(SET.sevkiyat, d.s.k3_sevkiyatid, { ...UNPACK, k3_gecmis: log(d.s, who, `${cs.length} ürün ID eklendi: ${cs.map(c => c.u.k3_urunkodu).join(', ')}`) });
}

export async function removeItem(d: Ship, item: Rec, who: string) {
  mustPrepare(d);
  await remove(SET.sevkkalemi, item.k3_sevkkalemiid);
  const coc = d.cocs.find(c => c.k3_cocid === ref(item, 'k3_coc'));
  if (coc && coc.k3_durum !== C(3)) await update(SET.coc, coc.k3_cocid, { k3_durum: C(0), k3_yetkili: null, k3_yetkilizamani: null, k3_gecmis: log(coc, who, `${item.k3_ad} çıkarıldı; CoC yeniden oluşturulmalı.`) });
  await update(SET.sevkiyat, d.s.k3_sevkiyatid, { ...UNPACK, k3_gecmis: log(d.s, who, `${item.k3_ad} sevkiyattan çıkarıldı.`) });
}

/* ------------------------------------------------------ FR-LOG-006 packing */
export type Packing = { alici: string; teslimadresi: string; plantarih: string; ambalajsinif?: number; paketsayisi: number; agirlik: string;
  tehlikeli: boolean; tehlikeliref: string; sogukzincir: boolean; logger: string; ozelnot: string; paket: Record<string, number> };

export async function savePacking(d: Ship, p: Packing, done: boolean, who: string) {
  mustPrepare(d);
  const kg = sayiOku(p.agirlik, 'Ağırlık');
  if (kg != null && !(kg >= 0)) throw new Error('Ağırlık sayı olmalı (kg).');
  if (done) {
    if (!d.items.length) throw new Error('Sevkiyatta ürün yok.');
    if (!p.alici.trim() || !p.teslimadresi.trim()) throw new Error('Alıcı ve tam teslim adresi yazılmalı; kısa ad kabul edilmez (QP-LOG-002 §8).');
    if (p.ambalajsinif == null) throw new Error('Ambalaj sınıfı seçilmeli (QP-LOG-002 §6).');
    if (!(p.paketsayisi >= 1)) throw new Error('Paket sayısı en az 1 olmalı.');
    const bad = d.items.filter(i => { const n = p.paket[i.k3_sevkkalemiid] ?? i.k3_paketno; return !(n >= 1 && n <= p.paketsayisi); });
    if (bad.length) throw new Error(`Paket numarası 1–${p.paketsayisi} arasında olmalı: ${bad.map(i => i.k3_ad).join(', ')}`);
    const used = new Set(d.items.map(i => p.paket[i.k3_sevkkalemiid] ?? i.k3_paketno));
    const empty = Array.from({ length: p.paketsayisi }, (_, k) => k + 1).filter(n => !used.has(n));
    if (empty.length) throw new Error(`Boş paket var: ${empty.join(', ')}. Paket sayısını düzeltin.`);
    if (p.tehlikeli && !p.tehlikeliref.trim()) throw new Error('Tehlikeli madde: FR-LOG-008 kayıt no yazılmalı (QP-LOG-002 §12).');
    if (p.sogukzincir && !p.logger.trim()) throw new Error('Soğuk zincir: veri logger no / sıcaklık kaydı yazılmalı (QP-LOG-002 §11).');
  }
  await chunks(d.items.filter(i => p.paket[i.k3_sevkkalemiid] != null && p.paket[i.k3_sevkkalemiid] !== i.k3_paketno),
    i => update(SET.sevkkalemi, i.k3_sevkkalemiid, { k3_paketno: p.paket[i.k3_sevkkalemiid] }));
  await update(SET.sevkiyat, d.s.k3_sevkiyatid, {
    k3_alici: p.alici.trim() || null, k3_teslimadresi: p.teslimadresi.trim() || null, k3_plantarih: p.plantarih || null,
    k3_ambalajsinif: p.ambalajsinif ?? null, k3_paketsayisi: p.paketsayisi || null, k3_agirlik: kg,
    k3_tehlikeli: p.tehlikeli, k3_tehlikeliref: p.tehlikeli ? p.tehlikeliref.trim() || null : null,
    k3_sogukzincir: p.sogukzincir, k3_logger: p.sogukzincir ? p.logger.trim() || null : null, k3_ozelnot: p.ozelnot.trim() || null,
    ...(done ? { k3_hazirlayan: who, k3_hazirlamazamani: nowIso(), k3_gecmis: log(d.s, who, `Ambalaj listesi (FR-LOG-006) hazırlandı: ${p.paketsayisi} paket.`) } : UNPACK),
  });
  // keep the customer's address on the customer card for the next shipment
  const mId = ref(d.s, 'k3_musteri');
  if (done && mId) { const m = await get(SET.musteri, mId, ['k3_adres']); if (!m.k3_adres) await update(SET.musteri, mId, { k3_adres: p.teslimadresi.trim() }); }
}

/* --------------------------------------------------------- FR-QMS-013 CoC */
async function cocContent(ev: Evidence, sk: Rec | undefined, codes: string[]) {
  const { ie, fqc, fai } = ev;
  const [cy, tk, ncrs] = await Promise.all([
    cevrimlerOf(ie.k3_isemriid),
    list(SET.tuketim, { filter: `_k3_isemri_value eq ${ie.k3_isemriid}`, select: ['_k3_hmlot_value'] }),
    list(SET.ncr, { filter: `_k3_isemri_value eq ${ie.k3_isemriid} and k3_durum ne ${C(6)}`, select: ['k3_ncrno', 'k3_karar', 'k3_musterionay', 'k3_musterionayref'] }),
  ]);
  const lots = await Promise.all(uniq(tk.map(t => ref(t, 'k3_hmlot'))).map(l => get(SET.hmlot, l, ['k3_hmlotno', 'k3_cocref'])));
  const sapma = [
    ...ncrs.filter(n => [C(0), C(1)].includes(n.k3_karar)).map(n => `${n.k3_ncrno}: ${label(NCR_KARAR, n.k3_karar)} · müşteri onayı ${n.k3_musterionayref || label(MUSTERI_ONAY, n.k3_musterionay) || '—'}`),
    ...(fqc?.k3_gecicizin ? [`Geçici izin: ${fqc.k3_gecicizin}`] : []),
  ];
  return {
    k3_parcano: sk?.k3_musteriparcano || ie.k3_parcano || null, k3_parcarev: ie.k3_parcarev || sk?.k3_teknikresimrev || null, k3_parcaadi: ie.k3_parcaadi || null,
    k3_miktar: codes.length, k3_seriler: codes.join(', '),
    k3_cizim: [`Parça ${sk?.k3_musteriparcano || ie.k3_parcano || '—'} · teknik resim rev ${sk?.k3_teknikresimrev || ie.k3_parcarev || '—'}`, fqc?.k3_kontrolplani && `kontrol planı: ${fqc.k3_kontrolplani}`].filter(Boolean).join(' · '),
    k3_ozelproses: [
      fai ? `FAI ${fai.k3_faino}` : 'FAI: gerekmiyor / yok',
      cy.length ? `Kür çevrimi (datalogger): ${cy.map(c => c.k3_cyno).join(', ')}` : '',
      lots.length ? `Malzeme lotu / CoC: ${lots.map(l => `${l.k3_hmlotno}${l.k3_cocref ? ` (${l.k3_cocref})` : ''}`).join(', ')}` : '',
    ].filter(Boolean).join('\n'),
    k3_sapma: sapma.length ? sapma.join('\n') : 'Yok',
  };
}
const SAME = ['k3_miktar', 'k3_seriler', 'k3_sapma', 'k3_ozelproses', 'k3_parcarev'] as const;

/** One CoC per work order in the shipment; re-running it refreshes the content and asks for a new signature if it changed. */
export async function generateCocs(d: Ship, who: string) {
  mustPrepare(d);
  if (!d.items.length) throw new Error('Sevkiyatta ürün yok.');
  const fb = firstBlock(d); if (fb) throw new Error(fb);
  const groups = new Map<string, Rec[]>();
  for (const i of d.items) groups.set(ref(i, 'k3_isemri')!, [...(groups.get(ref(i, 'k3_isemri')!) ?? []), i]);
  const made: string[] = [];
  for (const [ieId, its] of groups) {
    const ev = d.ev.get(ieId)!;
    const sk = d.sks.find(k => k.k3_sipariskalemiid === ref(its[0], 'k3_sipariskalemi'));
    const content = await cocContent(ev, sk, its.map(i => i.k3_ad));
    const old = activeCocs(d).find(c => ref(c, 'k3_isemri') === ieId);
    let cocId: string;
    if (old) {
      const changed = SAME.some(k => String(old[k] ?? '') !== String(content[k] ?? ''));
      await update(SET.coc, old.k3_cocid, { ...content, ...(changed && old.k3_durum === C(1) ? { k3_durum: C(0), k3_yetkili: null, k3_yetkilizamani: null, k3_gecmis: log(old, who, 'İçerik değişti; yeniden imza gerekli.') } : {}) });
      cocId = old.k3_cocid; made.push(old.k3_cocno);
    } else {
      const c = await create(SET.coc, {
        ...content, k3_durum: C(0), k3_duzenleyen: who, k3_gecmis: `${stamp(who)}: CoC düzenlendi.`,
        'k3_sevkiyat@odata.bind': bind(SET.sevkiyat, d.s.k3_sevkiyatid), 'k3_isemri@odata.bind': bind(SET.isemri, ieId),
        ...(sk ? { 'k3_sipariskalemi@odata.bind': bind(SET.sipariskalemi, sk.k3_sipariskalemiid) } : {}),
        ...(ev.fqc ? { 'k3_muayene@odata.bind': bind(SET.muayene, ev.fqc.k3_muayeneid) } : {}),
        ...(ev.fai ? { 'k3_fai@odata.bind': bind(SET.fai, ev.fai.k3_faiid) } : {}),
        ...(ref(d.s, 'k3_musteri') ? { 'k3_musteri@odata.bind': bind(SET.musteri, ref(d.s, 'k3_musteri')!) } : {}),
      });
      cocId = c.k3_cocid; made.push(c.k3_cocno);
    }
    await chunks(its.filter(i => ref(i, 'k3_coc') !== cocId), i => update(SET.sevkkalemi, i.k3_sevkkalemiid, { 'k3_coc@odata.bind': bind(SET.coc, cocId) }));
  }
  const orphan = activeCocs(d).filter(c => !groups.has(ref(c, 'k3_isemri')!));
  await chunks(orphan, c => update(SET.coc, c.k3_cocid, { k3_durum: C(3), k3_gecmis: log(c, who, 'İş emri sevkiyattan çıkarıldı; CoC iptal.') }));
  return made;
}

export async function signCoc(d: Ship, coc: Rec, yetkili: string, who: string) {
  mustPrepare(d);
  if (coc.k3_durum !== C(0)) throw new Error('Yalnız taslak CoC imzalanır.');
  if (!yetkili.trim()) throw new Error('Serbest bırakmaya yetkili ad / görev yazılmalı.');
  const mine = itemView(d).filter(x => ref(x.i, 'k3_coc') === coc.k3_cocid);
  if (mine.length !== coc.k3_miktar) throw new Error('Sevkiyat kalemleri değişti; önce "CoC oluştur / güncelle" ile içeriği yenileyin.');
  const bad = mine.find(x => x.b.length);
  if (bad) throw new Error(`${bad.u.k3_urunkodu}: ${bad.b[0]}`);
  const self = coc.k3_duzenleyen === who ? ' UYARI: CoC’yi düzenleyen kişi imzaladı (hazırlayan ve kontrol / onay ayrı olmalı).' : '';
  await update(SET.coc, coc.k3_cocid, { k3_durum: C(1), k3_yetkili: yetkili.trim(), k3_yetkilizamani: nowIso(), k3_gecmis: log(coc, who, `CoC imzalandı (${yetkili.trim()}).${self}`) });
}

/* ------------------------------------------------- FR-LOG-005 + approval */
export type Ans = 'E' | 'H' | 'UD';
export type CheckRow = { key: string; ad: string; src?: string; auto?: boolean };
export const LOG005: CheckRow[] = [
  { key: 'fqc', ad: 'Final muayene tamamlandı ve onaylandı', auto: true },
  { key: 'coc', ad: 'CoC (Uygunluk Sertifikası) hazırlandı ve imzalandı', auto: true },
  { key: 'packing', ad: 'Ambalaj listesi (FR-LOG-006) hazırlandı', auto: true },
  { key: 'etiket', ad: 'Parça numarası ve lot numarası etiketi doğrulandı' },
  { key: 'rev', ad: 'Revizyon seviyesi müşteri siparişiyle eşleşiyor', auto: true },
  { key: 'ambalaj', ad: 'Ambalaj müşteri şartnamesine uygun' },
  { key: 'koruyucu', ad: 'Koruyucu ambalaj (köpük, bubble wrap) uygulandı' },
  { key: 'fod', ad: 'FOD kontrolü yapıldı — yabancı cisim yok' },
  { key: 'soguk', ad: 'Soğuk zincir gerektiren ürünler için sıcaklık kaydı eklendi', auto: true },
  { key: 'bildirim', ad: 'Müşteriye sevkiyat bildirimi yapıldı' },
  { key: 'nem', ad: 'Silika jel / nem indikatörü yerleştirildi (gerekirse)', src: 'QP-LOG-002 §9' },
  { key: 'esd', ad: 'ESD koruması uygulandı (C sınıfı için)', src: 'QP-LOG-002 §9', auto: true },
  { key: 'tasiyici', ad: 'Taşıyıcı firmanın kapasite ve araç uygunluğu onaylandı', src: 'QP-LOG-002 §9' },
];
export type Kontrol = Record<string, { s?: Ans; not?: string }>;
export const parseKontrol = (s?: string): Kontrol => { try { return s ? JSON.parse(s) : {}; } catch { return {}; } };

/** Items the system can answer from the records; ESD is only asked for class C. */
export function autoChecks(d: Ship): Kontrol {
  const v = itemView(d);
  const evs = [...d.ev.values()];
  const fqcOk = evs.length > 0 && evs.every(e => e.fqc?.k3_sonuc === C(0) && e.fqc.k3_onaylayan);
  const cocs = activeCocs(d);
  const cocOk = v.length > 0 && v.every(x => x.coc && x.coc.k3_durum === C(1));
  const revBad = v.filter(x => x.b.some(t => t.startsWith('Revizyon')));
  const revKnown = v.every(x => x.sk?.k3_teknikresimrev && x.ev?.ie.k3_parcarev);
  const out: Kontrol = {
    fqc: { s: fqcOk ? 'E' : 'H', not: evs.map(e => e.fqc?.k3_muayeneno ?? `${e.ie.k3_iseno}: FQC yok`).join(', ') },
    coc: { s: cocOk ? 'E' : 'H', not: cocs.map(c => c.k3_cocno).join(', ') || 'CoC yok' },
    packing: { s: d.s.k3_hazirlayan ? 'E' : 'H', not: d.s.k3_hazirlayan ? `${d.s.k3_paketsayisi ?? '?'} paket · ${d.s.k3_hazirlayan}` : 'Hazırlanmadı' },
    soguk: d.s.k3_sogukzincir ? { s: d.s.k3_logger ? 'E' : 'H', not: d.s.k3_logger ?? '' } : { s: 'UD', not: 'Soğuk zincir gerekmiyor' },
  };
  if (revBad.length) out.rev = { s: 'H', not: revBad.map(x => x.u.k3_urunkodu).join(', ') };
  else if (revKnown) out.rev = { s: 'E', not: uniq(v.map(x => `rev ${x.ev?.ie.k3_parcarev}`)).join(', ') };
  if (d.s.k3_ambalajsinif !== C(2)) out.esd = { s: 'UD', not: 'C sınıfı değil' };
  return out;
}
export function mergedChecks(d: Ship, manual: Kontrol): Kontrol {
  const a = autoChecks(d);
  return Object.fromEntries(LOG005.map(r => [r.key, a[r.key] ?? manual[r.key] ?? {}]));
}

export async function submitForApproval(d: Ship, who: string) {
  mustPrepare(d);
  if (!d.items.length) throw new Error('Sevkiyatta ürün yok.');
  if (!d.s.k3_hazirlayan) throw new Error('Önce ambalaj listesi (FR-LOG-006) "hazır" olarak kaydedilmeli.');
  const fb = firstBlock(d); if (fb) throw new Error(fb);
  const v = itemView(d);
  const noCoc = v.filter(x => !x.coc || x.coc.k3_durum === C(3));
  if (noCoc.length) throw new Error(`CoC düzenlenmemiş ürün: ${noCoc.map(x => x.u.k3_urunkodu).join(', ')}`);
  const unsigned = activeCocs(d).filter(c => c.k3_durum !== C(1));
  if (unsigned.length) throw new Error(`İmzasız CoC: ${unsigned.map(c => c.k3_cocno).join(', ')} (FR-QMS-013)`);
  await update(SET.sevkiyat, d.s.k3_sevkiyatid, { k3_durum: C(1), k3_gecmis: log(d.s, who, 'Sevkiyat kontrolüne (FR-LOG-005) gönderildi.') });
}

/** FR-LOG-005 §C: ONAY → sevke hazır; BEKLE → hazırlığa geri, eksik yazılır. Kalite Mühendisi imzası zorunlu. */
export async function decideShipment(d: Ship, p: { kontrol: Kontrol; degisiklik: string; kararnot: string; kargo: string; musteribildirim: string }, onay: boolean, who: string, admin = '') {
  if (d.s.k3_durum !== C(1)) throw new Error('Sevkiyat kalite onayı aşamasında değil.');
  const all = mergedChecks(d, p.kontrol);
  const tasima = { k3_kargo: p.kargo.trim() || null, k3_musteribildirim: p.musteribildirim.trim() || null };
  const manual = Object.fromEntries(LOG005.filter(r => !autoChecks(d)[r.key]).map(r => [r.key, p.kontrol[r.key] ?? {}]));
  if (!onay) {
    if (!p.kararnot.trim()) throw new Error('BEKLE kararında eksik yazılmalı.');
    await update(SET.sevkiyat, d.s.k3_sevkiyatid, { k3_durum: C(0), k3_kontrol: JSON.stringify(manual), k3_kararnot: p.kararnot.trim(), ...tasima,
      k3_gecmis: log(d.s, who, `BEKLE: ${p.kararnot.trim()}`) });
    return;
  }
  const fb = firstBlock(d); if (fb) throw new Error(fb);
  const empty = LOG005.filter(r => !all[r.key]?.s);
  if (empty.length) throw new Error(`Cevaplanmamış madde: ${empty.map(r => r.ad).join('; ')}`);
  const no = LOG005.filter(r => all[r.key]?.s === 'H');
  if (no.length) throw new Error(`Olumsuz madde varken sevkiyat yapılamaz: ${no.map(r => r.ad).join('; ')}. BEKLE ile eksik yazın.`);
  const udNo = LOG005.filter(r => !r.auto && all[r.key]?.s === 'UD' && !all[r.key]?.not?.trim());
  if (udNo.length) throw new Error(`"N/A" için gerekçe yazılmalı: ${udNo.map(r => r.ad).join('; ')}`);
  if (!p.kargo.trim()) throw new Error('Kargo firması / taşıyıcı yazılmalı: kontrol listesi taşıyıcının uygunluğunu onaylıyor.');
  if (!p.degisiklik.trim()) throw new Error('Değişiklik yönetimi bağlantısı doldurulmalı: ECR/ECO ve FR-QMS-021 no, ya da "Değişiklik yok" (FR-LOG-005).');
  if (d.s.k3_tehlikeli && !d.s.k3_tehlikeliref) throw new Error('Tehlikeli madde sevkiyatı FR-LOG-008 kaydı ve Kalite Müdürü onayı ile yapılır.');
  const self = admin ? ` ${admin}` : d.s.k3_hazirlayan === who ? ' UYARI: ambalaj listesini hazırlayan kişi sevkiyat onayı verdi.' : '';
  await update(SET.sevkiyat, d.s.k3_sevkiyatid, { k3_durum: C(2), k3_kontrol: JSON.stringify(manual), k3_degisiklik: p.degisiklik.trim(), k3_kararnot: p.kararnot.trim() || null, ...tasima,
    k3_kaliteonay: who, k3_kaliteonayzamani: nowIso(), k3_gecmis: log(d.s, who, `FR-LOG-005 ONAY: sevkiyat yapılabilir.${self}`) });
}

/* ------------------------------------------------------------------- ship */
export async function shipOut(d: Ship, p: { kargo: string; takipno: string; irsaliye: string; faturano: string; musteribildirim: string }, who: string) {
  if (d.s.k3_durum !== C(2)) throw new Error('Sevkiyat onaylanmadan sevk edilemez (FR-LOG-005).');
  if (!p.kargo.trim()) throw new Error('Kargo firması / taşıyıcı yazılmalı.');
  if (!p.takipno.trim()) throw new Error('Takip no yazılmalı (elden teslimde teslim alan kişi).');
  if (!p.irsaliye.trim()) throw new Error('İrsaliye no yazılmalı; ticari taşıma belgesi zorunlu (QP-LOG-002 §10).');
  const fb = firstBlock(d); if (fb) throw new Error(`Onaydan sonra değişiklik var: ${fb}`);
  if (activeCocs(d).some(c => c.k3_durum !== C(1))) throw new Error('İmzasız veya askıdaki CoC var.');
  await chunks(d.items, i => update(SET.urun, ref(i, 'k3_urun')!, { k3_durum: C(6) }));
  await update(SET.sevkiyat, d.s.k3_sevkiyatid, {
    k3_durum: C(3), k3_sevktarihi: nowIso(), k3_sevkeden: who, k3_kargo: p.kargo.trim(), k3_takipno: p.takipno.trim(), k3_irsaliye: p.irsaliye.trim(),
    k3_faturano: p.faturano.trim() || null, k3_musteribildirim: p.musteribildirim.trim() || null,
    k3_gecmis: log(d.s, who, `Sevk edildi: ${p.kargo.trim()} ${p.takipno.trim()} · irsaliye ${p.irsaliye.trim()} · ${d.items.length} ürün ID.`),
  });
  await syncOrder(d.sp);
}

/** Sipariş: tüm ürün ID'ler sevk edildi / hurda → Tamamlandı; bir kısmı → Kısmi sevk. */
async function syncOrder(sp: Rec) {
  const sks = await list(SET.sipariskalemi, { filter: `_k3_siparis_value eq ${sp.k3_siparisid}`, select: ['k3_sipariskalemiid'] });
  const us = await byIds(SET.urun, '_k3_sipariskalemi_value', sks.map(k => k.k3_sipariskalemiid), ['k3_durum']);
  const left = us.filter(u => ![C(5), C(6)].includes(u.k3_durum)).length;
  const durum = left ? C(3) : C(4);
  if (durum !== sp.k3_durum) await update(SET.siparis, sp.k3_siparisid, { k3_durum: durum });
}

export async function cancelShipment(d: Ship, gerekce: string, who: string) {
  if (d.s.k3_durum >= C(3)) throw new Error('Sevk edilmiş sevkiyat iptal edilemez; iade için müşteri şikâyeti / RMA (FR-SAL-003-02) açın.');
  if (!gerekce.trim()) throw new Error('İptal gerekçesi yazılmalı.');
  await chunks(activeCocs(d), c => update(SET.coc, c.k3_cocid, { k3_durum: C(3), k3_gecmis: log(c, who, 'Sevkiyat iptal edildi; CoC iptal.') }));
  await update(SET.sevkiyat, d.s.k3_sevkiyatid, { k3_durum: C(4), k3_gecmis: log(d.s, who, `İptal: ${gerekce.trim()}`) });
}

/* --------------------------------------------------------- labels / lists */
/** FR-LOG-006 rows: one per CoC (part / revision), with the product IDs as lot / seri no. */
export function packingRows(d: Ship) {
  const v = itemView(d);
  const key = (x: (typeof v)[number]) => `${ref(x.i, 'k3_isemri')}|${x.i.k3_paketno}`;
  const groups = new Map<string, typeof v>();
  for (const x of v) groups.set(key(x), [...(groups.get(key(x)) ?? []), x]);
  return [...groups.values()].map(g => {
    const x = g[0];
    return { ad: x.ev?.ie.k3_parcaadi ?? '', parcano: x.sk?.k3_musteriparcano || x.ev?.ie.k3_parcano || '', rev: x.ev?.ie.k3_parcarev ?? x.sk?.k3_teknikresimrev ?? '',
      lot: g.map(y => y.u.k3_urunkodu).join(', '), miktar: g.length, paket: x.i.k3_paketno as number, coc: x.coc?.k3_cocno ?? '' };
  }).sort((a, b) => a.paket - b.paket || a.parcano.localeCompare(b.parcano));
}

/** On-time delivery per shipped product: shipped on or before the order line's due date. */
export const onTime = (sevkTarihi?: string, termin?: string) => !!sevkTarihi && (!termin || sevkTarihi.slice(0, 10) <= termin);
