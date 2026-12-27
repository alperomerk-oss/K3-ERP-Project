// Production rules (FR-MFG-001 r06, FR-MFG-001-01 r04 G2, FR-LOG-009/010 out-time and stock movements).
import { bind, C, create, fmtNum, get, list, listAll, nowIso, ref, SET, today, update, type Rec } from './data';
import { bomuIsEmrineAl, g2MalzemeHatalari, isemriIhtiyaci, yururlukteki } from './bomkural';
import { tuketimKontrol, ucHane, yuvarla, type Satir } from './ihtiyac';
import { loadStok } from './malzemekural';
import { approvedFai, closeChecks, decided, faiNeed, holdNcrState, openNcr } from './kalite';

export const G2_ITEMS = [
  { n: 4, t: 'Çizim, BOM, rota, iş talimatları ve müşteri özel şartları güncel', ref: 'K3-AKIS-002; FR-SAL-002-02' },
  { n: 5, t: 'Riskler, kritik özellikler, güvenlik ve FOD kontrolleri belirli', ref: 'FR-MFG-004; risk kaydı' },
  { n: 6, t: 'Tedarikçi ve dış proses onaylı; müşteri şartları satın almaya aktarıldı', ref: 'FR-QMS-005; satın alma PO' },
  { n: 7, t: 'Malzeme kabulü, CoC, lot, raf ömrü ve out-time yeterli', ref: 'FR-QMS-006; depo kaydı' },
  { n: 8, t: 'Kalıp, bakım, ortam, yetkin personel ve ölçüm cihazları uygun', ref: 'FR-FAC-001; FR-QUA-001-01; yetki' },
  { n: 9, t: 'Özel proses validasyonu, muayene planı, FAI ve müşteri kapıları belirlendi', ref: 'FR-MFG-005; kontrol planı' },
];
export type G2State = Record<number, { d: 'T' | 'B' | 'UD'; k: string }>;
export const parseG2 = (s?: string): G2State => { try { return s ? JSON.parse(s) : {}; } catch { return {}; } };
export const g2Missing = (g: G2State) => G2_ITEMS.filter(i => { const x = g[i.n]; return !x || x.d === 'B' || !x.k?.trim(); });

const chunks = async <T,>(xs: T[], f: (x: T) => Promise<unknown>, n = 8) => { for (let i = 0; i < xs.length; i += n) await Promise.all(xs.slice(i, i + n).map(f)); };
const minutes = (a?: string, b?: string) => (a && b ? Math.max(0, Math.round((+new Date(b) - +new Date(a)) / 60000)) : 0);

export async function urunlerOf(isemriId: string) {
  return list(SET.urun, { filter: `_k3_isemri_value eq ${isemriId}`, orderBy: ['k3_urunkodu asc'], select: ['k3_urunid', 'k3_urunkodu', 'k3_durum', 'k3_lot', 'k3_adet'] });
}
async function setUrunDurum(isemriId: string, durum: number, onlyFrom?: number[]) {
  const us = await urunlerOf(isemriId);
  await chunks(us.filter(u => !onlyFrom || onlyFrom.includes(u.k3_durum)), u => update(SET.urun, u.k3_urunid, { k3_durum: durum }));
}

/** Opens a work order for one order line, copies the route into operations and attaches the line's product IDs. */
export async function createWorkOrder(p: {
  sk: Rec; sip: Rec; rotaId: string; steps: { adim: Rec; op: Rec; dahil: boolean }[];
  parcaadi: string; tur: number; plabas: string; plabit: string; talimat: string;
}, byId: Map<string, Rec>) {
  const existing = await list(SET.isemri, { filter: `_k3_sipariskalemi_value eq ${p.sk.k3_sipariskalemiid} and k3_durum ne ${C(6)}`, top: 1, select: ['k3_iseno'] });
  if (existing.length) throw new Error(`Bu sipariş kalemi için zaten ${existing[0].k3_iseno} iş emri var.`);
  const ie = await create(SET.isemri, {
    'k3_siparis@odata.bind': bind(SET.siparis, p.sip.k3_siparisid),
    'k3_sipariskalemi@odata.bind': bind(SET.sipariskalemi, p.sk.k3_sipariskalemiid),
    'k3_musteri@odata.bind': bind(SET.musteri, ref(p.sip, 'k3_musteri')!),
    'k3_rota@odata.bind': bind(SET.rota, p.rotaId),
    k3_revizyon: 0, k3_parcano: p.sk.k3_musteriparcano ?? '', k3_parcarev: p.sk.k3_teknikresimrev ?? '', k3_parcaadi: p.parcaadi,
    k3_planlanan: p.sk.k3_miktar, k3_tur: p.tur, k3_plabas: p.plabas || null, k3_plabit: p.plabit || null,
    k3_durum: C(0), k3_talimat: p.talimat, k3_g2onay: false, k3_g2kontrol: '{}', k3_bomkontrol: true,
  });
  const id = ie.k3_isemriid as string;
  // G3: FAI requirement for this part number / revision (prototypes always)
  const fn = await faiNeed(p.sk.k3_musteriparcano, p.sk.k3_teknikresimrev);
  const fa = fn.need ? undefined : await approvedFai(p.sk.k3_musteriparcano, p.sk.k3_teknikresimrev);
  await update(SET.isemri, id, { k3_faigerekli: fn.need || p.tur === C(2), ...(fa ? { 'k3_fai@odata.bind': bind(SET.fai, fa.k3_faiid) } : {}) });
  await chunks(p.steps, s => create(SET.isemriop, {
    k3_ad: s.op.k3_ad, 'k3_isemri@odata.bind': bind(SET.isemri, id), 'k3_operasyon@odata.bind': bind(SET.operasyon, s.op.k3_operasyonid),
    k3_sira: s.adim.k3_sira, k3_wi: s.op.k3_wi ?? '', k3_durum: s.dahil ? C(0) : C(4), k3_kkonay: false,
    k3_gozlem: s.dahil ? '' : 'Bu iş emrinde uygulanmıyor (planlamada çıkarıldı).',
  }));
  const us = await list(SET.urun, { filter: `_k3_sipariskalemi_value eq ${p.sk.k3_sipariskalemiid}`, select: ['k3_urunid'] });
  await chunks(us, u => update(SET.urun, u.k3_urunid, { 'k3_isemri@odata.bind': bind(SET.isemri, id), k3_durum: C(0) }));
  // Yürürlükteki malzeme listesi iş emrine kopyalanır. Olmazsa iş emri yine açılır: ekran "BOM'u iş emrine al" ister, G2 verilmez.
  try { if (await yururlukteki(ref(p.sip, 'k3_musteri')!, p.sk.k3_musteriparcano, p.sk.k3_teknikresimrev)) await bomuIsEmrineAl(id, byId); } catch { /* k3_bom boş kalır */ }
  return id;
}

export async function saveG2(ie: Rec, g: G2State) { await update(SET.isemri, ie.k3_isemriid, { k3_g2kontrol: JSON.stringify(g) }); }

export async function approveG2(ie0: Rec, g: G2State, who: string, byId: Map<string, Rec>) {
  const ie = await get(SET.isemri, ie0.k3_isemriid);
  if (ie.k3_g2onay || ie.k3_durum !== C(0)) throw new Error('İş emri taslak değil; G2 yeniden verilemez. Sayfayı yenileyin.');
  const sip = await get(SET.siparis, ref(ie, 'k3_siparis')!, ['k3_g1onay', 'k3_siparisno']);
  if (!sip.k3_g1onay) throw new Error(`Sipariş ${sip.k3_siparisno} için G1 sözleşme onayı verilmemiş. G2 verilemez.`);
  const miss = g2Missing(g);
  if (miss.length) throw new Error(`G2 için eksik kontrol: ${miss.map(m => m.n).join(', ')}. "Tamam" için kanıt, "UD" için gerekçe yazılmalı.`);
  const mz = await g2MalzemeHatalari(ie, byId);
  if (mz.length) throw new Error(mz.join(' '));
  await update(SET.isemri, ie.k3_isemriid, { k3_g2kontrol: JSON.stringify(g), k3_g2onay: true, k3_g2zaman: nowIso(), k3_g2onaylayan: who, k3_durum: C(1) });
  await update(SET.siparis, ref(ie, 'k3_siparis')!, { k3_durum: C(2) });
}

/** A step may start only after every earlier step requiring QC sign-off has it (hold point). */
export function blockingHold(ops: Rec[], op: Rec) {
  return ops.find(o => o.k3_sira < op.k3_sira && o.k3_durum === C(3) && o._needKk && !o.k3_kkonay);
}

export async function startOp(ie: Rec, op: Rec, ops: Rec[], istasyon: Rec | undefined, who: string) {
  if (!ie.k3_g2onay) throw new Error('G2 üretime izin verilmeden operasyon başlatılamaz.');
  if (ie.k3_durum === C(3)) throw new Error('İş emri HOLD durumunda. Önce kalite kararı gerekir.');
  if (![C(1), C(2)].includes(ie.k3_durum)) throw new Error('İş emri üretime açık değil.');
  const hold = blockingHold(ops, op);
  if (hold) throw new Error(`Adım ${hold.k3_sira / 10} (${hold.k3_ad}) KK onayı bekliyor. Onaysız sonraki adıma geçilemez.`);
  if (istasyon?.k3_kalibrasyonbitis && istasyon.k3_kalibrasyonbitis < today()) throw new Error(`${istasyon.k3_kod} kalibrasyon / doğrulama süresi geçmiş. Bu ekipman kullanılamaz.`);
  await update(SET.isemriop, op.k3_isemriopid, {
    k3_durum: C(1), k3_baslangic: op.k3_baslangic ?? nowIso(), k3_operator: who,
    ...(istasyon ? { 'k3_istasyon@odata.bind': bind(SET.istasyon, istasyon.k3_istasyonid) } : {}),
  });
  if (ie.k3_durum === C(1)) { await update(SET.isemri, ie.k3_isemriid, { k3_durum: C(2) }); await setUrunDurum(ie.k3_isemriid, C(1), [C(0)]); }
}

export async function finishOp(op: Rec, gozlem: string, isKur: boolean) {
  if (isKur) {
    const cy = await list(SET.kurcevrimi, { filter: `_k3_isemriop_value eq ${op.k3_isemriopid}`, select: ['k3_sonuc'] });
    if (!cy.length) throw new Error('Kür operasyonu için önce kür çevrimi (C1–C2) kaydedilmeli.');
    if (cy.some(c => c.k3_sonuc === C(0))) throw new Error('Kür çevrimi kararı verilmemiş (Değerlendirmede).');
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
  if (ie.k3_bomkontrol) {
    const mzId = ref(lot, 'k3_malzeme') ?? '';
    const [d, st] = await Promise.all([isemriIhtiyaci(ie, byId), loadStok([mzId], byId)]);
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

export async function saveCycle(ie: Rec, op: Rec, v: Rec, who: string) {
  const rec: Rec = {
    'k3_isemri@odata.bind': bind(SET.isemri, ie.k3_isemriid), 'k3_isemriop@odata.bind': bind(SET.isemriop, op.k3_isemriopid),
    k3_recete: v.recete, k3_kalip: v.kalip, k3_sicaklikhedef: v.sh, k3_sicaklikalt: v.sa, k3_sicaklikust: v.su, k3_surehedef: v.sure,
    k3_basinc: v.basinc, k3_vakum: v.vakum, k3_baslangic: v.bas || null, k3_bitis: v.bit || null, k3_daqdosya: v.daqdosya, k3_sonuc: v.sonuc, k3_sapma: v.sapma,
  };
  if (v.ekipman) rec['k3_ekipman@odata.bind'] = bind(SET.istasyon, v.ekipman);
  if (v.daq) rec['k3_daq@odata.bind'] = bind(SET.istasyon, v.daq);
  if ([C(2), C(3)].includes(v.sonuc) && !String(v.sapma ?? '').trim()) throw new Error('Sapma veya ret kararında sapmanın açıklaması yazılmalı.');
  const cy = await create(SET.kurcevrimi, rec);
  if ([C(2), C(3)].includes(v.sonuc)) {
    // deviation: NCR opens automatically and puts the work order on HOLD (products segregated)
    await openNcr({
      kaynak: C(1), sinif: v.sonuc === C(3) ? C(0) : undefined, kategori: C(6), kapsam: C(2), isemriId: ie.k3_isemriid, isemriopId: op.k3_isemriopid, kurcevrimiId: cy.k3_kurcevrimiid,
      musteriId: ref(ie, 'k3_musteri'), parcano: `${ie.k3_parcano ?? ''} ${ie.k3_parcarev ?? ''}`.trim(), miktar: ie.k3_planlanan, hold: true,
      ayirma: true, ayirmayeri: 'İş emri HOLD', gereksinim: `Kür reçetesi ${v.recete ?? ''}: ${v.sh ?? ''} °C (${v.sa ?? ''}–${v.su ?? ''}), ${v.sure ?? ''} dk, ${v.basinc ?? ''} bar`,
      bulgu: `${cy.k3_cyno ?? 'Kür çevrimi'} ${v.sonuc === C(3) ? 'proses reddedildi' : 'sapma'}: ${String(v.sapma).trim()}`,
    }, who);
  }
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
export async function closeWorkOrder(ie: Rec, ops: Rec[], urun: Rec[], sonuc: Record<string, number>, not: string) {
  const acik = ops.filter(o => ![C(3), C(4)].includes(o.k3_durum));
  if (acik.length) throw new Error(`Tamamlanmamış adım var: ${acik.map(o => o.k3_ad).join(', ')}.`);
  const kk = ops.filter(o => o.k3_durum === C(3) && o._needKk && !o.k3_kkonay);
  if (kk.length) throw new Error(`KK onayı eksik: ${kk.map(o => o.k3_ad).join(', ')}.`);
  if (ie.k3_durum === C(3)) throw new Error('İş emri HOLD durumunda kapatılamaz.');
  const eksik = urun.filter(u => ![C(3), C(4), C(5)].includes(sonuc[u.k3_urunid]));
  if (!urun.length || eksik.length) throw new Error(`Her ürün ID için sonuç seçilmeli. Eksik: ${eksik.map(u => u.k3_urunkodu).join(', ')}`);
  const gate = await closeChecks(ie, urun, sonuc);
  if (gate.length) throw new Error(gate.join(' '));
  const vals = urun.map(u => sonuc[u.k3_urunid]);
  await chunks(urun.map(u => [u.k3_urunid, sonuc[u.k3_urunid]] as const), ([id, v]) => update(SET.urun, id, { k3_durum: v }));
  const kabul = vals.filter(v => v === C(3)).length, hurda = vals.filter(v => v === C(5)).length;
  await update(SET.isemri, ie.k3_isemriid, {
    k3_uretilen: vals.length, k3_kabul: kabul, k3_red: vals.length - kabul, k3_hurda: hurda,
    k3_kalitenot: [ie.k3_kalitenot, not].filter(Boolean).join('\n'), k3_durum: C(4), k3_kapanis: nowIso(),
  });
}

/** Loads a work order with its operations (QC flag joined from the operation definition). */
export async function loadWorkOrder(id: string) {
  const [ie, ops, opdefs, tk, cy] = await Promise.all([
    get(SET.isemri, id),
    list(SET.isemriop, { filter: `_k3_isemri_value eq ${id}`, orderBy: ['k3_sira asc'] }),
    list(SET.operasyon, {}),
    list(SET.tuketim, { filter: `_k3_isemri_value eq ${id}`, orderBy: ['k3_zaman asc'] }),
    list(SET.kurcevrimi, { filter: `_k3_isemri_value eq ${id}`, orderBy: ['createdon asc'] }),
  ]);
  const def = new Map(opdefs.map(o => [o.k3_operasyonid, o]));
  ops.forEach(o => { const d = def.get(ref(o, 'k3_operasyon') ?? ''); o._def = d; o._needKk = !!d?.k3_kkonay; o._kur = !!d?.k3_kur; o._mz = !!d?.k3_malzeme; });
  return { ie, ops, tk, cy };
}
