// Güncel kur: TCMB'nin resmî günlük bülteni (döviz satış). Bülten, "TCMB Kur" özel bağlayıcısıyla sunucuda okunur (tools/tcmb):
// TCMB sayfası tarayıcıdan okunmaya izin vermez, Power Apps da uygulamanın dış adrese doğrudan bağlanmasını engeller.
// Bülten iş günleri 15.30'da yayınlanır; hafta sonu ve tatilde son iş gününün kuru gelir.
import { TCMBKurService } from './generated';
import { TRY, type TlKur } from './para';

let son: { at: number; p: Promise<TlKur> } | null = null;

async function oku(): Promise<TlKur> {
  const r = await TCMBKurService.GunlukKur();
  const x = r?.data as { tarih?: string; eurSatis?: number; usdSatis?: number } | undefined;
  if (!r?.success || !x?.tarih || !(Number(x.eurSatis) > 0) || !(Number(x.usdSatis) > 0)) throw new Error(r?.error?.message || 'TCMB kuru okunamadı');
  return { tarih: x.tarih, kaynak: 'TCMB döviz satış', tl: { [TRY + 1]: Number(x.eurSatis), [TRY + 2]: Number(x.usdSatis) } };
}
/** Bir saat bellekte tutulur; `yenile` yeniden okur. */
export function guncelKur(yenile = false): Promise<TlKur> {
  if (son && !yenile && Date.now() - son.at < 36e5) return son.p;
  const p = oku();
  son = { at: Date.now(), p };
  p.catch(e => { console.error('Kur', e); son = null; });
  return p;
}
