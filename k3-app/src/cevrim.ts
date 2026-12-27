// Kür çevrimi kapsamı (QP-MFG-002 r05): bir çevrime birden çok iş emri ve ürün girebilir. Ölçüm ana iş emrinde bir kez durur,
// giren ürünler k3_cevrimurun satırlarındadır. Satırı olmayan (eski) çevrim ana iş emrinin bütün ürünlerini kapsar.
import { bind, C, get, list, listAll, ref, SET, type Rec } from './data';
import { listByIds } from './malzemekural';

export type Kapsam = { ie: Rec; op: Rec; urunler: Rec[] };
/** Çevrimle aynı istekte oluşturulan satırların bağ adı (tools/schema13.js). */
export const CEVRIM_SATIRLARI = 'k3_kurcevrimi_cevrimurun_kurcevrimi';
export const cevrimSatirlari = (kapsam: Kapsam[]): Rec[] => kapsam.flatMap(k => k.urunler.map(u => ({
  k3_ad: `${k.ie.k3_iseno} / ${u.k3_urunkodu}`, 'k3_isemri@odata.bind': bind(SET.isemri, k.ie.k3_isemriid),
  'k3_isemriop@odata.bind': bind(SET.isemriop, k.op.k3_isemriopid), 'k3_urun@odata.bind': bind(SET.urun, u.k3_urunid),
})));

/**
 * İş emrinin girdiği bütün çevrimler: ana kaydı olduğu ve ortak girdiği.
 * `_ana`: ana kayıt bu iş emrinde · `_ops`: bu iş emrindeki kür adımları · `_urunler`: giren ürünler (yoksa hepsi).
 */
export async function cevrimlerOf(ieId: string): Promise<Rec[]> {
  const [ana, satir] = await Promise.all([
    listAll(SET.kurcevrimi, { filter: `_k3_isemri_value eq ${ieId}` }),
    listAll(SET.cevrimurun, { filter: `_k3_isemri_value eq ${ieId}`, select: ['_k3_kurcevrimi_value', '_k3_isemriop_value', '_k3_urun_value'] }),
  ]);
  const anaId = new Set(ana.map(c => c.k3_kurcevrimiid));
  const ortak = await listByIds(SET.kurcevrimi, 'k3_kurcevrimiid', satir.map(s => ref(s, 'k3_kurcevrimi')!).filter(id => !anaId.has(id)));
  return [...ana, ...ortak].map((c): Rec => {
    const my = satir.filter(s => ref(s, 'k3_kurcevrimi') === c.k3_kurcevrimiid);
    return { ...c, _ana: anaId.has(c.k3_kurcevrimiid), _ops: my.length ? [...new Set(my.map(s => ref(s, 'k3_isemriop')))] : [ref(c, 'k3_isemriop')], _urunler: my.length ? my.map(s => ref(s, 'k3_urun')) : undefined };
  }).sort((a, b) => String(a.createdon).localeCompare(b.createdon));
}

/** Çevrime giren iş emirleri ve ürünleri; ana iş emri başta. */
export async function cevrimKapsami(cy: Rec): Promise<{ ie: Rec; ana: boolean; urunler: Rec[] }[]> {
  const satir = await listAll(SET.cevrimurun, { filter: `_k3_kurcevrimi_value eq ${cy.k3_kurcevrimiid}`, select: ['_k3_isemri_value', '_k3_urun_value'] });
  const anaId = ref(cy, 'k3_isemri')!, sec = ['k3_urunid', 'k3_urunkodu', 'k3_durum'];
  const ids = [anaId, ...new Set(satir.map(s => ref(s, 'k3_isemri')!).filter(i => i !== anaId))];
  const [ies, us] = await Promise.all([
    listByIds(SET.isemri, 'k3_isemriid', ids, { select: ['k3_isemriid', 'k3_iseno', 'k3_partino', 'k3_durum'] }),
    satir.length ? listByIds(SET.urun, 'k3_urunid', satir.map(s => ref(s, 'k3_urun') ?? ''), { select: sec }) : listAll(SET.urun, { filter: `_k3_isemri_value eq ${anaId}`, select: sec }),
  ]);
  const ur = new Map(us.map(u => [u.k3_urunid, u]));
  return ids.map(id => ({ ie: ies.find(i => i.k3_isemriid === id)!, ana: id === anaId,
    urunler: (satir.length ? satir.filter(s => ref(s, 'k3_isemri') === id).map(s => ur.get(ref(s, 'k3_urun') ?? '')!) : us).filter(Boolean).sort((a, b) => String(a.k3_urunkodu).localeCompare(b.k3_urunkodu)) }))
    .filter(k => k.ie);
}

/** Aynı çevrime girebilecek diğer iş emirleri: üretimde ve kür adımı başlatılmış. */
export async function cevrimAdaylari(ieId: string): Promise<Kapsam[]> {
  const kur = (await list(SET.operasyon, { select: ['k3_operasyonid', 'k3_kur'] })).filter(o => o.k3_kur).map(o => o.k3_operasyonid as string);
  const ops = (await listAll(SET.isemriop, { filter: `k3_durum eq ${C(1)} and _k3_isemri_value ne ${ieId}`, select: ['k3_isemriopid', '_k3_isemri_value', '_k3_operasyon_value', 'k3_ad'] })).filter(o => kur.includes(ref(o, 'k3_operasyon') ?? ''));
  if (!ops.length) return [];
  const id = ops.map(o => ref(o, 'k3_isemri')!);
  const [ies, us] = await Promise.all([
    listByIds(SET.isemri, 'k3_isemriid', id, { filter: `k3_durum eq ${C(2)}` }),
    listByIds(SET.urun, '_k3_isemri_value', id, { select: ['k3_urunid', 'k3_urunkodu', 'k3_durum', '_k3_isemri_value'] }),
  ]);
  return ops.flatMap((op): Kapsam[] => {
    const ie = ies.find(i => i.k3_isemriid === ref(op, 'k3_isemri'));
    return ie ? [{ ie, op, urunler: us.filter(u => ref(u, 'k3_isemri') === ie.k3_isemriid && u.k3_durum !== C(5)).sort((a, b) => String(a.k3_urunkodu).localeCompare(b.k3_urunkodu)) }] : [];
  });
}
/** Kayıttan hemen önce: seçilen iş emirleri hâlâ üretimde ve kür adımı sürüyor olmalı. */
export async function kapsamHatasi(kapsam: Kapsam[]): Promise<string | null> {
  for (const k of kapsam) {
    if (!k.urunler.length) return `${k.ie.k3_iseno}: çevrime giren en az bir ürün seçilmeli.`;
    const [ie, op] = await Promise.all([get(SET.isemri, k.ie.k3_isemriid, ['k3_durum']), get(SET.isemriop, k.op.k3_isemriopid, ['k3_durum'])]);
    if (ie.k3_durum !== C(2) || op.k3_durum !== C(1)) return `${k.ie.k3_iseno} üretimde değil veya kür adımı sürmüyor; sayfayı yenileyip yeniden seçin.`;
  }
  return null;
}
