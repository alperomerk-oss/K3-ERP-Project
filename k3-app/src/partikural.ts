// Parti kayıtları: bir sipariş kalemine birden çok iş emri (tasarım §5.6; QP-MFG-001 §5: bölünen lotun miktarı ve ana iş emri bağlantısı korunur).
// Hesap kuralları planlama.ts dosyasındadır.
import { bind, C, create, get, list, listAll, ref, SET, update, type Rec } from './data';
import { bomuIsEmrineAl } from './bomkural';
import { approvedFai, faiNeed } from './kalite';
import { bolmeHatasi, faiSirasi, partiOf, urunSec, type Parti } from './planlama';

export type KalemPartileri = { ies: Rec[]; partiler: Parti[]; bos: { id: string; kod: string }[] };
const damga = (who: string) => `(${who}, ${new Date().toLocaleString('tr-TR')})`;
const notEkle = (ie: Rec, s: string) => [ie.k3_kalitenot, s].filter(Boolean).join('\n');
export const sirali = async (xs: (() => Promise<unknown>)[], n = 8) => { for (let i = 0; i < xs.length; i += n) await Promise.all(xs.slice(i, i + n).map(f => f())); };

/** Sipariş kaleminin bütün iş emirleri ve boştaki ürün ID'leri (iş emrine bağlı olmayan veya iş emri iptal edilmiş). */
export async function kalemPartileri(skId: string): Promise<KalemPartileri> {
  const [ies, us] = await Promise.all([
    listAll(SET.isemri, { filter: `_k3_sipariskalemi_value eq ${skId}`, select: ['k3_isemriid', 'k3_iseno', 'k3_partino', 'k3_planlanan', 'k3_durum', 'k3_plabas', 'k3_plabit', 'k3_faigerekli', '_k3_fai_value'] }),
    listAll(SET.urun, { filter: `_k3_sipariskalemi_value eq ${skId}`, select: ['k3_urunid', 'k3_urunkodu', '_k3_isemri_value'] }),
  ]);
  const iptal = new Set(ies.filter(i => i.k3_durum === C(6)).map(i => i.k3_isemriid));
  const partiler = ies.map(partiOf);
  ies.sort((a, b) => partiOf(a).no - partiOf(b).no);
  return { ies, partiler, bos: us.filter(u => !ref(u, 'k3_isemri') || iptal.has(ref(u, 'k3_isemri'))).map(u => ({ id: u.k3_urunid, kod: u.k3_urunkodu })) };
}

/** Ürünleri iş emrine bağlar. */
export const urunBagla = (ids: string[], ieId: string) => sirali(ids.map(u => () => update(SET.urun, u, { 'k3_isemri@odata.bind': bind(SET.isemri, ieId), k3_durum: C(0) })));

/** G3: ilk parça onayı ilk partide yapılır; onaylanana kadar sonraki partiye G2 verilmez. Onaylandıysa bağlanacak FAI döner. */
export async function g3Kontrol(ie: Rec): Promise<{ hata?: string; fai?: string }> {
  const sk = ref(ie, 'k3_sipariskalemi');
  if (!ie.k3_faigerekli || !sk) return {};
  const { ies, partiler } = await kalemPartileri(sk);
  const no = partiOf(ie).no;
  if (!partiler.some(p => p.no < no && p.durum !== 6)) return {};
  const [fai, need] = await Promise.all([approvedFai(ie.k3_parcano, ie.k3_parcarev), faiNeed(ie.k3_parcano, ie.k3_parcarev)]);
  if (fai && !need.need) return { fai: fai.k3_faiid };
  const once = faiSirasi(partiler, ie.k3_isemriid);
  return once ? { hata: `G3: ilk parça onayı (FAI) Parti ${once.no} (${ies.find(i => i.k3_isemriid === once.id)?.k3_iseno}) üzerinde yapılır. FAI onaylanmadan bu partiye G2 verilemez.` } : {};
}

/** Üretimi başlamamış iş emrinin G2'sini geri alır; kontrol listesi kalır, onay yeniden istenir. */
async function g2GeriAl(ie: Rec, gerekce: string, who: string) {
  if (!gerekce.trim()) throw new Error('G2 verilmiş; geri almak için gerekçe yazılmalı.');
  await update(SET.isemri, ie.k3_isemriid, { k3_g2onay: false, k3_g2zaman: null, k3_g2onaylayan: null, k3_durum: C(0), k3_kalitenot: notEkle(ie, `G2 geri alındı (önceki onay: ${ie.k3_g2onaylayan ?? '—'}): ${gerekce.trim()} ${damga(who)}`) });
  const sipId = ref(ie, 'k3_siparis'); if (!sipId) return;
  const [sip, diger] = await Promise.all([get(SET.siparis, sipId, ['k3_durum']), list(SET.isemri, { filter: `_k3_siparis_value eq ${sipId} and k3_g2onay eq true and k3_durum ne ${C(6)}`, select: ['k3_isemriid'], top: 1 })]);
  if (sip.k3_durum === C(2) && !diger.length) await update(SET.siparis, sipId, { k3_durum: C(1) });
}

export type Bolme = { adet: number; ilkUrun?: string; plabas: string; plabit: string; gerekce: string };
/** Üretimi başlamamış iş emrini böler: `adet` ürün yeni partiye geçer. Yarıda kalırsa yeni parti iptal edilir ve ürünler geri bağlanır. */
export async function boluIsEmri(ieId: string, p: Bolme, who: string, byId: Map<string, Rec>): Promise<string> {
  const ie = await get(SET.isemri, ieId), sk = ref(ie, 'k3_sipariskalemi');
  if (!sk) throw new Error('İş emri bir sipariş kalemine bağlı değil; bölünemez.');
  const [ops, tk, us, kp] = await Promise.all([
    listAll(SET.isemriop, { filter: `_k3_isemri_value eq ${ieId}` }), list(SET.tuketim, { filter: `_k3_isemri_value eq ${ieId}`, select: ['k3_tuketimid'], top: 1 }),
    listAll(SET.urun, { filter: `_k3_isemri_value eq ${ieId}`, select: ['k3_urunid', 'k3_urunkodu'] }), kalemPartileri(sk),
  ]);
  const adet = ie.k3_planlanan ?? 0;
  const e = bolmeHatasi({ durum: partiOf(ie).durum, adet, yeni: p.adet, baslayan: ops.some(o => ![C(0), C(4)].includes(o.k3_durum)), tuketim: tk.length > 0 });
  if (e) throw new Error(e);
  if (us.length !== adet) throw new Error(`İş emri ${adet} adet ama ${us.length} ürün ID bağlı; bölmeden önce düzeltilmeli.`);
  const kodlar = us.map(u => ({ id: u.k3_urunid as string, kod: u.k3_urunkodu as string })).sort((a, b) => a.kod.localeCompare(b.kod));
  const giden = urunSec(kodlar, p.adet, p.ilkUrun || kodlar[adet - p.adet].kod); // varsayılan: son ürünler yeni partiye geçer
  const no = Math.max(...kp.partiler.map(x => x.no)) + 1, eskiNo = partiOf(ie).no;
  if (ie.k3_g2onay) await g2GeriAl(ie, p.gerekce, who);
  const onayliFai = ref(ie, 'k3_fai') && (await get(SET.fai, ref(ie, 'k3_fai')!, ['k3_durum'])).k3_durum === C(3) ? ref(ie, 'k3_fai') : undefined;
  let yeni = '';
  try {
    await update(SET.isemri, ieId, { k3_planlanan: adet - p.adet, k3_partino: eskiNo });
    const y = await create(SET.isemri, {
      'k3_siparis@odata.bind': bind(SET.siparis, ref(ie, 'k3_siparis')!), 'k3_sipariskalemi@odata.bind': bind(SET.sipariskalemi, sk),
      ...(ref(ie, 'k3_musteri') ? { 'k3_musteri@odata.bind': bind(SET.musteri, ref(ie, 'k3_musteri')!) } : {}), ...(ref(ie, 'k3_rota') ? { 'k3_rota@odata.bind': bind(SET.rota, ref(ie, 'k3_rota')!) } : {}),
      ...(onayliFai ? { 'k3_fai@odata.bind': bind(SET.fai, onayliFai) } : {}),
      k3_revizyon: 0, k3_partino: no, k3_parcano: ie.k3_parcano, k3_parcarev: ie.k3_parcarev, k3_parcaadi: ie.k3_parcaadi, k3_planlanan: p.adet, k3_tur: ie.k3_tur,
      k3_plabas: p.plabas || null, k3_plabit: p.plabit || null, k3_durum: C(0), k3_talimat: ie.k3_talimat, k3_g2onay: false, k3_g2kontrol: '{}', k3_bomkontrol: !!ie.k3_bomkontrol, k3_faigerekli: !!ie.k3_faigerekli,
      k3_kalitenot: `${ie.k3_iseno} (Parti ${eskiNo}) bölünerek açıldı: ${giden.length} adet, ${giden[0].kod} – ${giden[giden.length - 1].kod} ${damga(who)}`,
    });
    yeni = y.k3_isemriid as string;
    await sirali(ops.map(o => () => create(SET.isemriop, {
      k3_ad: o.k3_ad, 'k3_isemri@odata.bind': bind(SET.isemri, yeni), ...(ref(o, 'k3_operasyon') ? { 'k3_operasyon@odata.bind': bind(SET.operasyon, ref(o, 'k3_operasyon')!) } : {}),
      k3_sira: o.k3_sira, k3_wi: o.k3_wi, k3_durum: o.k3_durum, k3_kkonay: false, k3_gozlem: o.k3_gozlem,
    })));
    await urunBagla(giden.map(u => u.id), yeni);
  } catch (err) {
    await sirali(giden.map(u => () => update(SET.urun, u.id, { 'k3_isemri@odata.bind': bind(SET.isemri, ieId) }))).catch(() => undefined);
    await update(SET.isemri, ieId, { k3_planlanan: adet }).catch(() => undefined);
    if (yeni) await update(SET.isemri, yeni, { k3_durum: C(6) }).catch(() => undefined);
    throw new Error(`İş emri bölünemedi, adetler ve ürünler geri alındı.${ie.k3_g2onay ? ' G2 onayı yeniden verilmeli.' : ''} ${(err as Error).message}`);
  }
  const son = await get(SET.isemri, ieId, ['k3_iseno', 'k3_kalitenot', '_k3_bom_value']);
  const yeniNo = (await get(SET.isemri, yeni, ['k3_iseno'])).k3_iseno;
  await update(SET.isemri, ieId, { k3_kalitenot: notEkle(son, `İş emri bölündü: ${p.adet} adet ${yeniNo} (Parti ${no}) iş emrine geçti, ${adet - p.adet} adet kaldı.${p.gerekce.trim() ? ` ${p.gerekce.trim()}` : ''} ${damga(who)}`) });
  // Planlanan malzeme miktarları iki partide de değişti; liste yenilenemezse k3_bom boş kalır ve G2 ekranda yeniden alınmasını ister.
  if (ie.k3_bomkontrol) for (const id of [ieId, yeni]) {
    try { await bomuIsEmrineAl(id, byId); } catch { await update(SET.isemri, id, { 'k3_bom@odata.bind': null }).catch(() => undefined); }
  }
  return yeni;
}
