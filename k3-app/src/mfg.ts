// Production rules (FR-MFG-001 r06, FR-MFG-001-01 r04 G2, FR-LOG-009/010 out-time and stock movements).
import { bind, C, create, fmtNum, get, list, listAll, nowIso, ref, SET, today, update, type Rec } from './data';
import { ayir, ayirmaSiniri, birak, notEkle } from './ayirma';
import { bomuIsEmrineAl, yururlukteki } from './bomkural';
import { tuketimKontrol, ucHane, uygunLot, yuvarla, type Satir } from './ihtiyac';
import { AYR, etkiMetni, g2Malzeme, isemriListesi } from './isler';
import { loadStok } from './malzemekural';
import { approvedFai, closeChecks, decided, faiNeed, holdNcrState, openNcr } from './kalite';
import { CEVRIM_SATIRLARI, cevrimlerOf, cevrimSatirlari, kapsamHatasi, type Kapsam } from './cevrim';
import { g3Kontrol, kalemPartileri, urunBagla } from './partikural';
import { adetHatasi, kurDisi, urunSec, yeniPartiNo } from './planlama';
import { eksikTuketim, kurHatasi, type Adim, type An } from './uretimkural';

export const G2_ITEMS = [
  { n: 4, t: 'Çizim, BOM, rota, iş talimatları ve müşteri özel şartları güncel', ref: 'K3-AKIS-002; FR-SAL-002-02' },
  { n: 5, t: 'Riskler, kritik özellikler, güvenlik ve FOD kontrolleri belirli', ref: 'FR-MFG-004; risk kaydı' },
  { n: 6, t: 'Tedarikçi ve dış proses onaylı; müşteri şartları satın almaya aktarıldı', ref: 'FR-QMS-005; satın alma PO' },
  { n: 7, t: 'Malzeme kabulü, CoC, lot, raf ömrü ve out-time yeterli', ref: 'FR-QMS-006; depo kaydı' },
  { n: 8, t: 'Kalıp, bakım, ortam, yetkin personel ve ölçüm cihazları uygun', ref: 'FR-FAC-001; FR-QUA-001-01; yetki' },
  { n: 9, t: 'Özel proses validasyonu, muayene planı, FAI ve müşteri kapıları belirlendi', ref: 'FR-MFG-005; kontrol planı' },
];
/** `oto`: programın yazdığı kanıt; kişi değiştirene kadar güncel stokla yenilenir. */
export type G2State = Record<number, { d: 'T' | 'B' | 'UD'; k: string; oto?: string }>;
export const parseG2 = (s?: string): G2State => { try { return s ? JSON.parse(s) : {}; } catch { return {}; } };
/** Ekrandaki sıra (1–6). Kayıttaki anahtar formdaki numaradır (4–9) ve değişmez. */
export const g2No = (n: number) => n - G2_ITEMS[0].n + 1;
export const g2Missing = (g: G2State) => G2_ITEMS.filter(i => { const x = g[i.n]; return !x || x.d === 'B' || !x.k?.trim(); });

const chunks = async <T,>(xs: T[], f: (x: T) => Promise<unknown>, n = 8) => { for (let i = 0; i < xs.length; i += n) await Promise.all(xs.slice(i, i + n).map(f)); };
const minutes = (a?: string, b?: string) => (a && b ? Math.max(0, Math.round((+new Date(b) - +new Date(a)) / 60000)) : 0);

export async function urunlerOf(isemriId: string) {
  return list(SET.urun, { filter: `_k3_isemri_value eq ${isemriId}`, orderBy: ['k3_urunkodu asc'], select: ['k3_urunid', 'k3_urunkodu', 'k3_durum', 'k3_lot', 'k3_adet', 'k3_kalipno'] });
}
async function setUrunDurum(isemriId: string, durum: number, onlyFrom?: number[]) {
  const us = await urunlerOf(isemriId);
  await chunks(us.filter(u => !onlyFrom || onlyFrom.includes(u.k3_durum)), u => update(SET.urun, u.k3_urunid, { k3_durum: durum }));
}

/** Sipariş kaleminin `adet` kadarı için iş emri (parti) açar, rotayı operasyonlara kopyalar ve ürün ID'lerini bağlar. */
export async function createWorkOrder(p: {
  sk: Rec; sip: Rec; rotaId: string; /** Sıra listedeki yerdir. */ steps: { op: Rec; dahil: boolean }[];
  parcaadi: string; tur: number; plabas: string; plabit: string; talimat: string; adet: number; ilkUrun?: string;
}, byId: Map<string, Rec>) {
  const [sk, kp] = await Promise.all([get(SET.sipariskalemi, p.sk.k3_sipariskalemiid, ['k3_miktar']), kalemPartileri(p.sk.k3_sipariskalemiid)]);
  const hata = adetHatasi(sk.k3_miktar ?? 0, kp.partiler, p.adet);
  if (hata) throw new Error(hata);
  const urunler = urunSec(kp.bos, p.adet, p.ilkUrun);
  const ie = await create(SET.isemri, {
    'k3_siparis@odata.bind': bind(SET.siparis, p.sip.k3_siparisid),
    'k3_sipariskalemi@odata.bind': bind(SET.sipariskalemi, p.sk.k3_sipariskalemiid),
    'k3_musteri@odata.bind': bind(SET.musteri, ref(p.sip, 'k3_musteri')!),
    'k3_rota@odata.bind': bind(SET.rota, p.rotaId),
    k3_revizyon: 0, k3_parcano: p.sk.k3_musteriparcano ?? '', k3_parcarev: p.sk.k3_teknikresimrev ?? '', k3_parcaadi: p.parcaadi,
    k3_planlanan: p.adet, k3_partino: yeniPartiNo(kp.partiler), k3_tur: p.tur, k3_plabas: p.plabas || null, k3_plabit: p.plabit || null,
    k3_durum: C(0), k3_talimat: p.talimat, k3_g2onay: false, k3_g2kontrol: '{}', k3_bomkontrol: true,
  });
  const id = ie.k3_isemriid as string;
  // G3: FAI requirement for this part number / revision (prototypes always)
  const fn = await faiNeed(p.sk.k3_musteriparcano, p.sk.k3_teknikresimrev, ref(p.sip, 'k3_musteri'));
  const fa = fn.need ? undefined : await approvedFai(p.sk.k3_musteriparcano, p.sk.k3_teknikresimrev, ref(p.sip, 'k3_musteri'));
  await update(SET.isemri, id, { k3_faigerekli: fn.need || p.tur === C(2), ...(fa ? { 'k3_fai@odata.bind': bind(SET.fai, fa.k3_faiid) } : {}) });
  await chunks(p.steps.map((s, i) => ({ ...s, sira: (i + 1) * 10 })), s => create(SET.isemriop, {
    k3_ad: s.op.k3_ad, 'k3_isemri@odata.bind': bind(SET.isemri, id), 'k3_operasyon@odata.bind': bind(SET.operasyon, s.op.k3_operasyonid),
    k3_sira: s.sira, k3_wi: s.op.k3_wi ?? '', k3_durum: s.dahil ? C(0) : C(4), k3_kkonay: false,
    k3_gozlem: s.dahil ? '' : 'Bu iş emrinde uygulanmıyor (planlamada çıkarıldı).',
  }));
  // Ürünler bağlanamazsa iş emri iptal edilir; iptal iş emrinin ürünleri boşta sayılır, yeniden denenebilir.
  try { await urunBagla(urunler.map(u => u.id), id); } catch (e) { await update(SET.isemri, id, { k3_durum: C(6) }); throw e; }
  // Yürürlükteki malzeme listesi iş emrine kopyalanır. Olmazsa iş emri yine açılır: ekran "BOM'u iş emrine al" ister, G2 verilmez.
  try { if (await yururlukteki(ref(p.sip, 'k3_musteri')!, p.sk.k3_musteriparcano, p.sk.k3_teknikresimrev)) await bomuIsEmrineAl(id, byId); } catch { /* k3_bom boş kalır */ }
  return id;
}

export type G2Rol = 'op' | 'kalite';
export const G2_ROL_AD: Record<G2Rol, string> = { op: 'Operasyon', kalite: 'Kalite' };
const damga = (who: string) => `(${who}, ${new Date().toLocaleString('tr-TR')})`;
/** İlk onaydan sonra liste kilitlenir: iki kişi aynı içeriği onaylar. */
export async function saveG2(ie: Rec, g: G2State) {
  const x = await get(SET.isemri, ie.k3_isemriid, ['k3_g2onay', 'k3_g2onaylayan', 'k3_g2kaliteonaylayan']);
  if (x.k3_g2onay || x.k3_g2onaylayan || x.k3_g2kaliteonaylayan) throw new Error('G2 onayı verilmiş; listeyi değiştirmek için önce onayı geri alın.');
  await update(SET.isemri, ie.k3_isemriid, { k3_g2kontrol: JSON.stringify(g) });
}
/** İkinci onay beklenirken ilk onayı geri alır. */
export async function g2IlkOnayGeri(ieId: string, who: string) {
  const ie = await get(SET.isemri, ieId);
  if (ie.k3_g2onay) throw new Error('G2 tamamlanmış; ilk onay geri alınamaz.');
  await update(SET.isemri, ieId, { k3_g2onaylayan: null, k3_g2zaman: null, k3_g2kaliteonaylayan: null, k3_g2kalitezaman: null, k3_kalitenot: notEkle(ie, `G2 ilk onayı geri alındı ${damga(who)}`) });
}

/**
 * G2'nin bir onayını verir: kaynakları operasyon, teknik uygunluğu kalite onaylar (QP-MFG-001 §3.4). İkinci onayla malzeme ayrılır ve iş emri serbest kalır; o zaman true döner.
 * `gerekce`: bu G2 sırada önde olan bir işi eksiğe düşürüyorsa zorunludur. `admin`: admin notu; bekleyen iki onay birden geçilir, diğer bütün kontroller aynen uygulanır.
 */
export async function approveG2(ie0: Rec, rol: G2Rol, g0: G2State, who: string, byId: Map<string, Rec>, gerekce = '', admin = ''): Promise<boolean> {
  const ie = await get(SET.isemri, ie0.k3_isemriid);
  if (ie.k3_g2onay || ie.k3_durum !== C(0)) throw new Error('İş emri taslak değil; G2 yeniden verilemez. Sayfayı yenileyin.');
  const [ben, diger] = rol === 'op' ? [ie.k3_g2onaylayan, ie.k3_g2kaliteonaylayan] : [ie.k3_g2kaliteonaylayan, ie.k3_g2onaylayan];
  if (ben) throw new Error(`${G2_ROL_AD[rol]} onayı verilmiş (${ben}). Sayfayı yenileyin.`);
  const g = diger ? parseG2(ie.k3_g2kontrol) : g0; // ikinci onay, ilk onaylananın aynısını onaylar
  const sip = await get(SET.siparis, ref(ie, 'k3_siparis')!, ['k3_g1onay', 'k3_siparisno', 'k3_durum']);
  if (!sip.k3_g1onay) throw new Error(`Sipariş ${sip.k3_siparisno} için G1 sözleşme onayı verilmemiş. G2 verilemez.`);
  const miss = g2Missing(g);
  if (miss.length) throw new Error(`G2 için eksik kontrol: ${miss.map(m => `madde ${g2No(m.n)}`).join(', ')}. "Tamam" için kanıt, "UD" için gerekçe yazılmalı.`);
  if (ref(ie, 'k3_sipariskalemi')) {
    const n = (await urunlerOf(ie.k3_isemriid)).length;
    if (n !== ie.k3_planlanan) throw new Error(`Planlanan adet ${ie.k3_planlanan}, bağlı ürün ID ${n}. Sayılar eşit olmadan G2 verilemez.`);
  }
  const g3 = await g3Kontrol(ie);
  if (g3.hata) throw new Error(g3.hata);
  const mz = await g2Malzeme(ie, byId);
  if (mz.hatalar.length) throw new Error(mz.hatalar.join(' '));
  if (mz.etkilenen.length && !gerekce.trim()) throw new Error(`Bu G2 sırada önde olan işi eksiğe düşürüyor: ${[...new Set(mz.etkilenen.map(e => e.is.ad))].join(', ')}. Gerekçe yazın.`);
  const not = [mz.etkilenen.length ? `G2 ${G2_ROL_AD[rol].toLocaleLowerCase('tr')} onayı, eksiğe düşen iş: ${etkiMetni(mz.etkilenen, byId)}. Gerekçe: ${gerekce.trim()}` : '', admin, !admin && diger === who ? 'UYARI: G2 operasyon ve kalite onayını aynı kişi verdi' : ''].filter(Boolean);
  const imza = admin ? `${who} (admin)` : who, op = { k3_g2onaylayan: imza, k3_g2zaman: nowIso() }, kalite = { k3_g2kaliteonaylayan: imza, k3_g2kalitezaman: nowIso() };
  const onay: Rec = { ...(admin && !diger ? { ...op, ...kalite } : rol === 'op' ? op : kalite), k3_g2kontrol: JSON.stringify(g), ...(not.length ? { k3_kalitenot: notEkle(ie, `${not.join('. ')} ${damga(who)}`) } : {}) };
  if (!diger && !admin) { await update(SET.isemri, ie.k3_isemriid, onay); return false; }
  await ayir(ie, mz.ayir, who, byId);
  try { await update(SET.isemri, ie.k3_isemriid, { ...onay, k3_g2onay: true, k3_durum: C(1), ...(g3.fai ? { 'k3_fai@odata.bind': bind(SET.fai, g3.fai) } : {}) }); }
  catch (e) { await birak(ie.k3_isemriid, 'G2 tamamlanamadı', who, AYR.serbest).catch(() => undefined); throw e; }
  if (sip.k3_durum < C(2)) await update(SET.siparis, ref(ie, 'k3_siparis')!, { k3_durum: C(2) }); // kısmi sevkten sonraki partide durum geriye dönmez
  return true;
}

/** Üretimi başlamamış iş emrinin planlanan tarihlerini değiştirir. */
export async function planDegistir(ieId: string, p: { plabas: string; plabit: string }, gerekce: string, who: string) {
  const ie = await get(SET.isemri, ieId);
  if (![C(0), C(1)].includes(ie.k3_durum)) throw new Error('Üretimi başlamış iş emrinin planı değiştirilemez.');
  if (!p.plabas) throw new Error('Planlanan başlangıcı girin.');
  if (p.plabit && p.plabit < p.plabas) throw new Error('Planlanan bitiş başlangıçtan önce olamaz.');
  if (!gerekce.trim()) throw new Error('Plan değişikliği için gerekçe yazın.');
  await update(SET.isemri, ieId, { k3_plabas: p.plabas, k3_plabit: p.plabit || null, k3_kalitenot: notEkle(ie, `Plan değişti: ${ie.k3_plabas ?? '—'} – ${ie.k3_plabit ?? '—'} yerine ${p.plabas} – ${p.plabit || '—'}. ${gerekce.trim()} ${damga(who)}`) });
}

/** A step may start only after every earlier step requiring QC sign-off has it (hold point). */
export function blockingHold(ops: Rec[], op: Rec) {
  return ops.find(o => o.k3_sira < op.k3_sira && o.k3_durum === C(3) && o._needKk && !o.k3_kkonay);
}

/** Kaydı olması gereken ama hiç tüketilmemiş malzemeler (kural: uretimkural.ts). Adımlar güncel okunur; `_mz` ekrandaki listeden gelir. */
async function tuketimEksigi(ieId: string, ops: Rec[], an: An, byId: Map<string, Rec>): Promise<string[]> {
  const ie = await get(SET.isemri, ieId);
  const [liste, tk, guncel] = await Promise.all([
    isemriListesi(ie, byId), listAll(SET.tuketim, { filter: `_k3_isemri_value eq ${ieId}`, select: ['k3_miktar'] }),
    list(SET.isemriop, { filter: `_k3_isemri_value eq ${ieId}`, select: ['k3_isemriopid', 'k3_durum'] }),
  ]);
  const durum = new Map(guncel.map(o => [o.k3_isemriopid, o.k3_durum]));
  const adimlar = ops.map((o): Adim => { const d = durum.get(o.k3_isemriopid) ?? o.k3_durum; return { id: o.k3_isemriopid, sira: o.k3_sira, operasyon: ref(o, 'k3_operasyon'), mz: !!o._mz, durum: d === C(3) ? 'bitti' : d === C(4) ? 'atlandi' : 'acik' }; });
  // malzeme listesi olmayan eski iş emri: malzeme adımı varsa en az bir lot kaydı istenir
  const satirlar = liste.kopya.length ? liste.kopya.map(s => ({ ad: byId.get(s.malzeme)?.k3_ad ?? `satır ${s.satir}`, operasyon: s.operasyon, planlanan: s.planlanan, kullanilan: liste.kullanilan.get(s.id) ?? 0 }))
    : adimlar.some(a => a.mz && a.durum !== 'atlandi') ? [{ ad: 'hammadde', kullanilan: tk.reduce((a, t) => a + (t.k3_miktar ?? 0), 0) }] : [];
  return eksikTuketim(satirlar, adimlar, an);
}
const LOT_YOK = 'HM lotu kaydedilmemiş malzeme var';

export async function startOp(ie: Rec, op: Rec, ops: Rec[], istasyon: Rec | undefined, who: string, byId: Map<string, Rec>) {
  if (!ie.k3_g2onay) throw new Error('G2 üretime izin verilmeden operasyon başlatılamaz.');
  if (ie.k3_durum === C(3)) throw new Error('İş emri HOLD durumunda. Önce kalite kararı gerekir.');
  if (![C(1), C(2)].includes(ie.k3_durum)) throw new Error('İş emri üretime açık değil.');
  const hold = blockingHold(ops, op);
  if (hold) throw new Error(`Adım ${hold.k3_sira / 10} (${hold.k3_ad}) KK onayı bekliyor. Onaysız sonraki adıma geçilemez.`);
  if (istasyon?.k3_kalibrasyonbitis && istasyon.k3_kalibrasyonbitis < today()) throw new Error(`${istasyon.k3_kod} kalibrasyon / doğrulama süresi geçmiş. Bu ekipman kullanılamaz.`);
  if (op._kur) {
    const eksik = await tuketimEksigi(ie.k3_isemriid, ops, { tip: 'kur', adim: op.k3_isemriopid }, byId);
    if (eksik.length) throw new Error(`${LOT_YOK}: ${eksik.join(', ')}. Kürden önce ilgili adımda "Eksik lot kaydı ekle" ile kaydedin.`);
  }
  await update(SET.isemriop, op.k3_isemriopid, {
    k3_durum: C(1), k3_baslangic: op.k3_baslangic ?? nowIso(), k3_operator: who,
    ...(istasyon ? { 'k3_istasyon@odata.bind': bind(SET.istasyon, istasyon.k3_istasyonid) } : {}),
  });
  if (ie.k3_durum === C(1)) { await update(SET.isemri, ie.k3_isemriid, { k3_durum: C(2) }); await setUrunDurum(ie.k3_isemriid, C(1), [C(0)]); }
}

/** FR-MFG-001 adım 14: FQC (FR-QMS-007) tamamlanmadan bitirilemez. */
const finalMuayene = (op: Rec) => /final muayene/i.test(op.k3_ad ?? '');
export async function finishOp(op: Rec, ops: Rec[], gozlem: string, byId: Map<string, Rec>) {
  const ieId = ref(op, 'k3_isemri')!;
  if (finalMuayene(op) && !(await list(SET.muayene, { filter: `_k3_isemri_value eq ${ieId} and k3_durum eq ${C(1)}`, top: 1, select: ['k3_muayeneid'] })).length)
    throw new Error('Tamamlanmış final muayene (FQC) kaydı yok. Önce "Final muayene (FQC)" ekranında muayeneyi tamamlayın.');
  const eksikMz = await tuketimEksigi(ieId, ops, { tip: 'bitir', adim: op.k3_isemriopid }, byId);
  if (eksikMz.length) throw new Error(`${LOT_YOK}: ${eksikMz.join(', ')}. Bu adım, kullanılan lot kaydedilmeden bitirilemez.`);
  if (op._kur) {
    const [ie, hepsi, us] = await Promise.all([get(SET.isemri, ieId, ['k3_durum']), cevrimlerOf(ieId), urunlerOf(ieId)]);
    // adım açık kalmalı: MRB yeniden kür isterse yeni çevrim bu adıma kaydedilir
    if (ie.k3_durum === C(3)) throw new Error('İş emri HOLD durumunda. Kür adımı, NCR kararı verilip HOLD kaldırıldıktan sonra bitirilebilir.');
    const cy = hepsi.filter(c => c._ops.includes(op.k3_isemriopid));
    if (!cy.length) throw new Error('Kür operasyonu için önce kür çevrimi (C1–C2) kaydedilmeli.');
    if (cy.some(c => c.k3_sonuc === C(0))) throw new Error('Kür çevrimi kararı verilmemiş (Değerlendirmede).');
    const eksik = kurDisi(us.map(u => ({ id: u.k3_urunid, kod: u.k3_urunkodu, hurda: u.k3_durum === C(5) })), cy.map(c => ({ urunler: c._urunler })));
    if (eksik.length) throw new Error(`Kür çevrimine girmemiş ürün var: ${eksik.join(', ')}. Bu ürünler için de çevrim kaydedin.`);
  }
  const bitis = nowIso();
  await update(SET.isemriop, op.k3_isemriopid, { k3_durum: C(3), k3_bitis: bitis, k3_suredk: minutes(op.k3_baslangic, bitis), k3_gozlem: gozlem });
}

export async function skipOp(op: Rec, gerekce: string, who: string) {
  if (!gerekce.trim()) throw new Error('Uygulanmayan adım için gerekçe yazılmalı.');
  await update(SET.isemriop, op.k3_isemriopid, { k3_durum: C(4), k3_gozlem: `${gerekce} (${who})` });
}

export async function kkApprove(op: Rec, who: string, note: string) {
  if (op.k3_durum !== C(3)) throw new Error('KK onayı yalnız tamamlanmış adıma verilir.');
  const self = op.k3_operator && op.k3_operator === who;
  await update(SET.isemriop, op.k3_isemriopid, {
    k3_kkonay: true, k3_kkonaylayan: who, k3_kkzaman: nowIso(),
    k3_gozlem: [op.k3_gozlem, note, self ? 'UYARI: KK onayı operatörle aynı kişi tarafından verildi.' : ''].filter(Boolean).join(' · '),
  });
}

/** Stock on hand = sum of all movements (entries positive, issues negative). */
export async function lotStock(hmlotId: string) {
  const hr = await listAll(SET.hmhareket, { filter: `_k3_hmlot_value eq ${hmlotId}`, select: ['k3_miktar'] });
  return yuvarla(hr.reduce((a, h) => a + (h.k3_miktar ?? 0), 0));
}

const ACIKLAMA_MAX = 500; // hmhareket.k3_aciklama uzunluğu
export type ConsumeCheck = { lot: Rec; malzeme?: Rec; stok: number; toplamDk: number; limitDk: number; errors: string[]; warnings: string[]; satir?: Satir; gerekceIster: string[] };

export async function checkConsume(ie0: Rec, op: Rec, hmlotNo: string, miktar: number, dakika: number, byId: Map<string, Rec>): Promise<ConsumeCheck> {
  const lots = await list(SET.hmlot, { filter: `k3_hmlotno eq '${hmlotNo.trim().toUpperCase().replace(/'/g, "''")}'`, top: 1 });
  if (!lots.length) throw new Error(`${hmlotNo} bulunamadı.`);
  const lot = lots[0]; const malzeme = byId.get(ref(lot, 'k3_malzeme') ?? '');
  const stok = await lotStock(lot.k3_hmlotid);
  const toplamDk = (lot.k3_outtimedakika ?? 0) + Math.max(0, dakika);
  const limitDk = Math.round((malzeme?.k3_outtimelimitsaat ?? 0) * 60);
  const errors: string[] = []; const warnings: string[] = [];
  if (lot.k3_kalitedurumu !== C(1)) errors.push('Lot "Kabul" durumunda değil; üretimde kullanılamaz.');
  if (lot.k3_skt && lot.k3_skt < today()) errors.push(`Son kullanma tarihi geçmiş (${lot.k3_skt}).`);
  if (!(miktar > 0)) errors.push('Kullanılan miktar girilmeli.');
  else if (!ucHane(miktar)) errors.push('Miktar en çok 3 ondalık olabilir.');
  if (miktar > stok + 1e-9) errors.push(`Lotta yeterli stok yok (kalan ${fmtNum(stok, 3)}).`);
  if (limitDk && toplamDk > limitDk) errors.push(`Out-time aşımı: toplam ${toplamDk} dk > izin verilen ${limitDk} dk. Lot HOLD; NCR açılmalı.`);
  else if (limitDk && toplamDk > limitDk * 0.8) warnings.push(`Out-time limitin %80'ini geçti (${toplamDk} / ${limitDk} dk).`);
  const ie = await get(SET.isemri, ie0.k3_isemriid);
  if (!ie.k3_g2onay || ie.k3_durum !== C(2)) errors.push('İş emri üretimde değil; malzeme kaydedilemez.');
  let satir: Satir | undefined; const gerekceIster: string[] = [];
  const mzId = ref(lot, 'k3_malzeme') ?? '', st = await loadStok([mzId], byId);
  if (miktar > 0) { const e = await ayirmaSiniri(ie.k3_isemriid, mzId, miktar, yuvarla(st.lotlar.filter(l => uygunLot(l, today())).reduce((a, l) => a + l.stok, 0))); if (e) errors.push(e); }
  if (ie.k3_bomkontrol) {
    const d = await isemriListesi(ie, byId);
    const l = st.lotlar.find(x => x.id === lot.k3_hmlotid);
    if (!l) errors.push('Lotun malzemesi okunamadı.');
    else {
      const r = tuketimKontrol({ satirlar: d.kopya, kullanilan: d.kullanilan, lot: l, lotlar: st.lotlar, miktar: miktar > 0 ? miktar : 0, operasyon: ref(op, 'k3_operasyon') ?? undefined, bugun: today() });
      satir = r.satir; errors.push(...r.engel); warnings.push(...r.uyari); gerekceIster.push(...r.gerekceIster);
    }
  }
  return { lot, malzeme, stok, toplamDk, limitDk, errors, warnings, satir, gerekceIster };
}

export async function consume(ie: Rec, op: Rec, chk: ConsumeCheck, miktar: number, dakika: number, who: string, gerekce = '') {
  if (chk.errors.length) throw new Error(chk.errors.join(' '));
  if (chk.gerekceIster.length && !gerekce.trim()) throw new Error(`${chk.gerekceIster.join(' ')} Kaydetmek için gerekçe yazın.`);
  const uyari = chk.gerekceIster.length ? `${chk.gerekceIster.join(' ')} Gerekçe: ${gerekce.trim()}` : '';
  const zaman = nowIso(), id = crypto.randomUUID(), lotId = chk.lot.k3_hmlotid;
  const hareket: Rec = {
    'k3_hmlot@odata.bind': bind(SET.hmlot, lotId), k3_tur: C(1), k3_miktar: -miktar, k3_zaman: zaman,
    'k3_isemri@odata.bind': bind(SET.isemri, ie.k3_isemriid), k3_dakika: Math.max(0, dakika), k3_aciklama: `${ie.k3_iseno} / ${op.k3_ad}${uyari ? ` · ${uyari}` : ''}`.slice(0, ACIKLAMA_MAX),
  };
  // Out-time önce yazılır: burada kesilirse lot olduğundan fazla beklemiş görünür (güvenli yön), stok ve kullanım kaydı değişmez.
  const sureVar = chk.toplamDk !== (chk.lot.k3_outtimedakika ?? 0);
  if (sureVar) await update(SET.hmlot, lotId, { k3_outtimedakika: chk.toplamDk });
  // Stok çıkışı ve kullanım kaydı tek istekte oluşur (iç içe kayıt): biri olmadan diğeri kalmaz.
  const kayit: Rec = {
    k3_tuketimid: id, k3_hmhareket: hareket,
    k3_ad: `${ie.k3_iseno} / ${chk.lot.k3_hmlotno}`, 'k3_isemri@odata.bind': bind(SET.isemri, ie.k3_isemriid),
    'k3_hmlot@odata.bind': bind(SET.hmlot, chk.lot.k3_hmlotid),
    'k3_isemriop@odata.bind': bind(SET.isemriop, op.k3_isemriopid), k3_miktar: miktar, k3_outtimetoplam: chk.toplamDk, k3_zaman: zaman, k3_operator: who,
    ...(uyari ? { k3_uyari: uyari.slice(0, 1000) } : {}), ...(chk.satir ? { 'k3_isemrimalzeme@odata.bind': bind(SET.isemrimalzeme, chk.satir.id) } : {}),
  };
  try { await create(SET.tuketim, kayit); }
  catch (e) {
    // Yanıt kaybolmuş olabilir: kayıt oluştuysa işlem tamamdır, yoksa out-time geri alınır.
    let olustu: boolean;
    try { olustu = (await list(SET.tuketim, { filter: `k3_tuketimid eq ${id}`, select: ['k3_tuketimid'], top: 1 })).length > 0; }
    catch { throw new Error('Bağlantı kesildi; kaydın yapılıp yapılmadığı doğrulanamadı. Yeniden kaydetmeden önce sayfayı yenileyip kullanılan lotlar listesine bakın.'); }
    if (olustu) return;
    if (sureVar) await update(SET.hmlot, lotId, { k3_outtimedakika: chk.lot.k3_outtimedakika ?? 0 }).catch(() => { throw new Error(`Malzeme kaydedilemedi ve ${chk.lot.k3_hmlotno} lotunun out-time süresi geri alınamadı; lotu kaliteye bildirin. ${(e as Error).message}`); });
    throw e;
  }
}

/**
 * Kür çevrimini kaydeder. `kapsam`: çevrime giren iş emirleri ve ürünleri; ilk eleman ana kayıt sahibi iş emridir.
 * Sapma veya rette kapsamdaki her iş emrine kendi NCR'ı açılır ve iş emri HOLD olur (her partinin NCR'ı ve kapanışı kendine aittir).
 */
export async function saveCycle(v: Rec, who: string, kapsam: Kapsam[]) {
  const { ie, op } = kapsam[0];
  const deger = kurHatasi({ hedef: v.sh, alt: v.sa, ust: v.su, sure: v.sure, bas: v.bas, bit: v.bit }, v.sonuc === C(1), new Date());
  if (deger) throw new Error(deger);
  const rec: Rec = {
    'k3_isemri@odata.bind': bind(SET.isemri, ie.k3_isemriid), 'k3_isemriop@odata.bind': bind(SET.isemriop, op.k3_isemriopid),
    k3_recete: v.recete, k3_kalip: v.kalip, k3_sicaklikhedef: v.sh, k3_sicaklikalt: v.sa, k3_sicaklikust: v.su, k3_surehedef: v.sure,
    k3_basinc: v.basinc, k3_vakum: v.vakum, k3_baslangic: v.bas || null, k3_bitis: v.bit || null, k3_daqdosya: v.daqdosya, k3_sonuc: v.sonuc, k3_sapma: v.sapma,
    [CEVRIM_SATIRLARI]: cevrimSatirlari(kapsam), // çevrim ve giren ürünler tek istekte oluşur
  };
  if (v.ekipman) rec['k3_ekipman@odata.bind'] = bind(SET.istasyon, v.ekipman);
  if (v.daq) rec['k3_daq@odata.bind'] = bind(SET.istasyon, v.daq);
  const uygunsuz = [C(2), C(3)].includes(v.sonuc);
  if (uygunsuz && !String(v.sapma ?? '').trim()) throw new Error('Sapma veya ret kararında sapmanın açıklaması yazılmalı.');
  const hata = await kapsamHatasi(kapsam);
  if (hata) throw new Error(hata);
  const cy = await create(SET.kurcevrimi, rec);
  if (!uygunsuz) return cy;
  const kodlar = (k: Kapsam) => k.urunler.map(u => u.k3_urunkodu as string), acilamayan: string[] = [];
  let anaNcr = '';
  for (const k of kapsam) {
    const diger = kapsam.filter(x => x !== k).map(x => `${x.ie.k3_iseno} (${kodlar(x).join(', ')})`).join('; ');
    try {
      const n = await openNcr({
        kaynak: C(1), sinif: v.sonuc === C(3) ? C(0) : undefined, kategori: C(6), kapsam: k.urunler.length >= (k.ie.k3_planlanan ?? 0) ? C(2) : C(1), isemriId: k.ie.k3_isemriid, isemriopId: k.op.k3_isemriopid, kurcevrimiId: cy.k3_kurcevrimiid,
        musteriId: ref(k.ie, 'k3_musteri'), parcano: `${k.ie.k3_parcano ?? ''} ${k.ie.k3_parcarev ?? ''}`.trim(), miktar: k.urunler.length, urunKodlar: kodlar(k), hold: true,
        ayirma: true, ayirmayeri: 'İş emri HOLD', gereksinim: `Kür reçetesi ${v.recete ?? ''}: ${v.sh ?? ''} °C (${v.sa ?? ''}–${v.su ?? ''}), ${v.sure ?? ''} dk, ${v.basinc ?? ''} bar`,
        bulgu: `${cy.k3_cyno ?? 'Kür çevrimi'} ${v.sonuc === C(3) ? 'proses reddedildi' : 'sapma'}: ${String(v.sapma).trim()}${diger ? `\nAynı çevrimdeki diğer iş emirleri: ${diger}`.slice(0, 2000) : ''}`,
      }, who);
      if (k === kapsam[0]) anaNcr = n.k3_ncrid;
    } catch (e) { acilamayan.push(`${k.ie.k3_iseno}: ${(e as Error).message}`); }
  }
  if (anaNcr && kapsam.length > 1) await update(SET.kurcevrimi, cy.k3_kurcevrimiid, { 'k3_ncr@odata.bind': bind(SET.ncr, anaNcr) });
  if (acilamayan.length) throw new Error(`${cy.k3_cyno} kaydedildi ama şu iş emirleri HOLD'a alınamadı; NCR'larını elle açın. ${acilamayan.join(' · ')}`);
  return cy;
}

export async function releaseHold(ie: Rec, gerekce: string, who: string) {
  const n = await holdNcrState(ie);
  if (n && !decided(n)) throw new Error(`${n.k3_ncrno} için MRB kararı (ve gerekiyorsa müşteri onayı) olmadan HOLD kaldırılamaz.`);
  if (!n && !gerekce.trim()) throw new Error('HOLD kaldırma için kalite kararı referansı yazılmalı.');
  await update(SET.isemri, ie.k3_isemriid, { k3_durum: C(2), k3_kalitenot: [ie.k3_kalitenot, `HOLD kaldırıldı${n ? ` (${n.k3_ncrno})` : ''}: ${gerekce || 'MRB kararı uygulandı'} (${who}, ${new Date().toLocaleString('tr-TR')})`].filter(Boolean).join('\n') });
  await setUrunDurum(ie.k3_isemriid, C(1), [C(2)]);
}

/** Section D: per product ID result; counts are derived, never typed twice. */
export async function closeWorkOrder(ie: Rec, ops: Rec[], urun: Rec[], sonuc: Record<string, number>, not: string, who: string, byId: Map<string, Rec>) {
  const acik = ops.filter(o => ![C(3), C(4)].includes(o.k3_durum));
  if (acik.length) throw new Error(`Tamamlanmamış adım var: ${acik.map(o => o.k3_ad).join(', ')}.`);
  const kk = ops.filter(o => o.k3_durum === C(3) && o._needKk && !o.k3_kkonay);
  if (kk.length) throw new Error(`KK onayı eksik: ${kk.map(o => o.k3_ad).join(', ')}.`);
  if (ie.k3_durum === C(3)) throw new Error('İş emri HOLD durumunda kapatılamaz.');
  const eksik = urun.filter(u => ![C(3), C(4), C(5)].includes(sonuc[u.k3_urunid]));
  if (!urun.length || eksik.length) throw new Error(`Her ürün ID için sonuç seçilmeli. Eksik: ${eksik.map(u => u.k3_urunkodu).join(', ')}`);
  if (urun.some(u => sonuc[u.k3_urunid] === C(3))) {
    const eksikMz = await tuketimEksigi(ie.k3_isemriid, ops, { tip: 'kapat' }, byId);
    if (eksikMz.length) throw new Error(`${LOT_YOK}: ${eksikMz.join(', ')}. Ürün serbest bırakılamaz; operatör ekranında ilgili adımda "Eksik lot kaydı ekle" ile kaydedin.`);
  }
  const gate = await closeChecks(ie, urun, sonuc);
  if (gate.length) throw new Error(gate.join(' '));
  const vals = urun.map(u => sonuc[u.k3_urunid]);
  await chunks(urun.map(u => [u.k3_urunid, sonuc[u.k3_urunid]] as const), ([id, v]) => update(SET.urun, id, { k3_durum: v }));
  const kabul = vals.filter(v => v === C(3)).length, hurda = vals.filter(v => v === C(5)).length;
  await update(SET.isemri, ie.k3_isemriid, {
    k3_uretilen: vals.length, k3_kabul: kabul, k3_red: vals.length - kabul, k3_hurda: hurda,
    k3_kalitenot: [ie.k3_kalitenot, not].filter(Boolean).join('\n'), k3_durum: C(4), k3_kapanis: nowIso(),
  });
  // Kapanan iş emri zaten stok tutmaz; kayıt yalnız geçmiş için kapatılır.
  await birak(ie.k3_isemriid, 'Üretim tamamlandı', who).catch(() => undefined);
}

/** Loads a work order with its operations (QC flag joined from the operation definition). */
export async function loadWorkOrder(id: string) {
  const [ie, ops, opdefs, tk, cy, mz] = await Promise.all([
    get(SET.isemri, id),
    list(SET.isemriop, { filter: `_k3_isemri_value eq ${id}`, orderBy: ['k3_sira asc'] }),
    list(SET.operasyon, {}),
    list(SET.tuketim, { filter: `_k3_isemri_value eq ${id}`, orderBy: ['k3_zaman asc'] }),
    cevrimlerOf(id),
    list(SET.isemrimalzeme, { filter: `_k3_isemri_value eq ${id}`, select: ['_k3_operasyon_value'] }),
  ]);
  const mzOp = new Set(mz.map(m => ref(m, 'k3_operasyon')).filter(Boolean)); // malzeme listesi bir adıma bağladıysa orada da lot kaydedilir
  const def = new Map(opdefs.map(o => [o.k3_operasyonid, o]));
  ops.forEach(o => { const d = def.get(ref(o, 'k3_operasyon') ?? ''); o._def = d; o._needKk = !!d?.k3_kkonay; o._kur = !!d?.k3_kur; o._mz = !!d?.k3_malzeme || mzOp.has(ref(o, 'k3_operasyon')); });
  return { ie, ops, tk, cy };
}
