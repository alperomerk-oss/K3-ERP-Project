# Parça BOM'u ve malzeme ihtiyacı: uygulama planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Onaylı, revizyonlu parça BOM'undan malzeme ihtiyacını hesaplamak ve satın alma, G2 ve operatör ekranını bu listeye bağlamak.

**Architecture:** Hesap ve karar kuralları bağımlılıksız `ihtiyac.ts` dosyasında saf fonksiyonlardır ve Node ile test edilir. `malzemekural.ts` ve `bomkural.ts` Dataverse okuma/yazmasını yapar; ekranlar yalnız arayüzdür. İş emri, yürürlükteki BOM'un kopyasını taşır.

**Tech Stack:** React 19, TypeScript, Vite, Power Apps code app, Dataverse, Node 24 yerleşik test koşucusu (yeni paket yok).

**Spec:** [2026-12-27-bom-malzeme-ihtiyaci-design.md](../specs/2026-12-27-bom-malzeme-ihtiyaci-design.md)

## Global Constraints

- Dal `feature/musteri-sat-teklif-onay`. Her push'tan önce iki uzak depodan `git pull --rebase`; push yalnız proje sahibi isteyince.
- Dev uygulaması (`e9df6a06-9d51-46da-b569-7f46a60d9f2f`) ile asıl uygulama aynı Dataverse'i kullanır: şema yalnız **eklenir**, hiçbir kolon değişmez veya silinmez.
- `pac code push` yalnız hedef `e9df6a06…` iken çalıştırılır.
- Choice değeri `313000000 + i`; yeni seçenek dizinin sonuna. `Choice` bileşeninin değeri tekrar `C()` içine sarılmaz.
- Arayüz Türkçe. Tablo en çok 7 sütun; liste sayfaları `grid.tsx` kalıbında.
- Dataverse ondalıkları 3 hanelidir (`02_tables.js`, `Precision: 3`).
- Test yalnız TEST kayıtlarıyla; sonunda silinir. TEST ile başlamayan kayıt değiştirilmez.
- `docs/kullanici-kilavuzu/` commit edilmez. Commit'ler dosya yolu verilerek yapılır.
- Commit sonu: `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

## Review Focus

1. **500'den fazla stok hareketi:** `list()` yalnız ilk sayfayı döndürür; stok eksik toplanır ve G2 yanlış engellenir. → Görev 3
2. **3 haneden küçük miktar (0,0005 kg):** Dataverse sessizce yuvarlar, ihtiyaç 0 olur. Kayıt "daha küçük birim kullanın" hatası vermeli. → Görev 1
3. **Parça no yazım farkı (`test-p-01 ` / `TEST-P-01`, Türkçe i/İ):** BOM bulunmalı. → Görev 1
4. **Aynı malzemenin iki satırda geçmesi:** stok iki kez sayılmamalı. → Görev 1
5. **Virgüllü sayı ve kayan nokta (0,1 × 3):** ihtiyaç tam stoka eşitken "eksik" denmemeli. → Görev 1

## Dosya haritası

| Dosya | Görev |
|---|---|
| `tools/schema12.js`, `tools/12_options.js` | yeni: şema ve onay belge tipi |
| `tools/04_keys.js` | `k3_bom.k3_anahtar` benzersiz anahtarı |
| `k3-app/src/ihtiyac.ts` | yeni: saf hesap ve kontrol kuralları, import yok |
| `k3-app/test/ihtiyac.test.ts` | yeni: testler (`src` dışında, uygulama derlemesine girmez) |
| `k3-app/src/malzemekural.ts` + `Malzemeler.tsx` | yeni: kart, stok ve gelecek miktar |
| `k3-app/src/bomkural.ts` + `Bom.tsx` | yeni: BOM yaşam döngüsü, iş emrine kopya |
| `k3-app/src/IhtiyacTablo.tsx` | yeni: ortak ihtiyaç tablosu (`Ihtiyac.tsx` denmez; Windows'ta `ihtiyac.ts` ile çakışır) |
| `data.ts`, `onay.ts`, `ui.tsx`, `App.tsx`, `mfg.ts`, `satinalmakural.ts` | değişir |
| `Teklif.tsx`, `IsEmirleri.tsx`, `Uretim.tsx`, `SatinAlma.tsx`, `Izlenebilirlik.tsx` | değişir |

---

### Task 1: Hesap ve kontrol kuralları

**Files:** Create `k3-app/src/ihtiyac.ts`, `k3-app/test/ihtiyac.test.ts` · Modify `k3-app/package.json` (`"test": "node --test test/*.test.ts"`)

**Interfaces — Produces:**
```ts
export type Satir = { id: string; satir: number; malzeme: string; miktar: number; fire: number; adetBirim: boolean; operasyon?: string; kritik: boolean; alternatif: string[]; planlanan?: number };
export type Lot = { id: string; no: string; malzeme: string; durum: 'kabul' | 'bekle' | 'diger'; skt?: string; outDk: number; limitDk: number; kabul: string; stok: number };
export type Gerek = { malzeme: string; alternatif: string[]; miktar: number; kritik: boolean };
export type IhtiyacSatiri = Gerek & { kullanilabilir: number; gelecek: number; eksik: number; lotlar: string[] };
export const yuvarla: (n: number) => number;                    // 3 hane
export const sayi: (s: string) => number;                       // "1,20" ve "1.20" → 1.2; geçersiz → NaN
export const parcaAnahtari: (musteriKod: string, parcaNo: string, rev?: string) => string;  // "MMM|PARÇA|REV"
export function planla(s: Satir, adet: number): number;
export function gerekler(xs: { satirlar: Satir[]; adet: number }[]): Gerek[];
export const uygunLot: (l: Lot, bugun: string) => boolean;
export function ihtiyacHesapla(g: Gerek[], lotlar: Lot[], gelecek: Map<string, number>, bugun: string): IhtiyacSatiri[];
export function bomHatalari(s: Satir[], birim: Map<string, number>): string[];
export type TuketimSonucu = { satir?: Satir; engel: string[]; gerekceIster: string[]; uyari: string[] };
export function tuketimKontrol(p: { satirlar: Satir[]; kullanilan: Map<string, number>; lot: Lot; lotlar: Lot[]; miktar: number; operasyon?: string; bugun: string }): TuketimSonucu;
```

- [ ] **Step 1: Testleri yaz.** `s()` ve `lot()` geçerli varsayılanlı yardımcılardır.

```ts
test('ihtiyaç: 24 adet × 1,20 + %10 fire', () => assert.equal(planla(s({ miktar: 1.2, fire: 10 }), 24), 31.68));
test('adet birimi yukarı yuvarlanır', () => assert.equal(planla(s({ miktar: 2, fire: 5, adetBirim: true }), 3), 7));
test('tam sayı adet kayan nokta yüzünden artmaz', () => assert.equal(planla(s({ miktar: 1, fire: 10, adetBirim: true }), 10), 11));
test('sayi', () => { assert.equal(sayi('1,20'), 1.2); assert.equal(sayi('1.20'), 1.2); assert.ok(Number.isNaN(sayi('abc'))); });
test('parça anahtarı yazım farkını yok sayar', () => {
  assert.equal(parcaAnahtari('039', ' test-p-01 ', 'a'), '039|TEST-P-01|A');
  assert.equal(parcaAnahtari('039', 'tip-i', ''), parcaAnahtari('039', 'TIP-I'));   // toUpperCase('en-US')
  assert.equal(parcaAnahtari('039', 'X'), '039|X|-');
});
test('aynı malzeme tek satırda toplanır, stok bir kez sayılır', () => {
  const g = gerekler([{ satirlar: [s({ malzeme: 'A', miktar: 1 }), s({ malzeme: 'A', miktar: 2, operasyon: 'o2' })], adet: 10 }]);
  assert.equal(g.length, 1); assert.equal(g[0].miktar, 30);
  assert.equal(ihtiyacHesapla(g, [lot({ malzeme: 'A', stok: 20 })], new Map(), '2026-12-27')[0].eksik, 10);
});
test('ortak muadil stoğu iki ihtiyaca birden dağıtılmaz', () => {
  const g = [ger({ malzeme: 'A', alternatif: ['C'], miktar: 10 }), ger({ malzeme: 'B', alternatif: ['C'], miktar: 10 })];
  assert.deepEqual(ihtiyacHesapla(g, [lot({ malzeme: 'C', stok: 10 })], new Map(), '2026-12-27').map(x => x.eksik), [0, 10]);
});
test('yalnız uygun lot sayılır', () => {
  const b = '2026-12-27';
  assert.equal(uygunLot(lot({ skt: b }), b), true);                       // son gün kullanılabilir
  assert.equal(uygunLot(lot({ skt: '2026-12-26' }), b), false);
  assert.equal(uygunLot(lot({ durum: 'bekle' }), b), false);
  assert.equal(uygunLot(lot({ outDk: 600, limitDk: 600 }), b), false);
  assert.equal(uygunLot(lot({ outDk: 600, limitDk: 0 }), b), true);       // limitsiz malzeme
  assert.equal(uygunLot(lot({ stok: 0 }), b), false);
});
test('gelecek miktar ve bekleyen lot eksikten düşer, kullanılabilire girmez', () => {
  const r = ihtiyacHesapla([ger({ miktar: 31.68 })], [lot({ stok: 20 }), lot({ id: '2', durum: 'bekle', stok: 5 })], new Map([['A', 2]]), '2026-12-27')[0];
  assert.deepEqual([r.kullanilabilir, r.gelecek, r.eksik], [20, 7, 4.68]);
});
test('0,1 × 3 tam karşılanır', () => assert.equal(ihtiyacHesapla(gerekler([{ satirlar: [s({ miktar: 0.1 })], adet: 3 }]), [lot({ stok: 0.3 })], new Map(), '2026-12-27')[0].eksik, 0));
test('BOM hataları', () => {
  const br = new Map([['A', 0], ['B', 0], ['C', 1]]);
  assert.match(bomHatalari([], br)[0], /en az bir satır/i);
  assert.match(bomHatalari([s({ miktar: 0 })], br)[0], /miktar/);
  assert.match(bomHatalari([s({ miktar: 0.0005 })], br)[0], /daha küçük birim/);
  assert.match(bomHatalari([s({ fire: 101 })], br)[0], /fire/i);
  assert.match(bomHatalari([s({}), s({ satir: 20 })], br)[0], /tekrar/);
  assert.match(bomHatalari([s({ alternatif: ['C'] })], br)[0], /birim/);
  assert.deepEqual(bomHatalari([s({ alternatif: ['B'] })], br), []);
});
test('tüketim: listede olmayan engellenir, muadil kabul edilir', () => {
  assert.equal(tk({ lot: lot({ malzeme: 'Z' }) }).engel.length, 1);
  assert.equal(tk({ satirlar: [s({ alternatif: ['Z'] })], lot: lot({ malzeme: 'Z' }) }).engel.length, 0);
});
test('tüketim: aşım ve FIFO gerekçe ister, operasyon farkı yalnız uyarır', () => {
  assert.equal(tk({ satirlar: [s({ id: 's1', planlanan: 10 })], kullanilan: new Map([['s1', 8]]), miktar: 3 }).gerekceIster.length, 1);
  assert.equal(tk({ satirlar: [s({ id: 's1', planlanan: 10 })], kullanilan: new Map([['s1', 8]]), miktar: 2 }).gerekceIster.length, 0);
  const eski = lot({ id: 'e', no: 'HM-1', kabul: '2026-12-01T08:00:00Z' }), yeni = lot({ id: 'y', no: 'HM-2', kabul: '2026-12-10T08:00:00Z' });
  assert.match(tk({ lot: yeni, lotlar: [eski, yeni] }).gerekceIster[0], /HM-1/);
  assert.equal(tk({ lot: eski, lotlar: [eski, yeni] }).gerekceIster.length, 0);
  const o = tk({ satirlar: [s({ operasyon: 'o1' })], operasyon: 'o2' }); assert.equal(o.uyari.length, 1); assert.equal(o.gerekceIster.length, 0);
});
test('tüketim: önce operasyonu eşleşen satır, sonra küçük satır no', () => {
  const xs = [s({ id: '1', satir: 10, operasyon: 'o1' }), s({ id: '2', satir: 20, operasyon: 'o2' })];
  assert.equal(tk({ satirlar: xs, operasyon: 'o2' }).satir!.id, '2'); assert.equal(tk({ satirlar: xs }).satir!.id, '1');
});
```
- [ ] **Step 2:** `npm test` → modül bulunamadı hatası.
- [ ] **Step 3: `ihtiyac.ts`'i yaz.** Her toplam ve fark `yuvarla`'dan geçer; adet yuvarlaması `Math.ceil(yuvarla(x))`. `ihtiyacHesapla` her lotu bir kez dağıtır: önce ana malzeme lotları kendi ihtiyacına, sonra kalan eksiklere sırayla muadil lotları; gelecek miktar aynı şekilde. Ekrandaki `kullanilabilir`, bu ihtiyaca ayrılan miktar + ana malzemenin dağıtılmayan kalanıdır. `lotlar` uygun lot numaralarıdır.
- [ ] **Step 4:** `npm test` → hepsi geçer; `npx tsc -b` → hatasız.
- [ ] **Step 5:** Commit: `Malzeme ihtiyacı hesap kuralları ve testleri`

---

### Task 2: Şema ve veri katmanı

**Files:** Create `tools/schema12.js`, `tools/12_options.js` · Modify `tools/04_keys.js`, `k3-app/src/data.ts`, `k3-app/src/onay.ts`, `k3-app/src/ui.tsx`

**Interfaces — Produces:** `SET.bom`, `SET.bomkalemi`, `SET.isemrimalzeme`; `BOM_DURUM = ['Taslak','Onay bekliyor','Yürürlükte','Arşiv','İptal']`; `BT.bom = C(5)`; `listAll(set, o): Promise<Rec[]>` (`list` ile aynı seçenekler, tüm sayfalar).

- [ ] **Step 1:** `schema12.js` içinde tasarım §4'teki bütün tablo ve kolonlar. Birincil no: `BOM-{DATETIMEUTC:yyyy}-{SEQNUM:4}`. Memo boyutları: `onayzinciri` 20000, `gecmis` 100000, `alternatif` 4000. `anahtar` metin 250. Var olan tabloya kolon ekleme biçimi için `schema11.js` örnek alınır.
- [ ] **Step 2:** `12_options.js`, `10_options.js` kalıbında: `k3_onaymatrisi.k3_belgetipi` → `5: 'Malzeme listesi (BOM)'`. `04_keys.js`'e `['k3_bom','k3_key_bomanahtar','BOM anahtarı',['k3_anahtar']]`.
- [ ] **Step 3:** `tools` içinde sırayla `SCHEMA=./schema12 node 02_tables.js`, `node 12_options.js`, `node 04_keys.js`. Oturum isterse kullanıcı kendisi açar. İkinci çalıştırma yalnız "zaten var" satırları yazmalı.
- [ ] **Step 4:** `k3-app` içinde `pac code add-data-source -a dataverse -t <tablo>`: `k3_bom`, `k3_bomkalemi`, `k3_isemrimalzeme`; kolon eklenen `k3_malzeme`, `k3_isemri`, `k3_tuketim` yeniden eklenir. `git diff power.config.json` yalnız veri kaynağı eklemelerini göstermeli.
- [ ] **Step 5:** `data.ts`: `SET`, `BOM_DURUM`, `BELGE_TIPI` sonuna `'Malzeme listesi (BOM)'`, `listAll` (`IOperationResult.skipToken` bitene kadar; `list` değişmez). `onay.ts`: `BT.bom` ve varsayılan kural `{ k3_ad: 'BOM — Kalite Müdürü', k3_belgetipi: BT.bom, k3_seviye: 1, k3_rol: 'Kalite Müdürü', k3_kosul: KOSUL.herzaman, k3_notlar: 'QP-MFG-004 §7 (rol teyit edilecek)' }`. `ui.tsx`: malzeme seçimine `k3_sartname`, `k3_uretici`, `k3_ureticiurunkodu`, `k3_minstok`, `k3_pasif`.
- [ ] **Step 6:** `npx tsc -b; npm run build` hatasız. `tools` içinden salt okunur sorgu: üç yeni tablo `[]` döner, `k3_isemris` okunur ve `k3_bomkontrol` boştur.
- [ ] **Step 7:** Commit: `BOM şeması ve veri katmanı`

---

### Task 3: Malzeme kartı ekranı ve stok okuma

**Files:** Create `k3-app/src/malzemekural.ts`, `k3-app/src/Malzemeler.tsx` · Modify `App.tsx` (`PageId 'malzeme'`, Ana veri menüsü)

**Interfaces — Consumes:** Task 1 `Lot`, `uygunLot`; Task 2 `listAll`. **Produces:**
```ts
export type Stok = { lotlar: Lot[]; gelecek: Map<string, number> };       // gelecek: SA + SAT; bekleyen lot hariç (o lotlar'da)
export function loadStok(malzemeIds: string[], byId: Map<string, Rec>): Promise<Stok>;
export type MalzemeForm = { ad: string; uretici: string; ureticiurunkodu: string; sartname: string; birim?: number; depolama?: number; rafomru: boolean; outtime: string; minstok: string };
export function saveMalzeme(existing: Rec | undefined, f: MalzemeForm, all: Rec[], who: string): Promise<{ id: string; warn: string[] }>;
export function malzemeKullanimi(id: string): Promise<{ bom: Rec[]; sat: number; sa: number; lot: number }>;
export function setPasif(m: Rec, pasif: boolean, who: string): Promise<void>;
```

- [ ] **Step 1:** `loadStok`: lotlar malzemeye göre, hareketler lot kimliğine göre 20'lik `or` filtreleriyle `listAll` üzerinden okunur. Kalite durumu eşlemesi: Kabul → `kabul`, Beklemede → `bekle`, diğerleri → `diger`. `kabul` alanı `k3_kabulzamani ?? createdon`. Gelecek: SA durumu Tamamlandı ve İptal **dışındaki** satırların `miktar − teslimalinan`'ı (en az 0) + SAT durumu Taslak, Onay bekliyor, Onaylandı, Kısmen dönüştü olanların `miktar − saedilen`'i. Boş listeyle sorgu atmaz.
- [ ] **Step 2:** `saveMalzeme` ve `setPasif` tasarım §5.1'e göre. Birim değişikliği `malzemeKullanimi` toplamı > 0 ise hata: `Birim değiştirilemez: malzeme BOM, talep, sipariş veya lotta kullanılmış.`
- [ ] **Step 3:** `Malzemeler.tsx`: özet kartları, takip listesi (Minimum altı), `DataGrid` (kod/ad, üretici, depolama, kullanılabilir, minimum, durum), kart formu, stok ve son 10 hareket, kullanıldığı BOM'lar. Kaydetten sonra `useMasters().reload()`. "Talep aç" → `go({ page: 'satinalma', q: 'new?malzeme=<id>' })`.
- [ ] **Step 4:** `npm test; npx tsc -b; npm run build` hatasız. `listAll` kontrolü: geçici `top`/sayfa boyutu 2 ile hareketler okunur, sayı `tools` sorgusundaki sayıyla aynı olmalı; geçici değer geri alınır.
- [ ] **Step 5:** Commit: `Malzeme kartları ekranı`

---

### Task 4: BOM ekranı ve onayı

**Files:** Create `k3-app/src/bomkural.ts`, `k3-app/src/Bom.tsx` · Modify `App.tsx` (`PageId 'bom'`, Üretim menüsü)

**Interfaces — Consumes:** Task 1 `Satir`, `bomHatalari`, `parcaAnahtari`; `onay.ts` `buildChain/approveStep/loadRules`; `bildirim.ts` `notifyApprovers`. **Produces:**
```ts
export const BD = { taslak: C(0), onayda: C(1), yururluk: C(2), arsiv: C(3), iptal: C(4) };
export type BomForm = { musteri: string; parcano: string; parcarev: string; parcaadi: string; eco: string; aciklama: string; satirlar: Satir[] };
export function toSatir(k: Rec, byId: Map<string, Rec>): Satir;           // bomkalemi ve isemrimalzeme için ortak
export function loadBom(id: string): Promise<{ bom: Rec; kalemler: Rec[]; versiyonlar: Rec[] }>;
export function yururlukteki(musteriId: string, parcano?: string, rev?: string): Promise<Rec | undefined>;
export function saveBom(existing: Rec | undefined, f: BomForm, byId: Map<string, Rec>, who: string): Promise<string>;
export function yeniVersiyon(bomId: string, eco: string, who: string): Promise<string>;
export function kopyala(bomId: string, hedefRev: string, who: string): Promise<string>;
export function submitBom(id: string, u: Kullanici): Promise<Adim[]>;
export function approveBom(id: string, u: Kullanici): Promise<{ tamam: boolean; chain: Adim[]; warn?: string }>;
export function returnBom(id: string, not: string, who: string): Promise<void>;
export function cancelBom(id: string, not: string, who: string): Promise<void>;   // yalnız taslak
```

- [ ] **Step 1:** `bomkural.ts` tasarım §5.2'ye göre. Anahtar `parcaAnahtari(...) + '|v' + iki haneli versiyon`; `isDuplicate` → `Bu parça ve revizyon için BOM zaten var.` Sorgular `startswith(k3_anahtar, …)` ile, tek tırnak kaçışlı. Açık taslak varken `yeniVersiyon` hata verir. v ≥ 2 ve boş ECO → `ECO / değişiklik no zorunlu (QP-MFG-004 §7).` Onay ve gönderim, kaydı işlemden hemen önce yeniden okur.
- [ ] **Step 2:** Son onay sırası: eskisi Arşiv → yenisi Yürürlükte; ikinci yazma hata verirse eskisi Yürürlükte'ye döner ve hata gösterilir.
- [ ] **Step 3:** `Bom.tsx`: liste, takip listesi (onay bekleyen; BOM'u olmayan açık sipariş kalemi → parça bilgisi dolu yeni form), form, detay, versiyon geçmişi, onay zinciri (`SatinAlma.tsx` SAT detayı örnek). v2+ gönderiminde `FAI gereğini değerlendirin (QP-QUA-005)`. Pasif malzeme seçicide görünmez. Satırda birim malzeme kartından yazılır, düzenlenmez.
- [ ] **Step 4:** `npm test; npx tsc -b; npm run build` hatasız.
- [ ] **Step 5:** Commit: `Malzeme listesi (BOM) ekranı, versiyon ve onay`

---

### Task 5: İhtiyaç tablosu ve eksikten talep

**Files:** Create `k3-app/src/IhtiyacTablo.tsx` · Modify `bomkural.ts`, `Teklif.tsx` (sipariş kartı), `satinalmakural.ts`, `SatinAlma.tsx`

**Interfaces — Consumes:** Task 1 `gerekler`, `ihtiyacHesapla`; Task 3 `loadStok`; Task 4 `yururlukteki`, `toSatir`. **Produces:**
```ts
export type Ihtiyac = { satirlar: IhtiyacSatiri[]; bomsuz: Rec[]; bomlar: Rec[] };          // bomkural.ts
export function siparisIhtiyaci(siparisId: string, byId: Map<string, Rec>): Promise<Ihtiyac>;
export function IhtiyacTablo(p: { veri: Ihtiyac; onTalep?: () => void }): JSX.Element;
export function eksikSatirlari(v: Ihtiyac, tarih: string, byId: Map<string, Rec>): SatLine[];  // satinalmakural.ts
// SatForm'a: isemri: string
```

- [ ] **Step 1:** `siparisIhtiyaci` siparişin tüm kalemlerini toplar. Bir kalemin iş emri kopyası varsa BOM yerine kopya kullanılır ve kullanılmış miktar düşülür. İptal veya tamamlanmış sipariş için tablo gösterilmez.
- [ ] **Step 2:** `IhtiyacTablo`: Malzeme, İhtiyaç, Kullanılabilir, Gelecek, Eksik. Altında `Stok siparişe ayrılmaz.` BOM'suz kalemler `BOM yok` satırıyla ve BOM ekranına bağlantıyla gösterilir. Düğme yalnız eksik > 0 ise çıkar.
- [ ] **Step 3:** SAT: `SatForm.isemri`; kaynak `C(1)` ise iş emri seçimi görünür ve zorunludur (`Kaynak "İş emri" ise ilgili iş emrini seçin.`); `saveSat` `k3_isemri` yazar, kaynak değişince temizler; detayda iş emri bağlantısı.
- [ ] **Step 4:** `new?siparis=…&ihtiyac=1`, `new?isemri=…`, `new?malzeme=…` satırları doldurur. Miktar eksiktir; minimum stokta `minstok − kullanılabilir − gelecek`. Raf ömrü takipli malzemede akış şartı mevcut varsayılan fonksiyondan gelir. Eksik yoksa boş satırla açılır ve `Eksik malzeme yok` yazar.
- [ ] **Step 5:** `npm test; npx tsc -b; npm run build` hatasız. Commit: `Sipariş malzeme ihtiyacı ve eksikten SAT`

---

### Task 6: İş emri kopyası ve G2

**Files:** Modify `bomkural.ts`, `mfg.ts`, `IsEmirleri.tsx`, `Izlenebilirlik.tsx`

**Interfaces — Produces:**
```ts
export function bomuIsEmrineAl(ie: Rec, byId: Map<string, Rec>): Promise<Rec>;               // döner: bom
export function isemriIhtiyaci(ie: Rec, byId: Map<string, Rec>): Promise<Ihtiyac & { kopya: Rec[]; yeniVersiyon?: Rec }>;
export function g2MalzemeHatalari(ie: Rec, byId: Map<string, Rec>): Promise<string[]>;       // bomkontrol değilse []
// mfg.ts: approveG2(ie, g, who, byId)
```

- [ ] **Step 1:** `createWorkOrder` `k3_bomkontrol: true` yazar; yürürlükte BOM varsa `bomuIsEmrineAl` çağırır, yoksa iş emri yine açılır.
- [ ] **Step 2:** `bomuIsEmrineAl`: G2 verilmişse hata. Sıra: `k3_bom` boşaltılır → eski kopya satırları silinir → yeni satırlar `planla()` ile yazılır → en son `k3_bom` bağlanır.
- [ ] **Step 3:** `approveG2` iş emrini yeniden okur, G1 ve form kontrolünden sonra `g2MalzemeHatalari`'nı çağırır. Metinler: `Yürürlükte BOM yok; G2 verilemez.` · `BOM değişti; "BOM'u iş emrine al" ile yenileyin.` · `MAL-001000 Prepreg: 31,68 m² gerekli, 20 m² kullanılabilir.`
- [ ] **Step 4:** İş emri detayında G2 kartının üstünde ihtiyaç tablosu, BOM no/versiyon, yeni versiyon uyarısı, "BOM'u iş emrine al", talep düğmesi. Madde 4 ve 7'nin kanıtı boşsa BOM no ve uygun lotlarla dolar; karar değişmez. Eski iş emrinde (`bomkontrol` boş) bölüm yalnız `Bu iş emri BOM kontrolünden önce açıldı.` yazar.
- [ ] **Step 5:** Yolculuk kartı baskısına ve İzlenebilirlik adım 8'e `BOM: <no> v<n>`.
- [ ] **Step 6:** `npm test; npx tsc -b; npm run build` hatasız. Commit: `İş emrinde BOM kopyası ve G2 malzeme kontrolü`

---

### Task 7: Operatör kontrolleri

**Files:** Modify `mfg.ts` (`checkConsume`, `consume`), `Uretim.tsx`

**Interfaces — Consumes:** Task 1 `tuketimKontrol`; Task 6 `isemriIhtiyaci`. **Produces:**
```ts
export function checkConsume(ie: Rec, op: Rec, hmlotNo: string, miktar: number, dakika: number, byId: Map<string, Rec>): Promise<ConsumeCheck>;  // + satir?: Satir; gerekceIster: string[]
export function consume(ie: Rec, op: Rec, chk: ConsumeCheck, miktar: number, dakika: number, who: string, gerekce?: string): Promise<void>;
```

- [ ] **Step 1:** Tüm iş emirlerinde iş emri yeniden okunur; `k3_g2onay` yoksa veya durum `C(2)` değilse `İş emri üretimde değil; malzeme kaydedilemez.`
- [ ] **Step 2:** `bomkontrol` iş emirlerinde `tuketimKontrol` çalışır; `engel` → `errors`, `uyari` → `warnings`. `consume`, `gerekceIster` dolu ve gerekçe boşsa hata verir; `k3_isemrimalzeme`, `k3_uyari` ve hareket açıklamasını yazar.
- [ ] **Step 3:** `Uretim.tsx`: planlanan / kullanılan / kalan listesi; gerekçe alanı yalnız gerektiğinde.
- [ ] **Step 4:** `npm test; npx tsc -b; npm run build` hatasız. Commit: `Operatör ekranında BOM, aşım ve FIFO kontrolü`

---

### Task 8: Dev yayını, uçtan uca test, belge

**Files:** Modify `CLAUDE.md` · Test kayıtları Dataverse'te geçici

- [ ] **Step 1:** Yayın hedefi: `power.config.json`'da geçici olarak `appId` `e9df6a06…` ve `K3 Izlenebilirlik (Gelistirme)`. `pac code push` çıktısındaki uygulama kimliği `e9df6a06…` değilse durulur. Yayından sonra bu iki satır geri alınır; kalıcı çözüm ekip arkadaşıyla kararlaştırılır.
- [ ] **Step 2:** Yayından sonra e-posta bağlantısı kontrolü: dev uygulamasındaki `connectionReferences` push ile silinmemeli. Risk varsa push'tan önce dev uygulamasının yapılandırması okunur.
- [ ] **Step 3:** Tasarım §8'deki 5 senaryo TEST müşterisi, TEST malzemesi ve `TEST-P-01` ile denenir. Onay e-postası gerçek kişiye gitmesin diye BOM ve SAT onaylarında matristeki adresler önce kontrol edilir; gerçek adres varsa test kullanıcıya sorulur.
- [ ] **Step 4:** Asıl uygulamada bir sipariş ve bir iş emri açılıp okunur; hata olmamalı.
- [ ] **Step 5:** Test kayıtları silinir (önce kopya ve kullanım satırları, sonra ana kayıtlar) ve sorguyla boş oldukları doğrulanır.
- [ ] **Step 6:** `CLAUDE.md`: dosya tablosu, veri modeli, G2 satırı, `npm test`, dev/asıl uygulama ayrımı. Commit: `BOM modülü: geliştirici notu`
