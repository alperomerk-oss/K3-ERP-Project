// Offer → order conversion: creates the order, its lines, customer lots and the product IDs (step 3 → step 4).
import { bind, C, create, get, isDuplicate, list, ref, SET, update, type Rec } from './data';
import { lastLot, urunId } from './numbering';

export type PoInfo = { no: string; rev: string; tarih: string; kalemNo: Record<string, string> };

async function inChunks<T>(items: T[], size: number, fn: (t: T) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}

export async function createOrder(teklif: Rec, kalemler: Rec[], po: PoInfo, onProgress: (s: string) => void): Promise<string> {
  const musteriId = ref(teklif, 'k3_musteri')!;
  const musteri = await get(SET.musteri, musteriId, ['k3_musteriid', 'k3_kod', 'k3_ad', 'k3_sonlot']);
  const mmm: string = musteri.k3_kod;
  const siparisNo: string = teklif.k3_anano;
  if (!po.no.trim()) throw new Error('Müşteri PO no zorunlu');
  if (!kalemler.length) throw new Error('Teklifte kalem yok');
  for (const k of kalemler) {
    const q = Math.round(k.k3_miktar ?? 0);
    if (q < 1 || q > 999) throw new Error(`Satır ${k.k3_satir}: miktar 1–999 adet olmalı (lot başına en çok 999 parça)`);
  }
  const exists = await list(SET.siparis, { select: ['k3_siparisid'], filter: `k3_siparisno eq '${siparisNo}'` });
  if (exists.length) throw new Error(`${siparisNo} numaralı sipariş zaten var`);

  // Lots: customer-based, ever increasing, one lot per order line.
  let lot = await lastLot(musteri);
  const plan = kalemler.map(k => ({ k, lot: ++lot, qty: Math.round(k.k3_miktar) }));
  for (const p of plan) {
    const clash = await list(SET.urun, { select: ['k3_urunid'], filter: `_k3_musteri_value eq ${musteriId} and k3_lot eq ${p.lot}`, top: 1 });
    if (clash.length) throw new Error(`Lot ${p.lot} başka bir siparişte kullanılmış, sayfayı yenileyip tekrar deneyin`);
  }

  onProgress('Sipariş oluşturuluyor…');
  let sip: Rec;
  try {
    sip = await create(SET.siparis, {
      k3_siparisno: siparisNo, 'k3_musteri@odata.bind': bind(SET.musteri, musteriId), 'k3_teklif@odata.bind': bind(SET.teklif, teklif.k3_teklifid),
      k3_musteripono: po.no.trim(), k3_musteriporev: po.rev.trim() || undefined, k3_siparistarihi: po.tarih, k3_durum: C(0), k3_g1onay: false,
    });
  } catch (e) { if (isDuplicate(e)) throw new Error(`${siparisNo} numaralı sipariş zaten var`); throw e; }
  const sipId = sip.k3_siparisid ?? (await list(SET.siparis, { select: ['k3_siparisid'], filter: `k3_siparisno eq '${siparisNo}'` }))[0].k3_siparisid;

  // Reserve lots on the customer before creating IDs, so a parallel order picks the next ones.
  await update(SET.musteri, musteriId, { k3_sonlot: lot });

  let done = 0; const total = plan.reduce((a, p) => a + p.qty, 0);
  for (const { k, lot: l, qty } of plan) {
    const sk = await create(SET.sipariskalemi, {
      k3_ad: `${siparisNo} / ${k.k3_satir}`, 'k3_siparis@odata.bind': bind(SET.siparis, sipId), k3_k3satir: k.k3_satir,
      k3_musteripokalemi: po.kalemNo[k.k3_teklifkalemiid] || undefined, k3_musteriparcano: k.k3_musteriparcano, k3_teknikresimrev: k.k3_teknikresimrev,
      k3_icparcakodu: 0, k3_lot: l, k3_miktar: qty, k3_termin: k.k3_termin,
    });
    const skId = sk.k3_sipariskalemiid ?? (await list(SET.sipariskalemi, { select: ['k3_sipariskalemiid'], filter: `_k3_siparis_value eq ${sipId} and k3_lot eq ${l}` }))[0].k3_sipariskalemiid;
    const pieces = Array.from({ length: qty }, (_, i) => i + 1);
    await inChunks(pieces, 8, async a => {
      await create(SET.urun, {
        k3_urunkodu: urunId(mmm, l, 0, a), 'k3_sipariskalemi@odata.bind': bind(SET.sipariskalemi, skId), 'k3_musteri@odata.bind': bind(SET.musteri, musteriId),
        k3_lot: l, k3_parca: 0, k3_adet: a, k3_durum: C(0),
      });
      onProgress(`Ürün ID'leri tahsis ediliyor… ${++done}/${total}`);
    });
  }
  await update(SET.teklif, teklif.k3_teklifid, { k3_durum: C(3) });
  return siparisNo;
}

export async function loadOrder(teklifId: string) {
  const sip = (await list(SET.siparis, { filter: `_k3_teklif_value eq ${teklifId}`, top: 1 }))[0];
  if (!sip) return null;
  const kalemler = await list(SET.sipariskalemi, { filter: `_k3_siparis_value eq ${sip.k3_siparisid}`, orderBy: ['k3_k3satir asc'] });
  const urunler = kalemler.length
    ? await list(SET.urun, { select: ['k3_urunid', 'k3_urunkodu', 'k3_lot', 'k3_adet', 'k3_durum', '_k3_sipariskalemi_value'], filter: kalemler.map(k => `_k3_sipariskalemi_value eq ${k.k3_sipariskalemiid}`).join(' or '), orderBy: ['k3_urunkodu asc'] })
    : [];
  return { sip, kalemler, urunler };
}
