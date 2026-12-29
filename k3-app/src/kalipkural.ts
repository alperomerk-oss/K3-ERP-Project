// Kalıp kartı, bakım kaydı ve ürünün hangi kalıpta üretildiği (urun.k3_kalipno). Saf kurallar: bakim.ts. Ekran: Kaliplar.tsx.
import { C, create, fmtDate, get, isDuplicate, list, listAll, SET, today, update, type Rec } from './data';
import { bakimDurumu, sonrakiBakim } from './bakim';
import { log, stamp } from './onay';

export type KalipForm = { no: string; ad: string; parcano: string; konum: string; son: string; gun: string; notlar: string };
export const bosKalip = (): KalipForm => ({ no: '', ad: '', parcano: '', konum: '', son: '', gun: '', notlar: '' });
export const kalipFormu = (k: Rec): KalipForm => ({ no: k.k3_kalipno ?? '', ad: k.k3_ad ?? '', parcano: k.k3_parcano ?? '', konum: k.k3_konum ?? '', son: k.k3_sonbakim ?? '', gun: k.k3_bakimgun ? String(k.k3_bakimgun) : '', notlar: k.k3_notlar ?? '' });
export const kaliplar = () => listAll(SET.kalip, { orderBy: ['k3_kalipno asc'] });
export const durumOf = (k: Rec) => bakimDurumu({ pasif: !!k.k3_pasif, sonraki: k.k3_sonrakibakim ?? undefined }, today());

export async function saveKalip(rec: Rec | undefined, f: KalipForm, who: string): Promise<string> {
  if (!f.no.trim()) throw new Error('Kalıp no zorunlu.');
  if (!f.ad.trim()) throw new Error('Kalıp adı zorunlu.');
  const gun = f.gun.trim() ? Number(f.gun) : undefined;
  if (gun != null && !(Number.isInteger(gun) && gun >= 1 && gun <= 3650)) throw new Error('Bakım aralığı (gün) 1 ile 3650 arasında tam sayı olmalı.');
  if (f.son && f.son > today()) throw new Error('Son bakım gelecekte olamaz.');
  if (rec && f.no.trim() !== rec.k3_kalipno) { // ürün kayıtları kalıbı numarasıyla tutar
    const u = await list(SET.urun, { filter: `k3_kalipno eq '${String(rec.k3_kalipno).replace(/'/g, "''")}'`, select: ['k3_urunid'], top: 1 });
    if (u.length) throw new Error('Kalıp no değiştirilemez: bu kalıpla üretilmiş ürün kaydı var.');
  }
  const body = { k3_kalipno: f.no.trim(), k3_ad: f.ad.trim(), k3_parcano: f.parcano.trim() || null, k3_konum: f.konum.trim() || null, k3_sonbakim: f.son || null, k3_bakimgun: gun ?? null,
    k3_sonrakibakim: sonrakiBakim(f.son || undefined, gun) ?? null, k3_notlar: f.notlar.trim() || null, k3_gecmis: log(rec, who, rec ? 'Kalıp kartı güncellendi.' : 'Kalıp kartı açıldı.') };
  try {
    if (rec) { await update(SET.kalip, rec.k3_kalipid, body); return rec.k3_kalipid; }
    const r = await create(SET.kalip, { ...body, k3_pasif: false });
    return r.k3_kalipid;
  } catch (e) { if (isDuplicate(e)) throw new Error(`Kalıp no ${f.no.trim()} kullanılıyor.`); throw e; }
}
/** Yapılan bakımı kaydeder; sonraki bakım aralıktan hesaplanır. */
export async function bakimKaydet(id: string, tarih: string, not: string, who: string) {
  const k = await get(SET.kalip, id);
  if (!tarih) throw new Error('Bakım tarihi zorunlu.');
  if (tarih > today()) throw new Error('Bakım tarihi gelecekte olamaz.');
  if (k.k3_sonbakim && tarih < k.k3_sonbakim) throw new Error(`Bakım tarihi son bakımdan (${fmtDate(k.k3_sonbakim)}) önce olamaz.`);
  if (!not.trim()) throw new Error('Yapılan işlem zorunlu.');
  const sonraki = sonrakiBakim(tarih, k.k3_bakimgun ?? undefined);
  await update(SET.kalip, id, { k3_sonbakim: tarih, k3_sonrakibakim: sonraki ?? null, k3_gecmis: log(k, who, `Bakım yapıldı (${fmtDate(tarih)}): ${not.trim()}${sonraki ? ` Sonraki bakım ${fmtDate(sonraki)}.` : ''}`) });
}
export async function kalipPasif(id: string, pasif: boolean, neden: string, who: string) {
  if (!neden.trim()) throw new Error('Gerekçe zorunlu.');
  const k = await get(SET.kalip, id);
  await update(SET.kalip, id, { k3_pasif: pasif, k3_gecmis: log(k, who, `${pasif ? 'Kullanım dışı bırakıldı' : 'Yeniden kullanıma alındı'}: ${neden.trim()}`) });
}

/** Ürünlerin üretildiği kalıp. Bakımı geçmiş kalıp engellemez, iş emri notuna UYARI yazılır; kullanım dışı kalıp seçilemez. */
export async function urunKalipKaydet(ieId: string, urunler: Rec[], secim: Record<string, string>, ks: Rec[], who: string): Promise<string> {
  const degisen = urunler.filter(u => u.k3_urunid in secim && secim[u.k3_urunid].trim() !== (u.k3_kalipno ?? ''));
  if (!degisen.length) throw new Error('Değişen kalıp no yok.');
  if (degisen.some(u => u.k3_durum === C(6))) throw new Error('Sevk edilmiş ürünün kalıp no kaydı değiştirilemez.');
  const kart = (no: string) => ks.find(k => k.k3_kalipno === no), nolar = [...new Set(degisen.map(u => secim[u.k3_urunid].trim()).filter(Boolean))];
  for (const no of nolar) { const k = kart(no); if (!k) throw new Error(`Kalıp no ${no} kayıtlı değil; önce kalıp kartını açın.`); if (k.k3_pasif) throw new Error(`Kalıp no ${no} kullanım dışı.`); }
  for (const u of degisen) await update(SET.urun, u.k3_urunid, { k3_kalipno: secim[u.k3_urunid].trim() || null });
  const gecmis = nolar.filter(no => durumOf(kart(no)!) === 'Bakımı geçti');
  const ie = await get(SET.isemri, ieId, ['k3_kalitenot']);
  await update(SET.isemri, ieId, { k3_kalitenot: [ie.k3_kalitenot, `${stamp(who)}: Kalıp no: ${degisen.map(u => `${u.k3_urunkodu} ${u.k3_kalipno || '—'} → ${secim[u.k3_urunid].trim() || '—'}`).join(', ')}.${gecmis.length ? ` UYARI: bakımı geçmiş kalıp (${gecmis.join(', ')}).` : ''}`].filter(Boolean).join('\n') });
  return `${degisen.length} ürünün kalıp no kaydedildi${gecmis.length ? `. Bakımı geçmiş kalıp: ${gecmis.join(', ')}` : ''}`;
}
