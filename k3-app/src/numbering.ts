// K3 numbering rules (from K3_Izlenebilirlik_Adimlari / FR-MFG-006):
//   K3 iç no      MMMYYAAGGSS   customer(3) + year(2) + month(2) + day(2) + daily sequence per customer(2)
//   Teklif no     TKL-<iç no>-rXX
//   Sipariş no    = the accepted offer's iç no (same number carries through the chain)
//   Ürün ID       MMM-LLL-PPP-AAA  customer, customer lot (ever increasing), internal part (000 = main), piece 001–999
// Uniqueness is enforced by Dataverse alternate keys; callers retry on duplicate.
import { list, SET, pad, type Rec } from './data';

export function datePart(d = new Date()) {
  return pad(d.getFullYear() % 100, 2) + pad(d.getMonth() + 1, 2) + pad(d.getDate(), 2);
}

/** Next free K3 iç no for a customer today, looking at both offers and orders. */
export async function nextIcNo(musteriKod: string, skip = 0): Promise<string> {
  const base = musteriKod + datePart();
  const [t, s] = await Promise.all([
    list(SET.teklif, { select: ['k3_anano'], filter: `startswith(k3_anano,'${base}')` }),
    list(SET.siparis, { select: ['k3_siparisno'], filter: `startswith(k3_siparisno,'${base}')` }),
  ]);
  const used = [...t.map(r => r.k3_anano), ...s.map(r => r.k3_siparisno)]
    .map((n: string) => parseInt(n?.slice(base.length, base.length + 2), 10)).filter(n => !isNaN(n));
  const next = (used.length ? Math.max(...used) : 0) + 1 + skip;
  if (next > 99) throw new Error(`${base} için günlük 99 numara sınırı doldu`);
  return base + pad(next, 2);
}

export const teklifNo = (icNo: string, rev: number) => `TKL-${icNo}-r${pad(rev, 2)}`;
export const urunId = (mmm: string, lot: number, parca: number, adet: number) => `${mmm}-${pad(lot, 3)}-${pad(parca, 3)}-${pad(adet, 3)}`;

/** Highest lot already used for a customer (from the counter on the customer and existing product IDs). */
export async function lastLot(musteri: Rec): Promise<number> {
  const ids = await list(SET.urun, { select: ['k3_lot'], filter: `_k3_musteri_value eq ${musteri.k3_musteriid}`, orderBy: ['k3_lot desc'], top: 1 });
  return Math.max(musteri.k3_sonlot ?? 0, ids[0]?.k3_lot ?? 0);
}
