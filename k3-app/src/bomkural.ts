// Parça BOM'u (malzeme listesi) kuralları. QP-MFG-004 §7: BOM ERP'de yönetilir, revizyon onaylı ECO ile değişir, her versiyon arşivlenir,
// yürürlükteki BOM dışında üretim yapılmaz. Ekran: Bom.tsx. Hesap ve satır kontrolleri: ihtiyac.ts.
import { bind, BIRIM, BOM_DURUM, C, create, fmtNum, get, isDuplicate, label, listAll, nowIso, ref, remove, SET, today, update, type Rec } from './data';
import { bomHatalari, gerekler, ihtiyacHesapla, kullanimDus, parcaAnahtari, planla, yuvarla, type IhtiyacSatiri, type Satir } from './ihtiyac';
import { listByIds, loadStok } from './malzemekural';
import { acikAdet, partiOf } from './planlama';
import { approveStep, buildChain, BT, loadRules, log, parseChain, type Adim, type Kullanici } from './onay';

export const BD = { taslak: C(0), onayda: C(1), yururluk: C(2), arsiv: C(3), iptal: C(4) };
/** İş emri durumları: üretim tamamlandı, kapandı. Malzeme ihtiyacı ve BOM aranmaz. */
const URETIMI_BITTI = [C(4), C(5)];
export type BomSatir = Satir & { notlar?: string };
export type BomForm = { musteri: string; parcano: string; parcarev: string; parcaadi: string; eco: string; aciklama: string; satirlar: BomSatir[] };
export const bomAdi = (b: Rec) => `${b.k3_bomno} v${b.k3_versiyon}`;

const jsonIds = (s?: string): string[] => { try { const v = s ? JSON.parse(s) : []; return Array.isArray(v) ? v : []; } catch { return []; } };
/** bomkalemi veya isemrimalzeme kaydını hesap satırına çevirir. */
export function toSatir(k: Rec, byId: Map<string, Rec>): BomSatir {
  const mz = ref(k, 'k3_malzeme') ?? '';
  return { id: k.k3_bomkalemiid ?? k.k3_isemrimalzemeid ?? '', satir: k.k3_satir ?? 0, malzeme: mz, miktar: k.k3_miktar ?? 0, fire: k.k3_fire ?? 0, adetBirim: byId.get(mz)?.k3_birim === C(BIRIM.indexOf('adet')),
    operasyon: ref(k, 'k3_operasyon') ?? undefined, kritik: !!k.k3_kritik, alternatif: jsonIds(k.k3_alternatif), planlanan: k.k3_planlanan ?? undefined, notlar: k.k3_notlar ?? undefined };
}
/** Satırın iki tabloda ortak olan kolonları. */
export const satirBody = (s: Satir, on: string): Rec => ({
  k3_ad: `${on} / ${s.satir}`, k3_satir: s.satir, 'k3_malzeme@odata.bind': bind(SET.malzeme, s.malzeme), k3_miktar: s.miktar, k3_fire: s.fire, k3_kritik: s.kritik, k3_alternatif: JSON.stringify(s.alternatif),
  ...(s.operasyon ? { 'k3_operasyon@odata.bind': bind(SET.operasyon, s.operasyon) } : {}),
});

// ---------------------------------------------------------------- arama
/** Müşteri kodu hariç anahtar: parça + revizyon. */
const parcaKismi = (anahtar?: string) => { const a = anahtar ?? ''; return a.slice(a.indexOf('|'), a.lastIndexOf('|')); };
const ayniParca = (rs: Rec[], parcano: string, rev?: string) => { const k = parcaAnahtari('', parcano, rev); return rs.filter(r => parcaKismi(r.k3_anahtar) === k); };
export const musteriBomlari = (musteriId: string) => listAll(SET.bom, { filter: `_k3_musteri_value eq ${musteriId}`, orderBy: ['k3_versiyon desc'] });
export const bomBul = (rs: Rec[], parcano?: string, rev?: string) => (parcano?.trim() ? ayniParca(rs, parcano, rev).find(r => r.k3_durum === BD.yururluk) : undefined);
/** Parçanın henüz onaylanmamış (taslak veya onayda) BOM'u. */
export async function acikBom(musteriId: string, parcano: string, rev?: string): Promise<Rec | undefined> {
  return ayniParca(await musteriBomlari(musteriId), parcano, rev).find(r => r.k3_durum === BD.taslak || r.k3_durum === BD.onayda);
}
export async function yururlukteki(musteriId: string, parcano?: string, rev?: string): Promise<Rec | undefined> {
  return parcano?.trim() ? bomBul(await musteriBomlari(musteriId), parcano, rev) : undefined;
}
export const bomKalemleri = (bomId: string) => listAll(SET.bomkalemi, { filter: `_k3_bom_value eq ${bomId}`, orderBy: ['k3_satir asc'] });
export async function loadBom(id: string): Promise<{ bom: Rec; kalemler: Rec[]; versiyonlar: Rec[] }> {
  const bom = await get(SET.bom, id);
  const [kalemler, hepsi] = await Promise.all([bomKalemleri(id), musteriBomlari(ref(bom, 'k3_musteri')!)]);
  return { bom, kalemler, versiyonlar: ayniParca(hepsi, bom.k3_parcano, bom.k3_parcarev) };
}

// ---------------------------------------------------------------- taslak
const birimler = (byId: Map<string, Rec>) => new Map([...byId].filter(([, r]) => r.k3_birim != null).map(([id, r]) => [id, r.k3_birim as number]));
const anahtar = (kod: string, parcano: string, rev: string, v: number) => `${parcaAnahtari(kod, parcano, rev)}|v${String(v).padStart(2, '0')}`;
const maxV = (rs: Rec[]) => rs.reduce((a, r) => Math.max(a, r.k3_versiyon ?? 0), 0);
const oncekiVar = (rs: Rec[]) => rs.some(r => r.k3_durum === BD.yururluk || r.k3_durum === BD.arsiv);
const ECO_HATA = 'ECO / değişiklik no zorunlu (QP-MFG-004 §7).';

async function createBom(body: Rec): Promise<Rec> {
  try { const c = await create(SET.bom, body); return await get(SET.bom, c.k3_bomid); }
  catch (e) { if (isDuplicate(e)) throw new Error('Bu parça ve revizyon için BOM zaten var. Sayfayı yenileyin.'); throw e; }
}
async function kopyaTaslak(src: Rec, kod: string, rev: string, v: number, eco: string, who: string, not: string): Promise<string> {
  const ks = await bomKalemleri(src.k3_bomid);
  const yeni = await createBom({ k3_anahtar: anahtar(kod, src.k3_parcano, rev, v), 'k3_musteri@odata.bind': bind(SET.musteri, ref(src, 'k3_musteri')!), k3_parcano: src.k3_parcano, k3_parcarev: rev || null,
    k3_parcaadi: src.k3_parcaadi ?? null, k3_versiyon: v, k3_durum: BD.taslak, k3_eco: eco || null, k3_aciklama: src.k3_aciklama ?? null, k3_hazirlayan: who, k3_gecmis: log(undefined, who, not) });
  try {
    for (const k of ks) await create(SET.bomkalemi, { ...satirBody(toSatir(k, new Map()), yeni.k3_bomno), k3_notlar: k.k3_notlar ?? null, 'k3_bom@odata.bind': bind(SET.bom, yeni.k3_bomid) });
  } catch (e) { await sil(yeni.k3_bomid).catch(() => undefined); throw e; } // yarım kopya bırakma
  return yeni.k3_bomid;
}
async function sil(id: string) {
  for (const k of await bomKalemleri(id)) await remove(SET.bomkalemi, k.k3_bomkalemiid);
  await remove(SET.bom, id);
}

export async function saveBom(existing: Rec | undefined, f: BomForm, byId: Map<string, Rec>, who: string): Promise<string> {
  if (!f.musteri) throw new Error('Müşteri seçin.');
  if (!f.parcano.trim()) throw new Error('Müşteri parça no zorunlu.');
  if (/\|/.test(f.parcano + f.parcarev)) throw new Error('Parça no ve revizyonda "|" kullanılamaz.');
  if (f.satirlar.length) { const e = bomHatalari(f.satirlar, birimler(byId)); if (e.length) throw new Error(e.join(' ')); }
  const kod = byId.get(f.musteri)?.k3_kod ?? '';
  const ayni = ayniParca(await musteriBomlari(f.musteri), f.parcano, f.parcarev).filter(r => r.k3_bomid !== existing?.k3_bomid);
  const ortak: Rec = { 'k3_musteri@odata.bind': bind(SET.musteri, f.musteri), k3_parcano: f.parcano.trim(), k3_parcarev: f.parcarev.trim() || null, k3_parcaadi: f.parcaadi.trim() || null, k3_eco: f.eco.trim() || null, k3_aciklama: f.aciklama.trim() || null };
  let b: Rec;
  if (existing) {
    const s = await get(SET.bom, existing.k3_bomid);
    if (s.k3_durum !== BD.taslak) throw new Error('Yalnız taslak BOM düzenlenir.');
    const tasindi = ref(s, 'k3_musteri') !== f.musteri || !ayniParca([s], f.parcano, f.parcarev).length;
    if (tasindi && ayni.some(r => r.k3_durum !== BD.iptal)) throw new Error('Bu parça ve revizyon için BOM zaten var; yeni versiyon açın.');
    const v = tasindi ? maxV(ayni) + 1 : s.k3_versiyon;
    try { await update(SET.bom, s.k3_bomid, { ...ortak, k3_versiyon: v, k3_anahtar: anahtar(kod, f.parcano, f.parcarev, v), k3_gecmis: log(s, who, `Taslak güncellendi (${f.satirlar.length} satır).`) }); }
    catch (e) { if (isDuplicate(e)) throw new Error('Bu parça ve revizyon için BOM zaten var. Sayfayı yenileyin.'); throw e; }
    b = s;
  } else {
    if (ayni.some(r => r.k3_durum !== BD.iptal)) throw new Error('Bu parça ve revizyon için BOM zaten var; yeni versiyon açın.');
    const v = maxV(ayni) + 1;
    b = await createBom({ ...ortak, k3_versiyon: v, k3_anahtar: anahtar(kod, f.parcano, f.parcarev, v), k3_durum: BD.taslak, k3_hazirlayan: who, k3_gecmis: log(undefined, who, `BOM taslağı açıldı (${f.satirlar.length} satır).`) });
  }
  const eski = existing ? await bomKalemleri(b.k3_bomid) : [];
  const kalan = new Set(f.satirlar.map(s => s.id));
  for (const k of eski) if (!kalan.has(k.k3_bomkalemiid)) await remove(SET.bomkalemi, k.k3_bomkalemiid);
  try { for (const s of f.satirlar) {
    const body = { ...satirBody(s, b.k3_bomno), k3_notlar: s.notlar?.trim() || null };
    const e = eski.find(k => k.k3_bomkalemiid === s.id);
    if (e) await update(SET.bomkalemi, s.id, { ...body, ...(!s.operasyon && ref(e, 'k3_operasyon') ? { 'k3_operasyon@odata.bind': null } : {}) });
    else await create(SET.bomkalemi, { ...body, 'k3_bom@odata.bind': bind(SET.bom, b.k3_bomid) });
  } } catch (e) { if (!existing) await sil(b.k3_bomid).catch(() => undefined); throw e; } // yeni BOM yarım kalmasın, form yeniden kaydedilebilsin
  return b.k3_bomid;
}

/** Yürürlükteki BOM'dan yeni taslak versiyon açar. */
export async function yeniVersiyon(bomId: string, eco: string, who: string): Promise<string> {
  const { bom, versiyonlar } = await loadBom(bomId);
  if (bom.k3_durum !== BD.yururluk) throw new Error('Yeni versiyon yalnız yürürlükteki BOM\'dan açılır.');
  if (!eco.trim()) throw new Error(ECO_HATA);
  const acik = versiyonlar.find(r => r.k3_durum === BD.taslak || r.k3_durum === BD.onayda);
  if (acik) throw new Error(`Açık versiyon var: ${bomAdi(acik)} (${label(BOM_DURUM, acik.k3_durum)}).`);
  const kod = String(bom.k3_anahtar).split('|')[0], v = maxV(versiyonlar) + 1;
  return kopyaTaslak(bom, kod, bom.k3_parcarev ?? '', v, eco.trim(), who, `${bomAdi(bom)} kopyalanarak v${v} açıldı. ECO: ${eco.trim()}.`);
}
/** Yeni çizim revizyonu için kopya açar. */
export async function kopyala(bomId: string, hedefRev: string, who: string): Promise<string> {
  const bom = await get(SET.bom, bomId);
  if (!hedefRev.trim()) throw new Error('Yeni çizim revizyonunu yazın.');
  if (/\|/.test(hedefRev)) throw new Error('Revizyonda "|" kullanılamaz.');
  const ayni = ayniParca(await musteriBomlari(ref(bom, 'k3_musteri')!), bom.k3_parcano, hedefRev);
  if (ayni.some(r => r.k3_durum !== BD.iptal)) throw new Error(`${bom.k3_parcano} rev ${hedefRev.trim()} için BOM zaten var.`);
  return kopyaTaslak(bom, String(bom.k3_anahtar).split('|')[0], hedefRev.trim(), maxV(ayni) + 1, '', who, `${bomAdi(bom)} (rev ${bom.k3_parcarev ?? '-'}) kopyalanarak rev ${hedefRev.trim()} için açıldı.`);
}

// ---------------------------------------------------------------- onay
export async function submitBom(id: string, u: Kullanici, byId: Map<string, Rec>): Promise<Adim[]> {
  const { bom, kalemler, versiyonlar } = await loadBom(id);
  if (bom.k3_durum !== BD.taslak) throw new Error('Yalnız taslak BOM onaya gönderilir.');
  const s = kalemler.map(k => toSatir(k, byId));
  const e = bomHatalari(s, birimler(byId));
  s.forEach(x => [x.malzeme, ...x.alternatif].forEach(m => { if (byId.get(m)?.k3_pasif) e.push(`Satır ${x.satir}: ${byId.get(m)!.k3_ad} pasif; kullanılamaz.`); }));
  if (oncekiVar(versiyonlar) && !bom.k3_eco?.trim()) e.push(ECO_HATA);
  if (e.length) throw new Error(e.join(' '));
  const chain = buildChain(await loadRules(BT.bom), { kritik: s.some(x => x.kritik) });
  await update(SET.bom, id, { k3_durum: BD.onayda, k3_onayzinciri: JSON.stringify(chain), k3_hazirlayan: bom.k3_hazirlayan || u.name, k3_gecmis: log(bom, u.name, `Onaya gönderildi (${chain.map(a => a.rol).join(' → ')}).`) });
  return chain;
}
export async function approveBom(id: string, u: Kullanici): Promise<{ tamam: boolean; chain: Adim[]; warn?: string }> {
  const { bom, versiyonlar } = await loadBom(id);
  if (bom.k3_durum !== BD.onayda) throw new Error('BOM onay beklemiyor.');
  const r = approveStep(parseChain(bom.k3_onayzinciri), u, bom.k3_hazirlayan);
  const ek = r.warn ? ' ' + r.warn : '';
  if (!r.tamam) { await update(SET.bom, id, { k3_onayzinciri: JSON.stringify(r.chain), k3_gecmis: log(bom, u.name, `Seviye ${r.seviye} onayı verildi.${ek}`) }); return r; }
  // önce eski versiyon arşive, sonra yenisi yürürlüğe; ikinci yazma olmazsa eskisi geri alınır
  const eskiler = versiyonlar.filter(v => v.k3_durum === BD.yururluk);
  for (const v of eskiler) await update(SET.bom, v.k3_bomid, { k3_durum: BD.arsiv, k3_gecmis: log(v, u.name, `${bomAdi(bom)} yürürlüğe girdi; bu versiyon arşivlendi.`) });
  try {
    await update(SET.bom, id, { k3_durum: BD.yururluk, k3_onayzinciri: JSON.stringify(r.chain), k3_onaylayan: u.name, k3_onayzamani: nowIso(), k3_gecmis: log(bom, u.name, `Seviye ${r.seviye} onayı verildi. BOM yürürlükte.${ek}`) });
  } catch (e) {
    for (const v of eskiler) await update(SET.bom, v.k3_bomid, { k3_durum: BD.yururluk, k3_gecmis: v.k3_gecmis ?? null });
    throw e;
  }
  return r;
}
export async function returnBom(id: string, not: string, who: string): Promise<void> {
  const bom = await get(SET.bom, id);
  if (bom.k3_durum !== BD.onayda) throw new Error('BOM onay beklemiyor.');
  if (!not.trim()) throw new Error('İade gerekçesi zorunlu.');
  await update(SET.bom, id, { k3_durum: BD.taslak, k3_onayzinciri: null, k3_gecmis: log(bom, who, `Düzeltmeye iade edildi: ${not.trim()}`) });
}
export async function cancelBom(id: string, not: string, who: string): Promise<void> {
  const bom = await get(SET.bom, id);
  if (bom.k3_durum !== BD.taslak) throw new Error('Yalnız taslak BOM iptal edilir.');
  if (!not.trim()) throw new Error('İptal gerekçesi zorunlu.');
  await update(SET.bom, id, { k3_durum: BD.iptal, k3_gecmis: log(bom, who, `İptal edildi: ${not.trim()}`) });
}

/** BOM listesi ekranı: açık siparişlerin yürürlükte BOM'u olmayan kalemleri. */
export async function bomsuzKalemler(boms: Rec[]): Promise<{ sk: Rec; sip: Rec }[]> {
  const [sip, sk, ies] = await Promise.all([
    listAll(SET.siparis, { select: ['k3_siparisid', 'k3_siparisno', '_k3_musteri_value', 'k3_durum'], filter: `k3_durum ne ${C(4)} and k3_durum ne ${C(5)}` }),
    listAll(SET.sipariskalemi, { select: ['k3_sipariskalemiid', '_k3_siparis_value', 'k3_musteriparcano', 'k3_teknikresimrev', 'k3_miktar', 'k3_k3satir'] }),
    listAll(SET.isemri, { select: ['_k3_sipariskalemi_value', 'k3_durum', 'k3_planlanan'], filter: `k3_durum ne ${C(6)} and _k3_sipariskalemi_value ne null` }),
  ]);
  // Bütün adedi üretilmiş kaleme artık BOM gerekmez.
  const biten = new Set(sk.filter(k => { const my = ies.filter(i => ref(i, 'k3_sipariskalemi') === k.k3_sipariskalemiid); return my.length && my.every(i => URETIMI_BITTI.includes(i.k3_durum)) && !acikAdet(k.k3_miktar ?? 0, my.map(partiOf)); }).map(k => k.k3_sipariskalemiid));
  const s = new Map(sip.map(x => [x.k3_siparisid, x]));
  return sk.map(k => ({ sk: k, sip: s.get(ref(k, 'k3_siparis') ?? '')! })).filter(x => x.sip && !biten.has(x.sk.k3_sipariskalemiid) && x.sk.k3_musteriparcano?.trim()
    && !bomBul(boms.filter(b => ref(b, 'k3_musteri') === ref(x.sip, 'k3_musteri')), x.sk.k3_musteriparcano, x.sk.k3_teknikresimrev));
}

// ================================================================ ihtiyaç
/** satirlar: malzeme başına ihtiyaç/eksik · bomsuz: yürürlükte BOM'u olmayan sipariş kalemleri · tarih: malzemenin gerekli olduğu gün. */
export type Ihtiyac = { satirlar: IhtiyacSatiri[]; bomsuz: Rec[]; bomlar: Rec[]; tarih?: string };
export type IeIhtiyac = Ihtiyac & { kopya: BomSatir[]; kullanilan: Map<string, number>; yeniVersiyon?: Rec };

const kopyaSatirlari = (ieIds: string[]) => listByIds(SET.isemrimalzeme, '_k3_isemri_value', ieIds);
async function kullanilanlar(ieIds: string[]): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  for (const t of await listByIds(SET.tuketim, '_k3_isemri_value', ieIds, { select: ['_k3_isemrimalzeme_value', 'k3_miktar'] })) {
    const id = ref(t, 'k3_isemrimalzeme'); if (id) m.set(id, yuvarla((m.get(id) ?? 0) + (t.k3_miktar ?? 0)));
  }
  return m;
}
/** Malzeme listesi alınmamış iş emrinde lotlardan kullanılan miktar, malzeme başına. */
async function lottanKullanilan(ieId: string): Promise<Map<string, number>> {
  const tk = await listByIds(SET.tuketim, '_k3_isemri_value', [ieId], { select: ['_k3_hmlot_value', 'k3_miktar'] });
  const lot = new Map((await listByIds(SET.hmlot, 'k3_hmlotid', tk.map(t => ref(t, 'k3_hmlot') ?? ''), { select: ['k3_hmlotid', '_k3_malzeme_value'] })).map(l => [l.k3_hmlotid, ref(l, 'k3_malzeme')]));
  const m = new Map<string, number>();
  tk.forEach(t => { const mz = lot.get(ref(t, 'k3_hmlot') ?? ''); if (mz) m.set(mz, yuvarla((m.get(mz) ?? 0) + (t.k3_miktar ?? 0))); });
  return m;
}
/** Kopya satırının kalan ihtiyacı (planlanan − kullanılan), tek "adet" gibi hesaplanacak biçimde. */
const kalanSatir = (s: Satir, kul: Map<string, number>): Satir => ({ ...s, miktar: Math.max(0, yuvarla((s.planlanan ?? 0) - (kul.get(s.id) ?? 0))), fire: 0 });
async function hesapla(xs: { satirlar: Satir[]; adet: number }[], byId: Map<string, Rec>): Promise<IhtiyacSatiri[]> {
  const g = gerekler(xs);
  const { lotlar, gelecek } = await loadStok([...new Set(g.flatMap(x => [x.malzeme, ...x.alternatif]))], byId);
  return ihtiyacHesapla(g, lotlar, gelecek, today());
}

/** Siparişin tüm kalemlerinin malzeme ihtiyacı: açılmış partiler (listesi alınmışsa o liste ve kalan miktar) + iş emri açılmamış adet. Üretimi biten parti sayılmaz. */
export async function siparisIhtiyaci(siparisId: string, byId: Map<string, Rec>): Promise<Ihtiyac> {
  const [sip, sks, ies] = await Promise.all([
    get(SET.siparis, siparisId, ['_k3_musteri_value']), listAll(SET.sipariskalemi, { filter: `_k3_siparis_value eq ${siparisId}`, orderBy: ['k3_k3satir asc'] }),
    listAll(SET.isemri, { filter: `_k3_siparis_value eq ${siparisId} and k3_durum ne ${C(6)}` }),
  ]);
  const boms = await musteriBomlari(ref(sip, 'k3_musteri')!);
  const alinan = ies.filter(i => ref(i, 'k3_bom'));
  const [kopya, kul] = await Promise.all([kopyaSatirlari(alinan.map(i => i.k3_isemriid)), kullanilanlar(alinan.map(i => i.k3_isemriid))]);
  const xs: { satirlar: Satir[]; adet: number }[] = [], bomsuz: Rec[] = [], bomlar: Rec[] = [], tarihler: string[] = [];
  for (const sk of sks) {
    const my = ies.filter(i => ref(i, 'k3_sipariskalemi') === sk.k3_sipariskalemiid), acik = my.filter(i => !URETIMI_BITTI.includes(i.k3_durum));
    const kalan = acikAdet(sk.k3_miktar ?? 0, my.map(partiOf));
    tarihler.push(...acik.map(i => i.k3_plabas ?? sk.k3_termin), ...(kalan ? [sk.k3_termin] : []));
    const alinmis = acik.filter(i => ref(i, 'k3_bom')), alinmamis = acik.filter(i => !ref(i, 'k3_bom'));
    for (const ie of alinmis) {
      xs.push({ adet: 1, satirlar: kopya.filter(k => ref(k, 'k3_isemri') === ie.k3_isemriid).map(k => kalanSatir(toSatir(k, byId), kul)) });
      const b = boms.find(y => y.k3_bomid === ref(ie, 'k3_bom')); if (b) bomlar.push(b);
    }
    if (!alinmamis.length && !kalan) continue;
    const b = bomBul(boms, sk.k3_musteriparcano, sk.k3_teknikresimrev);
    if (!b) { bomsuz.push({ ...sk, k3_miktar: kalan + alinmamis.reduce((a, i) => a + (i.k3_planlanan ?? 0), 0), _musteri: ref(sip, 'k3_musteri') }); continue; }
    bomlar.push(b);
    const satirlar = (await bomKalemleri(b.k3_bomid)).map(k => toSatir(k, byId));
    for (const ie of alinmamis) xs.push({ adet: 1, satirlar: kullanimDus(satirlar, ie.k3_planlanan ?? 0, await lottanKullanilan(ie.k3_isemriid)) });
    if (kalan) xs.push({ adet: kalan, satirlar });
  }
  return { satirlar: await hesapla(xs, byId), bomsuz, bomlar, tarih: tarihler.filter(Boolean).sort()[0] };
}

/** İş emrinin malzeme listesi, kullanılanı ve kalan ihtiyacı. Liste alınmamışsa yürürlükteki BOM'dan hesaplar. */
export async function isemriIhtiyaci(ie: Rec, byId: Map<string, Rec>): Promise<IeIhtiyac> {
  const boms = ref(ie, 'k3_musteri') ? await musteriBomlari(ref(ie, 'k3_musteri')!) : [];
  const aktif = bomBul(boms, ie.k3_parcano, ie.k3_parcarev), bagli = boms.find(b => b.k3_bomid === ref(ie, 'k3_bom'));
  const tarih = ie.k3_plabas ?? ie.k3_plabit ?? undefined;
  if (bagli) {
    const [ks, kullanilan] = await Promise.all([kopyaSatirlari([ie.k3_isemriid]), kullanilanlar([ie.k3_isemriid])]);
    const kopya = ks.map(k => toSatir(k, byId)).sort((a, b) => a.satir - b.satir);
    return { satirlar: await hesapla([{ adet: 1, satirlar: kopya.map(s => kalanSatir(s, kullanilan)) }], byId), bomsuz: [], bomlar: [bagli], tarih, kopya, kullanilan, yeniVersiyon: aktif && aktif.k3_bomid !== bagli.k3_bomid ? aktif : undefined };
  }
  const bos = { kopya: [], kullanilan: new Map<string, number>(), tarih };
  if (!aktif) return { ...bos, satirlar: [], bomlar: [], bomsuz: [{ k3_musteriparcano: ie.k3_parcano, k3_teknikresimrev: ie.k3_parcarev, k3_miktar: ie.k3_planlanan, _musteri: ref(ie, 'k3_musteri') }] };
  return { ...bos, satirlar: await hesapla([{ adet: ie.k3_planlanan ?? 0, satirlar: (await bomKalemleri(aktif.k3_bomid)).map(k => toSatir(k, byId)) }], byId), bomsuz: [], bomlar: [aktif] };
}

// ================================================================ iş emri kopyası ve G2
/** Yürürlükteki BOM'u iş emrine kopyalar. Yarım kalan kopya bağlanmaz (k3_bom en son yazılır); yeniden çalıştırılabilir. */
export async function bomuIsEmrineAl(ieId: string, byId: Map<string, Rec>): Promise<Rec> {
  const ie = await get(SET.isemri, ieId);
  if (ie.k3_g2onay || ie.k3_durum !== C(0)) throw new Error('G2 verildikten sonra iş emrinin malzeme listesi değişmez.');
  const bom = await yururlukteki(ref(ie, 'k3_musteri')!, ie.k3_parcano, ie.k3_parcarev);
  if (!bom) throw new Error(`${ie.k3_parcano ?? 'Parça'} ${ie.k3_parcarev ?? ''} için yürürlükte BOM yok.`);
  if (ref(ie, 'k3_bom')) await update(SET.isemri, ieId, { 'k3_bom@odata.bind': null });
  for (const k of await kopyaSatirlari([ieId])) await remove(SET.isemrimalzeme, k.k3_isemrimalzemeid);
  for (const s of (await bomKalemleri(bom.k3_bomid)).map(k => toSatir(k, byId)))
    await create(SET.isemrimalzeme, { ...satirBody(s, ie.k3_iseno), k3_planlanan: planla(s, ie.k3_planlanan ?? 0), 'k3_isemri@odata.bind': bind(SET.isemri, ieId) });
  await update(SET.isemri, ieId, { 'k3_bom@odata.bind': bind(SET.bom, bom.k3_bomid) });
  return bom;
}
/** G2'yi engelleyen malzeme eksikleri. BOM kontrolünden önce açılmış iş emrinde boş döner. Yoldaki malzeme yeterli sayılmaz. */
export async function g2MalzemeHatalari(ie: Rec, byId: Map<string, Rec>): Promise<string[]> {
  if (!ie.k3_bomkontrol) return [];
  if (!ref(ie, 'k3_bom')) return [(await yururlukteki(ref(ie, 'k3_musteri')!, ie.k3_parcano, ie.k3_parcarev)) ? 'Malzeme listesi iş emrine alınmamış; "BOM\'u iş emrine al" ile ekleyin.' : 'Yürürlükte BOM yok; G2 verilemez.'];
  const d = await isemriIhtiyaci(ie, byId);
  if (d.bomlar[0]?.k3_durum !== BD.yururluk || d.yeniVersiyon || !d.kopya.length) return ['BOM değişti; "BOM\'u iş emrine al" ile yenileyin.'];
  return d.satirlar.filter(s => s.kullanilabilir < s.miktar).map(s => { const m = byId.get(s.malzeme), b = label(BIRIM, m?.k3_birim);
    return `${m?.k3_kod ?? ''} ${m?.k3_ad ?? ''}: ${fmtNum(s.miktar, 3)} ${b} gerekli, ${fmtNum(s.kullanilabilir, 3)} ${b} kullanılabilir.`; });
}
