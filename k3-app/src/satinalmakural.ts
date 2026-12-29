// Satın alma talebi (SAT) → satın alma siparişi (SA) kuralları. QP-PUR-002 r05 §6 (talep), §7 (PO içeriği, flowdown), §8 (onay), §11 (acil).
// SA tabloları mevcut (mal kabul okur); burada SA'yı oluşturan, onaylatan ve tedarikçiye gönderen akış var.
// Mal kabul yalnız Gönderildi / Teyit alındı / Kısmi teslim SA'yı teslim alır: onaysız SA teslim alınamaz.
import { bind, C, create, fmtDate, fmtNum, get, label, list, nowIso, PARA, ref, SET, today, update, BIRIM, type Rec } from './data';
import { g1Sart } from './g1kural';
import { saDurumu, saKalan, sayi, sayiOku, sayiYaz, ucHane, yuvarla } from './ihtiyac';
import type { PlanSatir } from './isler';
import { listByIds } from './malzemekural';
import { buildChain, BT, done, loadRules, log, MAIL_RE, onayla, parseChain, type Kullanici } from './onay';

export const SD = { taslak: C(0), onayda: C(1), onayli: C(2), ret: C(3), kismi: C(4), tam: C(5), iptal: C(6) };
export const PD = { taslak: C(0), gonderildi: C(1), teyit: C(2), kismi: C(3), tamam: C(4), iptal: C(5), onayda: C(6), onayli: C(7) };
/** Ara toplam ve kayıt için; kaydetmeden önce alanlar `sayiOku` ile denetlenir. */
export const num = (s: string) => sayi(s) || 0;
const OTL_ONAYLI = C(0); // tedarikci.k3_onaydurumu: Onaylı

// ================================================================ SAT
export type Flow = { coc: boolean; coa: boolean; sds: boolean; rafomru: string; ozel: string };
export type SatLine = { id?: string; satir: number; malzeme: string; tanim: string; sartname: string; miktar: string; birimi?: number; ihtiyac: string; tedarikci: string; tedteklif: string; tedtekliftarih: string; sipariskalemi: string; kritik: boolean; flow: Flow; saedilen?: number; /** "Önerilen tedarikçi var" kutusu; kayda yazılmaz. */ tedVar?: boolean };
export type SatForm = { talepeden: string; birim: string; tarih: string; kaynak?: number; siparis: string; isemri: string; gerekce: string; acil: boolean; lines: SatLine[] };

export const emptyFlow = (): Flow => ({ coc: true, coa: false, sds: false, rafomru: '', ozel: '' });
/** Malzeme kartından flowdown önerisi: raf ömrü zorunluysa asgari kalan raf ömrü, soğuk zincirde taşıma şartı. */
export function flowFor(mz?: Rec): Flow {
  const f = emptyFlow();
  if (!mz) return f;
  if (mz.k3_rafomruzorunlu) { f.coa = true; f.rafomru = 'Teslimde kalan raf ömrü ≥ %80'; }
  if (mz.k3_depolamasarti === C(0) || mz.k3_depolamasarti === C(1)) f.ozel = 'Soğuk zincir: taşıma sıcaklık kaydı (data logger) ile teslim';
  if (mz.k3_depolamasarti === C(3)) { f.sds = true; f.coa = true; }
  return f;
}
export const flowText = (f: Flow) => [f.coc && 'CoC', f.coa && 'CoA', f.sds && 'SDS', f.rafomru, f.ozel].filter(Boolean).join(' · ');
export const parseFlow = (s?: string): Flow => { try { return { ...emptyFlow(), ...(s ? JSON.parse(s) : {}) }; } catch { return emptyFlow(); } };
export const newLine = (prev?: SatLine): SatLine => prev
  ? { ...prev, id: undefined, satir: prev.satir + 10, saedilen: 0, flow: { ...prev.flow } }
  : { satir: 10, malzeme: '', tanim: '', sartname: '', miktar: '', birimi: undefined, ihtiyac: '', tedarikci: '', tedteklif: '', tedtekliftarih: '', sipariskalemi: '', kritik: false, flow: emptyFlow() };
export const emptySat = (who: string): SatForm => ({ talepeden: who, birim: '', tarih: today(), kaynak: undefined, siparis: '', isemri: '', gerekce: '', acil: false, lines: [newLine()] });

export function toSatForm(s: Rec, ks: Rec[]): SatForm {
  return {
    talepeden: s.k3_talepeden ?? '', birim: s.k3_birim ?? '', tarih: s.k3_tarih ?? '', kaynak: s.k3_kaynak ?? undefined, siparis: ref(s, 'k3_siparis') ?? '', isemri: ref(s, 'k3_isemri') ?? '', gerekce: s.k3_gerekce ?? '', acil: !!s.k3_acil,
    lines: ks.map(k => ({ id: k.k3_satkalemiid, satir: k.k3_satir, malzeme: ref(k, 'k3_malzeme') ?? '', tanim: k.k3_tanim ?? '', sartname: k.k3_sartname ?? '', miktar: sayiYaz(k.k3_miktar), birimi: k.k3_birimi ?? undefined,
      ihtiyac: k.k3_ihtiyactarihi ?? '', tedarikci: ref(k, 'k3_onerilentedarikci') ?? '', tedteklif: k.k3_tedteklifno ?? '', tedtekliftarih: k.k3_tedtekliftarihi ?? '', sipariskalemi: ref(k, 'k3_sipariskalemi') ?? '', kritik: !!k.k3_kritik, flow: parseFlow(k.k3_flowdown), saedilen: k.k3_saedilen ?? 0 })),
  };
}

/** Taslak kaydı: yalnız okunamayan sayı ve tekrar eden satır no engellenir; eksik alan engellemez. */
function checkTaslak(f: SatForm) {
  if (!f.lines.length) throw new Error('En az bir kalem ekleyin.');
  const seen = new Set<number>();
  for (const l of f.lines) {
    const p = `Satır ${l.satir}`;
    if (seen.has(l.satir)) throw new Error(`${p}: satır no tekrar ediyor.`); seen.add(l.satir);
    sayiOku(l.miktar, `${p} miktarı`);
    if (num(l.miktar) > 0 && !ucHane(num(l.miktar))) throw new Error(`${p}: miktar en çok 3 ondalık olabilir.`);
  }
}
/** Onaya göndermek için eksikler (hepsi birden). QP-PUR-002 §6: tanım, miktar/birim, teslim tarihi, teknik spesifikasyon, talep eden birim. Önerilen tedarikçi OTL'de onaylı olmalı (acil alım hariç). Alan adları ekrandaki etiketlerle aynı yazılır (alan.ts). */
export function satEksik(f: SatForm, byId: Map<string, Rec>): { eksik: string[]; warn: string[] } {
  const warn: string[] = [], e: string[] = [];
  if (!f.talepeden.trim()) e.push('talep eden zorunlu');
  if (!f.birim.trim()) e.push('talep eden birim zorunlu');
  if (f.kaynak == null) e.push('talep kaynağı zorunlu');
  if (f.kaynak === C(0) && !f.siparis) e.push('ilgili müşteri siparişi zorunlu');
  if (f.kaynak === C(1) && !f.isemri) e.push('ilgili iş emri zorunlu');
  if (!f.lines.length) e.push('en az bir kalem ekleyin');
  for (const l of f.lines) {
    const p = `satır ${l.satir}`, m = byId.get(l.malzeme);
    if (!l.malzeme) e.push(`${p}: malzeme zorunlu`);
    if (!l.id && m?.k3_pasif) e.push(`${p}: malzeme pasif (${m.k3_ad})`);
    if (num(l.miktar) <= 0) e.push(`${p}: miktar zorunlu`);
    if (l.birimi == null) e.push(`${p}: birim zorunlu`);
    if (!l.ihtiyac) e.push(`${p}: ihtiyaç tarihi zorunlu`);
    if (!l.sartname.trim()) e.push(`${p}: şartname / spesifikasyon rev zorunlu`);
    if (l.tedVar && !l.tedarikci) e.push(`${p}: önerilen tedarikçi seçilmeli (yoksa "Önerilen tedarikçi var" işaretini kaldırın)`);
    else if (l.tedteklif.trim() && !l.tedarikci) e.push(`${p}: önerilen tedarikçi zorunlu (teklif no yazılmış)`);
    const t = l.tedarikci ? byId.get(l.tedarikci) : undefined;
    if (t && t.k3_onaydurumu !== OTL_ONAYLI) {
      if (!f.acil) e.push(`${p}: önerilen tedarikçi ${t.k3_ad} OTL'de onaylı değil (yalnız acil alımda olur, QP-PUR-002 §11)`);
      else warn.push(`Satır ${l.satir}: OTL dışı tedarikçi (acil alım) — 30 gün içinde QP-PUR-001 sürecine alınmalı.`);
    }
    if (m?.k3_rafomruzorunlu && !l.flow.rafomru.trim()) e.push(`${p}: asgari kalan raf ömrü zorunlu`);
  }
  return { eksik: e, warn };
}
export function checkSat(f: SatForm, byId: Map<string, Rec>): string[] {
  checkTaslak(f);
  const { eksik, warn } = satEksik(f, byId);
  if (eksik.length) throw new Error('Onaya göndermeden önce tamamlayın: ' + eksik.join('; '));
  return warn;
}

/** Boş bırakılan bağ, var olan satırda temizlenir. */
const bag = (kol: string, set: Parameters<typeof bind>[0], id: string, varolan: boolean): Rec => (id ? { [`${kol}@odata.bind`]: bind(set, id) } : varolan ? { [`${kol}@odata.bind`]: null } : {});
const lineBody = (l: SatLine, satno: string) => ({
  k3_ad: `${satno} / ${l.satir}`, k3_satir: l.satir, k3_tanim: l.tanim.trim() || null, k3_sartname: l.sartname.trim() || null, k3_miktar: num(l.miktar) > 0 ? num(l.miktar) : null, k3_birimi: l.birimi ?? null, // 0 = silinmiş satır, null = henüz yazılmamış
  k3_tedteklifno: l.tedteklif.trim() || null, k3_tedtekliftarihi: l.tedtekliftarih || null,
  k3_ihtiyactarihi: l.ihtiyac || null, k3_kritik: l.kritik, k3_flowdown: JSON.stringify(l.flow),
  ...bag('k3_malzeme', SET.malzeme, l.malzeme, !!l.id), ...bag('k3_onerilentedarikci', SET.tedarikci, l.tedarikci, !!l.id), ...bag('k3_sipariskalemi', SET.sipariskalemi, l.sipariskalemi, !!l.id),
});
/** İhtiyaç tablosundaki eksikleri talep satırlarına çevirir. */
/** `alinacak`: eksiğin henüz hiçbir talepte veya siparişte olmayan kısmı; yoksa eksiğin tamamı alınır. */
export function eksikSatirlari(satirlar0: { malzeme: string; eksik: number; alinacak?: number; kritik: boolean }[], tarih: string | undefined, byId: Map<string, Rec>): SatLine[] {
  const t = !tarih || tarih < today() ? today() : tarih;
  const m0 = new Map<string, { malzeme: string; eksik: number; kritik: boolean }>(); // aynı malzeme tek talep satırı olur
  const satirlar = satirlar0.map(s => ({ ...s, eksik: s.alinacak ?? s.eksik }));
  satirlar.filter(s => s.eksik > 0).forEach(s => { const x = m0.get(s.malzeme); m0.set(s.malzeme, { malzeme: s.malzeme, eksik: yuvarla((x?.eksik ?? 0) + s.eksik), kritik: s.kritik || !!x?.kritik }); });
  return [...m0.values()].map((s, i) => { const m = byId.get(s.malzeme);
    return { ...newLine(), satir: (i + 1) * 10, malzeme: s.malzeme, tanim: m?.k3_ad ?? '', sartname: m?.k3_sartname ?? '', miktar: sayiYaz(s.eksik), birimi: m?.k3_birim ?? undefined, ihtiyac: t, kritik: s.kritik, flow: flowFor(m) }; });
}
/** Malzeme planındaki öneriden talep: kaynak, gerekçe ve satırlar. Bütün ihtiyaç tek siparişinse sipariş (ve tek satırınınsa kalem) bağlanır; değilse döküm gerekçeye yazılır (QP-PUR-002: talepte sipariş/iş emri bağlantısı). */
export function oneriTalebi(sec: PlanSatir[], byId: Map<string, Rec>): Pick<SatForm, 'kaynak' | 'siparis' | 'gerekce' | 'lines'> {
  const alan = sec.map(s => s.isler.filter(x => x.satir.alinacak > 0)), hepsi = alan.flat().map(x => x.is);
  const sips = [...new Set(hepsi.map(i => i.siparis))], tek = !hepsi.some(i => i.min) && sips.length === 1 ? sips[0] : undefined;
  return { kaynak: tek ? C(0) : hepsi.every(i => i.min) ? C(2) : C(6), siparis: tek ?? '',
    gerekce: ['Malzeme planı önerisi.', ...sec.map((s, i) => { const m = byId.get(s.malzeme); return `${m?.k3_ad} (${label(BIRIM, m?.k3_birim)}): ${alan[i].map(x => `${x.is.ad} ${fmtNum(x.satir.alinacak, 3)}`).join('; ')}.`; })].join('\n'),
    lines: sec.flatMap((s, i) => eksikSatirlari([{ malzeme: s.malzeme, eksik: s.oneri, kritik: s.kritik }], s.tarih, byId).map(l => { const k = [...new Set(alan[i].map(x => x.is.kalem))];
      return { ...l, satir: (i + 1) * 10, ihtiyac: s.tarih ?? '', sipariskalemi: tek && k.length === 1 ? k[0] ?? '' : '' }; })) };
}
export async function saveSat(existing: Rec | undefined, f: SatForm, removed: string[], who: string): Promise<{ id: string; no: string }> {
  checkTaslak(f);
  const ieId = f.kaynak === C(1) ? f.isemri : ''; // bağ yalnız kaynak "İş emri" iken tutulur
  await g1Kontrol(f.siparis, ieId);
  const head = { k3_talepeden: f.talepeden.trim() || null, k3_birim: f.birim.trim() || null, k3_tarih: f.tarih || today(), k3_kaynak: f.kaynak ?? null, k3_gerekce: f.gerekce.trim() || null, k3_acil: f.acil,
    ...(f.siparis ? { 'k3_siparis@odata.bind': bind(SET.siparis, f.siparis) } : {}), ...(ieId ? { 'k3_isemri@odata.bind': bind(SET.isemri, ieId) } : {}) };
  let s: Rec;
  if (existing) {
    if (existing.k3_durum !== SD.taslak) throw new Error('Yalnız taslak talep düzenlenir.');
    await update(SET.sat, existing.k3_satid, { ...head, ...(!f.siparis && ref(existing, 'k3_siparis') ? { 'k3_siparis@odata.bind': null } : {}), ...(!ieId && ref(existing, 'k3_isemri') ? { 'k3_isemri@odata.bind': null } : {}), k3_gecmis: log(existing, who, `Talep güncellendi (${f.lines.length} kalem).`) });
    s = existing;
  } else {
    const c = await create(SET.sat, { ...head, k3_durum: SD.taslak, k3_gecmis: log(undefined, who, `Talep açıldı (${f.lines.length} kalem).${f.acil ? ' ACİL ALIM.' : ''}`) });
    s = await get(SET.sat, c.k3_satid);
  }
  for (const id of removed) await update(SET.satkalemi, id, { k3_miktar: 0, k3_ad: `${s.k3_satno} / silindi` }).catch(() => undefined);
  for (const l of f.lines) {
    if (l.id) await update(SET.satkalemi, l.id, lineBody(l, s.k3_satno));
    else await create(SET.satkalemi, { ...lineBody(l, s.k3_satno), k3_saedilen: 0, 'k3_sat@odata.bind': bind(SET.sat, s.k3_satid) });
  }
  return { id: s.k3_satid, no: s.k3_satno };
}
export const loadSat = async (id: string) => {
  const s = await get(SET.sat, id);
  const ks = (await list(SET.satkalemi, { filter: `_k3_sat_value eq ${id}`, orderBy: ['k3_satir asc'] })).filter(k => k.k3_miktar !== 0);
  return { s, ks };
};

/** Siparişe (doğrudan ya da iş emri üzerinden) bağlı talep G1'den önce açılamaz. */
async function g1Kontrol(siparis?: string, isemri?: string) {
  const s = siparis || (isemri ? ref(await get(SET.isemri, isemri, ['_k3_siparis_value']), 'k3_siparis') : undefined);
  if (s) await g1Sart(s);
}
export async function submitSat(s: Rec, ks: Rec[], byId: Map<string, Rec>, u: Kullanici) {
  if (s.k3_durum !== SD.taslak) throw new Error('Yalnız taslak talep onaya gönderilir.');
  const warn = checkSat(toSatForm(s, ks), byId);
  await g1Kontrol(ref(s, 'k3_siparis'), ref(s, 'k3_isemri'));
  const chain = buildChain(await loadRules(BT.sat), { acil: !!s.k3_acil, kritik: ks.some(k => k.k3_kritik) });
  await update(SET.sat, s.k3_satid, { k3_durum: SD.onayda, k3_onayzinciri: JSON.stringify(chain), k3_gecmis: log(s, u.name, [`Onaya gönderildi (${chain.map(a => a.rol).join(' → ')}).`, ...warn].join(' ')) });
  return chain;
}
export async function approveSat(s: Rec, u: Kullanici, adminGerekce?: string) {
  if (s.k3_durum !== SD.onayda) throw new Error('Talep onay beklemiyor.');
  const r = await onayla(parseChain(s.k3_onayzinciri), u, s.k3_talepeden, adminGerekce);
  await update(SET.sat, s.k3_satid, { k3_onayzinciri: JSON.stringify(r.chain), ...(r.tamam ? { k3_durum: SD.onayli, k3_onaylayan: u.name, k3_onayzamani: nowIso() } : {}),
    k3_gecmis: log(s, u.name, `${r.yazi}${r.tamam ? ' Talep onaylandı; SA\'ya dönüştürülebilir.' : ''}${r.warn ? ' ' + r.warn : ''}`) });
  return r;
}
/** iade: Taslak'a döner (düzeltilip yeniden gönderilir); ret: Reddedildi (kapanır). */
export async function returnSat(s: Rec, note: string, reddet: boolean, who: string) {
  if (s.k3_durum !== SD.onayda) throw new Error('Talep onay beklemiyor.');
  if (!note.trim()) throw new Error(`${reddet ? 'Ret' : 'İade'} gerekçesi zorunlu.`);
  await update(SET.sat, s.k3_satid, { k3_durum: reddet ? SD.ret : SD.taslak, ...(reddet ? {} : { k3_onayzinciri: null }), k3_gecmis: log(s, who, `${reddet ? 'Reddedildi' : 'Düzeltmeye iade edildi'}: ${note.trim()}`) });
}
export async function cancelSat(s: Rec, ks: Rec[], note: string, who: string) {
  if (![SD.taslak, SD.onayli, SD.onayda].includes(s.k3_durum)) throw new Error('Bu durumdaki talep iptal edilemez.');
  if (ks.some(k => (k.k3_saedilen ?? 0) > 0)) throw new Error('SA\'ya aktarılmış kalem var; önce ilgili SA iptal edilmeli.');
  if (!note.trim()) throw new Error('İptal gerekçesi zorunlu.');
  await update(SET.sat, s.k3_satid, { k3_durum: SD.iptal, k3_gecmis: log(s, who, `İptal edildi: ${note.trim()}`) });
}

// ================================================================ SAT → SA
export const remaining = (k: Rec) => Math.max(0, (k.k3_miktar ?? 0) - (k.k3_saedilen ?? 0));
/** Onaylı (veya kısmen dönüşmüş) taleplerin açık kalemleri. */
export async function openSatLines(): Promise<{ sats: Map<string, Rec>; lines: Rec[] }> {
  const sats = await list(SET.sat, { filter: `k3_durum eq ${SD.onayli} or k3_durum eq ${SD.kismi}`, top: 1000 });
  if (!sats.length) return { sats: new Map(), lines: [] };
  const ks = await list(SET.satkalemi, { filter: sats.map(s => `_k3_sat_value eq ${s.k3_satid}`).join(' or '), orderBy: ['k3_satir asc'], top: 5000 });
  return { sats: new Map(sats.map(s => [s.k3_satid, s])), lines: ks.filter(k => remaining(k) > 0) };
}
async function refreshSatStatus(satId: string, who: string, text: string) {
  const s = await get(SET.sat, satId);
  const ks = (await list(SET.satkalemi, { filter: `_k3_sat_value eq ${satId}` })).filter(k => (k.k3_miktar ?? 0) > 0);
  const any = ks.some(k => (k.k3_saedilen ?? 0) > 0), all = ks.every(k => remaining(k) <= 0);
  const durum = all ? SD.tam : any ? SD.kismi : SD.onayli;
  await update(SET.sat, satId, { k3_durum: durum, k3_gecmis: log(s, who, text) });
}

export const FLOW_ROWS = [
  'Malzeme spesifikasyonu / üretici / onaylı alternatif',
  'CoC / CoA / SDS / test raporu gereksinimi',
  'Lot tanımı / kalan raf ömrü / taşıma ve depolama',
  'Kalite kabul kriterleri / uygunsuzluk bildirim şartı',
  'Müşteri özel şartları / alt tedarikçiye aktarılacak şartlar',
  'Miktar / termin / değişiklik / kısmi teslimat mutabakatı',
  'Teyitteki K3 SA no ve satırları / tedarikçi sipariş no',
];
/** FR-PUR-002-01 teknik şartlar: SAT kalemlerinin flowdown'ından ve QP-PUR-002 §7.2 standart maddelerinden. */
export function defaultFlowdown(ks: Rec[], byId: Map<string, Rec>): string[] {
  const fl = ks.map(k => parseFlow(k.k3_flowdown));
  const uniq = (a: (string | false | undefined)[]) => [...new Set(a.filter(Boolean) as string[])].join('; ');
  return [
    uniq(ks.map(k => { const mz = byId.get(ref(k, 'k3_malzeme') ?? ''); return `${mz?.k3_kod ?? ''} ${k.k3_sartname ?? ''}`.trim(); })),
    uniq(['CoC her teslimatta zorunlu', fl.some(f => f.coa) && 'CoA zorunlu', fl.some(f => f.sds) && 'SDS (güncel, Türkçe) zorunlu']),
    uniq(['Üretici lot no, üretim ve son kullanma tarihi etikette ve CoC\'de', ...fl.map(f => f.rafomru), ...fl.map(f => f.ozel)]),
    'Uygunsuzluk tespitinde K3 24 saat içinde yazılı bilgilendirilir. K3 / müşteri temsilcisinin tesis denetim hakkı saklıdır (QP-PUR-002 §7.2).',
    'Malzeme, proses, alt tedarikçi veya üretim yeri değişikliği K3\'e önceden yazılı bildirilir; K3 onayı olmadan uygulanmaz.',
    'Miktar ve termin değişikliği ile kısmi teslimat yalnız K3 yazılı mutabakatı ile.',
    'Sipariş teyidinde K3 SA no ve satır numaraları aynen belirtilir; tedarikçi kendi sipariş no\'sunu ayrıca bildirir.',
  ];
}

/** Talep kalemindeki tedarikçi teklifi: "no / tarih". SA'nın "Tedarikçi teklif no / tarih" alanına gelir. */
export const satTeklif = (k: Rec) => [k.k3_tedteklifno, fmtDate(k.k3_tedtekliftarihi)].filter(Boolean).join(' / ');
/** Seçilen SAT kalemlerini tedarikçiye göre gruplayıp her grup için taslak SA açar. */
export async function createSaFromLines(sel: { k: Rec; ted: string; miktar: number }[], sats: Map<string, Rec>, byId: Map<string, Rec>, who: string): Promise<Rec[]> {
  if (!sel.length) throw new Error('SA\'ya aktarılacak kalem seçin.');
  for (const x of sel) {
    if (!x.ted) throw new Error(`${x.k.k3_ad}: tedarikçi seçin.`);
    if (ref(x.k, 'k3_onerilentedarikci') && x.ted !== ref(x.k, 'k3_onerilentedarikci')) throw new Error(`${x.k.k3_ad}: tedarikçi onaylı talepteki tedarikçiden farklı olamaz.`);
    if (!(x.miktar > 0) || x.miktar > remaining(x.k) + 1e-9) throw new Error(`${x.k.k3_ad}: miktar 0'dan büyük ve kalan miktardan (${fmtNum(remaining(x.k), 3)}) küçük olmalı.`);
  }
  const groups = new Map<string, typeof sel>();
  sel.forEach(x => groups.set(x.ted, [...(groups.get(x.ted) ?? []), x]));
  const out: Rec[] = [];
  for (const [ted, xs] of groups) {
    const t = await get(SET.tedarikci, ted, ['k3_tedarikciid', 'k3_ad', 'k3_eposta', 'k3_onaydurumu']); // önbellekte e-posta yok
    const satIds = [...new Set(xs.map(x => ref(x.k, 'k3_sat')!))];
    const sipIds = [...new Set(satIds.map(id => ref(sats.get(id) ?? {}, 'k3_siparis')).filter(Boolean) as string[])];
    const acil = satIds.some(id => sats.get(id)?.k3_acil), kritik = xs.some(x => x.k.k3_kritik);
    const teklif = [...new Set(xs.map(x => satTeklif(x.k)).filter(Boolean))].join('; ').slice(0, 100);
    const flow = defaultFlowdown(xs.map(x => x.k), byId);
    const c = await create(SET.satinalma, {
      'k3_tedarikci@odata.bind': bind(SET.tedarikci, ted), ...(sipIds.length === 1 ? { 'k3_siparis@odata.bind': bind(SET.siparis, sipIds[0]) } : {}),
      k3_tarih: today(), k3_durum: PD.taslak, k3_eslesme: C(0), k3_hazirlayan: who, k3_parabirimi: C(0), k3_acil: !!acil, k3_kritik: kritik, k3_ilgilikisi: t?.k3_eposta ?? null, k3_tedarikciteklifno: teklif || null, k3_teslimyeri: 'K3 Fabrika',
      k3_flowdown: JSON.stringify(flow), k3_sartlar: flow.join('\n'),
      k3_gecmis: log(undefined, who, `SA taslağı açıldı: ${satIds.map(id => sats.get(id)?.k3_satno).join(', ')} talep(ler)inden ${xs.length} kalem.${t && t.k3_onaydurumu !== OTL_ONAYLI ? ' UYARI: tedarikçi OTL\'de onaylı değil.' : ''}`),
    });
    const sa = await get(SET.satinalma, c.k3_satinalmaid);
    let satir = 10;
    for (const x of xs) {
      await create(SET.satinalmakalemi, {
        k3_ad: `${sa.k3_sano} / ${satir}`, k3_satir: satir, 'k3_satinalma@odata.bind': bind(SET.satinalma, sa.k3_satinalmaid), 'k3_malzeme@odata.bind': bind(SET.malzeme, ref(x.k, 'k3_malzeme')!),
        'k3_satkalemi@odata.bind': bind(SET.satkalemi, x.k.k3_satkalemiid), k3_miktar: x.miktar, k3_birimfiyat: 0, k3_termin: x.k.k3_ihtiyactarihi ?? null, k3_teslimalinan: 0, k3_sartname: x.k.k3_sartname ?? null,
      });
      await update(SET.satkalemi, x.k.k3_satkalemiid, { k3_saedilen: (x.k.k3_saedilen ?? 0) + x.miktar });
      satir += 10;
    }
    for (const id of satIds) await refreshSatStatus(id, who, `${sa.k3_sano} SA taslağına aktarıldı.`);
    out.push(sa);
  }
  return out;
}

// ================================================================ SA
export const loadSa = async (id: string) => {
  const sa = await get(SET.satinalma, id);
  const ks = await list(SET.satinalmakalemi, { filter: `_k3_satinalma_value eq ${id}`, orderBy: ['k3_satir asc'] });
  const sat = await listByIds(SET.satkalemi, 'k3_satkalemiid', ks.map(k => ref(k, 'k3_satkalemi') ?? ''), { select: ['k3_satkalemiid', 'k3_ihtiyactarihi'] });
  ks.forEach(k => { k._ihtiyac = sat.find(s => s.k3_satkalemiid === ref(k, 'k3_satkalemi'))?.k3_ihtiyactarihi ?? undefined; });
  return { sa, ks };
};
/** Termini talepteki ihtiyaç tarihinden sonra olan satırlar; engellemez, onaylayan görür. */
export const gecTerminler = (ks: Rec[]): string[] => ks.filter(k => k.k3_termin && k._ihtiyac && k.k3_termin > k._ihtiyac)
  .map(k => `satır ${k.k3_satir}: termin ${fmtDate(k.k3_termin)}, ihtiyaç ${fmtDate(k._ihtiyac)}`);
export type SaHead = { parabirimi?: number; tlkarsiligi: string; odemesarti: string; teslimyeri: string; tedarikciteklifno: string; ilgilikisi: string; flow: string[] };
export type SaLineEdit = { id: string; miktar: string; birimfiyat: string; termin: string; sartname: string };
export const toSaHead = (sa: Rec): SaHead => {
  let flow: string[] = [];
  try { flow = sa.k3_flowdown ? JSON.parse(sa.k3_flowdown) : []; } catch { flow = []; }
  if (!flow.length && sa.k3_sartlar) flow = [sa.k3_sartlar];
  return { parabirimi: sa.k3_parabirimi ?? undefined, tlkarsiligi: sa.k3_tlkarsiligi != null ? sayiYaz(sa.k3_tlkarsiligi) : '', odemesarti: sa.k3_odemesarti ?? '', teslimyeri: sa.k3_teslimyeri ?? '',
    tedarikciteklifno: sa.k3_tedarikciteklifno ?? '', ilgilikisi: sa.k3_ilgilikisi ?? '', flow: FLOW_ROWS.map((_, i) => flow[i] ?? '') };
};
export const toSaLines = (ks: Rec[]): SaLineEdit[] => ks.map(k => ({ id: k.k3_satinalmakalemiid, miktar: sayiYaz(k.k3_miktar), birimfiyat: sayiYaz(k.k3_birimfiyat), termin: k.k3_termin ?? '', sartname: k.k3_sartname ?? '' }));
export const saTotal = (ls: SaLineEdit[]) => ls.reduce((a, l) => a + num(l.miktar) * num(l.birimfiyat), 0);

export async function saveSa(sa: Rec, ks: Rec[], h: SaHead, ls: SaLineEdit[], who: string) {
  if (sa.k3_durum !== PD.taslak) throw new Error('Yalnız taslak SA düzenlenir.');
  sayiOku(h.tlkarsiligi, 'TL karşılığı');
  for (const l of ls) { const p = `Satır ${ks.find(x => x.k3_satinalmakalemiid === l.id)?.k3_satir}`; sayiOku(l.miktar, `${p} miktarı`); sayiOku(l.birimfiyat, `${p} birim fiyatı`); } // yazmaya başlamadan
  for (const l of ls) {
    const k = ks.find(x => x.k3_satinalmakalemiid === l.id)!;
    const m = num(l.miktar);
    if (m <= 0) throw new Error(`Satır ${k.k3_satir}: miktar 0'dan büyük olmalı.`);
    if (ref(k, 'k3_satkalemi') && Math.abs(m - (k.k3_miktar ?? 0)) > 1e-9) {
      const sk = await get(SET.satkalemi, ref(k, 'k3_satkalemi')!);
      const nv = (sk.k3_saedilen ?? 0) - (k.k3_miktar ?? 0) + m;
      if (nv > (sk.k3_miktar ?? 0) + 1e-9) throw new Error(`Satır ${k.k3_satir}: talep edilen miktarı (${fmtNum(sk.k3_miktar, 3)}) aşıyor.`);
      await update(SET.satkalemi, sk.k3_satkalemiid, { k3_saedilen: nv });
    }
    await update(SET.satinalmakalemi, l.id, { k3_miktar: m, k3_birimfiyat: num(l.birimfiyat), k3_termin: l.termin || null, k3_sartname: l.sartname.trim() || null });
  }
  await update(SET.satinalma, sa.k3_satinalmaid, {
    k3_parabirimi: h.parabirimi ?? C(0), k3_tlkarsiligi: h.tlkarsiligi.trim() ? num(h.tlkarsiligi) : null, k3_odemesarti: h.odemesarti.trim() || null, k3_teslimyeri: h.teslimyeri.trim() || null,
    k3_tedarikciteklifno: h.tedarikciteklifno.trim() || null, k3_ilgilikisi: h.ilgilikisi.trim() || null, k3_flowdown: JSON.stringify(h.flow), k3_sartlar: h.flow.filter(Boolean).join('\n'),
    k3_toplam: saTotal(ls), k3_gecmis: log(sa, who, 'SA güncellendi.'),
  });
}

/** QP-PUR-002 §7.1 zorunlu PO alanları. */
export function checkSaReady(sa: Rec, ks: Rec[]): string[] {
  const miss: string[] = [];
  if (!ks.length) miss.push('kalem');
  ks.forEach(k => {
    if (!(k.k3_birimfiyat > 0)) miss.push(`satır ${k.k3_satir} birim fiyat`);
    if (!k.k3_termin) miss.push(`satır ${k.k3_satir} termin`);
    else if (k.k3_termin < today()) miss.push(`satır ${k.k3_satir} termin (geçmiş tarih olamaz)`);
    if (!k.k3_sartname) miss.push(`satır ${k.k3_satir} şartname`);
  });
  if (!sa.k3_odemesarti) miss.push('ödeme şartı');
  if (sa.k3_parabirimi != null && sa.k3_parabirimi !== C(0) && !(sa.k3_tlkarsiligi > 0)) miss.push('TL karşılığı (döviz SA\'da onay eşiği için)');
  const flow = toSaHead(sa).flow;
  [0, 1, 2, 3].forEach(i => { if (!flow[i]?.trim()) miss.push(`teknik şart: ${FLOW_ROWS[i]}`); });
  if (!sa.k3_ilgilikisi || !String(sa.k3_ilgilikisi).split(/[;,\s]+/).some((x: string) => MAIL_RE.test(x))) miss.push('tedarikçi ilgili kişi / e-posta');
  return miss;
}
export async function submitSa(sa: Rec, ks: Rec[], ted: Rec | undefined, u: Kullanici) {
  if (sa.k3_durum !== PD.taslak) throw new Error('Yalnız taslak SA onaya gönderilir.');
  const miss = checkSaReady(sa, ks);
  if (miss.length) throw new Error('Onaya göndermeden önce tamamlayın: ' + miss.join(', '));
  const tutarTL = (sa.k3_parabirimi ?? C(0)) === C(0) ? sa.k3_toplam ?? 0 : sa.k3_tlkarsiligi ?? null;
  const chain = buildChain(await loadRules(BT.sa), { tutarTL, yeni: !!ted && ted.k3_onaydurumu !== OTL_ONAYLI, kritik: !!sa.k3_kritik, acil: !!sa.k3_acil });
  await update(SET.satinalma, sa.k3_satinalmaid, { k3_durum: PD.onayda, k3_onayzinciri: JSON.stringify(chain), k3_hazirlayan: sa.k3_hazirlayan || u.name,
    k3_gecmis: log(sa, u.name, `Onaya gönderildi: ${fmtNum(sa.k3_toplam)} ${label(PARA, sa.k3_parabirimi)}${tutarTL != null ? ` (≈ ${fmtNum(tutarTL)} TL)` : ''} → ${chain.map(a => a.rol).join(' → ')}.${gecTerminler(ks).length ? ` UYARI: ihtiyaç tarihinden geç termin (${gecTerminler(ks).join('; ')}).` : ''}`) });
  return chain;
}
export async function approveSa(sa: Rec, u: Kullanici, adminGerekce?: string) {
  if (sa.k3_durum !== PD.onayda) throw new Error('SA onay beklemiyor.');
  const r = await onayla(parseChain(sa.k3_onayzinciri), u, sa.k3_hazirlayan, adminGerekce);
  await update(SET.satinalma, sa.k3_satinalmaid, { k3_onayzinciri: JSON.stringify(r.chain), k3_onaylayan: u.name, ...(r.tamam ? { k3_durum: PD.onayli, k3_onayzamani: nowIso() } : {}),
    k3_gecmis: log(sa, u.name, `${r.yazi}${r.tamam ? ' Onay zinciri tamamlandı; tedarikçiye gönderilebilir.' : ''}${r.warn ? ' ' + r.warn : ''}`) });
  return r;
}
export async function returnSa(sa: Rec, note: string, who: string) {
  if (sa.k3_durum !== PD.onayda && sa.k3_durum !== PD.onayli) throw new Error('SA onayda veya onaylı değil.');
  if (!note.trim()) throw new Error('İade gerekçesi zorunlu.');
  await update(SET.satinalma, sa.k3_satinalmaid, { k3_durum: PD.taslak, k3_onayzinciri: null, k3_onaylayan: null, k3_onayzamani: null, k3_gecmis: log(sa, who, `Düzeltmeye iade edildi: ${note.trim()}`) });
}
/** Onay zinciri tamamlanmadan PO tedarikçiye gönderilemez (QP-PUR-002 §8). Gönderildi → mal kabul açılır. */
export async function markSent(sa: Rec, who: string, to: string) {
  if (sa.k3_durum !== PD.onayli || !done(parseChain(sa.k3_onayzinciri))) throw new Error('Onay zinciri tamamlanmadan SA tedarikçiye gönderilemez (QP-PUR-002 §8).');
  await update(SET.satinalma, sa.k3_satinalmaid, { k3_durum: PD.gonderildi, k3_gonderimzamani: nowIso(), k3_gecmis: log(sa, who, `Tedarikçiye gönderildi → ${to}. Teyit bekleniyor.`) });
}
export async function cancelSa(sa: Rec, ks: Rec[], note: string, who: string) {
  if (![PD.taslak, PD.onayda, PD.onayli].includes(sa.k3_durum)) throw new Error('Gönderilmiş SA buradan iptal edilemez (tedarikçiyle yazılı iptal + mal kabul durumu).');
  if (!note.trim()) throw new Error('İptal gerekçesi zorunlu.');
  const sats = new Set<string>();
  for (const k of ks) {
    const skId = ref(k, 'k3_satkalemi');
    if (!skId) continue;
    const sk = await get(SET.satkalemi, skId);
    await update(SET.satkalemi, skId, { k3_saedilen: Math.max(0, (sk.k3_saedilen ?? 0) - (k.k3_miktar ?? 0)) });
    sats.add(ref(sk, 'k3_sat')!);
  }
  await update(SET.satinalma, sa.k3_satinalmaid, { k3_durum: PD.iptal, k3_gecmis: log(sa, who, `İptal edildi: ${note.trim()}`) });
  for (const id of sats) await refreshSatStatus(id, who, `${sa.k3_sano} iptal edildi; miktar talebe geri döndü.`);
}
/** Gönderilmiş SA'da artık gelmeyecek miktarı kapatır: miktar yoldan düşer, eksik yeniden öneriye girer. `geri`: kapatmayı kaldırır. */
export async function kalaniKapat(saId: string, kalemId: string, neden: string, who: string, geri = false): Promise<void> {
  const { sa, ks } = await loadSa(saId), k = ks.find(x => x.k3_satinalmakalemiid === kalemId);
  if (!k) throw new Error('SA satırı bulunamadı; sayfayı yenileyin.');
  const kapali = k.k3_kapananmiktar ?? 0, kalan = saKalan(k);
  if (!neden.trim()) throw new Error('Gerekçe zorunlu.');
  if (geri ? !(kapali > 0) : !(kalan > 0)) throw new Error(geri ? 'Bu satırda kapatılmış miktar yok; sayfayı yenileyin.' : 'Bu satırda bekleyen miktar yok; sayfayı yenileyin.');
  if (!geri && ![PD.gonderildi, PD.teyit, PD.kismi].includes(sa.k3_durum)) throw new Error('Yalnız tedarikçiye gönderilmiş SA\'da kalan miktar kapatılır. Gönderilmemiş SA\'yı iptal edin.');
  const yeni = geri ? 0 : yuvarla(kapali + kalan), d = saDurumu(ks.map(x => (x === k ? { ...x, k3_kapananmiktar: yeni } : x)));
  await update(SET.satinalmakalemi, kalemId, { k3_kapananmiktar: yeni, k3_kapamanedeni: geri ? null : neden.trim().slice(0, 500) });
  await update(SET.satinalma, saId, { k3_durum: { tamam: PD.tamam, iptal: PD.iptal, kismi: PD.kismi, acik: sa.k3_eslesme === C(1) ? PD.teyit : PD.gonderildi }[d],
    k3_gecmis: log(sa, who, `Satır ${k.k3_satir}: ${geri ? `kapatılan ${fmtNum(kapali, 3)} yeniden bekleniyor` : `gelmeyecek ${fmtNum(kalan, 3)} kapatıldı`}. ${neden.trim()}`) });
}
export function saMailBody(sa: Rec, ks: Rec[], byId: Map<string, Rec>, who: string): string {
  const para = label(PARA, sa.k3_parabirimi);
  const flow = toSaHead(sa).flow;
  return [
    'Sayın ilgili,', '', `${sa.k3_sano} numaralı satın alma siparişimiz aşağıdadır. Lütfen teyidinizde K3 SA no ve satır numaralarını aynen belirtiniz.`, '',
    ...ks.map(k => { const mz = byId.get(ref(k, 'k3_malzeme') ?? ''); return `  ${k.k3_satir}  ${mz?.k3_kod ?? ''} ${mz?.k3_ad ?? ''} — ${fmtNum(k.k3_miktar)} ${label(BIRIM, mz?.k3_birim)} × ${fmtNum(k.k3_birimfiyat)} ${para} — termin ${fmtDate(k.k3_termin)}${k.k3_sartname ? ` — şartname ${k.k3_sartname}` : ''}`; }),
    '', `Genel toplam: ${fmtNum(sa.k3_toplam)} ${para}`, sa.k3_odemesarti ? `Ödeme: ${sa.k3_odemesarti}` : '', sa.k3_teslimyeri ? `Teslim: ${sa.k3_teslimyeri}` : '',
    '', 'Teknik şartlar ve flowdown (FR-PUR-002-01):', ...FLOW_ROWS.map((r, i) => flow[i] ? `- ${r}: ${flow[i]}` : '').filter(Boolean),
    '', 'Saygılarımızla,', who, 'K3 Kompozit',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
}
