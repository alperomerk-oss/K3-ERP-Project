// Hata mesajından ilgili form alanlarını bulur. Saf; test/alan.test.ts ile denenir. Ekranda uygulayan: ui.tsx alanaGit.
// Mesajda geçen alan adı, ekrandaki etiketle aynı yazılmalıdır ("Müşteri kodu zorunlu." → "Müşteri kodu (3 hane)").

export type Alan = { ad: string; satir?: number };
/** Etiketten zorunlu işareti, parantez ve noktalama atılır. */
export const duzAd = (s: string) => s.toLocaleLowerCase('tr').replace(/\([^)]*\)/g, ' ').replace(/[*"“”'’:.]/g, ' ').replace(/\s+/g, ' ').trim();
const harf = /[\p{L}\p{N}]/u;
/** Kelime başında başlayan eşleşme: "miktarı zorunlu" → "miktar"; "not" ise "notlar" içinde aranır, "ünvanot" içinde aranmaz. */
function yerler(metin: string, ad: string): [number, number][] {
  const out: [number, number][] = [];
  for (let i = metin.indexOf(ad); i >= 0; i = metin.indexOf(ad, i + 1)) if (i === 0 || !harf.test(metin[i - 1])) out.push([i, i + ad.length]);
  return out;
}
/** Eşleşen alanların sırası. "Satır 20" yazan parça yalnız o satırın alanlarına bakar. "Satır 10: miktar, birim fiyat" yazımında satır virgülden sonra da geçerlidir. Uzun ad kısa adı örter ("talep eden birim" varken "talep eden" seçilmez). */
export function eslesenAlanlar(mesaj: string, alanlar: Alan[]): number[] {
  const out = new Set<number>();
  let son: string | undefined;
  for (const parca of mesaj.split(/[;,]|\.\s/)) {
    const t = duzAd(parca), yeni = /satır (\d+)/.exec(t)?.[1], no = (son = yeni ?? son);
    const bulunan = alanlar.map((a, i) => ({ i, a, y: duzAd(a.ad).length > 2 ? yerler(t, duzAd(a.ad)) : [] }))
      .filter(x => x.y.length);
    const satirli = bulunan.filter(x => no == null || x.a.satir === Number(no));
    const aday = satirli.length || yeni ? satirli : bulunan.filter(x => x.a.satir == null);
    for (const x of aday) if (x.y.some(([b, s]) => !aday.some(z => z !== x && z.y.some(([b2, s2]) => b2 <= b && s2 >= s && s2 - b2 > s - b)))) out.add(x.i);
  }
  return [...out].sort((a, b) => a - b);
}
