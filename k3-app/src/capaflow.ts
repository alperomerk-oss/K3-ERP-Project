// CAPA (FR-QMS-002-F02) with optional 8D (FR-QMS-002-F03, FR-SAL-003-03) and SCAR (FR-QMS-002-F04), per QP-QMS-004 r05.
// CAPA: açık / geçici aksiyon → kök neden + kalıcı plan → plan onayı (Kalite Müd.) → uygulama → etkinlik doğrulaması (30–60 gün) → kapanış.
// SCAR: gönderildi → tedarikçi yanıtı (≤10 iş günü) → K3 değerlendirme → etkinlik doğrulaması → ASL güncellemesi → kapanış.
import { bind, C, create, get, list, nowIso, ref, SET, update, type Rec } from './data';

/* ----------------------------------------------------------------- helpers */
const DAY = 864e5;
export const addDays = (d: Date, n: number) => new Date(+d + n * DAY);
export function addWorkdays(d: Date, n: number) {
  const x = new Date(d);
  while (n > 0) { x.setDate(x.getDate() + 1); if (x.getDay() !== 0 && x.getDay() !== 6) n--; }
  return x;
}
export const isoDate = (d: Date) => new Date(+d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const stamp = (who: string) => `${new Date().toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })} · ${who}`;
const log = (r: Rec, who: string, text: string) => [r.k3_gecmis, `${stamp(who)}: ${text}`].filter(Boolean).join('\n');
export const parseJson = <T,>(s: string | undefined, d: T): T => { try { return s ? { ...d, ...JSON.parse(s) } : d; } catch { return d; } };
export const parseArr = <T,>(s: string | undefined): T[] => { try { const v = s ? JSON.parse(s) : []; return Array.isArray(v) ? v : []; } catch { return []; } };

/* -------------------------------------------------------------------- CAPA */
export type Uye = { ad: string; unvan: string; rol: string; lider?: boolean };
export type Aksiyon = { t: string; sorumlu: string; termin: string; bitti?: string; kanit?: string };
export const M6 = ['İnsan', 'Makine', 'Malzeme', 'Metot', 'Ölçüm', 'Çevre'] as const;
export type Analiz = { neden: string[]; m6: Record<string, string>; not: string };
export const emptyAnaliz = (): Analiz => ({ neden: ['', '', '', '', ''], m6: {}, not: '' });

const TETKIK = [C(0), C(7)];
/** Containment / first-response deadline (QP-QMS-004 §6 table; form §2 P1 24 sa · P2 3 iş günü · P3 30 gün). */
export function containmentDue(c: Rec): { due: Date; rule: string } {
  const a = new Date(c.k3_acilis ?? c.createdon);
  const t = c.k3_tetikleyici;
  if (c.k3_oncelik === C(0)) {
    if (TETKIK.includes(t)) return { due: addWorkdays(a, 10), rule: 'P1 majör tetkik bulgusu: 10 iş günü' };
    if (c.k3_tekrar) return { due: addWorkdays(a, 5), rule: 'P1 tekrarlayan uygunsuzluk: 5 iş günü' };
    return { due: addDays(a, 1), rule: 'P1: 24 saat' };
  }
  if (c.k3_oncelik === C(1)) {
    if (TETKIK.includes(t)) return { due: addDays(a, 30), rule: 'P2 minör tetkik bulgusu: 30 takvim günü' };
    if (t === C(5)) return { due: addDays(a, 15), rule: 'P2 KPI sapması: 15 gün' };
    return { due: addWorkdays(a, 3), rule: 'P2: 3 iş günü' };
  }
  return { due: addDays(a, 30), rule: 'P3: 30 gün' };
}
/** Default target close date from the CAPA KPI (QP-QMS-004 §11: P1 ≤ 30, P2 ≤ 45 gün). P3 has no target in the procedure; 45 is used. */
export const defaultHedef = (oncelik?: number) => isoDate(addDays(new Date(), oncelik === C(0) ? 30 : 45));
/** 8D applies to P1 customer complaints and critical audit findings (QP-QMS-004 §8). */
export const suggests8D = (tetik?: number, oncelik?: number) => oncelik === C(0) && (tetik === C(2) || TETKIK.includes(tetik ?? -1));
export const isOpenCapa = (c: Rec) => c.k3_durum < C(6);
export const capaOverdue = (c: Rec) => isOpenCapa(c) && !!c.k3_hedef && c.k3_hedef < isoDate(new Date());
export const containmentLate = (c: Rec) => c.k3_durum === C(0) && Date.now() > +containmentDue(c).due;
/** Effectiveness check window: 30–60 days after the permanent actions were completed (QP-QMS-004 7.5). */
export function verifyWindow(c: Rec) {
  if (!c.k3_uygulamatamam) return null;
  const a = new Date(c.k3_uygulamatamam);
  return { from: addDays(a, 30), to: addDays(a, 60) };
}

export type CapaInput = {
  tetikleyici?: number; tetikdiger?: string; oncelik?: number; tip?: number; sorun: string; etkilenen?: string; sorumlu: string; hedef: string;
  bulguref?: string; parcano?: string; sekizd: boolean; gecici?: string; ncrId?: string; musteriId?: string; tedarikciId?: string; isemriId?: string;
};

export async function createCapa(p: CapaInput, who: string): Promise<Rec> {
  if (p.tetikleyici == null) throw new Error('Tetikleyici kaynak seçilmeli.');
  if (p.tetikleyici === C(6) && !p.tetikdiger?.trim()) throw new Error('"Diğer" tetikleyici için açıklama yazılmalı.');
  if (p.oncelik == null) throw new Error('Öncelik sınıfı (P1 / P2 / P3) seçilmeli.');
  if (!p.sorun.trim()) throw new Error('Sorun tanımı yazılmalı (ne, nerede, ne zaman, kapsam, etki).');
  if (!p.sorumlu.trim()) throw new Error('CAPA sorumlusu yazılmalı.');
  if (!p.hedef) throw new Error('Hedef kapatma tarihi girilmeli.');
  const rec: Rec = {
    k3_tetikleyici: p.tetikleyici, k3_tetikdiger: p.tetikdiger?.trim() || null, k3_oncelik: p.oncelik, k3_tip: p.tip ?? C(0), k3_durum: C(0),
    k3_sorun: p.sorun.trim(), k3_etkilenen: p.etkilenen?.trim() || null, k3_sorumlu: p.sorumlu.trim(), k3_hedef: p.hedef, k3_bulguref: p.bulguref?.trim() || null,
    k3_parcano: p.parcano?.trim() || null, k3_sekizd: p.sekizd, k3_gecici: p.gecici?.trim() || null, k3_acan: who, k3_acilis: nowIso(),
    k3_gecmis: `${stamp(who)}: CAPA açıldı.`,
  };
  const b = (nav: string, set: Parameters<typeof bind>[0], id?: string) => { if (id) rec[`${nav}@odata.bind`] = bind(set, id); };
  b('k3_ncr', SET.ncr, p.ncrId); b('k3_musteri', SET.musteri, p.musteriId); b('k3_tedarikci', SET.tedarikci, p.tedarikciId); b('k3_isemri', SET.isemri, p.isemriId);
  const c = await create(SET.capa, rec);
  const full = await get(SET.capa, c.k3_capaid);
  if (p.ncrId) await update(SET.ncr, p.ncrId, { 'k3_capa@odata.bind': bind(SET.capa, full.k3_capaid), k3_dof: true, k3_dofref: full.k3_capano });
  return full;
}

/** NCR source → CAPA trigger. */
const TETIK_OF_NCR: Record<number, number> = { [C(4)]: C(2), [C(5)]: C(3), [C(6)]: C(0), [C(8)]: C(7) };
/** CAPA opened from an MRB decision: Majör → P1, otherwise P2 (QP-QMS-004 §6). */
export async function capaFromNcr(n: Rec, sinif: number | undefined, who: string): Promise<Rec> {
  const tetik = TETIK_OF_NCR[n.k3_kaynak] ?? C(1);
  const oncelik = sinif === C(0) || n.k3_sevkedildi ? C(0) : C(1);
  return createCapa({
    tetikleyici: tetik, oncelik, tip: C(0), sorun: n.k3_bulgu ?? '', etkilenen: [n.k3_parcano, n.k3_urunler].filter(Boolean).join(' · '),
    sorumlu: who, hedef: defaultHedef(oncelik), bulguref: n.k3_ncrno, parcano: n.k3_parcano, sekizd: suggests8D(tetik, oncelik), gecici: n.k3_acilonlem,
    ncrId: n.k3_ncrid, musteriId: ref(n, 'k3_musteri'), tedarikciId: ref(n, 'k3_tedarikci'), isemriId: ref(n, 'k3_isemri'),
  }, who);
}
/** Links an NCR to an existing CAPA by its number. */
export async function linkNcrToCapa(n: Rec, capano: string): Promise<Rec> {
  const r = await list(SET.capa, { filter: `k3_capano eq '${capano.trim().replace(/'/g, "''")}'`, top: 1 });
  if (!r[0]) throw new Error(`${capano.trim()} bulunamadı. Boş bırakırsanız yeni CAPA otomatik açılır.`);
  await update(SET.ncr, n.k3_ncrid, { 'k3_capa@odata.bind': bind(SET.capa, r[0].k3_capaid), k3_dof: true, k3_dofref: r[0].k3_capano });
  return r[0];
}

const check8dTeam = (c: Rec) => {
  if (!c.k3_sekizd) return;
  const t = parseArr<Uye>(c.k3_takim).filter(u => u.ad.trim());
  if (t.length < 2 || !t.some(u => u.lider)) throw new Error('8D D1: en az 2 kişilik takım ve bir takım lideri tanımlanmalı.');
};

export async function saveTeam(c: Rec, takim: Uye[], who: string) {
  if (!isOpenCapa(c)) throw new Error('Kapalı CAPA değiştirilemez.');
  const t = takim.filter(u => u.ad.trim());
  await update(SET.capa, c.k3_capaid, { k3_takim: JSON.stringify(t), k3_gecmis: log(c, who, `8D takımı güncellendi (${t.length} kişi).`) });
}
export async function set8D(c: Rec, on: boolean, who: string) {
  if (!isOpenCapa(c)) throw new Error('Kapalı CAPA değiştirilemez.');
  await update(SET.capa, c.k3_capaid, { k3_sekizd: on, k3_gecmis: log(c, who, on ? '8D metodolojisi uygulanacak.' : '8D kaldırıldı.') });
}

/** §4 Geçici düzeltme (8D D3). */
export async function saveContainment(c: Rec, p: { gecici: string; gecicisorumlu: string; sorumlu: string; hedef: string }, who: string) {
  if (c.k3_durum !== C(0)) throw new Error('CAPA geçici aksiyon aşamasında değil.');
  check8dTeam(c);
  if (!p.gecici.trim()) throw new Error('Alınan geçici aksiyonlar yazılmalı (karantina, proses durdurma, müşteri bildirimi vb.; önleyici faaliyette "uygulanamaz" ve gerekçesi).');
  if (!p.gecicisorumlu.trim()) throw new Error('Geçici aksiyon sorumlusu yazılmalı.');
  if (!p.sorumlu.trim() || !p.hedef) throw new Error('CAPA sorumlusu ve hedef kapatma tarihi dolu olmalı.');
  const late = Date.now() > +containmentDue(c).due;
  await update(SET.capa, c.k3_capaid, {
    k3_gecici: p.gecici.trim(), k3_gecicisorumlu: p.gecicisorumlu.trim(), k3_gecicitarih: nowIso(), k3_sorumlu: p.sorumlu.trim(), k3_hedef: p.hedef, k3_durum: C(1),
    k3_gecmis: log(c, who, `Geçici aksiyon tamamlandı${late ? ` — SÜRE AŞILDI (${containmentDue(c).rule})` : ''}.`),
  });
}

export type AnalysisInput = { yontem?: number; analiz: Analiz; kokneden: string; katkida: string; kokkategori?: number; aksiyonlar: Aksiyon[]; ecr: string };

/** §5 kök neden + §6 kalıcı plan (8D D4–D5) → Kalite Müdürü plan onayı. Returns a warning when the root cause repeats (§10). */
export async function submitPlan(c: Rec, p: AnalysisInput, who: string): Promise<string | null> {
  if (c.k3_durum !== C(1)) throw new Error('CAPA kök neden aşamasında değil.');
  check8dTeam(c);
  if (p.yontem == null) throw new Error('Kök neden analiz yöntemi seçilmeli.');
  if (p.yontem === C(0) && !p.analiz.neden.some(x => x.trim())) throw new Error('5-Neden: en az ilk "Neden?" cevabı yazılmalı.');
  if (p.yontem === C(1) && !M6.some(k => p.analiz.m6[k]?.trim())) throw new Error('Ishikawa: en az bir kategoriye olası neden yazılmalı.');
  if (p.yontem >= C(2) && !p.analiz.not.trim()) throw new Error('Analiz özeti / referansı yazılmalı (FTA, Pareto, FMEA kaydı vb.).');
  if (!p.kokneden.trim()) throw new Error('Tespit edilen kök neden (nihai özet) yazılmalı.');
  if (p.kokkategori == null) throw new Error('Kök neden kategorisi seçilmeli (tekrarlayan uygunsuzluk takibi için).');
  const ak = p.aksiyonlar.filter(a => a.t.trim());
  if (!ak.length) throw new Error('En az bir kalıcı düzeltici / önleyici faaliyet yazılmalı.');
  if (ak.some(a => !a.sorumlu.trim() || !a.termin)) throw new Error('Her faaliyetin sorumlusu ve hedef tarihi olmalı.');
  if (c.k3_tetikleyici === C(3)) {
    const s = await list(SET.scar, { filter: `_k3_capa_value eq ${c.k3_capaid} and k3_durum ne ${C(5)}`, top: 1, select: ['k3_scarid'] });
    if (!s.length) throw new Error('Tedarikçi kaynaklı uygunsuzluk: tedarikçiye SCAR (FR-QMS-002-F04) gönderilmeli (QP-QMS-004 7.4). Önce "SCAR aç".');
  }
  // §10 tekrarlayan uygunsuzluk: same root-cause category for the same part / supplier within 6 months.
  const since = isoDate(addDays(new Date(), -183));
  const prev = (await list(SET.capa, { filter: `k3_kokkategori eq ${p.kokkategori} and k3_durum ne ${C(7)} and k3_capaid ne ${c.k3_capaid} and createdon ge ${since}T00:00:00Z`,
    select: ['k3_capaid', 'k3_capano', 'k3_parcano', '_k3_tedarikci_value'] }))
    .find(x => (c.k3_parcano && x.k3_parcano === c.k3_parcano) || (ref(c, 'k3_tedarikci') && ref(x, 'k3_tedarikci') === ref(c, 'k3_tedarikci')));
  const data: Rec = {
    k3_kokyontem: p.yontem, k3_analiz: JSON.stringify(p.analiz), k3_kokneden: p.kokneden.trim(), k3_katkida: p.katkida.trim() || null, k3_kokkategori: p.kokkategori,
    k3_aksiyonlar: JSON.stringify(ak.map(a => ({ t: a.t.trim(), sorumlu: a.sorumlu.trim(), termin: a.termin }))), k3_ecr: p.ecr.trim() || null, k3_durum: C(2),
    k3_planonay: null, k3_planonayzamani: null,
  };
  let warn: string | null = null;
  if (prev) {
    Object.assign(data, { k3_tekrar: true, 'k3_oncekicapa@odata.bind': bind(SET.capa, prev.k3_capaid), k3_oncelik: C(0) });
    warn = `Tekrarlayan uygunsuzluk: ${prev.k3_capano} ile aynı kök neden kategorisi (6 ay içinde). Öncelik P1'e yükseltildi; Kalite Müdürü Üst Yönetimi yazılı bilgilendirmeli (QP-QMS-004 §10).`;
  }
  data.k3_gecmis = log(c, who, `Kök neden ve ${ak.length} faaliyetlik plan onaya gönderildi.${warn ? ' ' + warn : ''}`);
  await update(SET.capa, c.k3_capaid, data);
  return warn;
}

export async function returnPlan(c: Rec, not: string, who: string) {
  if (c.k3_durum !== C(2)) throw new Error('Plan onay beklemiyor.');
  if (!not.trim()) throw new Error('İade gerekçesi yazılmalı.');
  await update(SET.capa, c.k3_capaid, { k3_durum: C(1), k3_gecmis: log(c, who, `Plan düzeltmeye iade edildi: ${not.trim()}`) });
}
/** §7.4: action plan approved by the quality manager. */
export async function approvePlan(c: Rec, who: string) {
  if (c.k3_durum !== C(2)) throw new Error('Plan onay beklemiyor.');
  const self = who === c.k3_sorumlu ? ' UYARI: planı CAPA sorumlusu onayladı (onay Kalite Müdürü’ndedir).' : '';
  const ak = parseArr<Aksiyon>(c.k3_aksiyonlar).map(a => ({ ...a, bitti: undefined, kanit: a.kanit }));
  await update(SET.capa, c.k3_capaid, { k3_durum: C(3), k3_planonay: who, k3_planonayzamani: nowIso(), k3_aksiyonlar: JSON.stringify(ak), k3_gecmis: log(c, who, 'Faaliyet planı onaylandı.' + self) });
}

export async function markAction(c: Rec, i: number, done: boolean, kanit: string, who: string) {
  if (c.k3_durum !== C(3)) throw new Error('Faaliyetler uygulama aşamasında değil.');
  const ak = parseArr<Aksiyon>(c.k3_aksiyonlar);
  if (!ak[i]) throw new Error('Faaliyet bulunamadı.');
  if (done && !kanit.trim()) throw new Error('Tamamlanan faaliyet için uygulama kanıtı yazılmalı (revize talimat no, eğitim kaydı, ECR, fotoğraf vb.).');
  ak[i] = { ...ak[i], bitti: done ? isoDate(new Date()) : undefined, kanit: kanit.trim() || undefined };
  await update(SET.capa, c.k3_capaid, { k3_aksiyonlar: JSON.stringify(ak), k3_gecmis: log(c, who, `Faaliyet ${i + 1} ${done ? 'tamamlandı' : 'yeniden açıldı'}.`) });
}
export async function saveSistemik(c: Rec, text: string, who: string) {
  if (!isOpenCapa(c)) throw new Error('Kapalı CAPA değiştirilemez.');
  await update(SET.capa, c.k3_capaid, { k3_sistemik: text.trim() || null, k3_gecmis: log(c, who, '8D D7 sistemik önlemler güncellendi.') });
}
/** 8D D6: all permanent actions implemented → the 30–60 day effectiveness window starts. */
export async function completeActions(c: Rec, who: string) {
  if (c.k3_durum !== C(3)) throw new Error('Faaliyetler uygulama aşamasında değil.');
  const ak = parseArr<Aksiyon>(c.k3_aksiyonlar);
  const open = ak.findIndex(a => !a.bitti);
  if (open >= 0) throw new Error(`Faaliyet ${open + 1} tamamlanmadı.`);
  if (c.k3_sekizd && !c.k3_sistemik?.trim()) throw new Error('8D D7: sistemik önlemler ve yayılım (FMEA, talimat, benzer süreçler) yazılmalı.');
  await update(SET.capa, c.k3_capaid, { k3_durum: C(4), k3_uygulamatamam: nowIso(), k3_gecmis: log(c, who, 'Tüm kalıcı faaliyetler uygulandı; etkinlik doğrulaması 30–60 gün içinde.') });
}

/** §7 etkinlik doğrulaması (QP-QMS-004 7.5). Partly / not effective sends the CAPA back to analysis and planning. */
export async function verifyCapa(c: Rec, p: { yontem: string; sonuc: string; etkinlik?: number; erken: string }, who: string) {
  if (c.k3_durum !== C(4)) throw new Error('CAPA etkinlik doğrulaması aşamasında değil.');
  if (!p.yontem.trim()) throw new Error('Doğrulama yöntemi ve kriterleri yazılmalı (ör. son 30 günde tekrar yok, KPI hedefte).');
  if (!p.sonuc.trim()) throw new Error('Doğrulama sonucu yazılmalı (benzer uygunsuzluk tekrarı var mı, KPI iyileşti mi).');
  if (p.etkinlik == null) throw new Error('Etkinlik sonucu seçilmeli.');
  const w = verifyWindow(c);
  const early = w && Date.now() < +w.from;
  if (early && !p.erken.trim()) throw new Error(`Doğrulama penceresi ${w!.from.toLocaleDateString('tr-TR')} tarihinde açılır (uygulamadan 30–60 gün sonra). Erken doğrulama için gerekçe yazılmalı.`);
  const self = who === c.k3_sorumlu ? ' UYARI: doğrulamayı CAPA sorumlusu yaptı.' : '';
  const sonuc = [p.sonuc.trim(), early ? `Erken doğrulama gerekçesi: ${p.erken.trim()}` : ''].filter(Boolean).join('\n');
  const base: Rec = { k3_dogrulayan: who, k3_dogrulamazamani: nowIso(), k3_dogyontem: p.yontem.trim(), k3_dogsonuc: sonuc, k3_etkinlik: p.etkinlik };
  if (p.etkinlik === C(0)) {
    await update(SET.capa, c.k3_capaid, { ...base, k3_durum: C(5), k3_gecmis: log(c, who, 'Etkinlik doğrulandı: ETKİN.' + self) });
  } else {
    const what = p.etkinlik === C(1) ? 'KISMEN ETKİN — faaliyet planı güncellenmeli' : 'ETKİN DEĞİL — yeni kök neden analizi gerekli';
    await update(SET.capa, c.k3_capaid, { ...base, k3_durum: C(1), k3_uygulamatamam: null, k3_planonay: null, k3_planonayzamani: null,
      k3_gecmis: log(c, who, `Etkinlik doğrulaması: ${what}. Önceki sonuç: ${p.sonuc.trim()}` + self) });
  }
}

/** §8 kapanış: Kalite Müdürü. 8D needs D8. */
export async function closeCapa(c: Rec, p: { d8: string; musteri8d: string }, who: string) {
  if (c.k3_durum !== C(5)) throw new Error('CAPA kapanış onayı aşamasında değil.');
  if (c.k3_sekizd && !p.d8.trim()) throw new Error('8D D8: kapanış ve takım tebriki notu yazılmalı.');
  const self = who === c.k3_sorumlu || who === c.k3_acan ? ' UYARI: CAPA’yı açan / sorumlusu kapattı (kapanış Kalite Müdürü onayıdır).' : '';
  await update(SET.capa, c.k3_capaid, { k3_durum: C(6), k3_kapatan: who, k3_kapanis: nowIso(), k3_d8: p.d8.trim() || null, k3_musteri8d: p.musteri8d.trim() || null,
    k3_gecmis: log(c, who, 'CAPA kapatıldı.' + self) });
}
export async function cancelCapa(c: Rec, gerekce: string, who: string) {
  if (!gerekce.trim()) throw new Error('İptal gerekçesi yazılmalı.');
  if (c.k3_durum >= C(3)) throw new Error('Plan onaylanmış CAPA iptal edilemez; etkinlik doğrulamasıyla kapatılır.');
  await update(SET.capa, c.k3_capaid, { k3_durum: C(7), k3_gecmis: log(c, who, `İptal: ${gerekce.trim()}`) });
}

/* -------------------------------------------------------------------- SCAR */
export const scarOverdue = (s: Rec) => s.k3_durum === C(0) && !!s.k3_yanittermin && s.k3_yanittermin < isoDate(new Date());
export const scarVerifyDue = (s: Rec) => s.k3_durum === C(2) && !!s.k3_dogtermin && s.k3_dogtermin <= isoDate(new Date());
export const defaultYanit = () => isoDate(addWorkdays(new Date(), 10));

export type ScarInput = {
  tedarikciId?: string; kategori?: number; tanim: string; etkilenen: string; referans: string; pono: string; iletisim: string; aslkod: string; sorumlu: string; yanittermin: string;
  ncrId?: string; capaId?: string; hmlotId?: string;
};
export async function createScar(p: ScarInput, who: string): Promise<Rec> {
  if (!p.tedarikciId) throw new Error('Tedarikçi seçilmeli.');
  if (p.kategori == null) throw new Error('Uygunsuzluk kategorisi seçilmeli.');
  if (!p.tanim.trim()) throw new Error('Uygunsuzluk tanımı ve nesnel kanıt yazılmalı.');
  if (!p.etkilenen.trim()) throw new Error('Etkilenen malzeme / parça / lot yazılmalı.');
  if (!p.sorumlu.trim() || !p.yanittermin) throw new Error('K3 sorumlusu ve yanıt beklenen tarih dolu olmalı.');
  const rec: Rec = {
    'k3_tedarikci@odata.bind': bind(SET.tedarikci, p.tedarikciId), k3_kategori: p.kategori, k3_tanim: p.tanim.trim(), k3_etkilenen: p.etkilenen.trim(),
    k3_referans: p.referans.trim() || null, k3_pono: p.pono.trim() || null, k3_iletisim: p.iletisim.trim() || null, k3_aslkod: p.aslkod.trim() || null,
    k3_sorumlu: p.sorumlu.trim(), k3_yanittermin: p.yanittermin, k3_acan: who, k3_acilis: nowIso(), k3_durum: C(0), k3_gecmis: `${stamp(who)}: SCAR açıldı, tedarikçiye gönderildi.`,
  };
  if (p.ncrId) rec['k3_ncr@odata.bind'] = bind(SET.ncr, p.ncrId);
  if (p.capaId) rec['k3_capa@odata.bind'] = bind(SET.capa, p.capaId);
  if (p.hmlotId) rec['k3_hmlot@odata.bind'] = bind(SET.hmlot, p.hmlotId);
  const s = await create(SET.scar, rec);
  const full = await get(SET.scar, s.k3_scarid);
  if (p.ncrId) await update(SET.ncr, p.ncrId, { 'k3_scar@odata.bind': bind(SET.scar, full.k3_scarid) });
  return full;
}
/** §3 tedarikçiden beklenen yanıt (kök neden, geçici tedbir, kalıcı plan). */
export async function scarResponse(s: Rec, p: { ykok: string; ygecici: string; ykalici: string; teyit: string }, who: string) {
  if (s.k3_durum !== C(0)) throw new Error('SCAR tedarikçi yanıtı beklemiyor.');
  if (!p.ykok.trim() || !p.ygecici.trim() || !p.ykalici.trim()) throw new Error('Tedarikçi yanıtının üç bölümü de girilmeli: kök neden, geçici tedbir, kalıcı plan.');
  if (!p.teyit.trim()) throw new Error('Yanıt teyidi (tedarikçide yanıtı veren kişi / yazı referansı) girilmeli.');
  const late = scarOverdue(s);
  await update(SET.scar, s.k3_scarid, { k3_ykok: p.ykok.trim(), k3_ygecici: p.ygecici.trim(), k3_ykalici: p.ykalici.trim(), k3_yanitteyit: p.teyit.trim(),
    k3_yanittarih: nowIso(), k3_durum: C(1), k3_gecmis: log(s, who, `Tedarikçi yanıtı alındı${late ? ' (süresi geçmiş)' : ''}.`) });
}
/** K3 reviews the answer: accepted → effectiveness check on a date; rejected → back to the supplier with a new deadline. */
export async function scarEvaluate(s: Rec, ok: boolean, p: { not: string; dogtermin: string }, who: string) {
  if (s.k3_durum !== C(1)) throw new Error('SCAR yanıt değerlendirmesinde değil.');
  if (ok) {
    if (!p.dogtermin) throw new Error('Etkinlik doğrulama tarihi girilmeli.');
    await update(SET.scar, s.k3_scarid, { k3_durum: C(2), k3_dogtermin: p.dogtermin, k3_gecmis: log(s, who, `Yanıt kabul edildi; doğrulama ${p.dogtermin}.${p.not.trim() ? ' ' + p.not.trim() : ''}`) });
  } else {
    if (!p.not.trim()) throw new Error('Yanıtın neden yetersiz olduğu yazılmalı.');
    await update(SET.scar, s.k3_scarid, { k3_durum: C(0), k3_yanittermin: defaultYanit(), k3_gecmis: log(s, who, `Yanıt yetersiz, tedarikçiden revizyon istendi: ${p.not.trim()}`) });
  }
}
/** §4 K3 etkinlik doğrulaması. Kısmen etkin: +30 gün, SCAR açık kalır. Etkin değil: eskalasyon, ASL değerlendirmesi. */
export async function scarVerify(s: Rec, p: { sonuc?: number; dogsonuc: string }, who: string) {
  if (s.k3_durum !== C(2)) throw new Error('SCAR etkinlik doğrulamasında değil.');
  if (p.sonuc == null) throw new Error('SCAR sonucu seçilmeli.');
  if (!p.dogsonuc.trim()) throw new Error('Doğrulama yöntemi ve sonucu yazılmalı.');
  const base: Rec = { k3_sonuc: p.sonuc, k3_dogsonuc: p.dogsonuc.trim(), k3_dogrulayan: who, k3_dogrulamazamani: nowIso() };
  if (p.sonuc === C(1)) {
    const next = isoDate(addDays(new Date(), 30));
    await update(SET.scar, s.k3_scarid, { ...base, k3_dogtermin: next, k3_gecmis: log(s, who, `KISMEN ETKİN: 30 gün ek süre (${next}); SCAR açık.`) });
  } else {
    await update(SET.scar, s.k3_scarid, { ...base, k3_durum: C(3),
      k3_gecmis: log(s, who, p.sonuc === C(0) ? 'ETKİN: ASL güncellemesi ve kapanış.' : 'ETKİN DEĞİL: eskalasyon — ASL askıya alma değerlendirilecek.') });
  }
}
/** §5 ASL güncellemesi + Kalite Müdürü onayı → kapanış. Writes the supplier's ASL status; D / E also change the approval status. */
export async function scarClose(s: Rec, asl: number | undefined, who: string) {
  if (s.k3_durum !== C(3)) throw new Error('SCAR ASL güncellemesi aşamasında değil.');
  if (asl == null) throw new Error('ASL statüsü seçilmeli.');
  if (s.k3_sonuc === C(2) && asl === C(0)) throw new Error('Etkin olmayan SCAR sonrası tedarikçi "A — Tercih edilen" kalamaz.');
  const self = who === s.k3_acan ? ' UYARI: SCAR’ı açan kişi onayladı (onay Kalite Müdürü’ndedir).' : '';
  const ted = ref(s, 'k3_tedarikci')!;
  const t: Rec = { k3_asl: asl };
  if (asl === C(4)) t.k3_onaydurumu = C(2);       // Askıda
  else if (asl === C(3)) t.k3_onaydurumu = C(1);  // Değerlendirmede
  await update(SET.tedarikci, ted, t);
  await update(SET.scar, s.k3_scarid, { k3_asl: asl, k3_aslzamani: nowIso(), k3_onaylayan: who, k3_kapanis: nowIso(), k3_durum: C(4), k3_gecmis: log(s, who, 'ASL güncellendi, SCAR kapatıldı.' + self) });
}
export async function cancelScar(s: Rec, gerekce: string, who: string) {
  if (!gerekce.trim()) throw new Error('İptal gerekçesi yazılmalı.');
  if (s.k3_durum >= C(3)) throw new Error('Doğrulanmış SCAR iptal edilemez.');
  await update(SET.scar, s.k3_scarid, { k3_durum: C(5), k3_gecmis: log(s, who, `İptal: ${gerekce.trim()}`) });
}
