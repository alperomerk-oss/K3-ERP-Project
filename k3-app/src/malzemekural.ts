// Malzeme kartı kuralları ve stok / gelecek miktar okuma. QP-MFG-004 §7 (parça/malzeme bilgisi), QP-LOG-001 §8 (kullanılabilir lot).
// Ekran: Malzemeler.tsx. Hesap: ihtiyac.ts.
import { C, create, KALITE, list, listAll, ref, SET, today, update, type Rec } from './data';
import { minimumAltinda, sayiOku, sayiYaz, ucHane, yuvarla, type Lot, type MinDurum } from './ihtiyac';
import { log } from './onay';
import type { Yol } from './planlama';

/** `gelecek`: malzeme başına yoldaki toplam. `yol`: aynı miktarın kaynağı ve tarihiyle dökümü. */
export type Stok = { lotlar: Lot[]; gelecek: Map<string, number>; yol: Yol[] };

const ESZAMANLI = 4;
/** Hareketi lotunun malzemesine göre süzer (lot lot istek atmamak için). */
export const HAREKET_MALZEME = 'k3_hmlot/_k3_malzeme_value';
/** Uzun kimlik listesini kısa OData filtrelerine böler ve tüm sayfaları okur. */
export async function listByIds(set: Parameters<typeof listAll>[0], col: string, ids: string[], o: { select?: string[]; filter?: string } = {}): Promise<Rec[]> {
  const uniq = [...new Set(ids.filter(Boolean))];
  const parts: string[][] = [];
  for (let i = 0; i < uniq.length; i += 20) parts.push(uniq.slice(i, i + 20));
  const rs: Rec[][] = [];
  let sira = 0;
  const oku = async () => { while (sira < parts.length) { const i = sira++; rs[i] = await listAll(set, { select: o.select, filter: `(${parts[i].map(id => `${col} eq ${id}`).join(' or ')})${o.filter ? ` and (${o.filter})` : ''}` }); } };
  await Promise.all(Array.from({ length: ESZAMANLI }, oku)); // çok parçada bile aynı anda en çok ESZAMANLI istek
  return rs.flat();
}

const durumOf = (k?: number): Lot['durum'] => (k === C(KALITE.indexOf('Kabul')) ? 'kabul' : k === C(KALITE.indexOf('Beklemede')) ? 'bekle' : 'diger');

/** Malzemelerin lotları (stok = hareket toplamı) ve yoldaki miktar (açık SA + SA'ya aktarılmamış SAT). Bekleyen lotlar `lotlar` içindedir. */
export async function loadStok(malzemeIds: string[], byId: Map<string, Rec>): Promise<Stok> {
  const gelecek = new Map<string, number>(), yol: Yol[] = [];
  if (!malzemeIds.length) return { lotlar: [], gelecek, yol };
  const [hm, hr, sak, satk] = await Promise.all([
    listByIds(SET.hmlot, '_k3_malzeme_value', malzemeIds, { select: ['k3_hmlotid', 'k3_hmlotno', '_k3_malzeme_value', 'k3_kalitedurumu', 'k3_skt', 'k3_outtimedakika', 'k3_kabulzamani', 'createdon'] }),
    listByIds(SET.hmhareket, HAREKET_MALZEME, malzemeIds, { select: ['_k3_hmlot_value', 'k3_miktar'] }),
    listByIds(SET.satinalmakalemi, '_k3_malzeme_value', malzemeIds, { select: ['_k3_satinalma_value', '_k3_malzeme_value', 'k3_miktar', 'k3_teslimalinan', 'k3_termin'] }),
    listByIds(SET.satkalemi, '_k3_malzeme_value', malzemeIds, { select: ['_k3_sat_value', '_k3_malzeme_value', 'k3_miktar', 'k3_saedilen'] }),
  ]);
  const [sa, sat] = await Promise.all([
    listByIds(SET.satinalma, 'k3_satinalmaid', sak.map(k => ref(k, 'k3_satinalma')!), { select: ['k3_satinalmaid', 'k3_sano', 'k3_durum'] }),
    listByIds(SET.sat, 'k3_satid', satk.map(k => ref(k, 'k3_sat')!), { select: ['k3_satid', 'k3_satno', 'k3_durum'] }),
  ]);
  const stok = new Map<string, number>();
  hr.forEach(h => { const id = ref(h, 'k3_hmlot')!; stok.set(id, (stok.get(id) ?? 0) + (h.k3_miktar ?? 0)); });
  const ekle = (k: Rec, n: number, y: Omit<Yol, 'malzeme' | 'miktar'>) => { if (n > 0) { const m = ref(k, 'k3_malzeme')!; gelecek.set(m, yuvarla((gelecek.get(m) ?? 0) + n)); yol.push({ ...y, malzeme: m, miktar: yuvarla(n) }); } };
  const acikSa = new Map(sa.filter(s => ![C(4), C(5)].includes(s.k3_durum)).map(s => [s.k3_satinalmaid, s]));   // Tamamlandı, İptal dışında
  const acikSat = new Map(sat.filter(s => [C(0), C(1), C(2), C(4)].includes(s.k3_durum)).map(s => [s.k3_satid, s])); // Taslak, Onay bekliyor, Onaylandı, Kısmen dönüştü
  sak.forEach(k => { const s = acikSa.get(ref(k, 'k3_satinalma')!); // Taslak, Onay bekliyor ve Onaylandı: tedarikçiye henüz gönderilmedi
    if (s) ekle(k, (k.k3_miktar ?? 0) - (k.k3_teslimalinan ?? 0), { tur: [C(1), C(2), C(3)].includes(s.k3_durum) ? 'sa' : 'saHazir', tarih: k.k3_termin ?? undefined, no: s.k3_sano }); });
  satk.forEach(k => { const s = acikSat.get(ref(k, 'k3_sat')!); if (s) ekle(k, (k.k3_miktar ?? 0) - (k.k3_saedilen ?? 0), { tur: [C(2), C(4)].includes(s.k3_durum) ? 'onayli' : 'taslak', no: s.k3_satno }); });
  const lotlar = hm.map((h): Lot => {
    const mz = ref(h, 'k3_malzeme')!;
    return { id: h.k3_hmlotid, no: h.k3_hmlotno, malzeme: mz, durum: durumOf(h.k3_kalitedurumu), skt: h.k3_skt ?? undefined, outDk: h.k3_outtimedakika ?? 0,
      limitDk: Math.round((byId.get(mz)?.k3_outtimelimitsaat ?? 0) * 60), kabul: h.k3_kabulzamani ?? h.createdon ?? '', stok: yuvarla(stok.get(h.k3_hmlotid) ?? 0) };
  });
  return { lotlar, gelecek, yol };
}

export const minimumDurumu = (malzeme: Rec[], s: Stok): MinDurum[] => minimumAltinda(malzeme.map(m => ({ id: m.k3_malzemeid, min: m.k3_minstok, pasif: !!m.k3_pasif })), s.lotlar, s.gelecek, today());
/** Ana sayfa uyarısı: yalnız minimum stoğu yazılmış malzemelerin stoğu okunur. */
export async function minimumUyarilari(malzeme: Rec[], byId: Map<string, Rec>): Promise<MinDurum[]> {
  const takip = malzeme.filter(m => !m.k3_pasif && (m.k3_minstok ?? 0) > 0);
  return minimumDurumu(takip, await loadStok(takip.map(m => m.k3_malzemeid), byId));
}

// ---------------------------------------------------------------- kart
export type MalzemeForm = { ad: string; uretici: string; ureticiurunkodu: string; sartname: string; birim?: number; depolama?: number; rafomru: boolean; outtime: string; minstok: string };
export const emptyMalzeme = (): MalzemeForm => ({ ad: '', uretici: '', ureticiurunkodu: '', sartname: '', rafomru: false, outtime: '', minstok: '' });
export const toMalzemeForm = (m: Rec): MalzemeForm => ({ ad: m.k3_ad ?? '', uretici: m.k3_uretici ?? '', ureticiurunkodu: m.k3_ureticiurunkodu ?? '', sartname: m.k3_sartname ?? '', birim: m.k3_birim ?? undefined,
  depolama: m.k3_depolamasarti ?? undefined, rafomru: !!m.k3_rafomruzorunlu, outtime: sayiYaz(m.k3_outtimelimitsaat), minstok: sayiYaz(m.k3_minstok) });

export async function malzemeKullanimi(id: string): Promise<{ bom: Rec[]; sat: number; sa: number; lot: number }> {
  const f = `_k3_malzeme_value eq ${id}`;
  const [bk, sat, sa, lot] = await Promise.all([
    listAll(SET.bomkalemi, { select: ['_k3_bom_value'], filter: f }), list(SET.satkalemi, { select: ['k3_satkalemiid'], filter: f, top: 1 }),
    list(SET.satinalmakalemi, { select: ['k3_satinalmakalemiid'], filter: f, top: 1 }), list(SET.hmlot, { select: ['k3_hmlotid'], filter: f, top: 1 }),
  ]);
  const bom = await listByIds(SET.bom, 'k3_bomid', bk.map(k => ref(k, 'k3_bom')!), { select: ['k3_bomid', 'k3_bomno', 'k3_parcano', 'k3_parcarev', 'k3_versiyon', 'k3_durum'] });
  return { bom, sat: sat.length, sa: sa.length, lot: lot.length };
}

const norm = (s?: string) => (s ?? '').trim().toLocaleLowerCase('tr');
export async function saveMalzeme(existing: Rec | undefined, f: MalzemeForm, all: Rec[], who: string): Promise<{ id: string; warn: string[] }> {
  if (!f.ad.trim()) throw new Error('Malzeme adı zorunlu.');
  if (f.birim == null) throw new Error('Temel birim seçin.');
  const oku = (s: string, ad: string) => { const n = sayiOku(s, ad); if (n == null) return null; if (n < 0) throw new Error(`${ad} geçerli bir sayı olmalı.`); if (!ucHane(n)) throw new Error(`${ad} en çok 3 ondalık olabilir.`); return n; };
  const outtime = oku(f.outtime, 'Out-time limiti'), minstok = oku(f.minstok, 'Minimum stok');
  if (existing && existing.k3_birim !== f.birim) {
    const k = await malzemeKullanimi(existing.k3_malzemeid);
    if (k.bom.length + k.sat + k.sa + k.lot > 0) throw new Error('Birim değiştirilemez: malzeme BOM, talep, sipariş veya lotta kullanılmış.');
  }
  const others = all.filter(m => m.k3_malzemeid !== existing?.k3_malzemeid);
  const warn: string[] = [];
  const ayniAd = others.find(m => norm(m.k3_ad) === norm(f.ad));
  if (ayniAd) warn.push(`Aynı adlı kart var: ${ayniAd.k3_kod}.`);
  const ayniKod = f.ureticiurunkodu.trim() && others.find(m => norm(m.k3_uretici) === norm(f.uretici) && norm(m.k3_ureticiurunkodu) === norm(f.ureticiurunkodu));
  if (ayniKod) warn.push(`Aynı üretici ürün kodu ${ayniKod.k3_kod} kartında kullanılıyor.`);
  const body: Rec = { k3_ad: f.ad.trim(), k3_uretici: f.uretici.trim() || null, k3_ureticiurunkodu: f.ureticiurunkodu.trim() || null, k3_sartname: f.sartname.trim() || null, k3_birim: f.birim,
    k3_depolamasarti: f.depolama ?? null, k3_rafomruzorunlu: f.rafomru, k3_outtimelimitsaat: outtime, k3_minstok: minstok, k3_gecmis: log(existing, who, existing ? 'Kart güncellendi.' : 'Kart açıldı.') };
  if (existing) { await update(SET.malzeme, existing.k3_malzemeid, body); return { id: existing.k3_malzemeid, warn }; }
  return { id: (await create(SET.malzeme, { ...body, k3_pasif: false })).k3_malzemeid, warn };
}
export async function setPasif(m: Rec, pasif: boolean, who: string): Promise<void> {
  await update(SET.malzeme, m.k3_malzemeid, { k3_pasif: pasif, k3_gecmis: log(m, who, pasif ? 'Pasife alındı.' : 'Yeniden aktif edildi.') });
}
