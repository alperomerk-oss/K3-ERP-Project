// Üretim kayıtlarının saf kuralları (Dataverse yok; testleri test/uretimkural.test.ts): eksik malzeme tüketimi (FR-MFG-001 B),
// kür çevrimi değerleri (FR-MFG-001 C1, QP-MFG-002) ve tesliminde kalan raf ömrü (QP-PUR-002 flowdown).

export type Adim = { id: string; sira: number; operasyon?: string; mz: boolean; durum: 'acik' | 'bitti' | 'atlandi' };
/** Malzeme listesi satırı. Listesi olmayan eski iş emrinde tek satır verilir: "hammadde" ve toplam tüketim. */
export type MzSatir = { ad: string; operasyon?: string; planlanan?: number; kullanilan: number };
/** `bitir`: adım bitiriliyor · `kur`: kür adımı başlatılıyor · `kapat`: iş emri kapatılıyor. */
export type An = { tip: 'bitir' | 'kur'; adim: string } | { tip: 'kapat' };

/**
 * Şu an kaydı olması gerektiği hâlde hiç tüketilmemiş satırlar. Satır bir adıma bağlıysa o adım bitmeden kaydedilir;
 * bağlı değilse (ya da adımı uygulanmıyorsa) son malzeme adımı bitmeden. Kürden sonra malzeme artık eklenemeyeceği için kür, öncesindeki satırları bekler.
 */
export function eksikTuketim(satirlar: MzSatir[], adimlar: Adim[], an: An): string[] {
  const bos = satirlar.filter(s => !(s.kullanilan > 0) && s.planlanan !== 0);
  if (an.tip === 'kapat') return bos.map(s => s.ad);
  const etkin = adimlar.filter(a => a.durum !== 'atlandi'), ben = etkin.find(a => a.id === an.adim);
  if (!ben) return [];
  return bos.filter(s => {
    const bagli = s.operasyon ? etkin.filter(a => a.operasyon === s.operasyon) : [];
    const yerler = bagli.length ? bagli : etkin.filter(a => a.mz);
    if (!yerler.length) return false; // hiçbir adımda kaydedilemez; kapanışta sorulur
    if (an.tip === 'kur') return yerler.every(a => a.sira < ben.sira);
    return yerler.some(a => a.id === ben.id) && !yerler.some(a => a.id !== ben.id && a.durum === 'acik');
  }).map(s => s.ad);
}

export type KurDeger = { hedef: number | null; alt: number | null; ust: number | null; sure: number | null; bas?: string; bit?: string };
/** Kür çevrimi değerlerindeki ilk hata. `uygun`: karar "Parametreler uygun" — bu kararın dayandığı ölçümler eksiksiz ve limit içinde olmalı. */
export function kurHatasi(v: KurDeger, uygun: boolean, simdi: Date): string | null {
  const ad = { hedef: 'Sıcaklık hedef', alt: 'Alt / üst limit: alt', ust: 'Alt / üst limit: üst', sure: 'Kürleme süresi' } as const;
  for (const k of ['hedef', 'alt', 'ust', 'sure'] as const) {
    if (v[k] != null && Number.isNaN(v[k])) return `${ad[k]} geçerli bir sayı olmalı.`;
    if (uygun && v[k] == null) return `${ad[k]} yazılmalı ("Parametreler uygun" kararı için zorunlu).`;
  }
  if (v.sure != null && v.sure <= 0) return 'Kürleme süresi sıfırdan büyük olmalı.';
  if (v.alt != null && v.ust != null && v.alt > v.ust) return 'Alt / üst limit: alt limit üst limitten büyük olamaz.';
  if (v.hedef != null && ((v.alt != null && v.hedef < v.alt) || (v.ust != null && v.hedef > v.ust))) return 'Sıcaklık hedef, alt ve üst limitin arasında olmalı.';
  if (uygun && !v.bas) return 'Çevrim başlangıcı yazılmalı.';
  if (uygun && !v.bit) return 'Çevrim bitişi yazılmalı.';
  const bas = v.bas ? +new Date(v.bas) : null, bit = v.bit ? +new Date(v.bit) : null;
  if (bas != null && Number.isNaN(bas)) return 'Çevrim başlangıcı geçerli değil.';
  if (bit != null && Number.isNaN(bit)) return 'Çevrim bitişi geçerli değil.';
  if (bas != null && bas > +simdi) return 'Çevrim başlangıcı gelecekte olamaz.';
  if (bit != null && bit > +simdi) return 'Çevrim bitişi gelecekte olamaz; çevrim bitince kaydedin.';
  if (bas != null && bit != null) {
    if (bit <= bas) return 'Çevrim bitişi başlangıçtan sonra olmalı.';
    const dk = Math.floor((bit - bas) / 60000);
    if (uygun && v.sure != null && dk < v.sure) return `Çevrim bitişi: çevrim ${dk} dk sürmüş, kürleme süresi ${v.sure} dk. "Parametreler uygun" seçilemez; saatleri düzeltin veya sapma seçin.`;
  }
  return null;
}

const GUN = 864e5;
const ekle = (gun: string, n: number, birim: string) => {
  const d = new Date(`${gun}T00:00:00Z`);
  if (birim === 'ay' || birim === 'yıl') { const g = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n * (birim === 'yıl' ? 12 : 1)); d.setUTCDate(Math.min(g, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); }
  else d.setUTCDate(d.getUTCDate() + n * (birim === 'hafta' ? 7 : 1));
  return d.toISOString().slice(0, 10);
};
/** `uretimGerek`: şart yüzde olarak verilmiş, hesap için üretim tarihi gerekir. `okunamadi`: şart serbest metin; kişi değerlendirir. */
export type RafSonuc = { hata?: string; uretimGerek?: boolean; okunamadi?: boolean };
/** SA'daki asgari kalan raf ömrü şartını ("%80", "6 ay", "90 gün") teslim gününe göre denetler. */
export function rafOmru(sart: string | undefined, skt: string, uretim: string, bugun: string): RafSonuc {
  const s = (sart ?? '').trim().toLocaleLowerCase('tr');
  if (!s || !skt) return {};
  const y = s.match(/%\s*(\d{1,3})(?![\d.,])|(?<![\d.,])(\d{1,3})\s*%/);
  const m = s.match(/(?<![\d.,])(\d{1,4})\s*(yıl|ay|hafta|gün|gun)(?![a-zçğıöşü]{4,})/);
  if (y && m || !y && !m) return { okunamadi: true };
  if (y) {
    const p = Number(y[1] ?? y[2]);
    if (p > 100) return { okunamadi: true };
    if (!uretim) return { uretimGerek: true };
    const top = Date.parse(skt) - Date.parse(uretim);
    if (!(top > 0)) return { hata: 'son kullanma tarihi üretim tarihinden sonra olmalı' };
    const kalan = Math.floor((100 * (Date.parse(skt) - Date.parse(bugun))) / top);
    return kalan < p ? { hata: `kalan raf ömrü %${Math.max(0, kalan)}; siparişte en az %${p} istenmiş` } : {};
  }
  const sinir = ekle(bugun, Number(m![1]), m![2] === 'gun' ? 'gün' : m![2]);
  return skt < sinir ? { hata: `kalan raf ömrü ${Math.max(0, Math.round((Date.parse(skt) - Date.parse(bugun)) / GUN))} gün; siparişte en az ${m![1]} ${m![2]} istenmiş` } : {};
}
