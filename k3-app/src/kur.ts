// Güncel kur: TCMB döviz alış ve satışının ortası. TCMB'nin kendi sayfası tarayıcıdan okunmaya izin vermediği için aynı veriyi yayınlayan
// api.frankfurter.dev okunur (anahtar istemez; yalnız para birimi kodu gönderilir).
// Power Apps dış adresleri varsayılan olarak engeller: ortam ayarlarında Content security policy → App → connect-src'ye bu adres eklenmelidir.
import { TRY, type TlKur } from './para';

const ADRES = 'https://api.frankfurter.dev';
let son: { at: number; p: Promise<TlKur> } | null = null;

async function bir(kod: string): Promise<{ date: string; rate: number }> {
  const r = await fetch(`${ADRES}/v2/rates?base=${kod}&quotes=TRY&providers=TCMB`, { signal: AbortSignal.timeout(10000) });
  const x = r.ok ? (await r.json())[0] : null;
  if (!(x?.rate > 0) || !x?.date) throw new Error('Kur okunamadı');
  return x;
}
/** Bir saat bellekte tutulur; `yenile` yeniden okur. */
export function guncelKur(yenile = false): Promise<TlKur> {
  if (son && !yenile && Date.now() - son.at < 36e5) return son.p;
  const p = Promise.all([bir('EUR'), bir('USD')]).then(([e, u]) => ({ tarih: e.date < u.date ? e.date : u.date, kaynak: 'TCMB orta kuru', tl: { [TRY + 1]: e.rate, [TRY + 2]: u.rate } }));
  son = { at: Date.now(), p };
  p.catch(() => { son = null; });
  return p;
}
