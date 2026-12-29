// G1 sipariş ve sözleşme gözden geçirme: FR-SAL-001-01 r03 (17 madde) ve QP-SAL-001 §7.2 onayları. Saf kurallar, import yok. Testler: test/g1.test.ts
const SART = '"Evet" = şart var. Nasıl karşılanacağını açıklamaya yazın';
export const G1_ITEMS: { n: number; t: string; ipucu?: string }[] = [
  { n: 1, t: 'Teknik resim ve 3D CAD modeli eksiksiz, okunabilir ve son revizyonda mı?' },
  { n: 2, t: 'Tasarım otoritesi (§8.3): parça çizimi ve malzeme spesifikasyonu müşteri onaylı mı?' },
  { n: 3, t: 'Belirtilen prepreg, yapıştırıcı ve kimyasallar onaylı tedarikçi listesinde (ASL) var mı?' },
  { n: 4, t: 'Hammadde temin süresi istenen teslim tarihini karşılıyor mu?' },
  { n: 5, t: 'Kalıp ve trim fikstürü mevcut mu? Değilse süresi ve maliyeti plana alındı mı?' },
  { n: 6, t: 'Temiz oda ve serim masaları parçanın boyutuna ve kat sayısına uygun mu?' },
  { n: 7, t: 'Parça otoklav (2,5 m × 6 m) ve fırına sığıyor mu, kür kapasitesi müsait mi?' },
  { n: 8, t: 'CNC robotunun çalışma alanı kenar kesme ve delme için yeterli mi?' },
  { n: 9, t: 'Boyutsal ve geometrik toleranslar kabiliyetimiz (±0,05 mm) içinde mi?' },
  { n: 10, t: 'İstenen NDT (A-Scan, 3D optik tarama) cihazlarımızla karşılanıyor mu?' },
  { n: 11, t: 'AS9102 FAI paketi veya müşteri kaynak denetimi şartı var mı?', ipucu: SART },
  { n: 12, t: 'Özel kasa, sandık, nem alıcı veya şok göstergeli ambalaj talebi var mı?', ipucu: SART },
  { n: 13, t: 'Yasal, ihracat ve çevre istekleri: ITAR/EAR kısıtı var mı, kimyasal kısıtlara uyum tam mı?', ipucu: 'İki soru tek maddede: kısıt varsa ne olduğunu, uyumu nasıl sağladığınızı açıklamaya yazın' },
  { n: 14, t: 'İş yükü ve üretim takvimine göre teslim tarihi gerçekçi mi?' },
  { n: 15, t: 'Birim fiyat, kur, ödeme vadesi ve cezai şartlar finansal politikaya uygun mu?' },
  { n: 16, t: 'Kabul kriterleri, özel proses şartları ve CoC gereksinimi tanımlı mı?' },
  { n: 17, t: 'Müşteri özel şartları proseslere ve gerekiyorsa tedarikçiye aktarıldı mı? (FR-SAL-002-02)' },
];
export const G1_TUR = ['Tekrar sipariş', 'Yeni parça numarası', 'Yeni müşteri veya ürün tipi'];
export type G1Rol = 'op' | 'kalite' | 'uretim' | 'ust';
export const G1_ROL_AD: Record<G1Rol, string> = { op: 'Operasyon', kalite: 'Kalite', uretim: 'Üretim', ust: 'Üst yönetim' };
/** Sipariş türünün gerektirdiği onaylar. */
export const G1_ROL: G1Rol[][] = [['op'], ['op', 'kalite', 'uretim'], ['op', 'kalite', 'uretim', 'ust']];
export type G1Cevap = 'E' | 'H' | 'S';
/** karar: K kabul · S şartlı kabul · R ret. `kapanis`: şartlı kabulde koşulun kapandığını gösteren kanıt. */
export type G1 = { tur?: number; m: Record<number, { d?: G1Cevap; a: string }>; karar?: 'K' | 'S' | 'R'; kosul?: string; kapanis?: string; onay?: Partial<Record<G1Rol, { ad: string; zaman: string }>>; gecmis?: string[] };
export const parseG1 = (s?: string): G1 => { try { const g = s ? JSON.parse(s) : {}; return { ...g, m: g.m ?? {} }; } catch { return { m: {} }; } };

export type G1Kalem = { satir: number; rev?: string; planbas?: string; termin?: string };
/** Onaydan önce tamamlanması gerekenler. `bugun` verilirse termini geçmiş kalemde başlangıç terminden sonra olabilir; `yeniPlan`: başlangıç geçmişte olamaz (ilk onaya kadar bakılır, sonra gün geçmesi onayları durdurmaz). */
export function g1Eksik(g: G1, kalemler: G1Kalem[], bugun?: string, yeniPlan = false): string[] {
  const e: string[] = [];
  if (g.tur == null) e.push('Sipariş türü zorunlu.');
  const bos = G1_ITEMS.filter(i => !g.m[i.n]?.d), acik = G1_ITEMS.filter(i => ['H', 'S'].includes(g.m[i.n]?.d ?? '') && !g.m[i.n].a.trim());
  if (bos.length) e.push(`Cevaplanmamış: ${bos.map(i => `madde ${i.n}`).join(', ')}.`);
  if (acik.length) e.push(`"Hayır" veya "Şartlı" için açıklama yazın: ${acik.map(i => `madde ${i.n}`).join(', ')}.`);
  for (const k of kalemler) {
    if (!k.rev?.trim()) e.push(`Satır ${k.satir}: teknik resim / model rev zorunlu.`);
    if (!k.planbas) e.push(`Satır ${k.satir}: planlanan üretim başlangıcı zorunlu.`);
    else if (bugun && yeniPlan && k.planbas < bugun) e.push(`Satır ${k.satir}: planlanan üretim başlangıcı geçmişte olamaz.`);
    else if (k.termin && !(bugun && k.termin < bugun) && k.planbas > k.termin) e.push(`Satır ${k.satir}: planlanan üretim başlangıcı terminden sonra olamaz.`);
  }
  if (!g.karar) e.push('Karar zorunlu.');
  else if (g.karar !== 'K' && !g.kosul?.trim()) e.push(g.karar === 'S' ? 'Koşul ve sorumlusu zorunlu.' : 'Ret gerekçesi zorunlu.');
  return e;
}
export const g1Onaylar = (g: G1): G1Rol[] => G1_ROL[g.tur ?? 0];
/** Üst yönetim onayı en son verilir. */
export const g1SiraHatasi = (g: G1, rol: G1Rol): string | undefined => {
  const once = rol === 'ust' ? g1Onaylar(g).filter(r => r !== 'ust' && !g.onay?.[r]) : [];
  return once.length ? `Üst yönetim onayı en son verilir; önce ${once.map(r => G1_ROL_AD[r].toLocaleLowerCase('tr')).join(', ')} onayı gerekli.` : undefined;
};
/** Bütün onaylar verildi ve şartlı kabulün koşulu kapandı. */
export const g1Tamam = (g: G1) => (g.karar === 'K' || (g.karar === 'S' && !!g.kapanis?.trim())) && g1Onaylar(g).every(r => g.onay?.[r]);
export const turOner = (p: { oncekiSiparis: number; yeniParca: boolean }) => (p.oncekiSiparis === 0 ? 2 : p.yeniParca ? 1 : 0);
