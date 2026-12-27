// Parça BOM'u (malzeme listesi) kuralları. QP-MFG-004 §7: BOM ERP'de yönetilir, revizyon onaylı ECO ile değişir, her versiyon arşivlenir,
// yürürlükteki BOM dışında üretim yapılmaz. Ekran: Bom.tsx. Hesap ve satır kontrolleri: ihtiyac.ts.
import { bind, BIRIM, BOM_DURUM, C, create, get, isDuplicate, label, listAll, nowIso, ref, remove, SET, update, type Rec } from './data';
import { ayniParcaNo, bomHatalari, listeSec, parcaAnahtari, planla, type Satir } from './ihtiyac';
import { listByIds } from './malzemekural';
import { acikAdet, partiOf } from './planlama';
import { buildChain, BT, loadRules, log, onayla, parseChain, type Adim, type Kullanici } from './onay';

export const BD = { taslak: C(0), onayda: C(1), yururluk: C(2), arsiv: C(3), iptal: C(4) };
/** İş emri durumları: üretim tamamlandı, kapandı. Malzeme ihtiyacı ve BOM aranmaz. */
export const URETIMI_BITTI = [C(4), C(5)];
export type BomSatir = Satir & { notlar?: string };
export type BomForm = { musteri: string; parcano: string; parcaadi: string; eco: string; aciklama: string; satirlar: BomSatir[] };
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
const ayniParca = (rs: Rec[], parcano: string) => rs.filter(r => ayniParcaNo(r.k3_parcano, parcano));
export const musteriBomlari = (musteriId: string) => listAll(SET.bom, { filter: `_k3_musteri_value eq ${musteriId}`, orderBy: ['k3_versiyon desc'] });
/** BOM müşteri + parça no ile bulunur. `rev` yalnız revizyonlu eski listeler arasında seçim yapar (ihtiyac.ts listeSec). */
export const bomBul = (rs: Rec[], parcano?: string, rev?: string) => (parcano?.trim() ? listeSec(ayniParca(rs, parcano).filter(r => r.k3_durum === BD.yururluk).map(r => ({ r, rev: r.k3_parcarev, v: r.k3_versiyon })), rev)?.r : undefined);
/** Parçanın henüz onaylanmamış (taslak veya onayda) BOM'u. */
export async function acikBom(musteriId: string, parcano: string): Promise<Rec | undefined> {
  return ayniParca(await musteriBomlari(musteriId), parcano).find(r => r.k3_durum === BD.taslak || r.k3_durum === BD.onayda);
}
export async function yururlukteki(musteriId: string, parcano?: string, rev?: string): Promise<Rec | undefined> {
  return parcano?.trim() ? bomBul(await musteriBomlari(musteriId), parcano, rev) : undefined;
}
/** Müşterinin sipariş ve tekliflerinde geçen parçaları (ayrı parça ana verisi yok). */
export async function musteriParcalari(musteriId: string): Promise<{ no: string; nerede: string }[]> {
  const f = `_k3_musteri_value eq ${musteriId}`;
  const [sip, tek, boms] = await Promise.all([listAll(SET.siparis, { filter: `${f} and k3_durum ne ${C(5)}`, select: ['k3_siparisid', 'k3_siparisno'] }), listAll(SET.teklif, { filter: `${f} and k3_durum ne ${C(6)}`, select: ['k3_teklifid', 'k3_teklifno'] }), musteriBomlari(musteriId)]);
  const [sk, tk] = await Promise.all([listByIds(SET.sipariskalemi, '_k3_siparis_value', sip.map(x => x.k3_siparisid), { select: ['_k3_siparis_value', 'k3_musteriparcano'] }), listByIds(SET.teklifkalemi, '_k3_teklif_value', tek.map(x => x.k3_teklifid), { select: ['_k3_teklif_value', 'k3_musteriparcano'] })]);
  const no = new Map([...sip.map(x => [x.k3_siparisid, `Sipariş ${x.k3_siparisno}`] as const), ...tek.map(x => [x.k3_teklifid, `Teklif ${x.k3_teklifno}`] as const)]);
  const out: { no: string; nerede: string }[] = [];
  for (const k of [...sk, ...tk]) {
    const p = String(k.k3_musteriparcano ?? '').trim();
    if (!p || out.some(o => ayniParcaNo(o.no, p))) continue;
    const b = ayniParca(boms, p).find(r => r.k3_durum !== BD.iptal && r.k3_durum !== BD.arsiv);
    out.push({ no: p, nerede: [no.get(ref(k, 'k3_siparis') ?? ref(k, 'k3_teklif') ?? ''), b && `BOM var: ${bomAdi(b)} (${label(BOM_DURUM, b.k3_durum)})`].filter(Boolean).join(' · ') });
  }
  return out.sort((a, b) => a.no.localeCompare(b.no, 'tr'));
}
export const bomKalemleri = (bomId: string) => listAll(SET.bomkalemi, { filter: `_k3_bom_value eq ${bomId}`, orderBy: ['k3_satir asc'] });
export async function loadBom(id: string): Promise<{ bom: Rec; kalemler: Rec[]; versiyonlar: Rec[] }> {
  const bom = await get(SET.bom, id);
  const [kalemler, hepsi] = await Promise.all([bomKalemleri(id), musteriBomlari(ref(bom, 'k3_musteri')!)]);
  return { bom, kalemler, versiyonlar: ayniParca(hepsi, bom.k3_parcano) };
}

// ---------------------------------------------------------------- taslak
const birimler = (byId: Map<string, Rec>) => new Map([...byId].filter(([, r]) => r.k3_birim != null).map(([id, r]) => [id, r.k3_birim as number]));
const anahtar = (kod: string, parcano: string, v: number) => `${parcaAnahtari(kod, parcano)}|v${String(v).padStart(2, '0')}`;
const maxV = (rs: Rec[]) => rs.reduce((a, r) => Math.max(a, r.k3_versiyon ?? 0), 0);
const oncekiVar = (rs: Rec[]) => rs.some(r => r.k3_durum === BD.yururluk || r.k3_durum === BD.arsiv);
const ECO_HATA = 'ECO / değişiklik no zorunlu (QP-MFG-004 §7).';

async function createBom(body: Rec): Promise<Rec> {
  try { const c = await create(SET.bom, body); return await get(SET.bom, c.k3_bomid); }
  catch (e) { if (isDuplicate(e)) throw new Error('Bu parça için BOM zaten var. Sayfayı yenileyin.'); throw e; }
}
async function kopyaTaslak(src: Rec, kod: string, v: number, eco: string, who: string, not: string): Promise<string> {
  const ks = await bomKalemleri(src.k3_bomid);
  const yeni = await createBom({ k3_anahtar: anahtar(kod, src.k3_parcano, v), 'k3_musteri@odata.bind': bind(SET.musteri, ref(src, 'k3_musteri')!), k3_parcano: src.k3_parcano, 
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
  if (!f.musteri) throw new Error('Müşteri zorunlu.');
  if (!f.parcano.trim()) throw new Error('Müşteri parça no zorunlu.');
  if (/\|/.test(f.parcano)) throw new Error('Müşteri parça no içinde "|" kullanılamaz.');
  if (f.satirlar.length) { const e = bomHatalari(f.satirlar, birimler(byId)); if (e.length) throw new Error(e.join(' ')); }
  const kod = byId.get(f.musteri)?.k3_kod ?? '';
  const ayni = ayniParca(await musteriBomlari(f.musteri), f.parcano).filter(r => r.k3_bomid !== existing?.k3_bomid);
  const ortak: Rec = { 'k3_musteri@odata.bind': bind(SET.musteri, f.musteri), k3_parcano: f.parcano.trim(), k3_parcarev: null, k3_parcaadi: f.parcaadi.trim() || null, k3_eco: f.eco.trim() || null, k3_aciklama: f.aciklama.trim() || null };
  let b: Rec;
  if (existing) {
    const s = await get(SET.bom, existing.k3_bomid);
    if (s.k3_durum !== BD.taslak) throw new Error('Yalnız taslak BOM düzenlenir.');
    const tasindi = ref(s, 'k3_musteri') !== f.musteri || !ayniParca([s], f.parcano).length;
    if (tasindi && ayni.some(r => r.k3_durum !== BD.iptal)) throw new Error('Bu müşteri parça no için BOM zaten var; yeni versiyon açın.');
    const v = tasindi ? maxV(ayni) + 1 : s.k3_versiyon;
    try { await update(SET.bom, s.k3_bomid, { ...ortak, k3_versiyon: v, k3_anahtar: anahtar(kod, f.parcano, v), k3_gecmis: log(s, who, `Taslak güncellendi (${f.satirlar.length} satır).`) }); }
    catch (e) { if (isDuplicate(e)) throw new Error('Bu parça için BOM zaten var. Sayfayı yenileyin.'); throw e; }
    b = s;
  } else {
    if (ayni.some(r => r.k3_durum !== BD.iptal)) throw new Error('Bu müşteri parça no için BOM zaten var; yeni versiyon açın.');
    const v = maxV(ayni) + 1;
    b = await createBom({ ...ortak, k3_versiyon: v, k3_anahtar: anahtar(kod, f.parcano, v), k3_durum: BD.taslak, k3_hazirlayan: who, k3_gecmis: log(undefined, who, `BOM taslağı açıldı (${f.satirlar.length} satır).`) });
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
  return kopyaTaslak(bom, kod, v, eco.trim(), who, `${bomAdi(bom)} kopyalanarak v${v} açıldı. ECO: ${eco.trim()}.`);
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
export async function approveBom(id: string, u: Kullanici, adminGerekce?: string): Promise<{ tamam: boolean; chain: Adim[]; warn?: string }> {
  const { bom, versiyonlar } = await loadBom(id);
  if (bom.k3_durum !== BD.onayda) throw new Error('BOM onay beklemiyor.');
  const r = await onayla(parseChain(bom.k3_onayzinciri), u, bom.k3_hazirlayan, adminGerekce);
  const ek = r.warn ? ' ' + r.warn : '';
  if (!r.tamam) { await update(SET.bom, id, { k3_onayzinciri: JSON.stringify(r.chain), k3_gecmis: log(bom, u.name, `${r.yazi}${ek}`) }); return r; }
  // önce eski versiyon arşive, sonra yenisi yürürlüğe; ikinci yazma olmazsa eskisi geri alınır
  const eskiler = versiyonlar.filter(v => v.k3_durum === BD.yururluk);
  for (const v of eskiler) await update(SET.bom, v.k3_bomid, { k3_durum: BD.arsiv, k3_gecmis: log(v, u.name, `${bomAdi(bom)} yürürlüğe girdi; bu versiyon arşivlendi.`) });
  try {
    await update(SET.bom, id, { k3_durum: BD.yururluk, k3_onayzinciri: JSON.stringify(r.chain), k3_onaylayan: u.name, k3_onayzamani: nowIso(), k3_gecmis: log(bom, u.name, `${r.yazi} BOM yürürlükte.${ek}`) });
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

// ================================================================ iş emri kopyası 
export const kopyaSatirlari = (ieIds: string[]) => listByIds(SET.isemrimalzeme, '_k3_isemri_value', ieIds);
/** Yürürlükteki BOM'u iş emrine kopyalar. Yarım kalan kopya bağlanmaz (k3_bom en son yazılır); yeniden çalıştırılabilir. */
export async function bomuIsEmrineAl(ieId: string, byId: Map<string, Rec>): Promise<Rec> {
  const ie = await get(SET.isemri, ieId);
  if (ie.k3_g2onay || ie.k3_durum !== C(0)) throw new Error('G2 verildikten sonra iş emrinin malzeme listesi değişmez.');
  const bom = await yururlukteki(ref(ie, 'k3_musteri')!, ie.k3_parcano, ie.k3_parcarev);
  if (!bom) throw new Error(`${ie.k3_parcano ?? 'Parça'} için yürürlükte BOM yok.`);
  // Liste değişince ilk G2 onayı düşer: ikinci onaylayan aynı içeriği onaylamalı.
  await update(SET.isemri, ieId, { ...(ref(ie, 'k3_bom') ? { 'k3_bom@odata.bind': null } : {}), k3_g2onaylayan: null, k3_g2zaman: null, k3_g2kaliteonaylayan: null, k3_g2kalitezaman: null });
  // Bırakılmış ayırma kaydı kalır; silinecek satıra bağı boşaltılır (bağlı satır silinemez).
  for (const a of await listByIds(SET.ayirma, '_k3_isemri_value', [ieId])) if (ref(a, 'k3_isemrimalzeme')) await update(SET.ayirma, a.k3_ayirmaid, { 'k3_isemrimalzeme@odata.bind': null });
  for (const k of await kopyaSatirlari([ieId])) await remove(SET.isemrimalzeme, k.k3_isemrimalzemeid);
  for (const s of (await bomKalemleri(bom.k3_bomid)).map(k => toSatir(k, byId)))
    await create(SET.isemrimalzeme, { ...satirBody(s, ie.k3_iseno), k3_planlanan: planla(s, ie.k3_planlanan ?? 0), 'k3_isemri@odata.bind': bind(SET.isemri, ieId) });
  await update(SET.isemri, ieId, { 'k3_bom@odata.bind': bind(SET.bom, bom.k3_bomid) });
  return bom;
}
