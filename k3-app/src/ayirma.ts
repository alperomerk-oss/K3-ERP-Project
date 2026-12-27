// Malzeme ayırma kayıtları (tasarım §5.3–5.5): G2'de ayırır, kapanışta veya G2 geri alınınca bırakır, üretimi başlamamış partiden aktarır.
// Kayıt miktar bazındadır, lota bağlanmaz (k3_hmlot boş kalır). Kalan ayırma tüketimden hesaplanır: isler.ts aktifAyirmalar.
import { bind, C, create, get, list, listAll, nowIso, ref, SET, today, update, type Rec } from './data';
import { yuvarla } from './ihtiyac';
import { AYR, aktifAyirmalar, isleriOku } from './isler';
import { aktarmaHatasi, dagitim, tuketimSiniri, type Ayrilan } from './planlama';

const damga = (who: string) => `(${who}, ${new Date().toLocaleString('tr-TR')})`;
export const notEkle = (ie: Rec, s: string) => [ie.k3_kalitenot, s].filter(Boolean).join('\n');
const TASLAK_SN = 120; // G2'si yarıda kalmış ayırma bu süreden sonra hesaba katılmaz

/** Aktif ayırmayı kapatır. `durum` verilmezse tamamı kullanılan "Kullanıldı", kalanı olan "Serbest bırakıldı" olur. */
export async function birak(ieId: string, neden: string, who: string, durum?: number) {
  const [rs, tk] = await Promise.all([listAll(SET.ayirma, { filter: `_k3_isemri_value eq ${ieId} and k3_durum eq ${AYR.aktif}` }), aktifAyirmalar({ sadece: ieId })]);
  const kalan = [...(tk.get(ieId)?.ayrilan ?? [])];
  for (const r of rs) {
    const i = kalan.findIndex(k => k.malzeme === ref(r, 'k3_malzeme') && (k.satir ?? null) === (ref(r, 'k3_isemrimalzeme') ?? null)), n = i < 0 ? 0 : kalan.splice(i, 1)[0].miktar;
    await update(SET.ayirma, r.k3_ayirmaid, { k3_kullanilan: yuvarla((r.k3_miktar ?? 0) - n), k3_durum: durum ?? (n > 0 ? AYR.serbest : AYR.kullanildi), k3_neden: `${neden} ${damga(who)}`.slice(0, 1000) });
  }
}

/** Partinin malzemesini ayırır. Aynı anda verilen başka bir G2 stoğu aldıysa ayırma bırakılır ve hata döner. */
export async function ayir(ie: Rec, xs: Ayrilan[], who: string, byId: Map<string, Rec>) {
  const id = ie.k3_isemriid as string;
  await birak(id, 'Tamamlanmamış G2 onayından kalan ayırma', who, AYR.serbest);
  if (!xs.length) return;
  try {
    for (const x of xs) await create(SET.ayirma, {
      k3_ad: `${ie.k3_iseno} / ${byId.get(x.malzeme)?.k3_kod ?? ''}`.slice(0, 100), 'k3_isemri@odata.bind': bind(SET.isemri, id), 'k3_malzeme@odata.bind': bind(SET.malzeme, x.malzeme),
      ...(x.satir ? { 'k3_isemrimalzeme@odata.bind': bind(SET.isemrimalzeme, x.satir) } : {}), k3_miktar: x.miktar, k3_kullanilan: 0, k3_durum: AYR.aktif, k3_neden: 'G2 üretime izin', k3_yapan: who, k3_zaman: nowIso(),
    });
    // Kayıt önce yazıldığı için sonra ayıran, önce ayıranı mutlaka görür. Aynı saniyede yazılan da önce sayılır.
    const [d, son] = await Promise.all([isleriOku(byId, { siparis: ref(ie, 'k3_siparis') ?? undefined, taslakAyirma: true }), list(SET.ayirma, { filter: `_k3_isemri_value eq ${id} and k3_durum eq ${AYR.aktif}`, select: ['createdon'], orderBy: ['createdon desc'], top: 1 })]);
    const an = son[0].createdon as string, hepsi = await aktifAyirmalar({ taslak: true });
    const once = d.isler.filter(i => i.ayrilan && i.id !== id && i.ayirmaZaman! <= an && (hepsi.get(i.id)?.ie.k3_g2onay || Date.parse(an) - Date.parse(i.ayirmaZaman!) < TASLAK_SN * 1000));
    const ben = d.isler.filter(i => i.id === id).map(i => ({ ...i, ayirmaZaman: '9' }));
    const eksik = dagitim({ isler: [...once, ...ben], lotlar: d.lotlar, yol: [], bugun: today() }).get(id)?.karsiliksiz;
    if (!eksik || eksik.length) throw new Error('Malzeme az önce başka bir iş emrine ayrıldı; stok artık yetmiyor. Sayfayı yenileyip malzeme durumuna bakın.');
  } catch (e) { await birak(id, 'G2 tamamlanamadı', who, AYR.serbest).catch(() => undefined); throw e; }
}

/** Üretimi başlamamış iş emrinin G2'sini geri alır: iki onay düşer, kontrol listesi kalır, ayrılan malzeme serbest kalır. */
export async function g2GeriAl(ie: Rec, gerekce: string, who: string, durum = AYR.serbest) {
  if (!gerekce.trim()) throw new Error('G2 verilmiş; geri almak için gerekçe yazılmalı.');
  const onay = [ie.k3_g2onaylayan, ie.k3_g2kaliteonaylayan].filter(Boolean).join(', ') || '—';
  await update(SET.isemri, ie.k3_isemriid, { k3_g2onay: false, k3_g2zaman: null, k3_g2onaylayan: null, k3_g2kalitezaman: null, k3_g2kaliteonaylayan: null, k3_durum: C(0), k3_kalitenot: notEkle(ie, `G2 geri alındı (önceki onay: ${onay}): ${gerekce.trim()} ${damga(who)}`) });
  await birak(ie.k3_isemriid, gerekce.trim(), who, durum);
  const sipId = ref(ie, 'k3_siparis'); if (!sipId) return;
  const [sip, diger] = await Promise.all([get(SET.siparis, sipId, ['k3_durum']), list(SET.isemri, { filter: `_k3_siparis_value eq ${sipId} and k3_g2onay eq true and k3_durum ne ${C(6)}`, select: ['k3_isemriid'], top: 1 })]);
  if (sip.k3_durum === C(2) && !diger.length) await update(SET.siparis, sipId, { k3_durum: C(1) });
}

export type AktarmaAdayi = { ie: Rec; malzeme: string; miktar: number };
/** Eksik malzemeyi ayırmış, üretimi başlamamış partiler. */
export async function aktarmaAdaylari(ieId: string, malzemeler: string[]): Promise<AktarmaAdayi[]> {
  return [...(await aktifAyirmalar()).values()].filter(a => a.ie.k3_isemriid !== ieId && a.ie.k3_durum === C(1))
    .flatMap(a => [...new Set(a.ayrilan.map(x => x.malzeme))].filter(m => malzemeler.includes(m)).map(malzeme => ({ ie: a.ie, malzeme, miktar: yuvarla(a.ayrilan.filter(x => x.malzeme === malzeme).reduce((t, x) => t + x.miktar, 0)) })));
}
/** Kaynak partinin G2'si geri alınır ve bütün ayırması serbest kalır; hedef iş emri malzemeyi kendi G2'sinde ayırır. */
export async function aktar(kaynakId: string, hedefId: string, gerekce: string, who: string) {
  const [k, h, ops, tk] = await Promise.all([get(SET.isemri, kaynakId), get(SET.isemri, hedefId), listAll(SET.isemriop, { filter: `_k3_isemri_value eq ${kaynakId}`, select: ['k3_durum'] }), list(SET.tuketim, { filter: `_k3_isemri_value eq ${kaynakId}`, select: ['k3_tuketimid'], top: 1 })]);
  const e = aktarmaHatasi({ durum: k.k3_durum - C(0), g2: !!k.k3_g2onay, baslayan: ops.some(o => ![C(0), C(4)].includes(o.k3_durum)), tuketim: tk.length > 0, gerekce });
  if (e) throw new Error(e);
  await g2GeriAl(k, `Ayrılan malzeme ${h.k3_iseno} iş emrine verildi: ${gerekce.trim()}`, who, AYR.aktarildi);
  await update(SET.isemri, hedefId, { k3_kalitenot: notEkle(h, `${k.k3_iseno} iş emrine ayrılmış malzeme bu iş emri için serbest bırakıldı: ${gerekce.trim()} ${damga(who)}`) });
}

/** Tüketim, başka partiye ayrılmış stoktan yapılamaz. `stok`: malzemenin kullanılabilir toplam stoğu. */
export async function ayirmaSiniri(ieId: string, malzeme: string, miktar: number, stok: number): Promise<string | null> {
  const t = (xs: Ayrilan[]) => yuvarla(xs.filter(x => x.malzeme === malzeme).reduce((a, x) => a + x.miktar, 0));
  const hepsi = await aktifAyirmalar(), diger = yuvarla([...hepsi].filter(([id]) => id !== ieId).reduce((a, [, x]) => a + t(x.ayrilan), 0));
  return tuketimSiniri({ miktar, kendi: t(hepsi.get(ieId)?.ayrilan ?? []), diger, stok });
}
