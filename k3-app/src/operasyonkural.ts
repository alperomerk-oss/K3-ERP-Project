// Operasyon tanımları (rota adımlarının ana verisi). KK, kür ve malzeme işaretleri açık iş emirlerinde canlı okunur (mfg.ts loadWorkOrder). Ekran: Operasyonlar.tsx.
import { C, create, list, listAll, ref, SET, update, type Rec } from './data';

export type OpForm = { ad: string; sira: string; wi: string; tur?: number; kkonay: boolean; kur: boolean; malzeme: boolean; kkd: string };
export const bosOp = (sira: number): OpForm => ({ ad: '', sira: String(sira), wi: '', tur: undefined, kkonay: false, kur: false, malzeme: false, kkd: '' });
export const opFormu = (o: Rec): OpForm => ({ ad: o.k3_ad ?? '', sira: String(o.k3_sira ?? ''), wi: o.k3_wi ?? '', tur: o.k3_istasyonturu ?? undefined, kkonay: !!o.k3_kkonay, kur: !!o.k3_kur, malzeme: !!o.k3_malzeme, kkd: o.k3_kkd ?? '' });
export const isaretDegisti = (o: Rec, f: OpForm) => !!o.k3_kkonay !== f.kkonay || !!o.k3_kur !== f.kur || !!o.k3_malzeme !== f.malzeme;
/** Operasyonun bitmemiş adımı olduğu açık iş emri sayısı. */
export async function acikIsEmri(opId: string): Promise<number> {
  const [adim, ie] = await Promise.all([listAll(SET.isemriop, { filter: `_k3_operasyon_value eq ${opId} and (k3_durum eq ${C(0)} or k3_durum eq ${C(1)})`, select: ['k3_isemriopid', '_k3_isemri_value'] }),
    listAll(SET.isemri, { filter: `k3_durum lt ${C(4)}`, select: ['k3_isemriid'] })]);
  const acik = new Set(ie.map(i => i.k3_isemriid));
  return new Set(adim.map(a => ref(a, 'k3_isemri')).filter(i => i && acik.has(i))).size;
}
export async function saveOp(rec: Rec | undefined, f: OpForm, onaylandi: boolean): Promise<void> {
  if (!f.ad.trim()) throw new Error('Operasyon adı zorunlu.');
  // Final muayene kapısı (mfg.ts finishOp) ve izlenebilirlik adımı operasyonu adından tanır
  for (const k of [/final muayene/i, /boyutsal/i]) if (rec && k.test(rec.k3_ad ?? '') && !k.test(f.ad)) throw new Error(`Operasyon adı "${rec.k3_ad}" kalite kontrolüne bağlı; bu ifade addan çıkarılamaz.`);
  const sira = Number(f.sira);
  if (!f.sira.trim() || !Number.isInteger(sira) || sira < 0 || sira > 999) throw new Error('Varsayılan sıra 0 ile 999 arasında tam sayı olmalı.');
  const hepsi = await list(SET.operasyon, { select: ['k3_operasyonid', 'k3_ad'] }), ad = f.ad.trim().toLocaleLowerCase('tr');
  if (hepsi.some(o => o.k3_operasyonid !== rec?.k3_operasyonid && String(o.k3_ad ?? '').trim().toLocaleLowerCase('tr') === ad)) throw new Error('Operasyon adı kullanılıyor.');
  if (rec && isaretDegisti(rec, f) && !onaylandi) { const n = await acikIsEmri(rec.k3_operasyonid); if (n) throw new Error(`Bu değişiklik ${n} açık iş emrini de etkiler. Kaydetmek için etkiyi onaylayın.`); }
  const body = { k3_ad: f.ad.trim(), k3_sira: sira, k3_wi: f.wi.trim() || null, k3_istasyonturu: f.tur ?? null, k3_kkonay: f.kkonay, k3_kur: f.kur, k3_malzeme: f.malzeme, k3_kkd: f.kkd.trim() || null };
  if (rec) await update(SET.operasyon, rec.k3_operasyonid, body); else await create(SET.operasyon, body);
}
